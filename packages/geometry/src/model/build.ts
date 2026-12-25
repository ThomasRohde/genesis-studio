import type { Vec3 } from '@genesis/sdk';
import type { RawMaterial, RawModel } from './format.ts';
import { ImageShelf } from './images.ts';
import type { Zip } from './png.ts';
import { count, damaged, MODEL_LIMITS, modelError, tooMany } from './limits.ts';

export type Look = Omit<RawMaterial, 'name'>;
export const PLAIN: Look = { baseColor: [0.62, 0.62, 0.62], metallic: 0, roughness: 0.5 };

/** Triangles of one material, in double precision, because files may lie far from their origin. */
interface Piece { readonly positions: Float64Array; readonly normals: Float32Array; readonly indices: Uint32Array; /** Two for each point. */ readonly uvs: Float32Array | null }
interface Part { readonly name: string; readonly look: Look; readonly pieces: Piece[] }

/** Collects what a reader finds and turns it into one mesh for each material, standing on the ground, with a longest side of 1. */
export class ModelBuilder {
  private readonly parts = new Map<string, Part>();
  private triangles = 0;
  readonly notes: string[] = [];
  readonly shelf: ImageShelf;
  constructor(zip: Zip | null = null) { this.shelf = new ImageShelf(zip); }

  /** Call it before the numbers are read, so that a small file cannot ask for a huge amount of memory. */
  reserve(triangles: number): void { this.triangles += triangles; if (this.triangles > MODEL_LIMITS.triangles) throw tooMany(this.triangles); }

  /** Normals that are missing or no direction come from the triangles. Materials with equal values are one, whatever they are called. */
  add(name: string, look: Look, positions: Float64Array, normals: Float32Array | null, indices: Uint32Array, uvs: Float32Array | null = null): void {
    const at = placed(look, uvs);
    this.part(name, look, positions).pieces.push(normals ? { positions, normals: repaired(positions, normals, indices), indices, uvs: at } : smoothed(positions, indices, 0, at));
  }
  /** Triangles without normals. Edges flatter than `crease` (radians) become round. */
  addSoup(name: string, look: Look, positions: Float64Array, crease: number, uvs: Float32Array | null = null): void {
    this.part(name, look, positions).pieces.push(smoothed(positions, null, crease, placed(look, uvs)));
  }
  private part(name: string, look: Look, positions: Float64Array): Part {
    for (const x of positions) if (!(Math.abs(x) < 1e100)) throw damaged('a point has no place');
    const key = JSON.stringify(look), old = this.parts.get(key);
    if (old) return old;
    if (this.parts.size === MODEL_LIMITS.parts) throw modelError('model.materials', `the model has more than ${MODEL_LIMITS.parts} different materials`, 'join some of them in the program that it comes from');
    const part: Part = { name, look, pieces: [] };
    this.parts.set(key, part);
    return part;
  }

