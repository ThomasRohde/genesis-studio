import { describe, expect, it } from 'vitest';
import type { InstanceSet, Shape } from '@genesis/sdk';
import { sameSet } from '../src/alike.ts';
import { environmentWgsl } from '../src/pathtracer.wgsl.ts';

const mesh = (key: string): Shape => ({ kind: 'mesh', key, positions: new Float32Array(9), normals: new Float32Array(9), indices: new Uint32Array(3) });
const set = (more: Partial<InstanceSet> = {}, x = 0): InstanceSet => ({ name: 'floor', shape: mesh('a'), material: { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1, finish: { program: { id: 'f', wgsl: 'fn f() {}' }, a: [1, 2, 3, 4] } }, count: 1, dynamic: false, sample: (_t, out, o) => { out.set([1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0], o); }, ...more });

describe('objects that a generator makes again while its lamps move', () => {
  it('are the same as before when nothing about them changed', () => { expect(sameSet(set(), set())).toBe(true); });
  it('are new when the shape, the material, the place or the number changed', () => {
    const m = set().material;
    for (const other of [set({ shape: mesh('b') }), set({}, 1), set({ count: 2 }), set({ material: { ...m, roughness: 0.5 } }), set({ material: { ...m, coat: 1 } }), set({ material: { ...m, finish: { ...m.finish!, a: [1, 2, 3, 5] } } }), set({ shape: { kind: 'sphere' } })]) expect(sameSet(set(), other)).toBe(false);
  });
  it('are only trusted to be the same object when they move or own buffers', () => {
    const moves = set({ dynamic: true }), traced = { kind: 'traced', storage: [{}] } as unknown as Shape;
    expect(sameSet(moves, moves)).toBe(true); expect(sameSet(moves, set({ dynamic: true }))).toBe(false);
    expect(sameSet(set({ shape: traced }), set({ shape: { ...traced } as Shape }))).toBe(false);
  });
});

describe('surroundings', () => {
  it('may be written with or without numbers beside the text', () => {
    expect(environmentWgsl({ wgsl: 'fn environment(d: vec3f) -> vec3f { return d; }' })).toContain('return environment(d);');
    expect(environmentWgsl({ wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.xyz; }' })).toContain('return environment(d, a, b);');
  });
});
