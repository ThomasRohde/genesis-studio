import type { Material, Shape } from '@genesis/sdk';

export const isClear = (m: Material): boolean => (m.transmission ?? 0) > 0.5;

/** Four times the volume over the surface: how long a way through a body is on average. For a hollow thing that is about twice its wall. */
export function meanWay(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let volume = 0, surface = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3], ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const ux = positions[b] - ax, uy = positions[b + 1] - ay, uz = positions[b + 2] - az, vx = positions[c] - ax, vy = positions[c + 1] - ay, vz = positions[c + 2] - az;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    volume += (ax * x + ay * y + az * z) / 6; surface += Math.hypot(x, y, z) / 2;
  }
  return surface > 0 ? (4 * Math.abs(volume)) / surface : 0;
}

/**
 * How thick a clear body is, for a preview that follows no rays through it: its width along x, y and z, and in w the longest way through it, all in its own units.
 * A ball has a negative w, because it bends light like a lens. Thin sheets have 0.
 */
export function bulkOf(shape: Shape, thin: boolean): readonly [number, number, number, number] {
  if (thin) return [0, 0, 0, 0];
  if (shape.kind === 'sphere') return [2, 2, 2, -2];
  if (shape.kind !== 'mesh') { const w = [0, 1, 2].map((k) => shape.max[k] - shape.min[k]); return [w[0], w[1], w[2], Math.min(...w)]; }
  const { positions: q, indices } = shape, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < q.length; i++) { const k = i % 3; if (q[i] < lo[k]) lo[k] = q[i]; if (q[i] > hi[k]) hi[k] = q[i]; }
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 2.2 * meanWay(q, indices)];
}