  finish(title: string, source: string): RawModel {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const { pieces } of this.parts.values()) for (const { positions: p, indices } of pieces) for (const i of indices) for (let k = 0; k < 3; k++) { const x = p[i * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    const size = hi.map((x, k) => x - lo[k]), longest = Math.max(...size);
    if (!(longest > 0) || !Number.isFinite(longest)) throw modelError('model.empty', 'the file holds no surface that can be shown', 'export the object as a mesh of triangles');
    const from = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
    let lost = 0;
    const parts = [...this.parts.values()].flatMap(({ name, look, pieces }) => {
      const joined = join(pieces, from, longest);
      lost += joined.lost;
      // Light is swallowed along a way, which is now measured in lengths of the model.
      const { absorption, ...rest } = look, material: RawMaterial = { name, ...rest, ...(absorption ? { absorption: absorption.map((x) => Math.min(1e6, x * longest)) as unknown as Vec3 } : {}) };
      return joined.indices.length ? [{ name, material, positions: joined.positions, normals: joined.normals, indices: joined.indices, ...(joined.uvs ? { uvs: joined.uvs } : {}) }] : [];
    });
    if (parts.length === 0) throw modelError('model.empty', 'the file holds no surface that can be shown', 'export the object as a mesh of triangles');
    if (lost > 0) this.notes.push(`${count(lost, 'triangle')} without any area ${lost === 1 ? 'was' : 'were'} left out.`);
    const images = this.shelf.finish(this.notes), half = size.map((x) => x / longest / 2);
    return { title, source, size: size as unknown as Vec3, min: [-half[0], 0, -half[2]], max: [half[0], 2 * half[1], half[2]], notes: this.notes, parts, ...(images.length ? { images } : {}) };
  }
}

/** Only a look with images needs places on them. One that is no number, or lies absurdly far away, would spoil the whole triangle. */
function placed(look: Look, uvs: Float32Array | null): Float32Array | null {
  if (!look.maps) return null;
  if (!uvs) throw new Error('a look with images needs places on them');
  return uvs.map((x) => (Math.abs(x) < 1e5 ? x : 0));
}

const cross = (p: Float64Array, a: number, b: number, c: number, out: Float64Array): void => {
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
};
/** Length 1 for every normal. One that points nowhere takes the direction of its triangle. */
function repaired(positions: Float64Array, normals: Float32Array, indices: Uint32Array): Float32Array {
  const out = new Float32Array(normals.length), bad = new Set<number>();
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (l > 1e-6 && Number.isFinite(l)) for (let k = 0; k < 3; k++) out[i + k] = normals[i + k] / l; else bad.add(i / 3);
  }
  if (bad.size === 0) return out;
  const f = new Float64Array(3);
  for (const v of bad) out[v * 3 + 1] = 1;
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const v = indices[t + k];
    if (!bad.has(v)) continue;
    cross(positions, indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3, f);
    const l = Math.hypot(f[0], f[1], f[2]);
    if (l > 0) for (let c = 0; c < 3; c++) out[v * 3 + c] = f[c] / l;
  }
  return out;
}

/** Gives equal triples of numbers the same number, in the order in which they come. */
export function numbering(points: Float64Array | Float32Array, stride = 3): { ids: Uint32Array; count: number } {
  const n = points.length / stride, bits = 32 - Math.clz32(Math.max(8, n * 2)), size = 2 ** bits, table = new Uint32Array(size), first = new Uint32Array(n), ids = new Uint32Array(n);
  const view = new Float64Array(1), words = new Uint32Array(view.buffer);
  let next = 0;
  for (let i = 0; i < n; i++) {
    let h = 0x811c9dc5;
    for (let k = 0; k < stride; k++) { view[0] = points[i * stride + k] + 0; h = Math.imul(h ^ words[0], 0x01000193); h = Math.imul(h ^ words[1] ^ (h >>> 15), 0x85ebca6b); }
    for (let at = (h ^ (h >>> 13)) >>> (32 - bits); ; at = (at + 1) % size) {
      const q = table[at];
      if (q === 0) { table[at] = next + 1; first[next] = i; ids[i] = next++; break; }
      const o = first[q - 1] * stride;
      let same = true;
      for (let k = 0; k < stride; k++) if (points[o + k] !== points[i * stride + k]) { same = false; break; }
      if (same) { ids[i] = q - 1; break; }
    }
  }
  return { ids, count: next };
}

