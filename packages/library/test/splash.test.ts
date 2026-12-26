import { Cooker } from '@genesis/runtime';
import { defineScene, ref, type ParamValue, type SceneNode, type TracedShape } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { createLibrary } from '../src/index.ts';
import type { Sea } from '../src/surroundings/sea.ts';
import { crestsAt, splash, SPLASH_WGSL, splashLasts } from '../src/surroundings/splash.ts';

const registry = createLibrary(), D = 12;
type Values = Record<string, ParamValue>;
const cook = async (params: Values = {}, sea?: Values) => (await new Cooker(registry).cook(defineScene({
  name: 'x', title: 'x', seed: 1, duration: D, fps: 24, loop: true, nodes: [...(sea ? [{ id: 'sea', generator: 'surroundings.sea', params: sea }] : []), { id: 'a', generator: 'surroundings.splash', params, ...(sea ? { inputs: { sea: ref('sea', 'sea') } } : {}) }, { id: 'c', generator: 'camera.orbit' }] as SceneNode[],
  output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: D, camera: ref('c', 'camera') }],
}), 0)).scene.instances;
const place = (i: Awaited<ReturnType<typeof cook>>[number]): Float32Array => { const m = new Float32Array(12); i.sample(0, m, 0); return m; };
/** A sea of one round wave that comes by every four seconds. */
const wave = (height: (x: number, z: number, t: number) => number): Sea => ({ level: 0, options: { waveLength: 1000 } as Sea['options'], height });

describe('surroundings.splash', () => {
  it.each([['the standard values', {}], ...Object.entries(splash.examples ?? {})])('%s cooks alone into finite numbers', async (_, params) => {
    const all = await cook(params as Values); expect(all.length).toBeGreaterThan(0);
    for (const i of all) { const s = i.shape as TracedShape; for (const x of [...s.a!, ...s.b!, ...s.min, ...s.max, ...place(i)]) expect(Number.isFinite(x)).toBe(true); expect(s.storage).toHaveLength(0); }
    expect(SPLASH_WGSL).not.toMatch(/NaN|undefined|Infinity/);
  });
  it('needs no new shader when somebody changes a value or adds a second one', async () => {
    for (const q of [{}, { height: 40, width: 2, mist: 0, wind: 1 }] as Values[]) for (const i of await cook(q)) { const { program } = i.shape as TracedShape; expect(program.id).toBe('splash'); expect(program.wgsl).toBe(SPLASH_WGSL); }
  });
  it('has a box that holds each drop until it is far below its foot', async () => {
    for (const q of [{}, { height: 3000, width: 2, wind: 1 }, { height: 30, wind: -2 }] as Values[]) for (const i of await cook({ ...q, times: 1 })) {
      const s = i.shape as TracedShape, [, , v, wide] = s.a!, H = (v * v) / 1962, rise = v / 981, wind = s.b![0], last = splashLasts(H);
      for (let t = 0; t <= last; t += last / 40) for (const across of [-0.42, 0.42]) for (const side of [-wide, wide]) for (const up of [0, 0.3, 0.7, 1, 1.12]) {
        const e = v * (t + 0.06 * rise), y = up * e - 490.5 * t * t; if (y < -0.35 * H) continue;
        const x = across * e + wind * 490.5 * t * t, z = side * e; expect(x).toBeGreaterThanOrEqual(s.min[0] - 1e-6); expect(x).toBeLessThanOrEqual(s.max[0] + 1e-6); expect(Math.abs(z)).toBeLessThanOrEqual(s.max[2] + 1e-6); expect(y).toBeLessThanOrEqual(s.max[1]);
      }
    }
  });
  it('spreads its bursts over the loop when no sea is connected', async () => { expect((await cook({ times: 3, start: 1 })).map((i) => (i.shape as TracedShape).a![0])).toEqual([1, 5, 9]); });
  it('starts when a crest arrives and stands at its height', () => {
    const sea = wave((x, _, t) => 100 * Math.cos((2 * Math.PI * (t - x / 250)) / 4)), at = crestsAt(sea, 250, 0, D, 4, 1); expect(at).toHaveLength(3);
    for (const { t, height } of at) { expect(((t % 4) + 4) % 4).toBeCloseTo(1, 1); expect(height).toBeCloseTo(100, 0); }
    expect(crestsAt(sea, 250, 0, D, 4, 5).length).toBeLessThan(3); expect(crestsAt(sea, 250, 0, D, 1, 1)).toHaveLength(1);
  });
  it('turns with the waves of its sea', async () => {
    const wild = { waveHeight: 900, waveLength: 8500, direction: 90 }, [first] = await cook({ times: 1, x: 300, z: -200 }, wild), m = place(first);
    expect([m[0], m[4], m[8]].map((x) => Math.round(x * 100) / 100 + 0)).toEqual([0, 0, -1]); expect(m[3]).toBeCloseTo(300, 2); expect(m[11]).toBeCloseTo(-200, 2); expect(m[7]).toBeGreaterThan(0);
  });
  it('throws less water when a lower crest arrives', async () => {
    const all = await cook({ times: 4, height: 1000 }, { waveHeight: 900, waveLength: 8500 }), v = all.map((i) => (i.shape as TracedShape).a![2]); expect(v[0]).toBeCloseTo(Math.sqrt(1962 * 1000), 3); for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThanOrEqual(v[i - 1]);
  });
});
