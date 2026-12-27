import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineScene, GenesisError, ref, type SceneDocument } from '@genesis/sdk';
import { assertCodec, encodeFilm, Film, firstDifference, reasons, spans, type FilmMachine, type FilmPlan } from '../src/film.ts';
import { decodePng } from '../../../tools/image.ts';

const document = (over: Partial<SceneDocument> = {}): SceneDocument => ({ ...defineScene({
  name: 'x', title: 'X', seed: 1, duration: 2, fps: 24, loop: true, nodes: [{ id: 'a', label: 'A', generator: 'x.y@1', params: { p: 1 } }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 2, camera: ref('a', 'camera') }],
}), ...over });
const plan = (over: Partial<FilmPlan> = {}): FilmPlan => ({ document: document(), fps: 24, width: 8, height: 4, samples: 2, denoise: 1, bounces: 3, mode: 'final', ...over });
const picture = (v: number): Uint8Array => Uint8Array.from({ length: 8 * 4 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (v + i) & 255));
const codeOf = (f: () => unknown): string => { try { f(); return ''; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
const machine: FilmMachine = { source: 's', browser: 'b', gpu: 'g', driver: 'd' };

let home = '', dir = '';
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'genesis-film-')); dir = Film.folder(join(home, 'a.mp4')); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('a film on disk', () => {
  it('finds its finished frames again, whatever the format', async () => {
    const a = Film.open(dir, plan());
    a.begin(machine, []);
    for (const f of [0, 1, 5]) await a.put(f, picture(f));
    await a.settled(); a.close();
    const b = Film.open(Film.folder(join(home, 'a.mov')), plan());
    expect(b.finished(0, 48)).toEqual([0, 1, 5]);
    expect(b.lastRun?.machine).toEqual(machine);
    expect(Buffer.compare(decodePng(readFileSync(b.path(5))).rgba, picture(5))).toBe(0);
    b.close();
    expect(readdirSync(dir).sort()).toEqual(['f000000.png', 'f000001.png', 'f000005.png', 'film.json']);
  });
  it('repairs just a damaged payload on a production resume and can stop checking', async () => {
    const a = Film.open(dir, plan());
    try {
      for (const f of [0, 1, 5]) await a.put(f, picture(f));
      await a.settled();
      const original = readFileSync(a.path(1)), bad = Buffer.from(original);
      bad[58] ^= 0x40;
      writeFileSync(a.path(1), bad);
      expect(a.finished(0, 6)).toEqual([0, 1, 5]); // cheap progress estimate
      await expect(a.inspectCache(AbortSignal.abort())).rejects.toThrow();
      expect(await a.inspectCache(new AbortController().signal)).toEqual([1]);
      expect(a.finished(0, 6)).toEqual([0, 5]);
      expect(readFileSync(a.path(1))).toEqual(bad); // replace only after a new frame is whole
      await a.put(1, picture(1));
      await a.settled();
      expect(a.finished(0, 6)).toEqual([0, 1, 5]);
      expect(readFileSync(a.path(1))).toEqual(original);
      expect(await a.inspectCache(new AbortController().signal)).toEqual([]);
    } finally { a.close(); }
  });

  it('does not count half a frame', async () => {
    const a = Film.open(dir, plan());
    await a.put(0, picture(0)); await a.put(1, picture(1)); await a.settled(); a.close();
    truncateSync(a.path(1), 60); writeFileSync(`${a.path(2)}.part`, 'half'); writeFileSync(a.path(3), '');
    const b = Film.open(dir, plan());
    expect(b.finished(0, 9)).toEqual([0]);
    expect(existsSync(`${a.path(2)}.part`)).toBe(false);
    b.close();
  });
  it('refuses the frames of another film and says what differs, but lets labels change', () => {
    Film.open(dir, plan()).close();
    expect(() => Film.open(dir, plan({ samples: 4 }))).toThrow(/samples: 2 before, 4 now/);
    const doc = document();
    expect(() => Film.open(dir, plan({ document: { ...doc, nodes: [{ ...doc.nodes[0], params: { p: 2 } }] } }))).toThrow(/document.nodes.0.params.p: 1 before, 2 now/);
    Film.open(dir, plan({ document: { ...doc, title: 'New', nodes: [{ ...doc.nodes[0], label: 'New' }] } })).close();
  });
  it('has one writer at a time, and a crashed one does not hold it for ever', () => {
    const a = Film.open(dir, plan());
    expect(codeOf(() => Film.open(dir, plan()))).toBe('film.busy');
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(dir, 'film.lock'), old, old);
    const b = Film.open(dir, plan());
      a.close();
      expect(() => Film.open(dir, plan())).toThrow();
      b.close();
  });
  it('never takes over a folder that it did not make', () => { rmSync(home, { recursive: true }); const own = Film.open(dir, plan()); own.close(); rmSync(join(dir, 'film.json')); writeFileSync(join(dir, 'mine.txt'), 'x'); expect(codeOf(() => Film.open(dir, plan()))).toBe('film.folder'); });
  it('sets frames aside instead of deleting them', async () => {
    const a = Film.open(dir, plan());
    for (const f of [0, 1, 2]) await a.put(f, picture(f));
    await a.settled();
    expect(a.setAside(1, 'now')).toBe(2);
    expect(a.finished(0, 9)).toEqual([0]);
    expect(readdirSync(join(dir, 'set-aside-now'))).toHaveLength(2);
    a.close();
  });
  it('refuses a film that the disk cannot hold', () => { const a = Film.open(dir, plan({ width: 8192, height: 8192 })); expect(codeOf(() => a.room(10_000_000))).toBe('film.disk'); a.close(); });
  it('sees a single changed pixel', async () => {
    const a = Film.open(dir, plan());
    await a.put(7, picture(7)); await a.settled();
    expect(await a.compare(7, picture(7))).toBeNull();
    const other = picture(7); other[4 * (8 * 2 + 3) + 1] ^= 1;
    expect(await a.compare(7, other)).toMatch(/frame 7 .* first of 1 changed pixels is x 3, y 2/);
    a.close();
  });
});