/** Normals from the triangles. With a crease of 0 every triangle is flat. */
function smoothed(given: Float64Array, indices: Uint32Array | null, crease: number, places: Float32Array | null): Piece {
  const corners = indices ? indices.length : given.length / 3, positions = new Float64Array(corners * 3), normals = new Float32Array(corners * 3), uvs = places && new Float32Array(corners * 2);
  if (uvs) for (let i = 0; i < corners; i++) { const from = (indices ? indices[i] : i) * 2; uvs[i * 2] = places![from]; uvs[i * 2 + 1] = places![from + 1]; }
  for (let i = 0; i < corners; i++) { const from = (indices ? indices[i] : i) * 3; positions[i * 3] = given[from]; positions[i * 3 + 1] = given[from + 1]; positions[i * 3 + 2] = given[from + 2]; }
  const faces = new Float64Array(corners), f = new Float64Array(3); // three numbers for each triangle, as long as its area
  for (let t = 0; t < corners; t += 3) { cross(positions, t * 3, t * 3 + 3, t * 3 + 6, f); faces.set(f, t); }
  const put = (corner: number, x: number, y: number, z: number): void => { const l = Math.hypot(x, y, z); normals.set(l > 0 ? [x / l, y / l, z / l] : [0, 1, 0], corner * 3); };
  if (crease <= 0) for (let i = 0; i < corners; i++) { const t = i - (i % 3); put(i, faces[t], faces[t + 1], faces[t + 2]); }
  else {
    const { ids, count: points } = numbering(positions), start = new Uint32Array(points + 1), limit = Math.cos(crease);
    for (const id of ids) start[id + 1]++;
    for (let i = 0; i < points; i++) start[i + 1] += start[i];
    const fill = start.slice(), at = new Uint32Array(corners);
    for (let i = 0; i < corners; i++) at[fill[ids[i]]++] = i;
    for (let i = 0; i < corners; i++) {
      const t = i - (i % 3), a = start[ids[i]], b = start[ids[i] + 1], x = faces[t], y = faces[t + 1], z = faces[t + 2], l = Math.hypot(x, y, z);
      // A point with hundreds of triangles is the tip of a fan. Comparing all of them with each other would take forever.
      if (b - a > 256 || l === 0) { put(i, x, y, z); continue; }
      let sx = 0, sy = 0, sz = 0;
      for (let k = a; k < b; k++) { const o = at[k] - (at[k] % 3), u = faces[o], v = faces[o + 1], w = faces[o + 2]; if (u * x + v * y + w * z >= limit * l * Math.hypot(u, v, w)) { sx += u; sy += v; sz += w; } }
      put(i, sx, sy, sz);
    }
  }
  return { positions, normals, indices: Uint32Array.from({ length: corners }, (_, i) => i), uvs };
}

/** One mesh from all pieces, moved and scaled, without corners that are there twice and triangles that have no area. */
function join(pieces: readonly Piece[], from: readonly number[], longest: number): { positions: Float32Array; normals: Float32Array; indices: Uint32Array; uvs: Float32Array | null; lost: number } {
  const corners = pieces.reduce((n, p) => n + p.indices.length, 0), wide = pieces.some((p) => p.uvs) ? 8 : 6, all = new Float32Array(corners * wide);
  let at = 0;
  for (const p of pieces) for (const i of p.indices) {
    for (let k = 0; k < 3; k++) { all[at + k] = (p.positions[i * 3 + k] - from[k]) / longest; all[at + 3 + k] = p.normals[i * 3 + k]; }
    if (p.uvs) { all[at + 6] = p.uvs[i * 2]; all[at + 7] = p.uvs[i * 2 + 1]; }
    at += wide;
  }
  const { ids } = numbering(all, wide), keep: number[] = [], number = new Int32Array(corners).fill(-1), order: number[] = [], first = new Map<number, number>();
  for (let i = 0; i < corners; i++) if (!first.has(ids[i])) first.set(ids[i], i);
  let lost = 0;
  for (let t = 0; t < corners; t += 3) {
    const [a, b, c] = [t * wide, (t + 1) * wide, (t + 2) * wide];
    const ux = all[b] - all[a], uy = all[b + 1] - all[a + 1], uz = all[b + 2] - all[a + 2], vx = all[c] - all[a], vy = all[c + 1] - all[a + 1], vz = all[c + 2] - all[a + 2];
    if (!(Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) > 1e-16)) { lost++; continue; }
    for (let k = 0; k < 3; k++) { const id = ids[t + k]; if (number[id] < 0) { number[id] = order.length; order.push(first.get(id)!); } keep.push(number[id]); }
  }
  const positions = new Float32Array(order.length * 3), normals = new Float32Array(order.length * 3), uvs = wide === 8 ? new Float32Array(order.length * 2) : null;
  order.forEach((o, i) => { const at = o * wide; positions.set(all.subarray(at, at + 3), i * 3); normals.set(all.subarray(at + 3, at + 6), i * 3); uvs?.set(all.subarray(at + 6, at + 8), i * 2); });
  return { positions, normals, indices: new Uint32Array(keep), uvs, lost };
}
