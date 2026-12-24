import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRandom } from '@genesis/sdk';
import { encodePng } from '../../packages/agent/src/png.ts';
import { spread } from '../frames.ts';
import { decodePng, type Picture } from '../image.ts';
import { findLattice } from '../lattice.ts';

const W = 256, H = 192;
const paint = (value: (x: number, y: number) => number, noise = 1.5, seed = 1): Picture => {
  const r = createRandom(seed), rgba = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.max(0, Math.min(255, Math.round(value(x, y) + r.gaussian(0, noise)))); rgba.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3); }
  return { width: W, height: H, rgba, text: {} };
};
const soft = (x: number, y: number): number => 90 + 40 * Math.sin(x / 31) * Math.cos(y / 23);
const frame = (name: string): Picture => decodePng(readFileSync(join(import.meta.dirname, 'frames', `${name}.png`)));

describe('finding a grid at every second pixel', () => {
  it('finds it in a real frame, and not in the same frame without the filter', () => {
    const bad = findLattice(frame('emergence-filtered')), good = findLattice(frame('emergence-clean'));
    expect(bad.ok).toBe(false); expect(bad.worst.excess).toBeGreaterThan(4);
    expect(good.share).toBe(0); expect(good.worst.excess).toBeLessThan(1.6);
  });
  it.each([['columns', (x: number) => x], ['rows', (_: number, y: number) => y], ['a chequerboard', (x: number, y: number) => x + y]] as const)('finds %s fainter than the noise, and says where', (_, along) => {
    const l = findLattice(paint((x, y) => soft(x, y) + (x >= 96 && y >= 32 && y < 160 ? (along(x, y) % 2 ? 0.7 : -0.7) : 0)));
    expect(l.ok).toBe(false);
    expect(l.worst.x + l.worst.size / 2).toBeGreaterThan(110);
  });
  it('is not disturbed by noise, soft light, edges and detail of other pitches', () => {
    for (let k = 0; k < 6; k++) expect(findLattice(paint(soft, 1 + k, 10 + k)).share).toBe(0);
    const edges = [(x: number) => (x % 40 < 20 ? 40 : 200), (_: number, y: number) => (y % 34 < 17 ? 40 : 200), (x: number, y: number) => ((x + y) % 50 < 25 ? 40 : 200), (x: number, y: number) => ((x * 0.3 + y) % 9 < 4 ? 60 : 180), (x: number) => (x % 3 ? 90 : 130), (x: number) => 100 + 60 * Math.max(0, Math.sin(x * 0.81)), (x: number, y: number) => 100 + 60 * Math.sin(Math.hypot(x - 90, y - 70) * 1.7)];
    for (const e of edges) expect(findLattice(paint(e)).ok).toBe(true);
  });
  it('refuses a picture without enough room', () => { expect(() => findLattice({ width: 64, height: 64, rgba: new Uint8Array(64 * 64 * 4), text: {} })).toThrow(/too small/); });
});

describe('the command for films and folders', () => {
  it('spreads the frames evenly', () => { expect(spread(100, 4)).toEqual([0, 33, 66, 99]); expect(spread(3, 60)).toEqual([0, 1, 2]); expect(spread(5, 0)).toHaveLength(5); expect(spread(9, 1)).toEqual([4]); });
  it('names the bad frame and fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'genesis-frames-')), run = (...a: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '../frames.ts'), ...a], { encoding: 'utf8' });
    try {
      const write = (n: string, p: Picture): void => writeFileSync(join(dir, n), encodePng(p.width, p.height, p.rgba));
      write('f000000.png', frame('emergence-clean')); expect(run(dir).status).toBe(0);
      write('f000001.png', frame('emergence-filtered')); const bad = run(dir); expect(bad.status).toBe(1); expect(bad.stdout).toMatch(/f000001\.png: a grid/); expect(bad.stdout).toMatch(/1 of 2 frames/);
      expect(run(join(dir, 'missing.mkv')).status).toBe(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
});
