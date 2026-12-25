import { describe, expect, it } from 'vitest';
import { applyEdit, validateDocument } from '@genesis/runtime';
import { createLibrary } from '@genesis/library';
import { defineScene, ref, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { adding, connect, film, isShown, readyMaterial, retime, settingFor, show, sourcesFor } from '../src/ui/wiring.ts';

const registry = createLibrary();
const doc = (more: Partial<SceneDocument> = {}): SceneDocument => defineScene({
  name: 'w', title: 'W', seed: 1, duration: 4, fps: 24, loop: false,
  nodes: [{ id: 'light', generator: 'lighting.product-studio@1' }, { id: 'gyroid', generator: 'implicit.gyroid-orb@1' }, { id: 'camera', generator: 'camera.orbit@1' }],
  output: [ref('light', 'scene'), ref('gyroid', 'scene')], shots: [{ id: 'main', start: 0, end: 4, camera: ref('camera', 'camera') }], ...more,
});
const after = (d: SceneDocument, e: readonly SceneEdit[]): SceneDocument => e.reduce(applyEdit, d);
const wrong = (d: SceneDocument): string[] => validateDocument(d, registry).filter((x) => x.severity === 'error').map((x) => `${x.code} ${x.path}`);

describe('connecting generators', () => {
  it('adds every generator of the library so that the scene still works', () => {
    for (const { id } of registry.list()) {
      const d = doc(), a = adding(d, registry, registry.resolve(id), 'gyroid', 'main'), next = after(d, a.edits);
      expect(wrong(next), id).toEqual([]);
      if (Object.values(registry.resolve(id).outputs).some((o) => o.type === 'scene')) expect(isShown(next, a.id), id).toBe(true);
    }
  });
  it('every place for a material leads to the ready ones', () => {
    let with_ = 0, without = 0;
    for (const { id } of registry.list()) {
      const g = registry.resolve(id);
      for (const [port, p] of Object.entries(g.inputs)) if (p.type === 'material' && !p.many) {
        if (settingFor(g, port)) { with_++; continue; }
        const d = doc(), a = adding(d, registry, g, null, 'main'), next = after(d, a.edits), r = readyMaterial(next, registry, a.id, port), done = after(next, r.edits);
        without++; expect(wrong(done), id).toEqual([]); expect(done.nodes.find((n) => n.id === a.id)!.inputs![port]).toMatchObject({ node: r.id });
        expect(done.nodes.length).toBe(next.nodes.length + 1); expect(done.output).toEqual(next.output);
      }
    }
    expect(with_).toBeGreaterThan(4); expect(without).toBeGreaterThan(1);
    expect(settingFor(registry.resolve('shape.sphere'), 'material')).toBe('material'); expect(settingFor(registry.resolve('scene.move'), 'scene')).toBeUndefined();
  });
  it('a camera that changes another one films the shot', () => {
    const d = doc(), a = adding(d, registry, registry.resolve('camera.handheld'), null, 'main'), next = after(d, a.edits);
    expect(next.shots[0].camera.node).toBe(a.id); expect(a.to).toEqual(['Orbit camera']);
  });
  it('what a node needs comes along when the scene does not have it', () => {
    const d = doc(), a = adding(d, registry, registry.resolve('world.forest'), null, 'main'), next = after(d, a.edits);
    expect(a.also).toHaveLength(1); expect(next.nodes.length).toBe(d.nodes.length + 2);
    const b = adding(next, registry, registry.resolve('world.forest'), null, 'main');
    expect(b.also).toEqual([]);
  });
  it('a scene that goes into another node is not drawn twice, and comes back', () => {
    const d = doc({ nodes: [...doc().nodes, { id: 'other', generator: 'implicit.gyroid-orb@1' }, { id: 'move', generator: 'scene.move@1', inputs: { scene: ref('light', 'scene') } }], output: [ref('move', 'scene'), ref('gyroid', 'scene'), ref('other', 'scene')] });
    expect(wrong(d)).toEqual([]);
    const next = after(d, connect(d, registry, 'move', 'scene', ref('gyroid', 'scene')));
    expect(next.output.map((o) => o.node)).toEqual(['move', 'other', 'light']);
    const back = after(next, connect(next, registry, 'move', 'scene', ref('light', 'scene')));
    expect(back.output.map((o) => o.node)).toEqual(['move', 'other', 'gyroid']);
  });
  it('offers nothing that would make a circle', () => {
    const d = doc({ nodes: [...doc().nodes, { id: 'a', generator: 'scene.move@1', inputs: { scene: ref('gyroid', 'scene') } }, { id: 'b', generator: 'scene.move@1', inputs: { scene: ref('a', 'scene') } }] });
    expect(sourcesFor(d, registry, 'a', 'scene').map((x) => x.ref.node)).toEqual(['light', 'gyroid']);
    expect(sourcesFor(d, registry, 'b', 'scene').map((x) => x.ref.node)).toEqual(['light', 'gyroid', 'a']);
  });
  it('shows, hides, and never leaves an empty picture', () => {
    const d = doc(), one = after(d, show(d, registry, 'light', false)!);
    expect(one.output.map((o) => o.node)).toEqual(['gyroid']);
    expect(show(one, registry, 'gyroid', false)).toBeNull();
    expect(after(one, show(one, registry, 'light', true)!).output).toHaveLength(2);
    expect(show(d, registry, 'camera', true)).toBeNull();
  });
  it('films a shot with another camera', () => { const d = doc({ nodes: [...doc().nodes, { id: 'two', generator: 'camera.orbit@1' }] }); expect(after(d, film(d, 'main', ref('two', 'camera'))).shots[0].camera.node).toBe('two'); });
});

describe('length and frame rate', () => {
  const d = doc({
    shots: [{ id: 'a', start: 0, end: 2, camera: ref('camera', 'camera') }, { id: 'b', start: 2, end: 4, camera: ref('camera', 'camera') }],
    tracks: [{ node: 'camera', param: 'azimuth', keys: [{ t: 0, value: 0 }, { t: 1 / 24, value: 5 }, { t: 4, value: 90 }] }],
  });
  const spans = (x: SceneDocument): number[][] => x.shots.map((s) => [s.start, s.end]);
  it('the last shot fills a longer scene, and keys stay', () => { const x = after(d, retime(d, { duration: 6 })); expect(spans(x)).toEqual([[0, 2], [2, 6]]); expect(x.tracks).toEqual(d.tracks); expect(wrong(x)).toEqual([]); });
  it('a shorter scene loses shots that begin after its end', () => { expect(spans(after(d, retime(d, { duration: 1.5 })))).toEqual([[0, 1.5]]); });
  it('stretches shots and keys together', () => {
    const x = after(d, retime(d, { duration: 8, stretch: true }));
    expect(spans(x)).toEqual([[0, 4], [4, 8]]); expect(x.tracks![0].keys.map((k) => +k.t.toFixed(4))).toEqual([0, +(2 / 24).toFixed(4), 8]);
  });
  it('lands on whole frames, with keys in order', () => {
    for (const fps of [24, 25, 30, 50, 60, 10]) for (const duration of [4, 3.333, 0.01]) for (const stretch of [true, false]) {
      const x = after(d, retime(d, { fps, duration, stretch })), whole = (t: number): number => Math.abs(t * fps - Math.round(t * fps));
      expect(wrong(x)).toEqual([]);
      for (const t of [x.duration, ...spans(x).flat(), ...x.tracks![0].keys.map((k) => k.t)]) expect(whole(t)).toBeLessThan(1e-6);
    }
  });
});
