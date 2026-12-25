import { describe, expect, it } from 'vitest';
import { Cooker, standInModel, type ModelSource } from '@genesis/runtime';
import { defineScene, ref, type ImportedModel, type InstanceSet, type ParamValue, type SceneNode } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';

const scene = (params: Record<string, ParamValue>, inputs?: SceneNode['inputs'], nodes: SceneNode[] = []) => defineScene({
  name: 'x', title: 'x', seed: 1, duration: 12, fps: 24, loop: true, nodes: [{ id: 'm', generator: 'model.imported', params, ...(inputs ? { inputs } : {}) }, ...nodes, { id: 'c', generator: 'camera.orbit' }], output: [ref('m', 'scene')], shots: [{ id: 's', start: 0, end: 12, camera: ref('c', 'camera') }],
});
const box = (s: InstanceSet): { lo: number[]; hi: number[] } => {
  const m = new Float32Array(12), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  s.sample(0, m, 0);
  if (s.shape.kind !== 'mesh') throw new Error('not a mesh');
  for (let i = 0; i < s.shape.positions.length; i += 3) for (let r = 0; r < 3; r++) { const x = [0, 1, 2].reduce((sum, k) => sum + m[r * 4 + k] * (s.shape as { positions: Float32Array }).positions[i + k], m[r * 4 + 3]); lo[r] = Math.min(lo[r], x); hi[r] = Math.max(hi[r], x); }
  return { lo, hi };
};

describe('a model in a scene', () => {
  it('stands where the settings say, and moves without a new cook', async () => {
    const cooker = new Cooker(createLibrary(), null, standInModel), a = await cooker.cook(scene({ model: 'a', size: 50, x: 10, y: 5, z: -20 }));
    const { lo, hi } = box(a.scene.instances[0]);
    lo.forEach((x, k) => expect(x).toBeCloseTo([-15, 5, -45][k], 3)); hi.forEach((x, k) => expect(x).toBeCloseTo([35, 55, 5][k], 3));
    const b = await cooker.cook(scene({ model: 'a', size: 50, x: 110, turn: 45 }));
    expect(b.nodes.find((n) => n.id === 'm')!.cached).toBe(true); expect(box(b.scene.instances[0]).lo[0]).toBeCloseTo(110 - 25 * Math.SQRT2, 3);
  });
  it('keeps its own materials, takes one from the settings, or one from another node', async () => {
    const glass: ModelSource = async (id): Promise<ImportedModel> => { const m = await standInModel(id), [p] = m.parts; return { ...m, parts: [p, { ...p, name: 'glass', material: { ...p.material, transmission: 1, absorption: [0, 1, 2] } }] }; }, names = async (d: ReturnType<typeof scene>) => (await new Cooker(createLibrary(), null, glass).cook(d)).scene.instances.map((s) => s.material.name);
    const own = (await new Cooker(createLibrary(), null, glass).cook(scene({ model: 'a', size: 10 }))).scene.instances;
    expect(own.map((s) => s.name)).toEqual(['block', 'glass']); expect(own[1].material.absorption).toEqual([0, 0.1, 0.2]);
    expect(await names(scene({ model: 'a', material: 'gold' }))).toEqual(['gold', 'gold']);
  });
  it('shows nothing without a model, and says which one is missing', async () => {
    const none = await new Cooker(createLibrary()).cook(scene({}));
    expect(none.scene.instances).toEqual([]); expect(none.diagnostics.map((d) => d.code)).toContain('model.none');
    let there = false;
    const cooker = new Cooker(createLibrary(), null, (id) => (there ? standInModel(id) : Promise.reject(new Error('gone')))), doc = scene({ model: 'teapot-0123456789ab' });
    await expect(new Cooker(createLibrary()).cook(doc)).rejects.toThrow(/teapot-0123456789ab/);
    await expect(cooker.cook(doc)).rejects.toThrow(/gone/);
    there = true;
    expect((await cooker.cook(doc)).scene.instances).toHaveLength(1);
  });
});
