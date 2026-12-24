import { describe, expect, it } from 'vitest';
import { defineScene, recut, ref, type SceneNode } from '../src/index.ts';

const camera = (id: string, from?: string): SceneNode => ({ id, generator: 'camera.x@1', ...(from ? { inputs: { camera: ref(from, 'camera') } } : {}) });
const track = (node: string) => ({ node, param: 'a', keys: [{ t: 0, value: 1 }] });
const scene = defineScene({
  name: 'wide', title: 'Wide', seed: 3, duration: 9, fps: 24, loop: true, grade: { bloom: 0.3 },
  nodes: [{ id: 'thing', generator: 'thing@1' }, camera('base'), camera('shake', 'base'), camera('other'), camera('shared')],
  output: [ref('thing', 'scene')], tracks: [track('thing'), track('base'), track('other')],
  shots: [{ id: 'one', start: 0, end: 4, camera: ref('shake', 'camera') }, { id: 'two', start: 4, end: 7, camera: ref('other', 'camera') }, { id: 'three', start: 7, end: 9, camera: ref('shared', 'camera') }],
});

describe('recut', () => {
  const tall = recut(scene, { name: 'tall', title: 'Tall', aspect: [9, 16], grade: { grain: 0 }, shots: { one: (a, b) => ({ nodes: [camera('low'), camera('last', 'low')], tracks: [{ node: 'low', param: 'a', keys: [{ t: a, value: 0 }, { t: b, value: 1 }] }] }) } });
  it('films a named shot with its new camera, at the times of the scene', () => {
    expect(tall.shots).toEqual([{ ...scene.shots[0], camera: ref('last', 'camera') }, scene.shots[1], scene.shots[2]]);
    expect(tall.tracks!.at(-1)!.keys.map((k) => k.t)).toEqual([0, 4]);
    expect(tall).toMatchObject({ name: 'tall', aspect: [9, 16], seed: 3, duration: 9, loop: true, grade: { bloom: 0.3, grain: 0 } });
  });
  it('leaves out cameras that nobody uses, with their tracks, and keeps the rest', () => {
    expect(tall.nodes.map((n) => n.id)).toEqual(['thing', 'other', 'shared', 'low', 'last']);
    expect(tall.tracks!.map((t) => t.node)).toEqual(['thing', 'other', 'low']);
  });
  it('may give the new camera the name of the old one', () => {
    const r = recut(scene, { name: 'n', title: 'n', shots: { two: () => ({ nodes: [camera('other')] }) } });
    expect(r.nodes.filter((n) => n.id === 'other')).toHaveLength(1); expect(r.tracks!.map((t) => t.node)).toEqual(['thing', 'base']);
  });
  it('puts its own keys in the place of those for the same parameter, and leaves the others', () => {
    const own = [{ node: 'thing', param: 'a', keys: [{ t: 0, value: 5 }] }, { node: 'thing', param: 'b', keys: [{ t: 0, value: 6 }] }];
    const r = recut(scene, { name: 'n', title: 'n', shots: {}, tracks: own });
    expect(r.tracks!.filter((t) => t.node === 'thing')).toEqual(own); expect(r.tracks!.map((t) => t.node)).toEqual(['base', 'other', 'thing', 'thing']);
    expect(() => recut(scene, { name: 'n', title: 'n', shots: {}, tracks: [{ node: 'lamp', param: 'a', keys: [{ t: 0, value: 1 }] }] })).toThrow('"wide" has no node "lamp"');
  });
  it('refuses a shot that the scene does not have, and leaves the scene as it was', () => {
    expect(() => recut(scene, { name: 'n', title: 'n', shots: { four: () => ({ nodes: [camera('x')] }) } })).toThrow('"wide" has no shot "four". It has "one", "two", "three"');
    expect(scene.nodes).toHaveLength(5);
  });
});
