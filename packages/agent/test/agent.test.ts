import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import type { SceneEdit } from '@genesis/sdk';
import { composeSheet, encodePng, LOOK, shrink } from '../src/png.ts';
import { commands, editSchema } from '../src/protocol.ts';
import { decodePng } from '../../../tools/image.ts';

const noise = (w: number, h: number): Uint8Array => Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7919 + (i >> 3) * 31) & 255));

describe('pictures', () => {
  it('survive the trip through PNG, with their metadata', () => {
    const rgba = noise(37, 23), text = { Software: 'Genesis Studio', Genesis: '{"scene":"x"}' }, back = decodePng(encodePng(37, 23, rgba, text));
    expect([back.width, back.height, back.text]).toEqual([37, 23, text]);
    expect(Buffer.compare(back.rgba, rgba)).toBe(0);
  });
  it('shrink to what an agent can see and keep their brightness', () => {
    const w = LOOK * 2, h = 50, s = shrink(w, h, noise(w, h)), mean = (a: Uint8Array): number => a.reduce((x, y) => x + y, 0) / a.length;
    expect([s.width, s.height]).toEqual([LOOK, 25]);
    expect(Math.abs(mean(s.rgba) - mean(noise(w, h)))).toBeLessThan(1);
    const small = noise(8, 8);
    expect(shrink(8, 8, small).rgba).toBe(small);
  });
  it('take their place in a sheet in reading order', () => {
    const tile = (v: number): Uint8Array => new Uint8Array(2 * 2 * 4).fill(v), s = composeSheet([tile(1), tile(2), tile(3)], 2, 2, 2, 1);
    const at = (x: number, y: number): number => s.rgba[(y * s.width + x) * 4];
    expect([s.width, s.height, at(0, 0), at(1, 1), at(4, 1), at(1, 4), at(4, 4)]).toEqual([7, 7, 12, 1, 2, 3, 12]);
  });
});

describe('commands', () => {
  it.each(Object.entries(commands))('%s explains itself and has a JSON Schema', (name, c) => {
    expect(name).toMatch(/^[a-z]+\.[a-z]+$/);
    expect(c.about.length).toBeGreaterThan(10);
    expect(z.toJSONSchema(c.input, { io: 'input' })).toMatchObject({ type: 'object' });
  });
  it('fill in defaults and refuse what the GPU could not take', () => {
    const { input } = commands['render.frame'];
    expect(input.parse({})).not.toHaveProperty('width'); // it follows from the shape of the scene
    expect(input.parse({})).toMatchObject({ samples: 48, mode: 'final', time: 0 });
    for (const bad of [{ width: 100_000 }, { samples: 0 }, { time: -1 }, { width: 100.5 }, { mode: 'webgl' }, { within: -1 }]) expect(input.safeParse(bad).success).toBe(false);
  });
  it('never save outside the folder for scenes', () => { for (const name of ['../x', 'a/b', 'A', '', 'x.json']) expect(commands['scene.save'].input.safeParse({ name }).success).toBe(false); });
  it('accept every edit that the document format knows, unchanged', () => {
    const edits: { [K in SceneEdit['op']]: Extract<SceneEdit, { op: K }> } = {
      'set-param': { op: 'set-param', node: 'a', param: 'p', value: [1, 2, 3] }, 'reset-param': { op: 'reset-param', node: 'a', param: 'p' },
      'add-node': { op: 'add-node', value: { id: 'a', generator: 'x.y@1', label: 'l', params: { p: 1, q: 'w', r: true }, inputs: { i: { node: 'b', output: 'o' }, j: [{ node: 'b', output: 'o' }] }, seed: 1, enabled: false } },
      'remove-node': { op: 'remove-node', node: 'a' }, 'update-node': { op: 'update-node', node: 'a', value: { seed: 2 } },
      'set-track': { op: 'set-track', value: { node: 'a', param: 'p', keys: [{ t: 0, value: 1, ease: 'hold' }] } }, 'remove-track': { op: 'remove-track', node: 'a', param: 'p' },
      'set-key': { op: 'set-key', node: 'a', param: 'p', t: 1, value: 2, ease: 'in' }, 'move-track': { op: 'move-track', node: 'a', param: 'p', by: [1, 0, 0] },
      'set-shots': { op: 'set-shots', value: [{ id: 's', start: 0, end: 1, camera: { node: 'c', output: 'camera' }, label: 'l' }] }, 'set-output': { op: 'set-output', value: [{ node: 'a', output: 'scene' }] },
      'set-grade': { op: 'set-grade', value: { exposure: 1, contrast: 1, saturation: 1, temperature: 0, bloom: 0, vignette: 0, grain: 0, paint: 1, brush: 1 } },
      'set-scene': { op: 'set-scene', value: { name: 'n', title: 't', description: 'd', seed: 1, duration: 1, fps: 24, loop: true, shutter: 0.5, metresPerUnit: 1 } },
    };
    for (const e of Object.values(edits)) expect(editSchema.parse(e)).toEqual(e);
  });
});
