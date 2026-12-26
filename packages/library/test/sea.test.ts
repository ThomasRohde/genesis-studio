import { Cooker } from '@genesis/runtime';
import { defineScene, ref, type ParamValue, type SceneNode, type TracedShape } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { createLibrary } from '../src/index.ts';
import { afloat, createSea, sea, seaWgsl, type SeaOptions } from '../src/surroundings/sea.ts';

const registry = createLibrary();
type Values = Record<string, ParamValue>;
const cook = async (params: Values = {}, seed = 1, more: readonly SceneNode[] = [], shown = 'a') => (await new Cooker(registry).cook(defineScene({
  name: 'x', title: 'x', seed, duration: 8, fps: 24, loop: true, nodes: [{ id: 'a', generator: 'surroundings.sea', params }, ...more, { id: 'c', generator: 'camera.orbit' }], output: [ref(shown, 'scene')], shots: [{ id: 's', start: 0, end: 8, camera: ref('c', 'camera') }],
}))).scene;
const usual: SeaOptions = { waveHeight: 60, waveLength: 1300, chop: 0.5, ripples: 0.5, direction: -1, speed: 1, duration: 8, level: 0, seed: 5 };
const spread = (q: Partial<SeaOptions>, t = 0): { mean: number; high: number; top: number; low: number } => {
  const s = createSea({ ...usual, ...q }), v = Array.from({ length: 6400 }, (_, i) => s.height(((i % 80) * 0.133 - 5.3) * s.options.waveLength, (Math.floor(i / 80) * 0.147 - 5.8) * s.options.waveLength, t)), mean = v.reduce((a, b) => a + b) / v.length;
  return { mean, high: 4 * Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length), top: Math.max(...v), low: Math.min(...v) };
};

describe('the surface as a function', () => {
  it.each([[{}], [{ chop: 0 }], [{ chop: 1 }], [{ ripples: 0 }], [{ ripples: 1 }], [{ waveHeight: 600, waveLength: 7000 }]])('has waves as high as asked and its mean at the level, with %j', (q) => {
    const { mean, high } = spread(q), h = { ...usual, ...q }.waveHeight; expect(high / h).toBeGreaterThan(0.8); expect(high / h).toBeLessThan(1.25); expect(Math.abs(mean) / h).toBeLessThan(0.12);
  });
  it('has crests that are higher than its troughs are deep, the more so with chop', () => {
    const [flat, steep] = [spread({ chop: 0 }), spread({ chop: 1 })]; expect(steep.top / -steep.low).toBeGreaterThan(1.2); expect(steep.top / -steep.low).toBeGreaterThan(flat.top / -flat.low);
  });
  it('moves, closes its loop and stands still without speed', () => {
    const s = createSea(usual), still = createSea({ ...usual, speed: 0 });
    for (const [x, z] of [[0, 0], [900, -2300], [-15000, 400]]) { expect(s.height(x, z, 8)).toBeCloseTo(s.height(x, z, 0), 6); expect(s.height(x, z, 2)).not.toBeCloseTo(s.height(x, z, 0), 1); expect(still.height(x, z, 3)).toBe(still.height(x, z, 0)); }
  });
  it('is smooth: a step of a millimetre changes little', () => {
    const s = createSea({ ...usual, chop: 1, ripples: 1 }); for (let i = 0; i < 400; i++) expect(Math.abs(s.height(i * 37.3, i * -11.1, 1) - s.height(i * 37.3 + 0.1, i * -11.1, 1))).toBeLessThan(0.4);
  });
  it('runs where the direction says', () => {
    const s = createSea({ ...usual, direction: 0, ripples: 0 }), v = 62;   // about the speed of such a wave in units per tenth of a second
    let along = 0, against = 0; for (let i = 0; i < 900; i++) { const x = i * 211, z = (i % 30) * 700, h = s.height(x, z, 1.1, 700); along += (h - s.height(x - 0.9 * v, z, 1, 700)) ** 2; against += (h - s.height(x + 0.9 * v, z, 1, 700)) ** 2; }
    expect(along).toBeLessThan(0.5 * against);
  });
  // Skewness of the slope along the way of the waves. It is negative where the water is steeper in front of a crest than behind it.
  const skew = (q: Partial<SeaOptions>, seed: number): number => {
    const s = createSea({ ...usual, direction: 0, waveLength: 8500, chop: 0.68, seed, ...q }); let a = 0, b = 0, n = 0;
    for (let j = 0; j < 20; j++) for (let i = 0; i < 1000; i++) { const x = i * 90, z = j * 14450, d = (s.height(x + 30, z, 1, 2500) - s.height(x - 30, z, 1, 2500)) / 60; a += d ** 3; b += d * d; n++; }
    return a / n / (b / n) ** 1.5;
  };
  it.each([1, 2, 3])('has crests that lean forward in a storm, and only there, with seed %i', (seed) => { expect(skew({ waveHeight: 900 }, seed)).toBeLessThan(-0.3); expect(Math.abs(skew({ waveHeight: 300 }, seed))).toBeLessThan(0.12); });
});

