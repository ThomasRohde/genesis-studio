import { describe, expect, it } from 'vitest';
import { inspectMesh } from '@genesis/geometry';
import { Cooker } from '@genesis/runtime';
import { defineScene, type ParamValue, type SceneValue } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';

const cook = async (generator: string, params: Record<string, ParamValue> = {}): Promise<SceneValue> => (await new Cooker(createLibrary()).cook(defineScene({
  name: 'room', title: 'Room', seed: 3, duration: 6, fps: 24, loop: true, nodes: [{ id: 'room', generator, params }, { id: 'camera', generator: 'camera.orbit@1' }],
  output: [{ node: 'room', output: 'scene' }], shots: [{ id: 'main', start: 0, end: 6, camera: { node: 'camera', output: 'camera' } }],
}))).scene;

describe('a figure from behind', () => {
  it('is made of sound, closed meshes and has the height that was asked for', async () => {
    let top = 0;
    for (const s of (await cook('interior.standing-woman@1', { height: 1.7, bow: 5 })).instances) {
      if (s.shape.kind !== 'mesh') throw new Error('no mesh');
      const m = inspectMesh(s.shape), place = new Float32Array(12); s.sample(0, place, 0);
      expect([s.name, m.badNormals, m.openEdges]).toEqual([s.name, 0, 0]); expect(m.flipped, s.name).toBeLessThanOrEqual(m.triangles * (s.name.startsWith('strands') ? 0.03 : 0.012));
      if (s.name === 'hair') top = m.max[1] * Math.hypot(place[1], place[5], place[9]); if (s.name === 'dress') expect(m.min[1]).toBeCloseTo(0, 3);
    }
    expect(Math.abs(top - 1700)).toBeLessThan(15);
  });
});

describe('an old room', () => {
  it('is made of sound meshes', async () => {
    for (const s of (await cook('surroundings.quiet-room@1')).instances) {
      if (s.shape.kind !== 'mesh') continue;
      const m = inspectMesh(s.shape);
      expect([s.name, m.badNormals], s.name).toEqual([s.name, 0]);
      expect(m.flipped, `${s.name}: triangles that face the wrong way`).toBeLessThanOrEqual(m.triangles * 0.002);
      if (!/curtain/.test(s.name)) expect([s.name, m.openEdges]).toEqual([s.name, 0]);
    }
  });
  it('refuses a door that does not fit', async () => {
    await expect(cook('interior.panelled-wall@1', { width: 2, doorAt: -1.35 })).rejects.toThrow(/does not fit/);
    await expect(cook('interior.panelled-wall@1', { doorAt: 0.9 })).rejects.toThrow(/does not fit/);
  });
  it('hangs the curtain between its rod and its hem, and lets light through', async () => {
    const [left, right] = (await cook('interior.curtain@1', { y: 10 })).instances;
    expect(left.material.translucency).toBeGreaterThan(0.3); expect(right.name).toBe('right curtain');
    if (left.shape.kind !== 'mesh') throw new Error('no mesh');
    const { min, max } = inspectMesh(left.shape); expect(min[1]).toBeGreaterThan(-2440); expect(max[0]).toBeLessThan(740); expect(max[2] - min[2]).toBeLessThan(420);
  });
});
