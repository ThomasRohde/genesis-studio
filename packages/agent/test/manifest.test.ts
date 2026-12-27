import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { removeFolder } from '../src/remove.ts';
import { inspectStreams, hashFile, seal, checkManifest, findPreview } from '../src/manifest.ts';

let root: string, film: string;
beforeEach(() => {
  mkdirSync('out', { recursive: true }); root = mkdtempSync('out/test-manifest-');
  film = join(root, 'glass.mp4'); writeFileSync(film, 'a finished film');
});
afterEach(() => removeFolder(root));
const signal = new AbortController().signal;
const video = { codec_type: 'video', codec_name: 'h264', nb_read_packets: '72', width: 640, height: 360, r_frame_rate: '24/1', pix_fmt: 'yuv420p', color_space: 'bt709' };
const audio = { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2, nb_read_packets: '142' };
const want = { codec: 'h264' as const, outputFrames: 72, width: 640, height: 360, fps: 24, sound: true };
it('checks the actual video, rate, size, number of frames, codec and soundtrack before publication', () => {
  expect(inspectStreams([video, audio], want)).toMatchObject({ picture: 'yuv420p', audio: 'aac' });
  for (const patch of [{ width: 320 }, { height: 640 }, { nb_read_packets: '71' }, { r_frame_rate: '25/1' }, { codec_name: 'hevc' }])
    expect(() => inspectStreams([{ ...video, ...patch }, audio], want)).toThrow();
  for (const patch of [{ channels: 1 }, { sample_rate: '44100' }, { nb_read_packets: '0' }])
    expect(() => inspectStreams([video, { ...audio, ...patch }], want)).toThrow();
  expect(() => inspectStreams([video], want)).toThrow();
  expect(() => inspectStreams([video, audio], { ...want, sound: false })).toThrow();
  expect(inspectStreams([video], { ...want, sound: false }).audio).toBeNull();
});
it('verifies output and metadata independently while leaving older exports playable', async () => {
  const data = { format: 1, title: 'Glass', total: 72, levels: { peak: -4 }, cues: [{ at: 0, label: 'Dawn' }] };
  const path = film + '.cues.json', put = (v: unknown) => writeFileSync(path, JSON.stringify(v));
  expect(await checkManifest(film, signal)).toEqual({ status: 'legacy' });
  put(data);
  expect(await checkManifest(film, signal)).toEqual({ status: 'legacy' });
  const sealed = seal(data, { version: '1.5.1', file: await hashFile(film, signal),
    inputs: { digest: 'c'.repeat(64), edit: 'a'.repeat(64), build: 'b'.repeat(64), sources: [], audioEngine: undefined }, streams: inspectStreams([video, audio], want) });
  put(sealed);
  expect(await checkManifest(film, signal)).toMatchObject({ status: 'verified', version: '1.5.1', input: 'a'.repeat(64), build: 'b'.repeat(64) });
  put({ ...sealed, total: 71 });
  expect(await checkManifest(film, signal)).toEqual({ status: 'invalid' });
  put(sealed);
  writeFileSync(film, 'a finished fill');
  expect(await checkManifest(film, signal)).toEqual({ status: 'changed' });
  await expect(checkManifest(film, AbortSignal.abort())).rejects.toThrow();
  writeFileSync(path, '{');
  expect(await checkManifest(film, signal)).toEqual({ status: 'invalid' });
});
it('reopens only a matching playable preview with intact bytes across sizes and restarts', async () => {
  const identity = { edit: 'a'.repeat(64), build: 'b'.repeat(64) };
  const id = 'f-0000000000000000';
  const delivery = {
    version: '1.7.0', file: await hashFile(film, signal),
    inputs: { ...identity, digest: 'c'.repeat(64), sources: [], audioEngine: undefined },
    streams: inspectStreams([video, audio], want),
  };
  const available = { path: film, width: 480, height: 270 };
  const save = (sound: boolean, source = id) => {
    const data = { format: 1, total: 72, cues: [], options: { id: source, mode: 'preview', sound } };
    writeFileSync(film + '.cues.json', JSON.stringify(seal(data, delivery)));
  };
  const match = (fields = {}, sig = signal) => findPreview([available], (p) => p, { ...identity, id, audible: true, ...fields }, sig);
  expect(await match()).toBeUndefined();
  save(true);
  expect(await match()).toEqual(available);
  expect(await match({ edit: '0'.repeat(64) })).toBeUndefined();
  expect(await match({ build: '0'.repeat(64) })).toBeUndefined();
  save(false);
  expect(await match()).toBeUndefined();
  save(true, 'f-1111111111111111');
  expect(await match()).toBeUndefined();
  save(true);
  expect(await findPreview([{ ...available, path: film + '.gone' }, available], (p) => p,
    { ...identity, id, audible: true }, signal)).toEqual(available);
  await expect(match({}, AbortSignal.abort())).rejects.toThrow();
  writeFileSync(film, 'a different film');
  expect(await match()).toBeUndefined();
});
