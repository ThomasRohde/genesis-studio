import { cameraBasis } from '@genesis/render';
import type { CameraPose, InstanceSet, SceneDocument, Shape, SceneValue, NodeRef } from '@genesis/sdk';
import { chainOf } from './handles.ts';
import type { Dot } from './ink.ts';

/** What lies at some places of the picture. It follows straight lines from the camera and ends at the first thing, so it knows neither mirrors nor glass. */
export interface Scenery { readonly document: SceneDocument; readonly pose: CameraPose; readonly time: number; /** Width through height. */ readonly ratio: number; outputOf(r: NodeRef): unknown; titleOf(node: string): string }
export interface Under { readonly node: string; readonly label: string }

const TRIANGLES = 20_000_000, INSTANCES = 300_000;
const volume = (s: Shape): boolean => s.kind === 'traced' && s.volume === true;
const boxes = new WeakMap<object, readonly number[]>();
function boxOf(s: Shape): readonly number[] {
  if (s.kind === 'sphere') return [-1, -1, -1, 1, 1, 1];
  if (s.kind !== 'mesh') return [...s.min, ...s.max];
  const known = boxes.get(s);
  if (known) return known;
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], p = s.positions;
  for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < b[k]) b[k] = p[i]; if (p[i] > b[k + 3]) b[k + 3] = p[i]; }
  boxes.set(s, b);
  return b;
}
/** Where a line enters and leaves a box, or null. */
function through(b: readonly number[], o: readonly number[], d: readonly number[]): [number, number] | null {
  let from = 0, to = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-12) { if (o[k] < b[k] || o[k] > b[k + 3]) return null; continue; }
    const p = (b[k] - o[k]) / d[k], q = (b[k + 3] - o[k]) / d[k];
    from = Math.max(from, Math.min(p, q)); to = Math.min(to, Math.max(p, q));
  }
  return from <= to ? [from, to] : null;
}
function ball(o: readonly number[], d: readonly number[]): number | null {
  const a = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], c = o[0] ** 2 + o[1] ** 2 + o[2] ** 2 - 1, q = b * b - a * c;
  if (q < 0) return null;
  const near = (-b - Math.sqrt(q)) / a, far = (-b + Math.sqrt(q)) / a;
  return near > 0 ? near : far > 0 ? far : null;
}
function triangles(p: Float32Array, index: Uint32Array, o: readonly number[], d: readonly number[], most: number): number | null {
  let best = most;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3, ax = p[a], ay = p[a + 1], az = p[a + 2];
    const ux = p[b] - ax, uy = p[b + 1] - ay, uz = p[b + 2] - az, vx = p[c] - ax, vy = p[c + 1] - ay, vz = p[c + 2] - az;
    const hx = d[1] * vz - d[2] * vy, hy = d[2] * vx - d[0] * vz, hz = d[0] * vy - d[1] * vx, det = ux * hx + uy * hy + uz * hz;
    if (det === 0) continue;
    const sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az, u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t > 1e-9 && t < best) best = t;
  }
  return best < most ? best : null;
}
/** A line in the space of an instance. Its length counts the same there, so distances of all instances compare. */
function within(m: Float32Array, i: number, o: readonly number[], d: readonly number[]): [number[], number[]] | null {
  const [a, b, c, tx, e, f, g, ty, h, k, l, tz] = m.subarray(i, i + 12), A = f * l - g * k, B = g * h - e * l, C = e * k - f * h, det = a * A + b * B + c * C;
  if (!det) return null;
  const turn = (x: number, y: number, z: number): number[] => [(A * x + (c * k - b * l) * y + (b * g - c * f) * z) / det, (B * x + (a * l - c * h) * y + (c * e - a * g) * z) / det, (C * x + (b * h - a * k) * y + (a * f - b * e) * z) / det];
  return [turn(o[0] - tx, o[1] - ty, o[2] - tz), turn(d[0], d[1], d[2])];
}

/** The light and the room lie behind everything, so a mark around a thing nearly always touches them too. */
const behind = (s: Scenery, u: Under): boolean => /^(lighting|surroundings)\./.test(s.document.nodes.find((n) => n.id === u.node)?.generator ?? '');
/** The things under some places, the one under most of them first. The surroundings come last. */
export function under(s: Scenery, places: readonly Dot[]): readonly Under[] {
  const b = cameraBasis(s.pose, 1, 1), o = b.position;
  const lines = places.map(([x, y]) => b.forward.map((f, k) => f + b.right[k] * 2 * (x - 0.5) + (b.up[k] * 2 * (0.5 - y)) / s.ratio)), best = lines.map(() => ({ t: Infinity, who: null as Under | null }));
  let left = TRIANGLES;
  for (const out of s.document.output) {
    const { source } = chainOf(s.document, out);
    let scene: SceneValue;
    try { scene = s.outputOf(out) as SceneValue; } catch { continue; }
    for (const set of scene?.instances ?? []) {
      if (volume(set.shape) || set.count > INSTANCES) continue;
      const m = new Float32Array(set.count * 12), who: Under = { node: source.node, label: nameOf(s.titleOf(source.node), set) }, box = boxOf(set.shape);
      set.sample(s.time, m, 0);
      for (let i = 0; i < m.length; i += 12) for (let n = 0; n < lines.length; n++) {
        const line = within(m, i, o, lines[n]), at = line && through(box, ...line);
        if (!line || !at || at[0] >= best[n].t) continue;
        let t: number | null = (at[0] + at[1]) / 2; // Of a shape that only the card knows, the box says roughly where it is.
        if (set.shape.kind === 'sphere') t = ball(...line);
        else if (set.shape.kind === 'mesh' && left > 0) { left -= set.shape.indices.length / 3; t = triangles(set.shape.positions, set.shape.indices, ...line, best[n].t); }
        if (t !== null && t < best[n].t) best[n] = { t, who };
      }
    }
  }
  const count = new Map<string, { who: Under; n: number }>();
  for (const { who } of best) if (who) { const k = `${who.node}/${who.label}`, c = count.get(k); if (c) c.n++; else count.set(k, { who, n: 1 }); }
  return [...count.values()].sort((x, y) => Number(behind(s, x.who)) - Number(behind(s, y.who)) || y.n - x.n).slice(0, 3).map((x) => x.who);
}
const nameOf = (title: string, set: InstanceSet): string => (set.name && set.name.toLowerCase() !== title.toLowerCase() ? `${title}: ${set.name}` : title).slice(0, 200);
