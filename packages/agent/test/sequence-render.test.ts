import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { type SceneDocument } from '@genesis/sdk';
import { inShot } from '../src/production.ts';
import { Film, run } from '../src/film.ts';
import { removeFolder } from '../src/remove.ts';
import { emptySequence, editSequence, timeline } from '../src/sequence.ts';
import { deliver } from '../src/production-commands.ts';
import { blendImages, framePackets, shotPlan, usedFrames } from '../src/sequence-render.ts';
import { packPng, readFrame } from '../src/png.ts';

let root: string;
beforeEach(() => { mkdirSync('out', { recursive: true }); root = mkdtempSync('out/test-sequence-'); });
afterEach(() => removeFolder(root));
const watch = findScene('perpetual-machine'), settings = deliver.parse({ id: 'f-0000000000000000', base: 'a'.repeat(64), width: 16, height: 16 });
const [near, far] = watch.shots;
const plan = (doc: SceneDocument, id = near.id) => shotPlan(doc, id, 24, { ...settings, width: 16, height: 16 });
it('uses only upstream nodes of the chosen camera and picture', () => {
  const first = plan(watch), changed = { ...watch, nodes: watch.nodes.map((n) => n.id === far.camera.node ? { ...n, seed: 777 } : n) };
  expect(plan(changed)).toEqual(first);
  expect(plan(changed, far.id)).not.toEqual(plan(watch, far.id));
  expect(plan({ ...watch, title: 'A new title', name: 'another' })).toEqual(first);
  expect(plan({ ...watch, grade: { ...watch.grade, exposure: 2 } })).not.toEqual(first);
});
it.each([8, 16] as const)('reads just the film writer’s %i bit frames and crossfades in linear light', async (depth) => {
  const layout = { depth, alpha: false }, size = 16 * 16 * 4 * (depth / 8), a = Buffer.alloc(size), b = Buffer.alloc(size, 255);
  const x = await packPng(16, 16, a, layout), y = await packPng(16, 16, b, layout);
  const mid = await blendImages(x, y, 0.5, 16, 16, depth), data = await readFrame(mid, 16, 16, depth);
  expect(data[depth === 16 ? 1 : 0]).toBe(188);
  expect(data.slice(-4)).toEqual(data.slice(depth === 8 ? 0 : 4, depth === 8 ? 4 : 8));
  await expect(readFrame(y, 17, 16, depth)).rejects.toThrow();
  x[62] ^= 1;
  await expect(readFrame(x, 16, 16, depth)).rejects.toThrow();
});
it('packs each frame once, including a one-frame dissolve and repeated stills', async () => {
  let i = 0;
  const scene = 's-000000000001', source = { ...watch, id: scene }, shot = near.id;
  const cut = editSequence(emptySequence(), [{ op: 'insert', scene, shot, frames: 3, from: 0 }, { op: 'insert', scene, shot, frames: 4, from: 1, over: 1, hold: 3 }], [source], 24, () => 'c-' + String(++i).padStart(12, '0'));
  const line = timeline(cut), film = Film.open(join(root, 'first'), plan(watch));
  try {
    expect(usedFrames(line.clips)).toEqual([{ from: 0, end: 5 }]);
    for (let f = 0; f < 5; f++) await film.put(f, Buffer.alloc(16 * 16 * 4, f * 53));
    await film.settled();
    const seen: number[] = [];
    for await (const png of framePackets(line, () => film, new AbortController().signal)) seen.push((await readFrame(png, 16, 16, 8))[0]);
    expect(seen).toEqual([0, 53, 85, 106, 159, 212, 212, 212, 212]);
  } finally { film.close(); }
});
it('stops its encoder and propagates an input failure', async () => {
  const ctrl = new AbortController(), send = async function* () { yield Buffer.alloc(32); throw new Error('incomplete frames'); };
  await expect(run(process.execPath, ['-e', 'process.stdin.resume()'], ctrl.signal, send())).rejects.toThrow('incomplete frames');
  const job = run(process.execPath, ['-e', 'process.stdin.resume()'], ctrl.signal, (async function* () { yield Buffer.alloc(40); })());
  ctrl.abort(new Error('Stopped'));
  await expect(job).rejects.toThrow('Stopped');
});
it('checks earlier pixels when a new range does not overlap the previous one', async () => {
  const film = Film.open(join(root, 'ranges'), plan(watch));
  try {
    for (const f of [22, 3]) await film.put(f, Buffer.alloc(16 * 16 * 4, f));
    await film.settled();
    expect(film.references(100, 120)).toEqual([3, 22]);
    expect(film.references(20, 40)).toEqual([22]);
  } finally { film.close(); }
});
it('listens through the chosen camera but leaves a free music track on the original performance', () => {
  const shot = watch.shots[1], chosen = inShot(watch, shot.id);
  expect(chosen.shots).toEqual(shotPlan(watch, shot.id, 24, { ...settings, width: 16, height: 16 }).document.shots);
  expect(inShot(watch)).toBe(watch);
  expect(() => inShot(watch, 'lost')).toThrow();
});
