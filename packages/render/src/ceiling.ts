import type { InstanceSet, SceneValue } from '@genesis/sdk';
import { dissolves } from './pathtracer.wgsl.ts';
import { unlitOf } from './unlit.ts';

/** Occluders and their triangles that are looked at, at most. Walls have few, and what has many is rarely a wall. */
const MOST = 48, MOST_TRIANGLES = 2500, RAYS = 48;
/** What is left in a closed room, for the light that its walls give each other. */
const REST = 0.22;
interface Block { readonly x: number; readonly y: number; readonly z: number; readonly r: number; readonly lo: readonly number[]; readonly hi: readonly number[]; /** A corner and two edges for each triangle. */ readonly t: Float32Array }
const hides = ({ shape, material: m }: InstanceSet): boolean => shape.kind === 'mesh' && shape.indices.length <= MOST_TRIANGLES * 3 && !unlitOf(m) && !((m.transmission ?? 0) > 0.3) && !((m.openness ?? 0) > 0.3) && !((m.translucency ?? 0) > 0.3) && !(m.finish && dissolves(m.finish.program));
/** Directions spread evenly over a ball. */
const WAYS = Array.from({ length: RAYS * 2 }, (_, i) => { const y = 1 - (2 * i + 1) / (RAYS * 2), r = Math.sqrt(1 - y * y), a = i * 2.399963229728653; return [Math.cos(a) * r, y, Math.sin(a) * r] as const; });

/** The large things of a scene at rest, to find out from inside how much of the sky they hide. */
export class Ceiling {
  private readonly blocks: Block[];
  constructor(scene: SceneValue) {
    const found: { set: InstanceSet; rows: Float32Array; o: number; r: number; c: readonly number[] }[] = [];
    for (const set of scene.instances) {
      if (set.count === 0 || set.count > 4096 || !hides(set) || set.shape.kind !== 'mesh') continue;
      const p = set.shape.positions, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], rows = new Float32Array(set.count * 12);
      for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
      const c = lo.map((x, i) => (x + hi[i]) / 2), r = Math.hypot(...lo.map((x, i) => (hi[i] - x) / 2));
      set.sample(0, rows, 0);
      for (let o = 0; o < rows.length; o += 12) found.push({ set, rows, o, r: r * Math.max(...[0, 1, 2].map((k) => Math.hypot(rows[o + k], rows[o + 4 + k], rows[o + 8 + k]))), c });
    }
    found.sort((a, b) => b.r - a.r);
    this.blocks = found.slice(0, MOST).map(({ set, rows, o, r, c }) => {
      const { positions: p, indices: n } = set.shape as Extract<InstanceSet['shape'], { kind: 'mesh' }>, t = new Float32Array(n.length * 3), at = (v: readonly number[] | Float32Array, i: number, k: number): number => rows[o + k * 4] * v[i] + rows[o + k * 4 + 1] * v[i + 1] + rows[o + k * 4 + 2] * v[i + 2] + rows[o + k * 4 + 3];
      for (let i = 0; i < n.length; i += 3) for (let k = 0; k < 3; k++) { const a = at(p, n[i] * 3, k); t[i * 3 + k] = a; t[i * 3 + 3 + k] = at(p, n[i + 1] * 3, k) - a; t[i * 3 + 6 + k] = at(p, n[i + 2] * 3, k) - a; }
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < t.length; i++) { const j = i % 9, x = j < 3 ? t[i] : t[i] + t[i - j + (j % 3)], k = j % 3; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
      return { lo, hi, x: at(c, 0, 0), y: at(c, 0, 1), z: at(c, 0, 2), r, t };
    });
  }
  /** Whether something large stands in the way from a place. */
  private hidden(p: readonly number[], d: readonly [number, number, number]): boolean {
    for (const b of this.blocks) {
      const x = b.x - p[0], y = b.y - p[1], z = b.z - p[2], along = x * d[0] + y * d[1] + z * d[2], off = x * x + y * y + z * z - along * along;
      if (off > b.r * b.r || along < -b.r) continue;
      let near = 0, far = Infinity;
      for (let k = 0; k < 3; k++) { const e = 1 / (d[k] || 1e-20), u = (b.lo[k] - p[k]) * e, v = (b.hi[k] - p[k]) * e; near = Math.max(near, Math.min(u, v)); far = Math.min(far, Math.max(u, v)); }
      if (near > far * (1 + 1e-6)) continue;
      for (let i = 0, { t } = b; i < t.length; i += 9) {
        const ax = t[i + 3], ay = t[i + 4], az = t[i + 5], bx = t[i + 6], by = t[i + 7], bz = t[i + 8];
        const hx = d[1] * bz - d[2] * by, hy = d[2] * bx - d[0] * bz, hz = d[0] * by - d[1] * bx, det = ax * hx + ay * hy + az * hz;
        if (Math.abs(det) < 1e-20) continue;
        const sx = p[0] - t[i], sy = p[1] - t[i + 1], sz = p[2] - t[i + 2], u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * az - sz * ay, qy = sz * ax - sx * az, qz = sx * ay - sy * ax, v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (v >= 0 && u + v <= 1 && (bx * qx + by * qy + bz * qz) / det > 1e-6) return true;
      }
    }
    return false;
  }
  /**
   * Share of the surroundings that reaches a surface that faces +x, -x, +y, -y, +z and -z near these places. All are 1 in the open: only below
   * something like a ceiling do walls count, so a lone wall or a hill behind a subject changes nothing.
   */
  open(places: readonly (readonly number[])[]): readonly number[] {
    const sum = [0, 0, 0, 0, 0, 0], all = [0, 0, 0, 0, 0, 0];
    if (this.blocks.length === 0) return sum.map(() => 1);
    for (const p of places) for (const d of WAYS) {
      const seen = this.hidden(p, d) ? 0 : 1;
      for (let k = 0; k < 3; k++) { const i = k * 2 + (d[k] < 0 ? 1 : 0), w = Math.abs(d[k]); all[i] += w; sum[i] += w * seen; }
    }
    const share = sum.map((s, i) => s / all[i]), x = Math.min(1, Math.max(0, (share[2] - 0.35) / 0.25)), outside = x * x * (3 - 2 * x);
    return share.map((s) => outside + (1 - outside) * (REST + (1 - REST) * s));
  }
}
