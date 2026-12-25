import { describe, expect, it } from 'vitest';
import { defineScene, ref } from '@genesis/sdk';
import { createLibrary } from '@genesis/library';
import { Cooker } from '../src/index.ts';

const shows = async (off: readonly string[]): Promise<{ sets: number; x: number }> => {
  const node = (id: string, generator: string, more = {}) => ({ id, generator, ...more, ...(off.includes(id) ? { enabled: false } : {}) });
  const doc = defineScene({ name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true, shots: [{ id: 's', start: 0, end: 4, camera: ref('cam', 'camera') }], output: [ref('second', 'scene'), ref('light', 'scene')],
    nodes: [node('orb', 'implicit.gyroid-orb@1'), node('first', 'scene.move@1', { params: { x: 10 }, inputs: { scene: ref('orb', 'scene') } }), node('second', 'scene.move@1', { params: { x: 5 }, inputs: { scene: ref('first', 'scene') } }), node('light', 'lighting.product-studio@1', { params: { floor: false, flags: false } }), node('cam', 'camera.orbit@1')] });
  const c = await new Cooker(createLibrary()).cook(doc), out = new Float32Array(12);
  expect(c.document).toBe(doc);
  c.scene.instances[0]?.sample(0, out, 0);
  return { sets: c.scene.instances.length, x: out[3] };
};
describe('a node that is switched off', () => {
  it('hides what it makes, also behind nodes that move it', async () => { expect((await shows(['orb'])).sets).toBe(0); expect((await shows(['orb', 'second'])).sets).toBe(0); });
  it('passes on the scene that it would change', async () => {
    expect(await shows([])).toEqual({ sets: 1, x: 15 }); expect(await shows(['second'])).toEqual({ sets: 1, x: 10 }); expect(await shows(['first'])).toEqual({ sets: 1, x: 5 }); expect(await shows(['first', 'second'])).toEqual({ sets: 1, x: 0 });
  });
});
