import { afterEach, beforeEach, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeFolder } from '../src/remove.ts';
import { frameSample, RATE } from '@genesis/sound';
import { writeMaster } from '../src/mix-output.ts';
import type { Lane } from '../src/mix.ts';

let root: string;
beforeEach(() => { mkdirSync('out', { recursive: true }); root = mkdtempSync('out/test-master-'); });
afterEach(() => removeFolder(root));
const base: Lane = { id: 'a-000000000001', role: 'music', title: 'Steps', source: { scene: 's-000000000001' },
  lead: 0, tail: 0, at: 2, from: 6, frames: 22, gain: 0, mute: false, fadeIn: 0, fadeOut: 0, points: [] };
const raw = (data: Float32Array) => {
  const name = join(root, 'test.raw');
  writeFileSync(name, Buffer.from(data.buffer));
  return name;
};
const signal = () => new AbortController().signal;
it('places a stereo strike at the intended sample and writes the same 24-bit export twice', async () => {
  const data = new Float32Array(RATE * 4);
  data[2 * frameSample(9, 24)] = 0.5;
  data[2 * frameSample(10, 24) + 1] = -0.5;
  const file = raw(data), lanes = [{ lane: base, file }];
  const a = join(root, 'a.wav'), b = join(root, 'b.wav');
  const r = await writeMaster(a, 50, 24, 0, lanes, signal());
  await writeMaster(b, 50, 24, 0, lanes, signal());
  const wav = readFileSync(a);
  expect(wav).toHaveLength(44 + 100000 * 6);
  expect(wav.equals(readFileSync(b))).toBe(true);
  expect(wav.readIntLE(44 + frameSample(5, 24) * 6, 3)).toBeCloseTo(4194304, 0);
  expect(wav.readIntLE(44 + frameSample(6, 24) * 6 + 3, 3)).toBe(-4194303);
  expect(r.peak).toBeCloseTo(-6, 1);
  expect(Math.max(...r.tracks[0].wave)).toBeGreaterThan(0);
});
it('keeps a split signal continuous, without a click or a volume dip at the join', async () => {
  const file = raw(new Float32Array(RATE * 4).fill(0.35)), a = join(root, 'a.wav'), b = join(root, 'b.wav');
  await writeMaster(a, 45, 24, 0, [{ file, lane: { ...base, role: 'scene' } }], signal());
  await writeMaster(b, 45, 24, 0, [{ file, lane: { ...base, role: 'scene', frames: 12 } },
    { file, lane: { ...base, role: 'scene', id: 'c-000000000002', at: 14, from: 18, frames: 10 } }], signal());
  expect(readFileSync(a).equals(readFileSync(b))).toBe(true);
});
it('keeps the samples of a sound that is split inside its fades, and ramps to a level that was changed after it', async () => {
  const file = raw(new Float32Array(RATE * 4).fill(0.35)), a = join(root, 'a.wav'), b = join(root, 'b.wav'), c = join(root, 'c.wav');
  const lane = { ...base, role: 'scene' as const, fadeIn: 16, fadeOut: 14 }, one = { ...lane, frames: 12, after: 10 }, two = { ...lane, id: 'c-000000000002', at: 14, from: 18, frames: 10, before: 12 };
  await writeMaster(a, 45, 24, 0, [{ file, lane }], signal());
  await writeMaster(b, 45, 24, 0, [{ file, lane: one }, { file, lane: two }], signal());
  const [whole, split] = [a, b].map((f) => readFileSync(f)), at = (w: Buffer, n: number) => w.readIntLE(44 + n * 6, 3) / 8388607;
  expect(split).toHaveLength(whole.length);
  let most = 0; for (let n = 0; n < frameSample(45, 24); n++) most = Math.max(most, Math.abs(at(whole, n) - at(split, n)));
  expect(most).toBeLessThan(1e-6);
  await writeMaster(c, 45, 24, 0, [{ file, lane: one }, { file, lane: { ...two, fadeOut: 0 } }], signal());
  const changed = readFileSync(c), join14 = frameSample(14, 24);
  let step = 0; for (let n = join14 - 300; n < join14 + 300; n++) step = Math.max(step, Math.abs(at(changed, n) - at(changed, n - 1)));
  expect(step).toBeLessThan(0.002);
});
it('protects the sum from clipping, marks both kinds of recordings and counts fractional sample boundaries only once', async () => {
  const file = raw(new Float32Array(RATE * 4).fill(0.9)), a = join(root, 'a.wav');
  const r = await writeMaster(a, 50, 29, 0, (['Imported', 'Generated'] as const).map((kind, i) => ({
    file, lane: { ...base, id: 'a-' + i.toString().padStart(12, '0'), source: { kind, take: i + '.wav', hash: '0'.repeat(64) } },
  })), signal());
  expect(r.samples).toEqual(frameSample(50, 29));
  expect(r.recording).toBe('Imported and generated audio');
  expect(r.attenuation).toBeGreaterThan(6);
  expect(r.peak).toBeCloseTo(-1);
  expect(r.clipped).toBeGreaterThan(0);
  expect(r.loudness).toBeLessThan(0);
  expect(readFileSync(a).includes(Buffer.from(r.recording!))).toBe(true);
});
it('leaves neither a partial master nor a spool file on interruption', async () => {
  const file = raw(new Float32Array(RATE * 4)), ctrl = new AbortController(), a = join(root, 'a.wav');
  const pending = writeMaster(a, 5000, 24, 0, [{ file, lane: base }], ctrl.signal);
  ctrl.abort();
  await expect(pending).rejects.toThrow();
  expect(readdirSync(root)).toEqual(['test.raw']);
});
it('ends a split at the last available sample when 29 fps rounds the second source offset down', async () => {
  const file = raw(new Float32Array(RATE * 2).fill(0.35)), a = join(root, 'a.wav'), b = join(root, 'b.wav');
  const lane = { ...base, role: 'scene' as const, at: 1, from: 3, frames: 26 };
  await writeMaster(a, 29, 29, 0, [{ file, lane }], signal());
  await writeMaster(b, 29, 29, 0, [{ file, lane: { ...lane, frames: 2 } },
    { file, lane: { ...lane, id: 'c-000000000002', at: 3, from: 5, frames: 24 } }], signal());
  expect(readFileSync(a).equals(readFileSync(b))).toBe(true);
});
it('blends two views of one event at a cut through a sustained tone', async () => {
  const file = raw(new Float32Array(RATE * 4).fill(0.35)), second = join(root, 'side.raw');
  writeFileSync(second, Buffer.from(new Float32Array(RATE * 4).fill(0.45).buffer));
  const lane = { ...base, role: 'scene' as const, at: 0, from: 6, frames: 11 };
  const path = join(root, 'two.wav');
  await writeMaster(path, 22, 24, 0, [{ file, lane },
    { file: second, lane: { ...lane, id: 'c-000000000002', at: 11, from: 17 } }], signal());
  const wav = readFileSync(path), sample = (n: number) => wav.readIntLE(44 + (frameSample(11, 24) + n) * 6, 3) / 8388607;
  expect(sample(-1)).toBeCloseTo(.35, 5);
  expect(sample(0)).toBeCloseTo(.35, 5);
  expect(sample(96)).toBeCloseTo(.40, 2);
  expect(sample(193)).toBeCloseTo(.45, 5);
});
