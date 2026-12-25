import { describe, expect, it } from 'vitest';
import { GeneratorRegistry, type SlidingStream } from '@genesis/sdk';
import { colony, colonyMoments, colonyVoice, draw, VOICES, type ColonyMoment } from '../src/index.ts';

/** hash3 of the shader, written again with numbers that cannot overflow by accident. */
const M = (1n << 32n) - 1n;
const reference = (x: number, y: number, z: number): number => {
  const v = [x, y, z].map((k) => (BigInt(k >>> 0) * 1664525n + 1013904223n) & M);
  const mix = (): void => { v[0] = (v[0] + v[1] * v[2]) & M; v[1] = (v[1] + v[2] * v[0]) & M; v[2] = (v[2] + v[0] * v[1]) & M; };
  mix(); for (let i = 0; i < 3; i++) v[i] ^= v[i] >> 16n; mix();
  return Number(v[0] >> 8n) / 16777216;
};
const usual: Record<string, number> = { speed: 20, align: 1, trail: 0, chemistry: 0, inoculate: 0, shells: 0, shellWidth: 11.5, lobes: 0.09, period: 1.4, threshold: 0.12, spark: 0.0004, flash: 7, shine: 1, attack: 0.05 };
const make = (own: Record<string, (t: number) => number> = {}) => colonyMoments((k) => own[k] ?? (() => usual[k]), { radius: 95, grid: 192, stepsPerSecond: 60, seed: 12345, duration: 12, centre: [0, 0, 0] }).streams;
const told = (s: ReturnType<typeof make>, name: string): readonly ColonyMoment[] => { const x = s[name]; if (x.kind !== 'contacts') throw new Error(name); return x.events() as readonly ColonyMoment[]; };

describe('moments of a colony', () => {
  it('draws the same numbers as the shader', () => {
    for (let i = 0; i < 400; i++) { const x = Math.imul(i, 262657) >>> 0, y = (4000000000 + i * 7919) >>> 0; expect(draw(x, y, i)).toBe(reference(x, y, i)); }
  });
  it('lights up zones inside the colony, as often as the rule says', () => {
    const e = told(make({ spark: () => 0.004 }), 'spark'), zones = (4 / 3) * Math.PI * (32 / 2.7) ** 3, expected = zones * 0.004 * 12;
    expect(Math.abs(e.length - expected)).toBeLessThan(4 * Math.sqrt(expected));
    expect(e.every((x) => Math.hypot(...x.at) < 95 && x.t >= 0 && x.t < 12)).toBe(true);
    expect(told(make({ shine: () => 0 }), 'spark')).toHaveLength(0);
  });
  it('says when a rule takes over, and nothing about a rule that never changes', () => {
    const e = told(make({ trail: (t) => Math.min(1, Math.max(0, (t - 4) / 2)) }), 'order');
    expect(e).toHaveLength(1);
    expect(e[0].part).toBe(1); expect(e[0].t).toBeCloseTo(4.2, 1); expect(e[0].until).toBeCloseTo(5.9, 1);
  });
  it('burns brightest when the bodies need much longer to recover, and then goes dark', () => {
    const s = make({ period: (t) => 0.6 + 5.4 * Math.min(1, Math.max(0, (t - 8) / 0.8)), spark: (t) => (t < 8.5 ? 0.003 : 0), threshold: () => 0.04 }), [up, down] = told(s, 'blaze'), glow = s['glow'] as SlidingStream;
    expect(down.t).toBeGreaterThan(8); expect(down.t).toBeLessThan(9.2); expect(up.until).toBe(down.t);
    expect(glow.sample(11.5, 0).speed).toBeLessThan(0.1 * glow.sample(down.t, 0).speed);
    expect(told(make(), 'blaze')).toHaveLength(0);
  });
  it('takes the place of the colony with the same parameters and without a graphics card', () => {
    expect(VOICES[colony.id]).toBe(colonyVoice.id); expect(colonyVoice.params).toBe(colony.params);
    expect(colonyVoice.version.split('.')[0]).toBe(colony.version.split('.')[0]);
    expect(new GeneratorRegistry().register(colonyVoice).resolve(`${colonyVoice.id}@1`).requires?.gpu).toBeUndefined();
  });
});
