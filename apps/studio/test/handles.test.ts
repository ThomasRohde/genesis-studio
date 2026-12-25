import { describe, expect, it } from 'vitest';
import { add, defineScene, ref, resolveParams, sub, type CameraPose, type ParamValue, type SceneDocument, type SceneEdit, type SceneNode, type SceneValue, type Vec3 } from '@genesis/sdk';
import { applyEdit, Cooker, validateDocument } from '@genesis/runtime';
import { createLibrary } from '@genesis/library';
import { besides, carry, handlesOf, markOf, middleOf, moveTo, removal, spotOf, startOf, type Handle, type Stagecraft } from '../src/ui/handles.ts';

const registry = createLibrary(), RATIO = 16 / 9;
const base = defineScene({
  name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true,
  nodes: [{ id: 'orb', generator: 'implicit.gyroid-orb@1', params: { x: 10, y: 40, z: -5 } }, { id: 'train', label: 'Train', generator: 'mechanics.epicyclic-train@1' }, { id: 'light', generator: 'lighting.product-studio@1' }, { id: 'cam', generator: 'camera.orbit@1', params: { targetX: 5 } }, { id: 'hand', generator: 'camera.handheld@1', inputs: { camera: ref('cam', 'camera') } }],
  output: [ref('orb', 'scene'), ref('train', 'scene'), ref('light', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('hand', 'camera') }],
});
type Open = Stagecraft & { readonly scene: SceneValue };
async function open(document: SceneDocument): Promise<Open> {
  const cooked = await new Cooker(registry).cook(document), generatorOf = (n: SceneNode) => registry.resolve(n.generator);
  return { document, cooked, time: 0, scene: cooked.scene, activeShot: document.shots[0], generatorOf, valueOf: (n, k) => (resolveParams(generatorOf(n).params, n.params ?? {}).values as Record<string, ParamValue>)[k] };
}
const after = (d: SceneDocument, edits: readonly SceneEdit[]): SceneDocument => { const next = edits.reduce(applyEdit, d); expect(validateDocument(next, registry).filter((x) => x.severity === 'error')).toEqual([]); return next; };
const drag = async (s: Open, id: string, by: Vec3, start?: Vec3): Promise<Open> => {
  const h = pick(s, id), m = moveTo(s, h, start ?? startOf(s, h), by, 0.1)!;
  return open(after(s.document, 'node' in m ? Object.entries(m.values).map(([param, value]): SceneEdit => ({ op: 'set-param', node: m.node.id, param, value })) : m.edits));
};
const pick = (s: Stagecraft, id: string): Handle => handlesOf(s).find((h) => h.id === id)!;
const near = (a: readonly number[], b: readonly number[], digits = 4): void => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits));
const light = (s: Open, name: string) => s.scene.lights.find((l) => l.name === name)!;

describe('handles', () => {
  it('moves plain shapes and text by their own place', async () => {
    const s = await open({ ...base, nodes: [...base.nodes, { id: 'box', generator: 'shape.box@1', params: { x: 5 } }, { id: 'words', generator: 'shape.text@1' }], output: [...base.output, ref('box', 'scene'), ref('words', 'scene')] });
    for (const id of ['box', 'words']) {
      const next = await drag(s, `object:${id}`, [30, 12, -8]), node = (o: Open): SceneNode => o.document.nodes.find((n) => n.id === id)!;
      near(['x', 'y', 'z'].map((k) => (next.valueOf(node(next), k) as number) - (s.valueOf(node(s), k) as number)), [30, 12, -8]);
      expect(next.document.nodes).toHaveLength(s.document.nodes.length);
    }
  });
  it('finds objects, every light of a rig, and what the camera looks at behind other cameras', async () => {
    const s = await open(base), ids = handlesOf(s).map((h) => h.id);
    expect(ids).toEqual(expect.arrayContaining(['object:orb', 'object:train', 'light:light:key', 'light:light:kicker', 'target:cam']));
    expect(ids).not.toContain('object:light');
    near(pick(s, 'object:orb').at, [10, 40, -5]); near(pick(s, 'target:cam').at, [5, 50, 0]);
  });
  it('moves a thing with a place of its own by its parameters', async () => {
    const s = await drag(await open(base), 'object:orb', [7, 0, -3]);
    expect(s.document.nodes).toHaveLength(base.nodes.length);
    near(pick(s, 'object:orb').at, [17, 40, -8]);
    near(pick(await drag(s, 'target:cam', [0, 5000, 0]), 'target:cam').at, [5, 2000, 0]); // as far as the parameter goes
  });
  it('marks the middle of the picture when an orbit camera looks beside its centre', async () => {
    const s = await open({ ...base, nodes: base.nodes.map((n) => (n.id === 'cam' ? { ...n, params: { targetX: 5, targetRadius: 100, azimuth: 0 } } : n)), shots: [{ ...base.shots[0], camera: ref('cam', 'camera') }] });
    near(pick(s, 'target:cam').at, [105, 50, 0]); near(pick(await drag(s, 'target:cam', [10, 0, 0]), 'target:cam').at, [115, 50, 0]);
  });
  it('puts one node in for anything else, and uses it again', async () => {
    const s = await open(base), from = pick(s, 'object:train').at, once = await drag(s, 'object:train', [100, 0, 20]), twice = await drag(once, 'object:train', [0, 30, 0]);
    expect(twice.document.nodes).toHaveLength(base.nodes.length + 1);
    near(sub(pick(twice, 'object:train').at, from), [100, 30, 20]);
    const train = (x: Open): SceneValue => x.cooked!.outputOf(x.document.output[1]) as SceneValue;
    near(sub(middleOf(train(twice))!, middleOf(train(s))!), [100, 30, 20], 2);
    near(pick(twice, 'object:orb').at, pick(s, 'object:orb').at);
  });
  it('moves one light and leaves the others, and it still faces its subject', async () => {
    const s = await open(base), next = await drag(await drag(s, 'light:light:key', [50, 0, 0]), 'light:light:kicker', [0, 40, 0]);
    near(light(next, 'key').position, add(light(s, 'key').position, [50, 0, 0])); near(light(next, 'key').target, light(s, 'key').target);
    near(light(next, 'kicker').position, add(light(s, 'kicker').position, [0, 40, 0])); near(light(next, 'strip').position, light(s, 'strip').position);
    for (const n of ['key', 'kicker']) near(pick(next, `light:light:${n}`).at, light(next, n).position);
    expect(next.scene.instances).toHaveLength(s.scene.instances.length);
  });
  it('says nothing when nothing changes', async () => {
    const s = await open(base);
    for (const h of handlesOf(s)) expect(moveTo(s, h, startOf(s, h), [0, 0, 0], 0.1)).toBeNull();
  });
  it('takes a moved node out together with its moves, and a move alone puts things back', async () => {
    const s = await open(base), next = await drag(await drag(await drag(s, 'light:light:key', [50, 0, 0]), 'light:light:kicker', [0, 40, 0]), 'object:train', [9, 0, 0]);
    expect(after(next.document, removal(next.document, 'light')).nodes.map((n) => n.id)).toEqual(['orb', 'train', 'cam', 'hand', 'move-train']);
    const back = await open(after(next.document, removal(next.document, 'move-light-key')));
    near(light(back, 'key').position, light(s, 'key').position); near(light(back, 'kicker').position, light(next, 'kicker').position);
    expect(after(base, removal(base, 'orb')).output).toHaveLength(2);
  });
});

