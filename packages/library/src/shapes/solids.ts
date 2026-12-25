import { circle, extrude, lathe, MeshBuilder, roundCorners, type Outline } from '@genesis/geometry';
import type { MeshData, Vec3 } from '@genesis/sdk';

type Flat = readonly [number, number];
const ROUND = 160, STEP = Math.PI / 20;

/** A box on the floor. Edges and corners are parts of cylinders and spheres, so nothing is flattened. */
export function roundBox(w: number, h: number, d: number, rounding: number): MeshData {
  const mesh = new MeshBuilder(), r = Math.min(rounding, w / 2, h / 2, d / 2), half: Vec3 = [w / 2, h / 2, d / 2], N = 6;
  // Along a face: from one edge to the start of its flat part, and from its end to the other edge. Tangents give equal angles.
  const side = r > 0 ? Array.from({ length: N + 1 }, (_, i) => Math.tan(((i / N) * Math.PI) / 4)) : [0];
  const line = [...[...side].reverse().map((c) => [-1, -c] as const), ...side.map((c) => [1, c] as const)];
  for (const [a, u, v] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [1, -1]) {
    const grid = line.map(([su, cu]) => line.map(([sv, cv]) => {
      const l = Math.hypot(cu, cv, 1), n = [0, 0, 0], q = [0, 0, 0];
      n[a] = s / l; n[u] = cu / l; n[v] = cv / l;
      q[a] = s * (half[a] - r) + n[a] * r; q[u] = su * (half[u] - r) + n[u] * r; q[v] = sv * (half[v] - r) + n[v] * r; q[1] += h / 2;
      return mesh.vertex(q as unknown as Vec3, n as unknown as Vec3);
    }));
    for (let i = 0; i < line.length - 1; i++) for (let j = 0; j < line.length - 1; j++) {
      const c = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]] as const;
      if (s > 0) mesh.quad(...c); else mesh.quad(c[0], c[3], c[2], c[1]);
    }
  }
  return mesh.build();
}

/** The corner `b` between `a` and `c` as an arc. It gets smaller where `la` or `lc` of an edge would not hold it. */
function arc(a: Flat, b: Flat, c: Flat, r: number, la: number, lc: number): Flat[] {
  const da = Math.hypot(a[0] - b[0], a[1] - b[1]), dc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const u: Flat = [(a[0] - b[0]) / da, (a[1] - b[1]) / da], v: Flat = [(c[0] - b[0]) / dc, (c[1] - b[1]) / dc];
  const half = Math.acos(Math.min(1, Math.max(-1, u[0] * v[0] + u[1] * v[1]))) / 2, cut = Math.min(r / Math.tan(half), la, lc), k = cut * Math.tan(half);
  if (!(k > 1e-9)) return [b];
  const m = Math.hypot(u[0] + v[0], u[1] + v[1]), o: Flat = [b[0] + ((u[0] + v[0]) / m) * (k / Math.sin(half)), b[1] + ((u[1] + v[1]) / m) * (k / Math.sin(half))];
  const s: Flat = [b[0] + u[0] * cut - o[0], b[1] + u[1] * cut - o[1]], sweep = Math.PI - 2 * half, n = Math.max(1, Math.ceil(sweep / STEP));
  const way = Math.sign(s[0] * (b[1] - o[1]) - s[1] * (b[0] - o[0]));
  return Array.from({ length: n + 1 }, (_, i) => { const t = (way * sweep * i) / n; return [o[0] + s[0] * Math.cos(t) - s[1] * Math.sin(t), o[1] + s[0] * Math.sin(t) + s[1] * Math.cos(t)] as const; });
}

/** Cylinders, cones and everything between them. A `top` of 0 is a point, which the rounding blunts. */
export function roundCone(bottom: number, top: number, h: number, rounding: number): MeshData {
  const flank = Math.hypot(bottom - top, h), foot: Flat = [bottom, 0], head: Flat = [top, h];
  const low = bottom > 1e-6 ? arc([0, 0], foot, head, rounding, bottom, flank / 2) : [], high = top > 1e-6 ? arc(foot, head, [0, h], rounding, flank / 2, top) : [];
  // The rounded point is a cap of a ball that sits in the cone and touches it. It may use half of the flank.
  const point = (width: number): Flat[] => {
    const slope = Math.atan2(width, h), r = Math.min(rounding, (flank / 2) * Math.tan(slope)), n = Math.max(1, Math.ceil((Math.PI / 2 - slope) / STEP));
    if (!(r > 1e-9)) return [[0, h]];
    return Array.from({ length: n + 1 }, (_, i) => { const a = slope + ((Math.PI / 2 - slope) * i) / n; return [i === n ? 0 : r * Math.cos(a), h - r / Math.sin(slope) + r * Math.sin(a)] as const; });
  };
  if (top <= 1e-6) return lathe([[0, 0], ...low, ...point(bottom)], ROUND);
  if (bottom <= 1e-6) return lathe([...point(top).map(([x, y]): Flat => [x, h - y]).reverse(), ...high, [0, h]], ROUND);
  return lathe([[0, 0], ...low, ...high, [0, h]], ROUND);
}

export function capsule(diameter: number, height: number): MeshData {
  const r = diameter / 2, n = 32, cap = (from: number, y: number): Flat[] => Array.from({ length: n + 1 }, (_, i) => { const a = from + ((Math.PI / 2) * i) / n; return [Math.abs(Math.cos(a)) < 1e-9 ? 0 : r * Math.cos(a), y + r * Math.sin(a)] as const; });
  return lathe([...cap(-Math.PI / 2, r), ...cap(0, height - r).slice(height > diameter ? 0 : 1)], ROUND);
}

export function pipe(outer: number, inner: number, h: number, rounding: number): MeshData {
  const o: Outline = [[inner, 0], [outer, 0], [outer, h], [inner, h]], r = Math.min(rounding, h * 0.48, (outer - inner) * 0.48), round = r > 0 ? roundCorners(o, r, STEP) : o;
  return lathe([...round, round[0]], ROUND);
}
export function ring(middle: number, thick: number): MeshData {
  const o = circle(thick, 64, middle, thick);
  return lathe([...o, o[0]], ROUND);
}
/** `inset` pulls every second corner towards the middle and makes a star. */
export function prism(sides: number, radius: number, h: number, inset: number, rounding: number): MeshData {
  const n = inset > 0 ? sides * 2 : sides, o: Outline = Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i / n) * Math.PI * 2, r = radius * (inset > 0 && i % 2 ? (1 - inset) * Math.cos(Math.PI / sides) : 1); return [r * Math.cos(a), r * Math.sin(a)] as const; });
  return extrude({ outer: rounding > 0 ? roundCorners(o, rounding, STEP) : o }, { y0: 0, y1: h, bevel: Math.min(rounding, h / 2), bevelSegments: 8 });
}
