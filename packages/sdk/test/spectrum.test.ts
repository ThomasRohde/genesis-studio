import { describe, expect, it } from 'vitest';
import { LAMBDA_MAX, LAMBDA_MIN, refractiveIndex, wavelengthRgb } from '../src/spectrum.ts';

describe('spectrum', () => {
  it('adds up to white', () => {
    const n = 1000, sum = [0, 0, 0];
    for (let i = 0; i < n; i++) wavelengthRgb(LAMBDA_MIN + ((i + 0.5) / n) * (LAMBDA_MAX - LAMBDA_MIN)).forEach((v, k) => (sum[k] += v / n));
    for (const v of sum) expect(v).toBeCloseTo(1, 3);
  });
  it('has red, green and blue where they belong, and no negative light', () => {
    const top = (l: number): number => { const c = wavelengthRgb(l); return c.indexOf(Math.max(...c)); };
    expect([top(640), top(530), top(450)]).toEqual([0, 1, 2]);
    for (let l = LAMBDA_MIN; l <= LAMBDA_MAX; l += 5) for (const v of wavelengthRgb(l)) expect(v).toBeGreaterThanOrEqual(0);
  });
  it('meets the definition of the Abbe number', () => {
    const n = (l: number): number => refractiveIndex(1.923, 20.9, l);
    expect(n(587.6)).toBeCloseTo(1.923, 6);
    expect((n(587.6) - 1) / (n(486.1) - n(656.3))).toBeCloseTo(20.9, 4);
  });
});