describe('a drag in the picture', () => {
  const pose: CameraPose = { position: [300, 400, 900], target: [20, 50, 0], focalLength: 50, fStop: 8 }, q: Vec3 = [60, 80, -40];
  it('keeps the thing under the pointer', () => {
    const a = spotOf(pose, RATIO, q);
    for (const [dx, dy] of [[0.1, 0.05], [-0.2, 0.1], [0, -0.1]]) {
      const by = carry(pose, RATIO, q, dx, dy, 'ground')!, b = spotOf(pose, RATIO, add(q, by));
      expect(by[1]).toBe(0); near([b.x, b.y], [a.x + dx, a.y + dy], 6);
    }
    const up = carry(pose, RATIO, q, 0.03, -0.1, 'raise')!, b = spotOf(pose, RATIO, add(q, up));
    expect([up[0], up[2]]).toEqual([0, 0]); expect(up[1]).toBeGreaterThan(0); expect(b.y).toBeLessThan(a.y - 0.08);
    expect(b.y).toBeGreaterThan(a.y - 0.12);
  });
  it('stops at the horizon and stays calm when the look is level, straight down or away from the thing', () => {
    expect(carry(pose, RATIO, q, 0, -0.9, 'ground')).toBeNull();
    const level: CameraPose = { position: [0, 50, 500], target: [0, 50, 0], focalLength: 50, fStop: 8 }, away = carry(level, RATIO, [0, 50, 0], 0.1, -0.1, 'ground')!;
    expect(away[0]).toBeCloseTo(36, 4); expect(away[1]).toBe(0); expect(away[2]).toBeLessThan(0);
    const down: CameraPose = { position: [0, 500, 0.001], target: [0, 0, 0], focalLength: 50, fStop: 8 };
    expect(carry(down, RATIO, [0, 0, 0], 0, -0.1, 'raise')![1]).toBeGreaterThan(0);
    const behind = carry(level, RATIO, [0, 300, 900], 0.1, 0, 'ground')!;
    expect(behind[0]).toBeGreaterThan(0); expect(behind.every(Number.isFinite)).toBe(true);
  });
  it('keeps marks apart and inside, also in a corner', () => {
    const put: { x: number; y: number }[] = [];
    for (let i = 0; i < 12; i++) put.push(besides({ x: 16, y: 16 }, put, 800, 450));
    expect(put[0]).toEqual({ x: 16, y: 16 });
    put.forEach((a, i) => { expect(Math.min(a.x, a.y)).toBeGreaterThanOrEqual(14); put.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(22)); });
  });
  it('marks what is outside at the nearest edge', () => {
    const inset = { x: 0.02, y: 0.04 }, level: CameraPose = { position: [0, 0, 500], target: [0, 0, 0], focalLength: 50, fStop: 8 };
    expect(markOf(spotOf(level, RATIO, [0, 0, 0]), inset)).toEqual({ x: 0.5, y: 0.5, away: false });
    const right = markOf(spotOf(level, RATIO, [900, 0, 0]), inset), high = markOf(spotOf(level, RATIO, [0, 800, 900]), inset);
    expect(right.away).toBe(true); near([right.x, right.y], [0.98, 0.5]); expect(high.away).toBe(true); near([high.x, high.y], [0.5, 0.04]);
  });
});
