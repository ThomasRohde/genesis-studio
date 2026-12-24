import { describe, expect, it } from 'vitest';
import { ease, easeRange, sampleKeys, type EaseCurve } from '../src/index.ts';

const grid = Array.from({ length: 101 }, (_, i) => i / 100);

describe('eases', () => {
  it('keeps the values of the named eases', () => {
    for (const x of grid) {
      expect(ease('hold', x)).toBe(0);
      expect(ease('linear', x)).toBe(x);
      expect(ease('smooth', x)).toBe(x * x * x * (x * (x * 6 - 15) + 10));
      expect(ease('in', x)).toBe(x * x * x);
      expect(ease('out', x)).toBe(1 - (1 - x) ** 3);
    }
  });
  it('meets both ends exactly, also outside the segment', () => {
    for (const c of [[0.3, -2, 0.1, 3], [1, 0, 0, 1], [0, 1, 1, 0]] as EaseCurve[]) { expect(ease(c, 0)).toBe(0); expect(ease(c, 1)).toBe(1); expect(ease(c, -4)).toBe(0); expect(ease(c, 7)).toBe(1); }
  });
  it('contains the polynomial eases as special cases', () => {
    for (const x of grid) {
      expect(ease([1 / 3, 1 / 3, 2 / 3, 2 / 3], x)).toBeCloseTo(x, 12);
      expect(ease([1 / 3, 0, 2 / 3, 0], x)).toBeCloseTo(ease('in', x), 12);
      expect(ease([1 / 3, 1, 2 / 3, 1], x)).toBeCloseTo(ease('out', x), 12);
    }
  });
  it('stays monotonic and symmetric where the curve stands upright', () => {
    const steep: EaseCurve = [1, 0, 0, 1];
    let last = 0;
    for (const x of grid) { const y = ease(steep, x); expect(y).toBeGreaterThanOrEqual(last); expect(y + ease(steep, 1 - x)).toBeCloseTo(1, 4); last = y; } // time has a triple root at the middle, so half the digits are lost there
  });
  it('knows how far a curve overshoots', () => {
    const back: EaseCurve = [0.4, -0.6, 0.6, 1.8], [lo, hi] = easeRange(back), seen = Array.from({ length: 20001 }, (_, i) => ease(back, i / 20000));
    expect(lo).toBeLessThan(0); expect(hi).toBeGreaterThan(1);
    expect(Math.min(...seen)).toBeCloseTo(lo, 6); expect(Math.max(...seen)).toBeCloseTo(hi, 6);
    expect(easeRange([0.4, 0, 0.6, 1])).toEqual([0, 1]);
    expect(easeRange('smooth')).toEqual([0, 1]);
  });
  it('shapes every component of a vector', () => {
    const v = sampleKeys([{ t: 0, value: [0, 10, 0], ease: [0.5, 0, 0.5, 1] }, { t: 2, value: [4, 0, 0] }], 1) as readonly number[];
    expect(v[0]).toBeCloseTo(2, 9); expect(v[1]).toBeCloseTo(5, 9); expect(v[2]).toBe(0);
  });
});
