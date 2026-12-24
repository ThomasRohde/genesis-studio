import { add, cross, defineGenerator, dot, GenesisError, length, mod, normalize, p, scale, sub, type Vec3 } from '@genesis/sdk';
import { DEG, poseOf, progress, timing, turnRig, type Rig } from './rig.ts';

/** Solves a small dense system in place. The systems here have at most eight unknowns and a strong diagonal. */
function solve(m: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = m[j][i] / m[i][i]; if (f) { for (let k = i; k < n; k++) m[j][k] -= f * m[i][k]; b[j] -= f * b[i]; } }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) b[i] -= m[i][k] * b[k]; b[i] /= m[i][i]; }
  return b;
}

/**
 * Smooth curve through points, measured by its length: equal steps of u (0 … 1) are equal distances. It is a cubic spline
 * whose curvature never jumps, so a camera on it feels no kink at a point.
 */
export function curveThrough(points: readonly Vec3[], closed: boolean): { readonly length: number; at: (u: number) => Vec3; tangent: (u: number) => Vec3 } {
  const n = points.length, spans = closed ? n : n - 1, q = (i: number): Vec3 => points[i % n];
  const h = Array.from({ length: spans }, (_, i) => Math.sqrt(length(sub(q(i + 1), q(i))))); // centripetal, which avoids loops next to close points
  if (h.some((x) => !(x > 1e-6))) throw new GenesisError({ severity: 'error', code: 'camera.path-points', message: 'two neighbouring points of the path are the same', hint: 'move one of them or lower the count' });
  const bend = ([0, 1, 2] as const).map((a) => { // second derivatives at the points
    const m = Array.from({ length: n }, () => new Array<number>(n).fill(0)), b = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) { m[i][i] = 1; continue; }
      const before = mod(i - 1, n), h0 = h[mod(i - 1, spans)], h1 = h[i];
      m[i][before] += h0; m[i][i] += 2 * (h0 + h1); m[i][(i + 1) % n] += h1;
      b[i] = 6 * ((q(i + 1)[a] - q(i)[a]) / h1 - (q(i)[a] - points[before][a]) / h0);
    }
    return solve(m, b);
  });
  const raw = (i: number, x: number): Vec3 => ([0, 1, 2] as const).map((a) => {
    const s = h[i] * x, r = h[i] - s, m0 = bend[a][i], m1 = bend[a][(i + 1) % n];
    return (m0 * r ** 3 + m1 * s ** 3) / (6 * h[i]) + (q(i)[a] / h[i] - (m0 * h[i]) / 6) * r + (q(i + 1)[a] / h[i] - (m1 * h[i]) / 6) * s;
  }) as unknown as Vec3;
  const FINE = 256, table = new Float64Array(spans * FINE + 1);
  let last = raw(0, 0);
  for (let k = 1; k < table.length; k++) { const i = Math.min(spans - 1, Math.floor(k / FINE)), here = raw(i, k / FINE - i); table[k] = table[k - 1] + length(sub(here, last)); last = here; }
  const total = table[table.length - 1];
  const at = (u: number): Vec3 => {
    const want = (closed ? mod(u, 1) : Math.min(1, Math.max(0, u))) * total;
    let lo = 0, hi = table.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (table[mid] <= want) lo = mid; else hi = mid; }
    const k = lo + (want - table[lo]) / (table[hi] - table[lo]), i = Math.min(spans - 1, Math.floor(k / FINE));
    return raw(i, k / FINE - i);
  };
  const tangent = (u: number): Vec3 => { const e = 1 / (spans * 64), c = closed ? u : Math.min(1 - e, Math.max(e, u)); return normalize(sub(at(c + e), at(c - e))); };
  return { length: total, at, tangent };
}

const POINTS = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'] as const;
const RING: readonly Vec3[] = [[0, 40, 400], [283, 70, 283], [400, 40, 0], [283, 10, -283], [0, 40, -400], [-283, 70, -283], [-400, 40, 0], [-283, 10, 283]];
const point = (i: number): ReturnType<typeof p.vec3> => p.vec3(RING[i], { min: -100_000, max: 100_000, group: 'Path' });

export const pathCamera = defineGenerator({
  id: 'camera.path', version: '1.0.0', category: 'camera',
  title: 'Path camera',
  summary: 'Flies a smooth curve through up to eight points at an even speed, and looks at a subject or ahead along the way.',
  notes: 'The speed does not depend on how close the points are, and the curvature never jumps. A closed path with ramp 0 over the whole scene loops without a seam. laps counts whole rounds of a closed path.',
  tags: ['camera', 'flight', 'loop'], temporal: 'closed-form',
  params: {
    count: p.int(8, { min: 2, max: 8, group: 'Path', description: 'How many of the points are used.' }),
    p1: point(0), p2: point(1), p3: point(2), p4: point(3), p5: point(4), p6: point(5), p7: point(6), p8: point(7),
    closed: p.bool(true, { group: 'Path' }),
    laps: p.int(1, { min: -16, max: 16, group: 'Path' }),
    look: p.choice('subject', ['subject', 'ahead'], { group: 'View' }),
    subject: p.vec3([0, 0, 0], { min: -100_000, max: 100_000, group: 'View', live: true }),
    lead: p.float(0.06, { min: 0.001, max: 0.5, group: 'View', live: true, description: 'How far ahead to look, as a share of the path.' }),
    bank: p.float(0, { min: -60, max: 60, unit: '°', group: 'View', live: true, description: 'Leans into turns: this much where the path turns 90° within the lead.' }),
    focalLength: p.float(35, { min: 8, max: 600, unit: 'mm', scale: 'log', group: 'Lens', live: true }),
    fStop: p.float(8, { min: 0.7, max: 64, scale: 'log', group: 'Lens', live: true }),
    ...timing, ramp: p.float(0, { min: 0, max: 0.5, group: 'Time', live: true, description: 'Share of the time to gather speed, and again to stop. Keep 0 for a path that loops.' }),
  },
  inputs: {}, outputs: { camera: { type: 'camera' } },
  examples: { 'fly by': { count: 3, closed: false, ramp: 0.25 }, 'race': { look: 'ahead', bank: 25, focalLength: 20 } },
  cook({ params, signals: s, context }) {
    const curve = curveThrough(POINTS.slice(0, params.count).map((k) => params[k]), params.closed), along = progress(s, context.duration), laps = params.closed ? params.laps : 1;
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const u = along(t) * laps, way = Math.sign(laps) || 1, position = curve.at(u), lead = s.lead(t);
      const tangent = scale(curve.tangent(u), way), next = u + way * lead;
      // An open path has nothing beyond its end, so the view goes straight on from there.
      const over = params.closed ? 0 : Math.max(0, next - 1, -next);
      const target = params.look === 'subject' ? s.subject(t) : add(curve.at(next), scale(curve.tangent(next), way * over * curve.length));
      const forward = normalize(sub(target, position)), right = normalize(cross(forward, [0, 1, 0]));
      let r: Rig = { position, forward, right, up: cross(right, forward), focalLength: s.focalLength(t), fStop: s.fStop(t), focus: length(sub(target, position)) };
      const lean = s.bank(t);
      if (lean) { const later = scale(curve.tangent(next), way); r = turnRig(r, r.forward, lean * DEG * (Math.asin(Math.min(1, Math.max(-1, dot(cross(later, tangent), [0, 1, 0])))) / (Math.PI / 2))); }
      return poseOf(r);
    } } } };
  },
});
