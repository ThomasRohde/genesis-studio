import { describe, expect, it } from 'vitest';
import {
  contentHash, createRandom, defineGenerator, defineScene, ease, GeneratorRegistry, invertAffine, mergeScenes, multiplyAffine, p, ref, refsOf, resolveParams, sampleKeys, stableStringify,
  toJsonSchema, transformPoint, transformScene, varyParams, xform, type InstanceSet, type Keyframe, type ParamDef, type SceneValue, type Vec3,
} from '../src/index.ts';

const near = (a: ArrayLike<number>, b: ArrayLike<number>, digits = 9): void => { expect(a.length).toBe(b.length); Array.from(a).forEach((x, i) => expect(x).toBeCloseTo(b[i], digits)); };

describe('random numbers', () => {
  // Saved scenes depend on these values. If this test fails, every seed in every document means something else.
  it('are the same for ever', () => {
    const r = createRandom(7);
    expect([r.next(), r.next(), r.stream('a').next(), createRandom('seed').next()].map((x) => x.toFixed(9))).toMatchInlineSnapshot(`
      [
        "0.739962265",
        "0.113091415",
        "0.427689828",
        "0.068303256",
      ]
    `);
    expect(contentHash({ b: 1, a: [2, 'x'] })).toMatchInlineSnapshot(`"dae03bf7587a5ee0"`);
  });
  it('give a child stream that does not depend on how far the parent went', () => {
    const a = createRandom(1), b = createRandom(1);
    for (let i = 0; i < 10; i++) b.next();
    expect(a.stream('x').next()).toBe(b.stream('x').next());
    expect(a.stream('x').next()).not.toBe(a.stream('y').next());
  });
  it('are uniform and have the moments they promise', () => {
    const r = createRandom(3), n = 100_000, bins = new Array<number>(16).fill(0);
    let sum = 0, squares = 0;
    for (let i = 0; i < n; i++) { bins[Math.floor(r.next() * 16)]++; const g = r.gaussian(2, 3); sum += g; squares += (g - 2) ** 2; }
    const chi = bins.reduce((s, b) => s + (b - n / 16) ** 2 / (n / 16), 0);
    expect(chi).toBeLessThan(37.7); // 99.9% point for 15 degrees of freedom
    expect(sum / n).toBeCloseTo(2, 1);
    expect(Math.sqrt(squares / n)).toBeCloseTo(3, 1);
  });
  it('reach both ends of an integer range and nothing else', () => {
    const r = createRandom(4), seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(r.int(-1, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-1, 0, 1, 2]);
    expect(() => r.pick([])).toThrow(RangeError);
  });
});

describe('content identity', () => {
  it('ignores key order and undefined, and nothing else', () => {
    expect(stableStringify({ b: 1, a: { d: undefined, c: 2 } })).toBe(stableStringify({ a: { c: 2 }, b: 1 }));
    const different = [{ a: 1 }, { a: '1' }, { a: [1] }, { a: null }, { b: 1 }, [1, 2], [2, 1], [[1], 2], '', 'a', 0];
    expect(new Set(different.map(contentHash)).size).toBe(different.length);
  });
});

describe('affine transforms', () => {
  const m = xform().translate(3, -2, 5).rotateY(0.7).rotateX(-1.1).scale(2, 0.5, 3).rotateZ(0.4).m, q: Vec3 = [0.3, -4, 1.7];
  it('undo themselves', () => { const i = new Float64Array(12); invertAffine(m as unknown as number[], i as unknown as number[]); near(transformPoint(i as unknown as number[], transformPoint(m as unknown as number[], q)), q); });
  it('compose from the outside in', () => {
    const a = xform().rotateX(0.5).translate(1, 2, 3), b = xform().scale(2).rotateY(1), ab = new Array<number>(12);
    multiplyAffine(Array.from(a.m), Array.from(b.m), ab);
    near(transformPoint(ab, q), transformPoint(Array.from(a.m), transformPoint(Array.from(b.m), q)));
    near(xform().rotateX(0.5).translate(1, 2, 3).matrix(Array.from(b.m)).m, ab);
  });
  it('turn right-handed about every axis', () => {
    const quarter = Math.PI / 2, at = (x: { m: Float64Array }, v: Vec3): Vec3 => transformPoint(Array.from(x.m), v);
    near(at(xform().rotateX(quarter), [0, 1, 0]), [0, 0, 1]); near(at(xform().rotateY(quarter), [0, 0, 1]), [1, 0, 0]); near(at(xform().rotateZ(quarter), [1, 0, 0]), [0, 1, 0]);
    near(xform().rotateAxis([0, 3, 0], 0.8).m, xform().rotateY(0.8).m);
  });
});

describe('keyframes', () => {
  const keys: Keyframe[] = [{ t: 1, value: 10, ease: 'linear' }, { t: 3, value: 20, ease: 'hold' }, { t: 4, value: 0 }, { t: 5, value: 1 }];
  it('hold the ends and pass through every key', () => { expect([-9, 1, 2, 3, 3.99, 4, 5, 99].map((t) => sampleKeys(keys, t))).toEqual([10, 10, 15, 20, 20, 0, 1, 1]); });
  it('blend triples and switch words', () => {
    expect(sampleKeys([{ t: 0, value: [0, 2, 4], ease: 'linear' }, { t: 1, value: [1, 2, 0] }], 0.5)).toEqual([0.5, 2, 2]);
    expect([0.5, 1].map((t) => sampleKeys([{ t: 0, value: 'a' }, { t: 1, value: 'b' }], t))).toEqual(['a', 'b']);
  });
  it.each(['linear', 'smooth', 'in', 'out'] as const)('%s runs from 0 to 1 without turning back', (kind) => {
    let last = ease(kind, 0);
    expect(last).toBe(0);
    for (let i = 1; i <= 100; i++) { const x = ease(kind, i / 100); expect(x).toBeGreaterThanOrEqual(last); last = x; }
    expect(last).toBe(1);
    expect([ease(kind, -1), ease(kind, 2)]).toEqual([0, 1]);
  });
});

