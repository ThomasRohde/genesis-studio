import type { Material, SceneValue, TracedShape } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { tracedOf } from '../src/pathtracer.ts';

const look: Material = { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1 };
const shape = (more: Partial<TracedShape> = {}): TracedShape => ({ kind: 'traced', program: { id: 'p', wgsl: 'fn p() {}' }, min: [0, 0, 0], max: [1, 1, 1], storage: [], ...more });
const scene = (...shapes: TracedShape[]): SceneValue => ({ kind: 'scene', lights: [], instances: shapes.map((s, i) => ({ name: `${i}`, shape: s, material: look, count: 1, dynamic: false, sample: () => {} })) });

describe('traced shapes with one program', () => {
  it('may share it when they own no buffers, however their values differ', () => { expect(tracedOf(scene(shape(), shape({ a: [1, 2, 3, 4], max: [2, 2, 2] })))).toHaveLength(1); });
  it('must not share an id otherwise', () => {
    const buffer = { name: 'x', type: 'f32', buffer: {} as GPUBuffer };
    for (const other of [shape({ program: { id: 'p', wgsl: 'fn p() { }' } }), shape({ storage: [buffer] }), shape({ moves: true }), shape({ volume: true })]) expect(() => tracedOf(scene(shape(), other))).toThrow(/share the id/);
  });
});
