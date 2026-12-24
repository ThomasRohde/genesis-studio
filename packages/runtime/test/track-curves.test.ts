import { describe, expect, it } from 'vitest';
import { defineGenerator, defineScene, GeneratorRegistry, p, ref, type Ease, type ParamValue } from '@genesis/sdk';
import { validateDocument } from '../src/index.ts';

const camera = defineGenerator({
  id: 'test.camera', version: '1.0.0', category: 'camera', title: 'c', summary: 's', temporal: 'closed-form',
  params: { x: p.float(0, { min: 0, max: 10, live: true }), at: p.vec3([0, 0, 0], { min: -1, max: 1, live: true }), tint: p.color([1, 1, 1], { live: true }), on: p.bool(true, { live: true }) },
  inputs: {}, outputs: { camera: { type: 'camera' }, scene: { type: 'scene' } },
  cook: () => { throw new Error('unused'); },
});
const registry = new GeneratorRegistry().register(camera);
const codes = (param: string, a: ParamValue, b: ParamValue, ease: Ease): string[] => validateDocument(defineScene({
  name: 't', title: 't', seed: 1, duration: 2, fps: 24, loop: false, nodes: [{ id: 'cam', generator: 'test.camera' }], output: [ref('cam', 'scene')],
  shots: [{ id: 'a', start: 0, end: 2, camera: ref('cam', 'camera') }], tracks: [{ node: 'cam', param, keys: [{ t: 0, value: a, ease }, { t: 1, value: b }] }],
}), registry).map((d) => d.code);

describe('curves in tracks', () => {
  it('accepts overshoot inside the range and refuses it outside', () => {
    expect(codes('x', 2, 6, [0.4, -0.3, 0.6, 1.3])).toEqual([]);
    expect(codes('x', 0, 6, [0.4, -0.3, 0.6, 1.3])).toEqual(['track.overshoot']);
    expect(codes('at', [0, 0, 0], [0, 0, 1], [0.4, 0, 0.6, 1.6])).toEqual(['track.overshoot']);
    expect(codes('tint', [0, 1, 1], [1, 1, 1], [0.4, -1, 0.6, 1])).toEqual(['track.overshoot']);
  });
  it('refuses handles outside the segment, and leaves switches alone', () => {
    expect(codes('x', 2, 6, [1.2, 0, 0.6, 1])).toEqual(['track.ease']);
    expect(codes('x', 2, 6, [0.2, NaN, 0.6, 1])).toEqual(['track.ease']);
    expect(codes('on', true, false, [0.4, -1, 0.6, 2])).toEqual([]);
  });
});
