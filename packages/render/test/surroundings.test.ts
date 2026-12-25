import { describe, expect, it } from 'vitest';
import type { Environment, Medium, SceneValue } from '@genesis/sdk';
import { surroundingsAt } from '../src/index.ts';
import { hasSoft, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';

const plain: Environment = { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.xyz; }' };
const soft: Environment = { wgsl: `${plain.wgsl}\nfn environment_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return b.xyz; }` };
const fog: Medium = { program: { id: 'fog', wgsl: 'fn fog(p: vec3f, a: vec4f, b: vec4f) -> f32 { return 0.1; }' }, albedo: [1, 1, 1] };
const text = (e: Environment, m?: Medium): string => pathTracerWgsl([], e, [], [], m);

describe('surroundings', () => {
  it('may move with the time', () => {
    const scene: SceneValue = { kind: 'scene', instances: [], lights: [], environment: { wgsl: '', a: (t) => [t, 0, 0, 1], b: [1, 2, 3, 4] } };
    expect(surroundingsAt(scene, 2)).toEqual([[2, 0, 0, 1], [1, 2, 3, 4]]);
    expect(surroundingsAt({ ...scene, environment: undefined }, 2)).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
  });
  it('are asked for soft light only when they have it', () => {
    expect([hasSoft(plain), hasSoft(soft)]).toEqual([false, true]);
    expect(text(plain)).not.toContain('_soft'); expect(text(soft)).toContain('fn surroundings_soft');
  });
  it('light a fog only when it asks for it', () => {
    expect(text(plain, { ...fog, sky: false })).toBe(text(plain, fog)); expect(text(plain, { ...fog, sky: true })).not.toBe(text(plain, fog));
  });
});
