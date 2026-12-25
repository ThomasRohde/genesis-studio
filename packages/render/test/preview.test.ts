import { describe, expect, it } from 'vitest';
import type { InstanceSet, SceneValue, Shape } from '@genesis/sdk';
import { needsTracing, notInPreview } from '../src/frame.ts';

const set = (shape: object, count = 1): InstanceSet => ({ name: 's', shape: shape as Shape, material: { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1 }, count, dynamic: false, sample: () => undefined });
const scene = (instances: InstanceSet[], more: object = {}): SceneValue => ({ instances, lights: [], ...more }) as unknown as SceneValue;
const ball = { kind: 'sphere' }, orb = { kind: 'implicit' }, cloud = { kind: 'traced' };

describe('what the quick preview shows', () => {
  it('draws an implicit shape among other objects, and traces a scene that is made of them', () => { expect(needsTracing(scene([set(ball, 9), set(orb)]))).toBe(false); expect(needsTracing(scene([set(orb), set(ball)]))).toBe(true); });
  it('traces every scene with a shape that it cannot draw', () => { expect(needsTracing(scene([set(ball, 900), set(cloud)]))).toBe(true); });
  it('names what it leaves out', () => {
    expect(notInPreview(scene([set(ball, 9)]))).toBe(''); expect(notInPreview(scene([set(ball, 9)], { beams: [{}], medium: {} }))).toBe('beams of light and haze');
    expect(notInPreview(scene([set(cloud)], { beams: [{}], medium: {} }))).toBe('');
  });
});
