import { describe, expect, it, vi } from 'vitest';
import { createRandom, defineGenerator, GeneratorRegistry, p, resolveParams, toJsonSchema, varyParams, xform, type SceneDocument, defineScene, ref } from '@genesis/sdk';
import { createLibrary } from '@genesis/library';
import { applyEdit, checkLoop, Cooker, History, validateDocument } from '../src/index.ts';
import machine from '../../../scenes/perpetual-machine.scene.ts';
import vertical from '../../../scenes/perpetual-machine-vertical.scene.ts';
import emergence from '../../../scenes/emergence.scene.ts';
import tall from '../../../scenes/emergence-vertical.scene.ts';
import calibration from '../../../scenes/calibration.scene.ts';

const library = createLibrary();

describe('scenes in the repository', () => {
  it.each([machine, vertical, calibration].map((d) => [d.name, d] as const))('%s is valid, cooks and closes its loop', async (_n, doc) => {
    expect(validateDocument(doc, library)).toEqual([]);
    const cooked = await new Cooker(library).cook(doc);
    expect(cooked.diagnostics).toEqual([]);
    expect(checkLoop(cooked)).toEqual([]);
  });
  it('the ray of the Perpetual Machine meets the ruby while it burns', async () => {
    const cooker = new Cooker(library), m = new Float32Array(12);
    for (const t of [13.5, 14.4, 15.4, 16]) {
      const { scene } = await cooker.cook(machine, t), ray = scene.lights.find((l) => l.name === 'ray')!;
      scene.instances.find((s) => s.name === 'ruby balls')!.sample(t, m, 0);
      [m[3], m[7], m[11]].forEach((x, k) => expect(ray.target[k]).toBeCloseTo(x, 1));
    }
    for (const t of [0, 9, 20]) expect((await cooker.cook(machine, t)).scene.lights.some((l) => l.name === 'ray')).toBe(false);
  });
  it('the vertical film differs from the wide one in its cameras, its dawn and its dusk only, and closes without a cut', async () => {
    const parts = (d: SceneDocument) => ({ nodes: d.nodes.filter((n) => !n.id.startsWith('cam-')), tracks: d.tracks!.filter((t) => !/^(cam-|light$)/.test(t.node)), cuts: d.shots.map((s) => [s.id, s.start, s.end]), output: d.output, grade: d.grade, seed: d.seed });
    expect(parts(vertical)).toEqual(parts(machine)); expect(vertical.aspect).toEqual([9, 16]);
    const middle = (d: SceneDocument) => d.tracks!.filter((t) => t.node === 'light').map((t) => [t.param, t.keys.filter((k) => k.t > 5 && k.t < 20)]);
    expect(middle(vertical)).toEqual(middle(machine)); expect(middle(vertical).length).toBeGreaterThan(5);
    for (const t of vertical.tracks!.filter((x) => x.node === 'light')) expect(t.keys.at(-1)!.value, t.param).toBe(t.keys[0].value);
    const c = await new Cooker(library).cook(vertical), first = c.pose(vertical.shots[0], 0), last = c.pose(vertical.shots.at(-1)!, vertical.duration);
    for (const k of ['position', 'target', 'up'] as const) first[k]!.forEach((x, i) => expect(last[k]![i]).toBeCloseTo(x, 6));
    expect([last.focalLength, last.fStop, last.focusDistance]).toEqual([first.focalLength, first.fStop, expect.closeTo(first.focusDistance!, 6)]);
  });
  it('the vertical Emergence keeps the cuts and the world of the wide one', () => {
    const world = (d: SceneDocument) => ({ nodes: d.nodes.filter((n) => !n.id.startsWith('cam-')), tracks: d.tracks!.filter((t) => !t.node.startsWith('cam-')), cuts: d.shots.map((s) => [s.id, s.start, s.end]) });
    expect(world(tall)).toEqual(world(emergence)); expect(validateDocument(tall, library)).toEqual([]);
  });
  it('refuses a shape that is no picture', () => { for (const aspect of [[0, 1], [9, -16], [100, 1]] as const) expect(validateDocument({ ...machine, aspect }, library).map((d) => d.code)).toEqual(['scene.aspect']); });
  it('cooks the same picture twice', async () => {
    const shot = async (): Promise<number[]> => { const c = await new Cooker(library).cook(machine); return c.scene.instances.flatMap((s) => { const a = new Float32Array(s.count * 12); s.sample(3.7, a, 0); return [...a.slice(0, 24)]; }); };
    expect(await shot()).toEqual(await shot());
  });
});

