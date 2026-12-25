import { describe, expect, it } from 'vitest';
import { defineScene, ref, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { applyEdit, withoutEffect } from '@genesis/runtime';

const scene = (): SceneDocument => defineScene({
  name: 'orb', title: 'Orb', seed: 1, duration: 4, fps: 24, loop: true, nodes: [{ id: 'orb', generator: 'implicit.gyroid-orb@1', params: { y: 27, radius: 26 } }, { id: 'cam', generator: 'camera.orbit@1' }],
  output: [ref('orb', 'scene')], shots: [{ id: 'main', start: 0, end: 4, camera: ref('cam', 'camera') }],
  tracks: [{ node: 'orb', param: 'y', keys: [{ t: 0, value: 27, ease: 'smooth' }, { t: 2, value: 41 }, { t: 4, value: 27 }] }],
});
const after = (d: SceneDocument, edits: readonly SceneEdit[]): SceneDocument => edits.reduce(applyEdit, d), codes = (edits: readonly SceneEdit[]): string[] => { const d = scene(); return withoutEffect(d, after(d, edits), edits).map((x) => x.code); };
const y = (d: SceneDocument): unknown => d.tracks?.find((t) => t.param === 'y')?.keys.map((k) => [k.t, k.value]);

describe('values under an animation', () => {
  it('finds a value that would change nothing, and says what does work', () => {
    const d = scene(), edits: SceneEdit[] = [{ op: 'set-param', node: 'orb', param: 'y', value: 31 }], [x] = withoutEffect(d, after(d, edits), edits);
    expect(x).toMatchObject({ severity: 'error', code: 'track.wins' });
    // The edits in the hint can be used as they are.
    const offered = [...x.hint!.matchAll(/\{"op":[^}]+\}/g)].map((m) => JSON.parse(m[0]) as SceneEdit);
    expect(offered.map((e) => y(after(d, [e])))).toEqual([[[0, 31], [2, 45], [4, 31]], [[0, 31], [2, 41], [4, 27]], undefined]);
  });
  it('sees it in the other edits too, and leaves alone what works', () => {
    expect([codes([{ op: 'reset-param', node: 'orb', param: 'y' }]), codes([{ op: 'update-node', node: 'orb', value: { params: { y: 30, radius: 26 } } }]), codes([{ op: 'update-node', node: 'orb', value: { params: {} } }])]).toEqual([['track.wins'], ['track.wins'], ['track.wins']]);
    expect([
      codes([{ op: 'set-param', node: 'orb', param: 'radius', value: 30 }]), codes([{ op: 'update-node', node: 'orb', value: { params: { y: 27, radius: 30 } } }]),
      codes([{ op: 'remove-track', node: 'orb', param: 'y' }, { op: 'set-param', node: 'orb', param: 'y', value: 31 }]),
      codes([{ op: 'set-param', node: 'orb', param: 'y', value: 31 }, { op: 'set-track', value: { node: 'orb', param: 'y', keys: [{ t: 0, value: 31 }] } }]),
    ]).toEqual([[], [], [], []]);
  });
  it('sets a key: a new one, one on the same frame, and the first of an animation', () => {
    const d = scene();
    expect(y(after(d, [{ op: 'set-key', node: 'orb', param: 'y', t: 1, value: 50 }]))).toEqual([[0, 27], [1, 50], [2, 41], [4, 27]]);
    expect(y(after(d, [{ op: 'set-key', node: 'orb', param: 'y', t: 2.01, value: 50 }]))).toEqual([[0, 27], [2, 50], [4, 27]]);
    expect(after(d, [{ op: 'set-key', node: 'orb', param: 'radius', t: 0, value: 20 }]).tracks?.[1]).toEqual({ node: 'orb', param: 'radius', keys: [{ t: 0, value: 20 }] });
  });
  it('moves a whole animation and keeps its shape', () => {
    const d = scene(), moved = after(d, [{ op: 'move-track', node: 'orb', param: 'y', by: 0.1 }]);
    expect(y(moved)).toEqual([[0, 27.1], [2, 41.1], [4, 27.1]]); expect(moved.tracks![0].keys[0].ease).toBe('smooth');
    expect(() => after(d, [{ op: 'move-track', node: 'orb', param: 'radius', by: 1 }])).toThrow('no animation to move'); expect(() => after(d, [{ op: 'move-track', node: 'orb', param: 'y', by: [1, 2, 3] }])).toThrow('does not fit');
  });
});
