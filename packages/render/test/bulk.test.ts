import { describe, expect, it } from 'vitest';
import type { Shape } from '@genesis/sdk';
import { bulkOf, meanWay } from '../src/bulk.ts';

/** A box about the origin. Turned inside out it is the inner wall of a hollow one. */
const box = (w: number, h: number, d: number, inside = false): { positions: number[]; indices: number[] } => {
  const positions = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1 ? 0.5 : -0.5) * w, (i & 2 ? 0.5 : -0.5) * h, (i & 4 ? 0.5 : -0.5) * d]);
  const indices = [0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5];
  return { positions, indices: inside ? indices.toReversed() : indices };
};
const mesh = ({ positions, indices }: ReturnType<typeof box>): Shape => ({ kind: 'mesh', positions: new Float32Array(positions), normals: new Float32Array(positions.length), indices: new Uint32Array(indices) }) as unknown as Shape;

describe('how thick a clear body is', () => {
  it('knows the mean way through a cube', () => { const b = box(30, 30, 30); expect(meanWay(b.positions, b.indices)).toBeCloseTo(20); });
  it('sees that a vessel has thin walls', () => {
    const a = box(100, 100, 100), b = box(96, 96, 96, true);
    expect(meanWay([...a.positions, ...b.positions], [...a.indices, ...b.indices.map((i) => i + 8)])).toBeLessThan(5);
  });
  it('measures a mesh, and tells a ball and a thin sheet from it', () => {
    const [w, h, d, way] = bulkOf(mesh(box(100, 10, 80)), false); expect([w, h, d]).toEqual([100, 10, 80]); expect(way).toBeGreaterThan(10); expect(way).toBeLessThan(45);
    expect(bulkOf({ kind: 'sphere' } as Shape, false)[3]).toBeLessThan(0); expect(bulkOf({ kind: 'sphere' } as Shape, true)).toEqual([0, 0, 0, 0]);
  });
});