describe('cooking', () => {
  it('recooks only what changed, and nothing for live parameters', async () => {
    const cooker = new Cooker(library);
    const { tracks: _keys, ...still } = machine; // a key would win over the value that this test sets
    const first = await cooker.cook(still);
    const before = Math.hypot(...first.pose(machine.shots[0], 0).position); // live signals move earlier results too
    const camera = applyEdit(still, { op: 'set-param', node: 'cam-hero', param: 'fill', value: 0.6 });
    const second = await cooker.cook(camera);
    expect(second.nodes.every((n) => n.cached)).toBe(true);
    expect(second.scene).toBe(first.scene);
    expect(second.revision).not.toBe(first.revision);
    expect(Math.hypot(...second.pose(camera.shots[0], 0).position)).toBeLessThan(before);
    const third = await cooker.cook(applyEdit(camera, { op: 'set-param', node: 'tourbillon', param: 'coils', value: 8 }));
    expect(third.nodes.filter((n) => !n.cached).map((n) => n.id)).toEqual(['tourbillon']);
  });
  it('explains an impossible gear train', async () => {
    const bad = applyEdit(machine, { op: 'set-param', node: 'train', param: 'planets', value: 5 });
    await expect(new Cooker(library).cook(bad)).rejects.toThrow(/gear\.assembly.*nodes\.train/s);
  });
  it('releases what a node owned when it cooks again', async () => {
    let live = 0;
    const g = defineGenerator({ id: 'test.owner', version: '1.0.0', category: 'geometry', title: 't', summary: 's', temporal: 'static', params: { n: p.int(1, { min: 0, max: 9 }) }, inputs: {}, outputs: { motion: { type: 'motion' }, scene: { type: 'scene' } },
      cook({ context }) { live++; context.scope.own(() => live--); return { outputs: { motion: { kind: 'motion', dynamic: false, sample: (_t, o) => xform().write(o) }, scene: { kind: 'scene', instances: [], lights: [] } } }; } });
    const registry = new GeneratorRegistry().register(g, ...library.list());
    const doc = (n: number): SceneDocument => defineScene({ name: 'x', title: 'x', seed: 1, duration: 1, fps: 24, loop: false, nodes: [{ id: 'a', generator: 'test.owner', params: { n } }, { id: 'c', generator: 'camera.orbit' }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 1, camera: ref('c', 'camera') }] });
    const cooker = new Cooker(registry);
    for (const n of [1, 2, 2, 3]) await cooker.cook(doc(n));
    expect(live).toBe(1);
    cooker.dispose();
    expect(live).toBe(0);
  });
});

describe('validation names the problem and the place', () => {
  const codes = (d: SceneDocument): string[] => validateDocument(d, library).map((x) => x.code);
  it.each<[string, SceneDocument]>([
    ['generator.unknown', { ...machine, nodes: [...machine.nodes, { id: 'z', generator: 'mechanics.gearbox' }] }],
    ['param.unknown', applyEdit(machine, { op: 'set-param', node: 'wave', param: 'lobs', value: 3 })],
    ['param.out-of-range', applyEdit(machine, { op: 'set-param', node: 'wave', param: 'lobes', value: 300 })],
    ['ref.type', { ...machine, output: [ref('wave', 'drive')] }],
    ['generator.version', { ...machine, nodes: machine.nodes.map((n) => (n.id === 'wave' ? { ...n, generator: 'mechanics.wave-cam@9' } : n)) }],
    ['track.order', { ...machine, tracks: [{ node: 'cam-hero', param: 'fill', keys: [{ t: 2, value: 0.4 }, { t: 1, value: 0.3 }] }] }],
  ])('%s', (code, doc) => { expect(codes(doc)).toContain(code); });
});

describe('history', () => {
  describe('gestures in the history', () => {
    const seeds = (h: History): number[] => h.list.entries.map((e) => e.document.seed);
    const start = (): { h: History; edit: (seed: number, gesture?: number) => void } => { const h = new History({ ...machine, seed: 0 }); return { h, edit: (seed, gesture) => h.push({ ...h.current, seed }, 'drag', 'you', gesture) }; };
    it('makes one drag one step, however long it pauses', () => {
      vi.useFakeTimers();
      try { const { h, edit } = start(); edit(1, 7); vi.advanceTimersByTime(5000); edit(2, 7); expect(seeds(h)).toEqual([0, 2]); } finally { vi.useRealTimers(); }
    });
    it('keeps two quick drags apart, and edits without a gesture apart from both', () => { const { h, edit } = start(); edit(1, 7); edit(2, 8); edit(3); edit(4); edit(5, 9); expect(seeds(h)).toEqual([0, 1, 2, 4, 5]); });
    it('never merges into an entry that the person stepped back to', () => {
      const { h, edit } = start(); edit(1, 7); edit(2, 8); h.undo(); edit(3, 7); expect(seeds(h)).toEqual([0, 1, 3]);
      h.undo(); h.redo(); edit(4, 7); expect(seeds(h)).toEqual([0, 1, 3, 4]);
    });
  });
  it('undoes, redoes and forgets the abandoned branch', () => {
    const h = new History(machine), step = (seed: number): void => h.push({ ...h.current, seed }, `seed ${seed}`, 'test');
    step(1); step(2);
    expect([h.undo(), h.current.seed]).toEqual([true, 1]);
    expect([h.redo(), h.current.seed]).toEqual([true, 2]);
    h.undo(); step(3);
    expect(h.redo()).toBe(false);
    expect(h.list.entries.map((e) => e.document.seed)).toEqual([7, 1, 3]);
  });
});

describe('parameters', () => {
  const schema = { size: p.float(2, { min: 1, max: 4 }), kind: p.choice('a', ['a', 'b']), tint: p.color([1, 0, 0], { locked: true }) };
  it('rejects without clamping', () => { expect(resolveParams(schema, { size: 9, kind: 'c' }).diagnostics.map((d) => d.path)).toEqual(['params.size', 'params.kind']); });
  it('describes itself as JSON Schema', () => { expect(toJsonSchema(schema)).toMatchObject({ additionalProperties: false, properties: { size: { minimum: 1, maximum: 4, default: 2 }, kind: { enum: ['a', 'b'] } } }); });
  it('varies reproducibly, inside its range, and respects locks', () => {
    const now = resolveParams(schema, {}).values;
    for (let i = 0; i < 50; i++) {
      const v = varyParams(schema, now, createRandom(i), 1);
      expect(resolveParams(schema, v).diagnostics).toEqual([]);
      expect(v.tint).toEqual([1, 0, 0]);
      expect(v).toEqual(varyParams(schema, now, createRandom(i), 1));
    }
  });
});