describe('parameters', () => {
  const schema = { f: p.float(10, { min: 1, max: 1000, scale: 'log' }), i: p.int(3, { min: 0, max: 9 }), b: p.bool(true), e: p.choice('x', ['x', 'y']), c: p.color([0.1, 0.2, 0.3]), v: p.vec3([0, 0, 0], { min: -1, max: 1 }), t: p.text('hi') };
  it.each<[string, unknown, string]>([
    ['f', Number.NaN, 'param.type'], ['f', '3', 'param.type'], ['f', 0.99, 'param.out-of-range'], ['i', 2.5, 'param.type'], ['b', 1, 'param.type'], ['e', 'z', 'param.option'],
    ['c', [1, 2], 'param.type'], ['c', [1, -1, 0], 'param.type'], ['v', [0, 0, 2], 'param.out-of-range'], ['v', [0, 0, Infinity], 'param.type'], ['t', 5, 'param.type'], ['nope', 1, 'param.unknown'],
  ])('refuse %s = %j', (key, value, code) => {
    const { values, diagnostics } = resolveParams(schema, { [key]: value });
    expect(diagnostics.map((d) => [d.code, d.path])).toEqual([[code, `params.${key}`]]);
    expect(values).toEqual(resolveParams(schema, {}).values); // the bad value never gets through
  });
  it('have a JSON Schema for every kind', () => {
    const { properties } = toJsonSchema(schema) as { properties: Record<string, { type: string }> };
    expect(Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, v.type]))).toEqual({ f: 'number', i: 'integer', b: 'boolean', e: 'string', c: 'array', v: 'array', t: 'string' });
  });
  it('do not vary at amount 0, and stay valid at amount 1', () => {
    const now = resolveParams(schema, {}).values;
    for (let s = 0; s < 100; s++) {
      const still = varyParams(schema, now, createRandom(s), 0), wild = varyParams(schema, now, createRandom(s), 1);
      expect(still.f).toBeCloseTo(now.f, 9);
      expect({ ...still, f: now.f }).toEqual(now);
      expect(resolveParams(schema, wild).diagnostics).toEqual([]);
    }
  });
  it('vary independently, so a new parameter does not change the old ones', () => {
    const { f, i } = schema, more: Record<string, ParamDef> = { extra: p.float(0, { min: 0, max: 1 }), f, i };
    const a = varyParams({ f, i }, { f: 10, i: 3 }, createRandom(5), 0.5), b = varyParams(more, { extra: 0, f: 10, i: 3 }, createRandom(5), 0.5);
    expect(b).toMatchObject(a);
  });
});

describe('generators', () => {
  const make = (id: string, version = '1.2.0') => defineGenerator({ id, version, category: 'geometry', title: 't', summary: 's', temporal: 'static', params: {}, inputs: {}, outputs: { scene: { type: 'scene' } }, cook: () => ({ outputs: { scene: mergeScenes() } }) });
  it('need a dotted id and a semantic version', () => { expect(() => make('Gear')).toThrow(/dotted/); expect(() => make('a.b', '1')).toThrow(/semver/); });
  it('are found by id and major version, and a wrong one gets a hint', () => {
    const r = new GeneratorRegistry().register(make('a.b'), make('a.c'));
    expect([r.resolve('a.b').id, r.resolve('a.b@1').id]).toEqual(['a.b', 'a.b']);
    expect(() => r.resolve('a.b@2')).toThrow(/generator\.version/);
    expect(() => r.resolve('a.x')).toThrow(/a\.b, a\.c/);
  });
});

describe('scenes', () => {
  const set: InstanceSet = { name: 's', shape: { kind: 'sphere' }, material: { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1 }, count: 2, dynamic: false, sample: (_t, out, o) => { xform().translate(1, 0, 0).write(out, o); xform().translate(0, 2, 0).write(out, o + 12); } };
  const a: SceneValue = { kind: 'scene', instances: [set], lights: [], environment: { wgsl: 'a' } };
  it('merge, and the last environment wins', () => { expect(mergeScenes(a, { ...a, environment: { wgsl: 'b' } }, { kind: 'scene', instances: [], lights: [] })).toMatchObject({ environment: { wgsl: 'b' }, instances: [set, set] }); });
  it('move with a parent, at any offset', () => {
    const [moved] = transformScene(a, { kind: 'motion', dynamic: true, sample: (t, o) => xform().translate(0, 0, t).scale(2).write(o) }).instances, out = new Float32Array(36).fill(9);
    moved.sample(5, out, 12);
    expect(moved.dynamic).toBe(true);
    expect([...out.slice(0, 12)]).toEqual(new Array(12).fill(9));
    expect([15, 19, 23, 27, 31, 35].map((i) => out[i])).toEqual([2, 0, 5, 0, 4, 5]);
  });
  it('are plain data', () => {
    const doc = defineScene({ name: 'x', title: 'x', seed: 1, duration: 1, fps: 24, loop: true, nodes: [{ id: 'n', generator: 'a.b', inputs: { one: ref('p', 'o'), many: [ref('q', 'o'), ref('r', 'o')] } }], output: [], shots: [], grade: { exposure: 1 } });
    expect(JSON.parse(JSON.stringify(doc))).toEqual(doc);
    expect(doc).toMatchObject({ genesis: 1, shutter: 0.5, grade: { exposure: 1, contrast: 1 } });
    expect(refsOf(doc.nodes[0]).map((r) => r.node)).toEqual(['p', 'q', 'r']);
  });
});
