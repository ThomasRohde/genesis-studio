import { contentHash, transformPoint, type Affine, type MeshData, type Vec3 } from '@genesis/sdk';
import earcut from 'earcut';
import { clean, orient, type Outline, type Region } from './polygon.ts';

export class MeshBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly idx: number[] = [];

  vertex(p: Vec3, n: Vec3): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    return this.pos.length / 3 - 1;
  }
  triangle(a: number, b: number, c: number): void { this.idx.push(a, b, c); }
  /** Corners in counter-clockwise order seen from outside. */
  quad(a: number, b: number, c: number, d: number): void { this.idx.push(a, b, c, a, c, d); }

  append(mesh: MeshData, m?: Affine): this {
    const base = this.pos.length / 3;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const q: Vec3 = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
      const n: Vec3 = [mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]];
      if (!m) { this.vertex(q, n); continue; }
      const r: Vec3 = [m[0] * n[0] + m[1] * n[1] + m[2] * n[2], m[4] * n[0] + m[5] * n[1] + m[6] * n[2], m[8] * n[0] + m[9] * n[1] + m[10] * n[2]];
      const l = Math.hypot(...r) || 1;
      this.vertex(transformPoint(m, q), [r[0] / l, r[1] / l, r[2] / l]);
    }
    for (const i of mesh.indices) this.idx.push(base + i);
    return this;
  }

  /** Drops degenerate triangles and derives the content key. */
  build(): MeshData {
    const { pos, idx } = this;
    const keep: number[] = [];
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-12) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    const positions = new Float32Array(pos), normals = new Float32Array(this.nor), indices = new Uint32Array(keep);
    return { kind: 'mesh', key: meshKey(positions, normals, indices), positions, normals, indices };
  }
}

