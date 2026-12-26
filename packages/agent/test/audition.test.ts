import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Audition } from '../src/audition.ts';
import { Media } from '../src/media.ts';
import { run, withoutPaths } from '../src/film.ts';
import { programs } from '../src/launch.ts';
import { soundCommands as c } from '../src/sound-commands.ts';
import { needsOf } from '../src/settings.ts';
import { recording, saveTake } from '../src/recording.ts';

const dir = mkdtempSync(join(tmpdir(), 'genesis-audition-'));
const path = 'out/fixture.mp4', take = 'import-alt.wav', file = join(dir, path);
const a = new Audition(dir, new Media(dir), async () => readFileSync(join(dir, 'out/sound/takes', take)));
const review = (input: object) => a.review(c['sound.review'].input.parse(input));
const remix = (input: object) => a.remix(c['sound.remix'].input.parse(input));
beforeAll(async () => {
  mkdirSync(join(dir, 'out/sound/takes'), { recursive: true });
  await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=24:d=2', '-f', 'lavfi', '-i', 'sine=frequency=250:duration=2', '-c:v', 'libx264', '-c:a', 'aac', file]);
  saveTake(dir, await run('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=1', '-f', 'wav', '-']), take);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('returns actual timed samples and pictures and bounds the last window', async () => {
  const part = await review({ path, start: 1.5 });
  expect(part.seconds).toBeCloseTo(0.5);
  expect(part.audioSeconds).toBeCloseTo(0.5, 2);
  expect(Buffer.from(part.jpeg!, 'base64').subarray(0, 2)).toEqual(Buffer.from([255, 216]));
  const wav = Buffer.from(part.wav!, 'base64');
  expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
  expect(wav.readUInt32LE(24)).toBe(24000);
  expect((await review({ path, audio: false })).wav).toBeUndefined();
  expect((await review({ scene: 'test' })).wav).toEqual((await review({ take })).wav);
  await expect(review({ path, start: 3 })).rejects.toThrow();
});
it('preserves the source and its video stream when replacing, layering or equalizing', async () => {
  const original = readFileSync(file);
  const pictures = (f: string) => run('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-c:v', 'copy', '-f', 'hash', '-']);
  for (const options of [{ take }, { take, at: 0.4, originalDb: -8 }, { bassDb: 4, trebleDb: -5 }, { scene: 'test', gainDb: 2 }]) {
    const result = await remix({ path, ...options });
    if (!('take' in options)) expect(await pictures(join(dir, result.path))).toEqual(await pictures(file));
    const part = await review({ path: result.path });
    expect(part.audioSeconds).toBeCloseTo(2, 1);
    expect(part.wav).not.toEqual((await review({ path })).wav);
  }
  expect(readFileSync(file)).toEqual(original);
});
it('stops a delayed take at the requested film time', async () => {
  const film = await remix({ path, take, at: 0.2, until: 0.6 });
  const result = await review({ path: film.path });
  const data = Buffer.from(result.wav!, 'base64').subarray(44);
  const energy = (start: number): number => {
    let peak = 0;
    for (let n = Math.round(start * 24000); n < (start + 0.1) * 24000; n++) peak = Math.max(peak, Math.abs(data.readInt16LE(2 * n)));
    return peak;
  };
  expect(energy(0)).toBeLessThan(10);
  expect(energy(0.3)).toBeGreaterThan(200);
  expect(energy(0.7)).toBeLessThan(10);
  expect(() => remix({ path, take, at: 1, until: 0.9 })).toThrow();
});
it('keeps a recording inside the allowed take folder and respects review and export settings', async () => {
  expect(a.takes()).toEqual([take]);
  await expect(review({ take: '../alt.wav' })).rejects.toThrow();
  expect(c['sound.review'].input.safeParse({ take, scene: 'test' }).success).toBe(false);
  expect(c['sound.review'].input.safeParse({ path, seconds: 100 }).success).toBe(false);
  expect(needsOf('sound.review', {})).toEqual(['review']);
  expect(needsOf('sound.remix', {})).toContain('film');
  expect(recording.safeParse({ links: [{ name: 'music-2s-123456789abc.wav', uri: 'sediment://example', type: 'resource_link', mimeType: 'audio/wav', size: 2000, _meta: { 'openai/downloadUrl': 'https://example.org/a' } }] }).success).toBe(false);
});
it('never gives Codex the generation tool', () => {
  const p = programs.find((x) => x.id === 'codex')!, server = { command: 'node', args: [], env: {} };
  expect(p.args(server).join(' ')).toContain('--disable apps');
  expect(p.args(server).join(' ')).not.toContain('generate_audio');
});

