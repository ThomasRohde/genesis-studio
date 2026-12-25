import { Cooker } from '@genesis/runtime';
import { surroundingsAt } from '@genesis/render';
import { defineScene, ref, type ParamValue, type SceneValue } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { createLibrary } from '../src/index.ts';
import { mist, pace, thickness } from '../src/surroundings/mist.ts';
import { underwater } from '../src/surroundings/underwater.ts';

const registry = createLibrary();
type Values = Record<string, ParamValue>;
const cook = async (generator: string, params: Values = {}, seed = 1): Promise<SceneValue> => (await new Cooker(registry).cook(defineScene({
  name: 'x', title: 'x', seed, duration: 8, fps: 24, loop: true, nodes: [{ id: 'a', generator, params }, { id: 'c', generator: 'camera.orbit' }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 8, camera: ref('c', 'camera') }],
}))).scene;
const all = [mist, underwater].flatMap((g) => [['the standard values', g.id, {}], ...Object.entries(g.examples ?? {}).map(([name, p]) => [name, g.id, p])]) as [string, string, Values][];

describe('air and water around a scene', () => {
  it.each(all)('%s of %s cooks into finite numbers', async (_, id, params) => {
    const s = await cook(id, params), m = s.medium!;
    for (const x of [...m.a!, ...m.b!, ...m.albedo, m.maxDistance!] as number[]) expect(Number.isFinite(x)).toBe(true);
    for (const c of m.albedo) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThan(1); }
    expect((m.a as readonly number[])[0]).toBeGreaterThan(0); expect(m.sky).toBe(true);
  });
  it.each([mist, underwater])('needs no new shader when somebody drags a value of $id', async (g) => {
    const usual = await cook(g.id);
    for (const p of Object.values(g.examples ?? {})) { const s = await cook(g.id, p as Values); expect(s.medium!.program.wgsl).toBe(usual.medium!.program.wgsl); expect(s.environment?.wgsl).toBe(usual.environment?.wgsl); }
  });
});

describe('surroundings.mist', () => {
  it('leaves a twentieth of the light at the distance that one can see', async () => {
    const [k] = (await cook('surroundings.mist', { distance: 2000 })).medium!.a as readonly number[];
    expect(k).toBe(thickness(2000)); expect(Math.exp(-k * 2000)).toBeCloseTo(0.05, 2);
  });
  it('keeps the sky and the lamps of the scene', async () => { const s = await cook('surroundings.mist'); expect(s.environment).toBeUndefined(); expect(s.lights).toHaveLength(0); });
  it.each([[0.6, 8], [40, 10], [3.21, 1.5], [0.01, 240]])('packs a way of %f in %f seconds into one 32-bit number', (way, seconds) => {
    const x = Math.fround(pace(way, seconds)); expect(Math.floor(x) / 100).toBeCloseTo(way, 2); expect((x % 1) * seconds).toBeCloseTo(1, 1);
  });
  it('stands still without wind', () => { expect(pace(0, 8)).toBe(0); });
});

describe('surroundings.underwater', () => {
  it('brings its waves and its particles back to where they began', async () => {
    const s = await cook('surroundings.underwater'), [turn] = s.medium!.b as readonly number[];
    expect((turn * 8) / (2 * Math.PI) % 1).toBeCloseTo(0, 6); expect(surroundingsAt(s, 8)).toEqual(surroundingsAt(s, 0)); expect(surroundingsAt(s, 3)).not.toEqual(surroundingsAt(s, 0));
    const [set] = s.instances, at = (t: number): Float32Array => { const out = new Float32Array(set.count * 12); set.sample(t, out, 0); return out; }, a = at(0), b = at(8), c = at(3);
    expect(Math.max(...a.map((x, i) => Math.abs(x - b[i])))).toBeLessThan(0.01); expect(Math.max(...a.map((x, i) => Math.abs(x - c[i])))).toBeGreaterThan(1);
  });
  it('is as bright as asked at y = 0, however deep that is', async () => {
    for (const surface of [300, 1500, 20000]) {
      const s = await cook('surroundings.underwater', { surface }), [sun] = s.lights, way = (s.medium!.b as readonly number[])[1], d = Math.hypot(...sun.position);
      expect(Math.max(...sun.radiance) * Math.PI * (sun.size[0] / 2) ** 2 / d ** 2 * Math.exp(-surface / way)).toBeCloseTo(6.2, 3);
    }
  });
  it('has no particles and no sun when nobody wants them', async () => { const s = await cook('surroundings.underwater', { particles: 0, light: 0 }); expect(s.instances).toHaveLength(0); expect(s.lights).toHaveLength(0); });
});