/** Two independent 32-bit hashes over the raw bits. */
function meshKey(...arrays: readonly (Float32Array | Uint32Array)[]): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const array of arrays) {
    const bits = new Uint32Array(array.buffer, array.byteOffset, array.length);
    for (let i = 0; i < bits.length; i++) {
      a = Math.imul(a ^ bits[i], 0x01000193);
      b = Math.imul((b ^ bits[i]) + 0x7ed55d16, 0x85ebca6b);
      b ^= b >>> 15;
    }
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}-${contentHash(arrays.map((x) => x.length)).slice(0, 6)}`;
}

export interface ExtrudeOptions {
  /** Bottom and top along Y. */
  readonly y0: number;
  readonly y1: number;
  /** Width of the edge break on both rims. This is what catches light. */
  readonly bevel?: number;
  /** 1 gives a crisp flat chamfer, more gives a rounded edge. */
  readonly bevelSegments?: number;
  /** Outline corners sharper than this stay sharp. Radians. */
  readonly crease?: number;
}

interface Corner { p: readonly [number, number]; miter: readonly [number, number]; before: readonly [number, number]; after: readonly [number, number]; smooth: boolean }

function corners(o: Outline, crease: number): Corner[] {
  const n = o.length;
  const edge = o.map((a, i) => {
    const b = o[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] as const; // outward normal of a CCW outline
  });
  return o.map((q, i) => {
    const before = edge[(i + n - 1) % n], after = edge[i];
    const c = before[0] * after[0] + before[1] * after[1];
    const k = 1 / Math.max(0.3, 1 + c); // limits spikes at sharp corners
    const sx = before[0] + after[0], sy = before[1] + after[1];
    const sl = Math.hypot(sx, sy) || 1;
    const smooth = c > Math.cos(crease);
    const avg = [sx / sl, sy / sl] as const;
    return { p: q, miter: [sx * k, sy * k] as const, before: smooth ? avg : before, after: smooth ? avg : after, smooth };
  });
}

/** Extrudes a region along Y with a bevelled rim at both ends. */
export function extrude(region: Region, options: ExtrudeOptions): MeshData {
  const { y0, y1, bevel = 0, bevelSegments = 1, crease = 0.6 } = options;
  if (!(y1 > y0)) throw new RangeError('extrude needs y1 > y0');
  const mesh = new MeshBuilder();
  const loops = [orient(clean(region.outer), true), ...(region.holes ?? []).map((h) => orient(clean(h), false))].map((o) => corners(o, crease));
  const b = Math.min(bevel, (y1 - y0) / 2);

  // Rim cross-section from the bottom face, up the wall, to the top face: inset, height and normal tilt.
  interface Ring { inset: number; y: number; ny: number; nr: number }
  const strips: [Ring, Ring][] = [];
  if (b > 0) {
    const flat = bevelSegments <= 1;
    const arc = (k: number): { inset: number; h: number; c: number; s: number } => {
      const a = (k / bevelSegments) * (Math.PI / 2);
      return { inset: b * (1 - Math.sin(a)), h: b * (1 - Math.cos(a)), c: Math.sin(a), s: Math.cos(a) };
    };
    const d = Math.SQRT1_2;
    for (let k = 0; k < bevelSegments; k++) {
      const q = arc(k), r = arc(k + 1);
      strips.push([
        { inset: q.inset, y: y0 + q.h, ny: flat ? -d : -q.s, nr: flat ? d : q.c },
        { inset: r.inset, y: y0 + r.h, ny: flat ? -d : -r.s, nr: flat ? d : r.c },
      ]);
    }
    strips.push([{ inset: 0, y: y0 + b, ny: 0, nr: 1 }, { inset: 0, y: y1 - b, ny: 0, nr: 1 }]);
    for (let k = bevelSegments - 1; k >= 0; k--) {
      const q = arc(k + 1), r = arc(k);
      strips.push([
        { inset: q.inset, y: y1 - q.h, ny: flat ? d : q.s, nr: flat ? d : q.c },
        { inset: r.inset, y: y1 - r.h, ny: flat ? d : r.s, nr: flat ? d : r.c },
      ]);
    }
  } else strips.push([{ inset: 0, y: y0, ny: 0, nr: 1 }, { inset: 0, y: y1, ny: 0, nr: 1 }]);

  const at = (c: Corner, r: Ring): Vec3 => [c.p[0] - c.miter[0] * r.inset, r.y, -(c.p[1] - c.miter[1] * r.inset)];
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const c = loop[i], e = loop[(i + 1) % loop.length];
      for (const [lo, hi] of strips) {
        if (hi.y - lo.y < 1e-9 && Math.abs(hi.inset - lo.inset) < 1e-9) continue;
        const n = (d: readonly [number, number], r: Ring): Vec3 => [d[0] * r.nr, r.ny, -d[1] * r.nr];
        mesh.quad(mesh.vertex(at(c, lo), n(c.after, lo)), mesh.vertex(at(e, lo), n(e.before, lo)), mesh.vertex(at(e, hi), n(e.before, hi)), mesh.vertex(at(c, hi), n(c.after, hi)));
      }
    }
  }

  const flatPts: number[] = [];
  const holeStart: number[] = [];
  loops.forEach((loop, k) => {
    if (k > 0) holeStart.push(flatPts.length / 2);
    for (const c of loop) flatPts.push(c.p[0] - c.miter[0] * b, c.p[1] - c.miter[1] * b);
  });
  const tris = earcut(flatPts, holeStart.length ? holeStart : undefined, 2);
  for (const top of [true, false]) {
    const base: number[] = [];
    for (let i = 0; i < flatPts.length; i += 2) base.push(mesh.vertex([flatPts[i], top ? y1 : y0, -flatPts[i + 1]], [0, top ? 1 : -1, 0]));
    for (let i = 0; i < tris.length; i += 3) {
      const [a, q, c] = [tris[i], tris[i + 1], tris[i + 2]];
      const area = (flatPts[q * 2] - flatPts[a * 2]) * (flatPts[c * 2 + 1] - flatPts[a * 2 + 1]) - (flatPts[c * 2] - flatPts[a * 2]) * (flatPts[q * 2 + 1] - flatPts[a * 2 + 1]);
      if (area > 0 === top) mesh.triangle(base[a], base[q], base[c]);
      else mesh.triangle(base[a], base[c], base[q]);
    }
  }
  return mesh.build();
}

/**
 * Revolves a (radius, y) polyline about Y. List points so that the solid is on the left when walking the line,
 * which for a solid of revolution means from the bottom of the axis, outwards and up, back to the axis.
 */
export function lathe(profile: readonly (readonly [number, number])[], segments = 96, crease = 0.5): MeshData {
  const mesh = new MeshBuilder();
  const n = profile.length;
  const seg: (readonly [number, number])[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dr = profile[i + 1][0] - profile[i][0], dy = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dy) || 1;
    seg.push([dy / l, -dr / l]);
  }
  const join = (a: readonly [number, number], b: readonly [number, number]): readonly [number, number] | null => {
    if (a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return null;
    const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  const closed = Math.hypot(profile[0][0] - profile[n - 1][0], profile[0][1] - profile[n - 1][1]) < 1e-9;
  for (let i = 0; i < n - 1; i++) {
    const prev = i > 0 ? seg[i - 1] : closed ? seg[n - 2] : undefined, next = i < n - 2 ? seg[i + 1] : closed ? seg[0] : undefined;
    const na = (prev && join(prev, seg[i])) || seg[i], nb = (next && join(seg[i], next)) || seg[i];
    const rings = [[profile[i], na], [profile[i + 1], nb]] as const;
    const ids = rings.map(([q, m]) => Array.from({ length: segments + 1 }, (_, k) => {
      const a = ((k % segments) / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      return mesh.vertex([q[0] * c, q[1], -q[0] * s], [m[0] * c, m[1], -m[0] * s]);
    }));
    for (let k = 0; k < segments; k++) mesh.quad(ids[0][k], ids[0][k + 1], ids[1][k + 1], ids[1][k]);
  }
  return mesh.build();
}

/** Sweeps a circular section along a polyline with rotation-minimising frames. */
export function tube(path: readonly Vec3[], radius: number | ((u: number) => number), sides = 20, closed = false): MeshData {
  const mesh = new MeshBuilder();
  const n = path.length;
  const tangent = (i: number): Vec3 => {
    const a = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
  };
  let t = tangent(0);
  let u: Vec3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const frames: { t: Vec3; u: Vec3; v: Vec3 }[] = [];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  for (let i = 0; i < n; i++) {
    t = tangent(i);
    const d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2];
    const w: Vec3 = [u[0] - d * t[0], u[1] - d * t[1], u[2] - d * t[2]], l = Math.hypot(...w) || 1;
    u = [w[0] / l, w[1] / l, w[2] / l];
    frames.push({ t, u, v: cross(t, u) });
  }
  let twist = 0;
  if (closed) {
    const a = frames[0], b = frames[n - 1];
    twist = Math.atan2(b.u[0] * a.v[0] + b.u[1] * a.v[1] + b.u[2] * a.v[2], b.u[0] * a.u[0] + b.u[1] * a.u[1] + b.u[2] * a.u[2]);
  }
  const rings = frames.map((f, i) => {
    const r = typeof radius === 'number' ? radius : radius(i / (n - 1));
    return Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * Math.PI * 2 - (twist * i) / n, c = Math.cos(a), s = Math.sin(a);
      const m: Vec3 = [f.u[0] * c + f.v[0] * s, f.u[1] * c + f.v[1] * s, f.u[2] * c + f.v[2] * s];
      return mesh.vertex([path[i][0] + m[0] * r, path[i][1] + m[1] * r, path[i][2] + m[2] * r], m);
    });
  });
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = rings[i], b = rings[(i + 1) % n];
    for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; mesh.quad(a[k], a[l], b[l], b[k]); }
  }
  if (!closed) {
    for (const [i, sign] of [[0, -1], [n - 1, 1]] as const) {
      const m: Vec3 = [frames[i].t[0] * sign, frames[i].t[1] * sign, frames[i].t[2] * sign];
      const r = typeof radius === 'number' ? radius : radius(i / (n - 1));
      const centre = mesh.vertex(path[i], m);
      const rim = Array.from({ length: sides }, (_, k) => {
        const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), f = frames[i];
        return mesh.vertex([path[i][0] + (f.u[0] * c + f.v[0] * s) * r, path[i][1] + (f.u[1] * c + f.v[1] * s) * r, path[i][2] + (f.u[2] * c + f.v[2] * s) * r], m);
      });
      for (let k = 0; k < sides; k++) { const l = (k + 1) % sides; if (sign > 0) mesh.triangle(centre, rim[k], rim[l]); else mesh.triangle(centre, rim[l], rim[k]); }
    }
  }
  return mesh.build();
}

export function mergeMeshes(...parts: readonly (MeshData | readonly [MeshData, Affine])[]): MeshData {
  const b = new MeshBuilder();
  for (const part of parts) if ('kind' in part) b.append(part); else b.append(part[0], part[1]);
  return b.build();
}

/** Checks that matter to a renderer: index range, finite data, unit normals and a closed, consistently wound surface. */
export function inspectMesh(m: MeshData): { triangles: number; vertices: number; openEdges: number; badNormals: number; flipped: number; volume: number; min: Vec3; max: Vec3 } {
  const q = new Map<string, number>();
  const weld = new Uint32Array(m.positions.length / 3);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let badNormals = 0;
  for (let i = 0; i < weld.length; i++) {
    const at = [0, 1, 2].map((k) => m.positions[i * 3 + k]);
    if (!at.every(Number.isFinite)) throw new RangeError(`vertex ${i} is not finite`);
    at.forEach((x, k) => { min[k] = Math.min(min[k], x); max[k] = Math.max(max[k], x); });
    const key = at.map((x) => Math.round(x * 1e4)).join();
    let id = q.get(key);
    if (id === undefined) q.set(key, (id = q.size));
    weld[i] = id;
    if (Math.abs(Math.hypot(m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]) - 1) > 1e-3) badNormals++;
  }
  const edges = new Map<string, number>();
  let volume = 0, flipped = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const v = [m.indices[i], m.indices[i + 1], m.indices[i + 2]];
    const [a, b, c] = v.map((x) => [m.positions[x * 3], m.positions[x * 3 + 1], m.positions[x * 3 + 2]]);
    const g = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    volume += (a[0] * g[0] + a[1] * g[1] + a[2] * g[2]) / 6;
    if (g[0] * m.normals[v[0] * 3] + g[1] * m.normals[v[0] * 3 + 1] + g[2] * m.normals[v[0] * 3 + 2] < 0) flipped++;
    const w = v.map((x) => weld[x]);
    if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
    for (let k = 0; k < 3; k++) {
      const s = w[k], e = w[(k + 1) % 3];
      const key = s < e ? `${s},${e}` : `${e},${s}`;
      edges.set(key, (edges.get(key) ?? 0) + (s < e ? 1 : -1));
    }
  }
  return { triangles: m.indices.length / 3, vertices: weld.length, openEdges: [...edges.values()].filter((x) => x !== 0).length, badNormals, flipped, volume, min: min as unknown as Vec3, max: max as unknown as Vec3 };
}
