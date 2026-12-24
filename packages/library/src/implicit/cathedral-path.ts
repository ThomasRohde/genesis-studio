import { type Vec3 } from '@genesis/sdk';
import { FOCUS } from './cathedral.wgsl.ts';

/** S^u about the focus: a quarter turn from +Z to +X and a scale of 1/3 for every whole u. */
export function similarity(p: Vec3, u: number): Vec3 {
  const s = 3 ** -u, c = Math.cos((u * Math.PI) / 2), k = Math.sin((u * Math.PI) / 2);
  return [s * (c * p[0] + k * p[2]), s * p[1], s * (c * p[2] - k * p[0])];
}

/**
 * Smooth path through way-points, each given at a phase in [0,1), that continues for ever as its own image under S.
 * The points are unwound by S^-u first. What remains is periodic, so an ordinary closed cubic spline carries it.
 */
export function similarPath(points: readonly { readonly u: number; readonly at: Vec3 }[]): (u: number) => Vec3 {
  const n = points.length;
  const base = points.map((q) => similarity([q.at[0] - FOCUS[0], q.at[1] - FOCUS[1], q.at[2] - FOCUS[2]], -q.u));
  const knot = (i: number): number => points[((i % n) + n) % n].u + Math.floor(i / n);
  const value = (i: number): Vec3 => base[((i % n) + n) % n];
  const slope = (i: number, a: 0 | 1 | 2): number => {   // non-uniform Catmull-Rom
    const h0 = knot(i) - knot(i - 1), h1 = knot(i + 1) - knot(i), d0 = (value(i)[a] - value(i - 1)[a]) / h0, d1 = (value(i + 1)[a] - value(i)[a]) / h1;
    return (d0 * h1 + d1 * h0) / (h0 + h1);
  };
  return (u) => {
    const f = u - Math.floor(u);
    let i = n - 1;
    while (i > 0 && points[i].u > f) i--;
    if (points[i].u > f) i = -1;
    const h = knot(i + 1) - knot(i), x = (f - knot(i)) / h, x2 = x * x, x3 = x2 * x;
    const at = ([0, 1, 2] as const).map((a) => (2 * x3 - 3 * x2 + 1) * value(i)[a] + (x3 - 2 * x2 + x) * h * slope(i, a) + (3 * x2 - 2 * x3) * value(i + 1)[a] + (x3 - x2) * h * slope(i + 1, a));
    return similarity(at as unknown as Vec3, u);
  };
}
