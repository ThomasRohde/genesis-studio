import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fitSize } from '../src/film.ts';
import { encodePng } from '../src/png.ts';
import { cuesOf, makeReel, readReel, reelSchema, type Reel } from '../src/reel.ts';

const W = 64, H = 36, FPS = 24;
let home = '';
const ffmpeg = (...a: string[]): Buffer => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
/** Frame i of every test film is an even grey of level(i), so a joined film tells which frames it is made of. */
const level = (i: number): number => 20 + i * 4;
const greys = (file: string): number[] => { const b = ffmpeg('-i', file, '-vf', 'scale=in_range=tv:out_range=pc,format=gray', '-f', 'rawvideo', '-'); return Array.from({ length: b.length / W / H }, (_, i) => b[i * W * H + (W * H) / 2 + W / 2]); };
const reel = (over: Partial<Reel>): Reel => reelSchema.parse({ title: 'x', width: W, height: H, fps: FPS, clips: [], ...over });

beforeAll(() => {
  home = mkdtempSync(join(tmpdir(), 'genesis-reel-'));
  mkdirSync(join(home, 'a.frames'));
  for (let i = 0; i < 48; i++) writeFileSync(join(home, 'a.frames', `f${String(i).padStart(6, '0')}.png`), encodePng(W, H, new Uint8Array(W * H * 4).map((_, k) => (k % 4 === 3 ? 255 : level(i)))));
  writeFileSync(join(home, 'a.frames/film.json'), JSON.stringify({ format: 1, plan: { width: W, height: H, fps: FPS } }));
  const frames = ['-framerate', String(FPS), '-i', join(home, 'a.frames/f%06d.png')];
  ffmpeg(...frames, '-c:v', 'ffv1', '-pix_fmt', 'bgr0', join(home, 'rgb.mkv'));
  ffmpeg(...frames, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-crf', '4', '-bf', '3', '-g', '30', join(home, 'yuv.mp4'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=2', join(home, 'tone.wav'));
}, 30_000);
afterAll(() => rmSync(home, { recursive: true, force: true }));

describe('a reel', () => {
  it('holds exactly the frames that its list names, from every kind of film', async () => {
    const r = reel({ clips: [{ film: 'yuv.mp4', from: 0.5, to: 0.75, why: 'a' }, { film: 'a.frames', from: 1, to: 1.25, why: 'b' }, { film: 'rgb.mkv', from: 0, to: 0.125, why: 'c' }, { film: 'yuv.mp4', from: 1.75, to: 2, why: 'd' }] });
    const made = await makeReel(r, 'ffv1', join(home, 'r.mkv'), home), want = [12, 13, 14, 15, 16, 17, 24, 25, 26, 27, 28, 29, 0, 1, 2, 42, 43, 44, 45, 46, 47].map(level), got = greys(made.out);
    expect(got).toHaveLength(want.length);
    got.forEach((g, i) => expect(Math.abs(g - want[i]), `frame ${i}`).toBeLessThanOrEqual(1.5));
    expect(made).toMatchObject({ sound: false, seconds: 0.875, clips: 4 });
    expect((JSON.parse(readFileSync(made.cues, 'utf8')) as { cues: unknown[] }).cues[1]).toEqual({ frame: 6, at: 0.25, until: 0.5, film: 'a.frames', from: 1, to: 1.25, why: 'b' });
    expect(readdirSync(home).some((f) => f.includes('.part'))).toBe(false);
  }, 30_000);
  it('cuts the sound with the picture, mixes a score, and fades', async () => {
    const r = reel({ fadeIn: 0.25, fadeOut: 0.25, sound: 'tone.wav', clips: [{ film: 'rgb.mkv', from: 1, to: 1.5, why: 'a', sound: 'tone.wav' }, { film: 'a.frames', from: 1, to: 1.5, why: 'b' }] });
    const { out, sound } = await makeReel(r, 'h264', join(home, 's.mp4'), home), g = greys(out), pcm = ffmpeg('-i', out, '-ac', '1', '-f', 's16le', '-ar', '48000', '-');
    const loud = (from: number, to: number): number => { let s = 0; for (let i = from * 48000; i < to * 48000; i++) s += pcm.readInt16LE(Math.round(i) * 2) ** 2; return Math.sqrt(s / ((to - from) * 48000)); };
    expect(sound).toBe(true); expect(g).toHaveLength(24); expect(g[0]).toBeLessThan(4); expect(g[23]).toBeLessThan(level(35) / 3); expect(Math.abs(g[10] - level(34))).toBeLessThan(3);
    expect(loud(0.1, 0.4)).toBeGreaterThan(1.8 * loud(0.55, 0.7)); expect(loud(0.55, 0.7)).toBeGreaterThan(500); expect(pcm.length / 2 / 48000).toBeCloseTo(1, 1);
  }, 30_000);
  it('says everything that is wrong at once, and leaves no file', async () => {
    const r = reel({ height: 64, clips: [{ film: 'none.mkv', from: 0, to: 1, why: 'a' }, { film: 'rgb.mkv', from: 1, to: 3, why: 'b', sound: 'none.wav' }] });
    await expect(makeReel(r, 'h264', join(home, 'bad.mp4'), home)).rejects.toMatchObject({ diagnostics: [{ message: expect.stringMatching(/clip 1 .* no film none/) }, { message: expect.stringMatching(/clip 2 .* no sound file/) }, { message: expect.stringMatching(/another shape/) }, { message: expect.stringMatching(/after the end/) }] });
    expect(existsSync(join(home, 'bad.mp4'))).toBe(false);
    rmSync(join(home, 'a.frames/f000030.png'));
    await expect(makeReel(reel({ clips: [{ film: 'a.frames', from: 1, to: 2, why: 'a' }] }), 'h264', join(home, 'bad.mp4'), home)).rejects.toThrow(/frame 30, which is not rendered yet/);
  }, 30_000);
  it.each(readdirSync('reels'))('%s can be read, and its cuts follow one another', (file) => {
    const r = readReel(join('reels', file)), cues = cuesOf(r);
    cues.slice(1).forEach((c, i) => expect(c.at).toBeCloseTo(cues[i].until, 4));
    expect(cues.every((c) => c.until > c.at)).toBe(true);
  });
});

describe('size of a picture', () => {
  it.each([[undefined, 1280, undefined, undefined, 1280, 720], [undefined, 960, undefined, undefined, 960, 540], [undefined, 480, undefined, undefined, 480, 270], [[9, 16], 1920, undefined, undefined, 1080, 1920], [[9, 16], 1280, 1080, undefined, 1080, 1920], [[1, 1], 960, undefined, 500, 500, 500], [[9, 16], 1280, 640, 480, 640, 480]] as const)('aspect %j, longer side %i, asked %s × %s gives %i × %i', (aspect, long, w, h, width, height) => {
    expect(fitSize(aspect, long, w, h)).toEqual({ width, height });
  });
});