it('keeps silent films usable and omits local paths from FFmpeg errors', async () => {
  const silent = 'out/silent.mp4';
  await run('ffmpeg', ['-v', 'error', '-i', file, '-an', '-c:v', 'copy', join(dir, silent)]);
  const preview = await review({ path: silent });
  expect(preview.jpeg).toBeTruthy();
  expect(preview.wav).toBeUndefined();
  expect((await remix({ path: silent, take })).recording).toBe('Imported audio');
  const said = await run('ffmpeg', ['-v', 'error', '-i', join(dir, 'missing.wav')]).then(() => '', (e: Error) => e.message);
  // The reason stays, and the folders go, because they hold the name of the user.
  expect(said).toMatch(/missing\.wav.*No such file/s);
  expect(said).not.toContain(dir); expect(said.toLowerCase()).not.toContain(basename(homedir()).toLowerCase());
  expect(withoutPaths(`cannot open ${homedir().toUpperCase()}/x.wav`, [])).toBe('');
});

it('carries the recording through a second export and saves the recipe', async () => {
  const options = { path, take, gainDb: 3, bassDb: -1, trebleDb: 2, originalDb: -7, at: 0.1, until: 1 };
  const first = await remix(options);
  expect(JSON.parse(readFileSync(join(dir, first.path + '.mix.json'), 'utf8'))).toMatchObject({
    ...options, source: path, recording: 'Imported audio', layers: [{ file: 'out/sound/takes/' + take }],
  });
  expect(first.path).toMatch(/versions\/fixture-mix-\d+\.mp4$/); // named after its film
  rmSync(join(dir, first.path + '.mix.json'));
  const next = await remix({ path: first.path, gainDb: -1 });
  expect(next.path).toMatch(/versions\/fixture-mix-\d+\.mp4$/); expect(next.path).not.toBe(first.path);
  expect((await new Media(dir).info(next.path)).recording).toBe('Imported audio');
  expect(JSON.parse(readFileSync(join(dir, next.path + '.mix.json'), 'utf8')).recording).toBe('Imported audio');
});
it('sends levels without real samples when audio input is unconfirmed and omits unsupported images', async () => {
  const request = c['sound.review'].input.parse({ path, seconds: 1 });
  const result = await a.review(request, { audio: false, images: true });
  expect(result.wav).toBeUndefined();
  expect(result.jpeg?.length).toBeGreaterThan(100);
  expect(result.audioSeconds).toBe(0);
  expect(result.levels?.seconds).toBeCloseTo(1, 2);
  expect(result.levels?.peakDb).toBeCloseTo(-18, 0);
  expect(result.shared).toMatch(/levels only/i);
  const none = await a.review(request, { audio: false, images: false });
  expect(none.jpeg).toBeUndefined();
  expect(none.wav).toBeUndefined();
  expect(none.frames).toBeUndefined();
  const audible = await a.review(request, { audio: true, images: true });
  expect(audible.wav).toBeDefined();
  expect(audible.shared).toMatch(/samples/i);
});
it('cancels the media review before returning samples', async () => {
  const stop = new AbortController();
  stop.abort(new Error('Stopped review'));
  await expect(a.review(c['sound.review'].input.parse({ path }), undefined, stop.signal)).rejects.toThrow('Stopped review');
});