describe('16 bits per channel', () => {
  const deep = (f: (i: number) => number): Buffer => { const b = Buffer.alloc(8 * 4 * 8); for (let i = 0; i < b.length / 2; i++) b.writeUInt16LE(i % 4 === 3 ? 65535 : f(i), i * 2); return b; };
  it('keeps every bit on the way to the disk and back', async () => {
    const a = Film.open(dir, plan({ depth: 16 })), now = deep((i) => (i * 2027 + 3) % 65536);
    await a.put(0, now); await a.settled();
    expect([...readFileSync(a.path(0)).subarray(24, 26)]).toEqual([16, 2]); // bits, and RGB without alpha
    expect(a.has(0)).toBe(true); expect(await a.compare(0, now)).toBeNull();
    const off = Buffer.from(now); off.writeUInt16LE(off.readUInt16LE(4) + 1, 4);
    expect(await a.compare(0, off)).toMatch(/first of 1 changed pixels is x 0, y 0: \(3, 2030, 4057\) before, \(3, 2030, 4058\) now/);
    a.close();
  });
  it('does not mix with frames of 8 bits', () => { Film.open(dir, plan()).close(); expect(() => Film.open(dir, plan({ depth: 16 }))).toThrow(/depth: absent before, 16 now/); });
  it('gives a video of 10 bits more steps than frames of 8 bits can', async () => {
    // A faint ramp over 512 pixels: 13 steps of 8 bits, 51 steps of 10 bits.
    const W = 512, H = 16, ramp = (depth: 8 | 16): Buffer => { const b = Buffer.alloc((W * H * 4 * depth) / 8); for (let i = 0; i < W * H; i++) for (let c = 0; c < 4; c++) { const v = c === 3 ? 1 : 0.1 + (0.05 * (i % W)) / W; if (depth === 16) b.writeUInt16LE(Math.round(v * 65535), (i * 4 + c) * 2); else b[i * 4 + c] = Math.round(v * 255); } return b; };
    const steps = async (depth: 8 | 16): Promise<number> => {
      const at = join(home, `d${depth}`), a = Film.open(at, plan({ width: W, height: H, ...(depth === 16 ? { depth } : {}) }));
      await a.put(0, ramp(depth)); await a.settled(); await encodeFilm(a, 0, 1, 'prores', join(home, `d${depth}.mov`)); a.close();
      const y = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(home, `d${depth}.mov`), '-pix_fmt', 'gray10le', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 }), row = new Uint16Array(y.buffer.slice(y.byteOffset, y.byteOffset + W * 2));
      let widest = 0, run = 0; for (let x = 1; x < W; x++) { run = row[x] === row[x - 1] ? run + 1 : 0; widest = Math.max(widest, run); }
      return widest;
    };
    expect(await steps(16)).toBeLessThan(0.5 * (await steps(8)));
  });
});

describe('transparent films', () => {
  it('keep their alpha in the frames and in every format that can hold it', async () => {
    const W = 64, H = 32, rgba = new Uint8Array(W * H * 4).map((_, i) => (i % 4 === 3 ? ((i >> 2) % W) * 4 : 120)), alphaOf = (f: string, ...how: string[]): Uint8Array => execFileSync('ffmpeg', ['-loglevel', 'error', ...how, '-i', f, '-vf', 'extractplanes=a,format=gray', '-f', 'rawvideo', '-']);
    const a = Film.open(dir, plan({ width: W, height: H, transparent: true }));
    await a.put(0, rgba); await a.settled();
    expect(readFileSync(a.path(0))[25]).toBe(6); expect(await a.compare(0, rgba)).toBeNull();
    const other = rgba.slice(); other[3] ^= 8; expect(await a.compare(0, other)).toMatch(/\(120, 120, 120, 0\) before, \(120, 120, 120, 8\) now/);
    for (const [codec, slack, how] of [['ffv1', 0, []], ['prores', 1, []], ['vp9', 6, ['-c:v', 'libvpx-vp9']]] as const) {
      const file = join(home, `t.${codec === 'vp9' ? 'webm' : codec === 'prores' ? 'mov' : 'mkv'}`);
      await encodeFilm(a, 0, 1, codec, file);
      alphaOf(file, ...how).forEach((v, i) => expect(Math.abs(v - rgba[i * 4 + 3])).toBeLessThanOrEqual(slack));
    }
    a.close();
  });
  it('refuse a format without alpha', () => { expect(() => assertCodec('h264', true)).toThrow(/cannot be transparent/); expect(() => assertCodec('h264', false)).not.toThrow(); });
});

describe('explanations', () => {
  it('name the first difference and the likely reason', () => {
    expect(firstDifference({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBeNull();
    expect(firstDifference({ a: [1, { c: 2 }] }, { a: [1, {}] })).toBe('a.1.c: 2 before, absent now');
    expect(reasons(machine, { ...machine, driver: 'e' }, true)).toBe('the GPU driver changed from d to e');
    expect(reasons(machine, machine, true)).toMatch(/simulation does not replay/);
    expect(spans([0, 1, 2, 7, 9, 10])).toBe('0-2, 7, 9-10');
  });
});
