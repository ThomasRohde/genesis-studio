import { describe, expect, it } from 'vitest';
import { createRandom } from '@genesis/sdk';
import { encodePng } from '../../packages/agent/src/png.ts';
import { decodePng, decodeStatistics, encodeStatistics, judge, samePixels, statisticsOf, type Picture } from '../image.ts';

const W = 160, H = 96;
/** A gradient with noise, as a renderer would leave it. */
function render(seed: number, change: (x: number, y: number, v: number) => number = (_x, _y, v) => v): Picture {
  const r = createRandom(seed), rgba = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) rgba[(y * W + x) * 4 + c] = Math.max(0, Math.min(255, Math.round(change(x, y, 60 + x * 0.8) + r.gaussian(0, 4))));
  return { width: W, height: H, rgba, text: {} };
}
const set = (first: number, change?: Parameters<typeof render>[1]): Picture[] => Array.from({ length: 6 }, (_, i) => render(first + i, change));
const before = statisticsOf(set(100));

describe('telling a change from noise', () => {
  it('accepts other random numbers', () => { for (let k = 0; k < 8; k++) expect(judge(before, statisticsOf(set(1000 + k * 10))).ok).toBe(true); });
  it('finds a small spot, and says where', () => {
    const v = judge(before, statisticsOf(set(200, (x, y, v) => (x >= 100 && x < 110 && y >= 40 && y < 50 ? v + 12 : v))));
    expect(v.ok).toBe(false);
    expect(Math.hypot(v.at[0] - 105, v.at[1] - 45)).toBeLessThan(12);
  });
  it('finds a faint change that covers a region', () => { expect(judge(before, statisticsOf(set(300, (_x, _y, v) => v * 1.02))).ok).toBe(false); });
  it('finds lost detail at the same brightness', () => { expect(judge(statisticsOf(set(400, (x, _y, v) => v + (x & 2 ? 10 : -10))), statisticsOf(set(500))).ok).toBe(false); });
  it('refuses pictures of another size', () => { expect(() => judge(before, { ...before, width: 1 })).toThrow(/size/); });
  it('judges the same after a trip to the disk', () => {
    const other = statisticsOf(set(300, (_x, _y, v) => v * 1.02)), stored = decodeStatistics(encodeStatistics(before));
    expect(stored.count).toBe(6);
    expect(judge(stored, other).excess).toBeCloseTo(judge(before, other).excess, 1);
  });
});

describe('reading PNG', () => {
  it('returns the pixels and notices one that differs', () => {
    const a = render(1), b = decodePng(encodePng(W, H, a.rgba)), c = { ...b, rgba: b.rgba.slice() };
    expect(samePixels(a, b)).toBe(true);
    c.rgba[5]++;
    expect(samePixels(a, c)).toBe(false);
  });
  it('refuses what is not a PNG', () => { expect(() => decodePng(Buffer.from('not a picture at all, really'))).toThrow(); });
});