describe('surroundings.sea', () => {
  it.each([['the standard values', {}], ['a wild storm', { waveHeight: 900, waveLength: 8500, chop: 0.68, ripples: 0.95, foam: 0.62 }], ...Object.entries(sea.examples ?? {})])('%s cooks into finite numbers and stays inside its box', async (_, params) => {
    const s = await cook(params as Values), shape = s.instances[0].shape as TracedShape; for (const x of [...shape.a!, ...shape.b!, ...shape.min, ...shape.max]) expect(Number.isFinite(x)).toBe(true);
    expect(shape.program.wgsl).not.toMatch(/NaN|undefined|Infinity/); expect(shape.storage).toHaveLength(0);
    const q = { ...usual, ...(params as Partial<SeaOptions>) }, { top, low } = spread(q); expect(top).toBeLessThan(shape.max[1]); expect(low).toBeGreaterThan(shape.min[1]);
  });
  it('needs no new shader when somebody drags a value', async () => {
    const text = async (p: Values, seed = 1): Promise<string> => ((await cook(p, seed)).instances[0].shape as TracedShape).program.wgsl, first = await text({});
    for (const p of [...Object.values(sea.examples!), { direction: 10, speed: 3, y: 50, reach: 9000 }]) expect(await text(p as Values)).toBe(first);
    expect(await text({}, 2)).not.toBe(first); expect(seaWgsl('q', 1, 8)).not.toBe(seaWgsl('q', 1, 9));
  });
});

describe('surroundings.afloat', () => {
  const thing = { id: 'b', generator: 'shape.sphere', params: { diameter: 20, x: 300, y: -10, z: -200 } };
  const float = (params: Values): SceneNode[] => [thing, { id: 'f', generator: 'surroundings.afloat', params: { x: 300, z: -200, ...params }, inputs: { things: [ref('b', 'scene')], sea: ref('a', 'sea') } }] as SceneNode[];
  const where = async (params: Values, t: number, waves: Values = {}): Promise<Float32Array> => { const s = await cook(waves, 1, float(params), 'f'), out = new Float32Array(12); s.instances[0].sample(t, out, 0); return out; };
  it('rises and sinks with the water under it, and comes back', async () => {
    const at = (t: number): Promise<Float32Array> => where({ length: 10, width: 10 }, t), a = await at(0), b = await at(1.5), c = await at(8);
    expect(Math.abs(a[7] - b[7])).toBeGreaterThan(2); a.forEach((x, i) => expect(c[i]).toBeCloseTo(x, 2)); expect(Math.hypot(a[1], a[5], a[9])).toBeCloseTo(Math.hypot(b[1], b[5], b[9]), 3);
  });
  it('carries a long ship through short waves', async () => {
    const swing = async (length: number): Promise<number> => { const y = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map(async (t) => (await where({ length, width: length }, t))[7])); return Math.max(...y) - Math.min(...y); };
    expect(await swing(5000)).toBeLessThan(0.6 * (await swing(20)));
  });
  it('lies still and level on water without waves to speak of', async () => { const m = await where({}, 1, { waveHeight: 0.01, y: 40 }); expect(m[3]).toBeCloseTo(300, 1); expect(m[7]).toBeCloseTo(0, 1); expect(m[11]).toBeCloseTo(-200, 1); });
  it.each([[0, [200, 0, 0]], [90, [0, 0, -200]], [30, [173.2, 0, -100]]])('raises the end that is on the wave, with a heading of %i', async (heading, bow) => {
    // Water that rises by a tenth towards the bow.
    const a = (heading * Math.PI) / 180, slope = { level: 0, options: usual, height: (x: number, z: number) => 0.1 * (x * Math.cos(a) - z * Math.sin(a)) };
    const values = Object.fromEntries(Object.entries(afloat.params).map(([k, d]) => [k, (d as { default: number }).default]));
    const { outputs } = await afloat.cook({ params: { ...values, heading, tilt: 1 }, inputs: { things: [], sea: slope }, signals: {}, context: {} } as never), m: number[] = []; outputs.motion.sample(0, m);
    const up = (p: number[]): number => m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7];
    expect(up(bow)).toBeCloseTo(19.9, 0); expect(up(bow.map((x) => -x))).toBeCloseTo(-19.9, 0);
  });
});
