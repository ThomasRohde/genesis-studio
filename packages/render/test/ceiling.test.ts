import { describe, expect, it } from 'vitest';
import type { InstanceSet, SceneValue, Vec3 } from '@genesis/sdk';
import { Ceiling } from '../src/ceiling.ts';

/** A box from its middle and its size. */
const box = (at: Vec3, size: Vec3, more: object = {}): InstanceSet => {
  const positions = new Float32Array(Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2].map((x) => x - 0.5)).flat()), indices = new Uint32Array([0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5]);
  return { name: 'box', shape: { kind: 'mesh', key: 'box', positions, normals: positions, indices }, material: { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1, ...more }, count: 1, dynamic: false, sample: (_, out, o) => { out.set([size[0], 0, 0, at[0], 0, size[1], 0, at[1], 0, 0, size[2], at[2]], o); } };
};
const scene = (...instances: InstanceSet[]): SceneValue => ({ kind: 'scene', instances, lights: [] });
const floor = box([0, -0.5, 0], [10, 1, 10]), top = box([0, 5.5, 0], [10, 1, 10]), back = box([0, 2.5, -5.5], [10, 6, 1]), left = box([-5.5, 2.5, 0], [1, 6, 12]), right = box([5.5, 2.5, 0], [1, 6, 12]), front = box([0, 2.5, 5.5], [10, 6, 1]), middle = [[0, 2.5, 0]];

describe('light of the surroundings in a room', () => {
  it('is all there in the open, also on a floor and before a wall', () => { for (const s of [scene(), scene(floor), scene(floor, back), scene(floor, back, left)]) expect(new Ceiling(s).open(middle)).toEqual([1, 1, 1, 1, 1, 1]); });
  it('hardly gets into a closed room', () => { for (const x of new Ceiling(scene(floor, top, back, left, right, front)).open(middle)) expect(x).toBeCloseTo(0.22); });
  it('comes in where a wall is missing', () => {
    const [px, nx, py, , pz, nz] = new Ceiling(scene(floor, top, back, left, right)).open(middle);
    expect(pz).toBeGreaterThan(0.3); expect(nz).toBeCloseTo(0.22); expect(py).toBeLessThan(0.6); expect(px).toBeCloseTo(nx, 1);
  });
  it('gets through glass and thin cloth', () => { expect(new Ceiling(scene(floor, box([0, 5.5, 0], [10, 1, 10], { transmission: 1 }), back, left, right, front)).open(middle)).toEqual([1, 1, 1, 1, 1, 1]); });
});
