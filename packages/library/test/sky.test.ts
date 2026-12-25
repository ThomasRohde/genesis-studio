import { Cooker } from '@genesis/runtime';
import { surroundingsAt } from '@genesis/render';
import { defineScene, ref, type ParamValue, type SceneValue, type Vec3 } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { createLibrary } from '../src/index.ts';
import { airOf, skylight, sunlight } from '../src/surroundings/atmosphere.ts';
import { gainOf, sky } from '../src/surroundings/sky.ts';
import { pack3, packAngles, packDrift } from '../src/surroundings/sky.wgsl.ts';

const registry = createLibrary(), DEG = Math.PI / 180;
const cook = async (params: Record<string, ParamValue> = {}, seed = 1): Promise<SceneValue> => (await new Cooker(registry).cook(defineScene({
  name: 'x', title: 'x', seed, duration: 8, fps: 24, loop: true, nodes: [{ id: 'a', generator: 'surroundings.sky', params }, { id: 'c', generator: 'camera.orbit' }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 8, camera: ref('c', 'camera') }],
}))).scene;
/** Light on level ground from the lamps, by name. */
const falls = (s: SceneValue): Record<string, number> => Object.fromEntries(s.lights.map((l) => {
  const d = Math.hypot(...l.position); return [l.name, Math.max(...l.radiance) * Math.PI * (l.size[0] / 2) ** 2 / d ** 2];
}));
const redder = (c: Vec3): number => c[0] / c[2];

describe('air', () => {
  const air = airOf([0.15, 0.37, 1], 0.12), sun = (e: number): Vec3 => [Math.cos(e * DEG), Math.sin(e * DEG), 0], up: Vec3 = [0, 1, 0];
  it('is blue above and paler at the horizon', () => {
    const zenith = skylight(air, up, sun(50)), low = skylight(air, [0, 0.05, 0.9987], sun(50));
    expect(redder(zenith)).toBeLessThan(0.4); expect(redder(low)).toBeGreaterThan(redder(zenith)); expect(low[1]).toBeGreaterThan(zenith[1]);
  });
  it('makes a low sun weaker and redder, and lets it set', () => {
    const [high, low, set] = [50, 3, -2].map((e) => sunlight(air, e * DEG));
    expect(redder(low)).toBeGreaterThan(3 * redder(high)); expect(low[1]).toBeLessThan(high[1]); expect(Math.max(...set)).toBe(0);
  });
  it('gets darker all the way into the night, and the camera opens up less than that', () => {
    let light = Infinity, seen = Infinity;
    for (const e of [40, 10, 0, -4, -8]) { const l = skylight(air, up, sun(e), 24)[2], s = l * gainOf(air, e); expect(l).toBeLessThan(light); if (e < 0) expect(s).toBeLessThan(seen); light = l; seen = s; }
  });
});

describe('surroundings.sky', () => {
  it.each([['the standard values', {}], ...Object.entries(sky.examples ?? {})])('%s cooks into finite numbers', async (_, params) => {
    const s = await cook(params as Record<string, ParamValue>);
    for (const l of s.lights) for (const x of [...l.radiance, ...l.position, ...l.size]) expect(Number.isFinite(x)).toBe(true);
    for (const t of [0, 3, 7.99]) for (const x of surroundingsAt(s, t).flat()) expect(Number.isFinite(x)).toBe(true);
    expect(s.environment!.wgsl).not.toMatch(/NaN|undefined|Infinity/);
  });
  it('shines with the sun by day, with the moon by night and with both suns of an alien world', async () => {
    expect(Object.keys(falls(await cook()))).toEqual(['sun']);
    expect(Object.keys(falls(await cook(sky.examples!.night as Record<string, ParamValue>)))).toEqual(['moon']);
    expect(Object.keys(falls(await cook(sky.examples!['two suns'] as Record<string, ParamValue>)))).toEqual(['sun', 'second sun']);
    expect((await cook(sky.examples!['starry night'] as Record<string, ParamValue>)).lights).toHaveLength(0);
  });
  it('hides the sun behind a closed cover: weaker, wider and without colour', async () => {
    const [open, shut] = [await cook({ clouds: 0.2, sunHeight: 8 }), await cook({ clouds: 1, sunHeight: 8 })];
    expect(falls(shut).sun).toBeLessThan(0.3 * falls(open).sun); expect(shut.lights[0].size[0]).toBeGreaterThan(10 * open.lights[0].size[0]);
    expect(redder(shut.lights[0].radiance)).toBeLessThan(redder(open.lights[0].radiance));
  });
  it('keeps the light on the ground when only the width of the sun changes', async () => {
    const [a, b] = [falls(await cook({ sunSize: 0.5 })).sun, falls(await cook({ sunSize: 8 })).sun]; expect(b / a).toBeCloseTo(1, 1);
  });
  it('stands where the angles say', async () => {
    const at = async (sunDirection: number): Promise<number[]> => { const p = (await cook({ sunDirection, sunHeight: 0.1 })).lights[0].position, d = Math.hypot(...p); return p.map((x) => Math.round(x / d) + 0); };
    expect(await at(0)).toEqual([1, 0, 0]); expect(await at(-90)).toEqual([0, 0, 1]); expect(await at(90)).toEqual([0, 0, -1]);
  });
  it('needs no new shader when somebody drags the sun, the weather or the moon', async () => {
    const text = async (p: Record<string, ParamValue>): Promise<string> => (await cook(p)).environment!.wgsl, usual = await text({});
    for (const p of [{ sunHeight: -10 }, { sunDirection: 12 }, { haze: 0.8 }, { clouds: 0.9, storm: 0.4 }, { wisps: 1, stars: 0 }, { moon: 0.3, moonHeight: 60, moonDirection: 10 }, { skyColor: [0.8, 0.4, 0.2] }, { wind: 9 }] as Record<string, ParamValue>[]) expect(await text(p)).toBe(usual);
    expect((await cook({}, 2)).environment!.wgsl).not.toBe(usual);
  });
  it('moves its clouds with the time alone and is back where it began', async () => {
    const s = await cook({ wind: 4 }), w = (t: number): number => surroundingsAt(s, t)[0][3];
    expect(w(2)).not.toBe(w(0)); expect(w(8)).toBe(w(0)); expect(Math.floor(w(5))).toBe(80); expect(w(4) % 1).toBeCloseTo(0.5);
    const still = await cook({ wind: 0 }); expect(typeof still.environment!.a).toBe('object');
  });
});

describe('packed numbers', () => {
  it('survive the 32 bits of a shader', () => {
    for (const x of [pack3(1, 1, 1), pack3(0.2, 0.5, 0.9), packAngles(90, 359.99), packAngles(-90, -1)]) expect(Math.fround(x)).toBe(x);
    const u = pack3(0.2, 0.5, 0.9); expect([u >> 16, (u >> 8) & 255, u & 255].map((v) => v / 255)).toEqual([0.2, 0.5, 0.9].map((v) => expect.closeTo(v, 2)));
    expect(Math.fround(packDrift(100, 1)) % 1).toBeCloseTo(0.9995, 3);
  });
});
