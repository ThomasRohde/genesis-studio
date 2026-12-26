import { describe, expect, it } from 'vitest';
import type { InstanceSet, SceneValue, Shape } from '@genesis/sdk';
import { needsTracing, notInPreview, standsIn } from '../src/frame.ts';

const set = (shape: object, count = 1): InstanceSet => ({ name: 's', shape: shape as Shape, material: { name: 'm', baseColor: [1, 1, 1], metallic: 0, roughness: 1 }, count, dynamic: false, sample: () => undefined });
const scene = (instances: InstanceSet[], more: object = {}): SceneValue => ({ instances, lights: [], ...more }) as unknown as SceneValue;
const ball = { kind: 'sphere' }, orb = { kind: 'implicit' }, cloud = { kind: 'traced' };

describe('what the quick preview shows', () => {
  it('draws an implicit shape among other objects, and traces a scene that is made of them', () => { expect(needsTracing(scene([set(ball, 9), set(orb)]))).toBe(false); expect(needsTracing(scene([set(orb), set(ball)]))).toBe(true); });
  it('lets flat water stand in for a sea whose waves must be traced, also when a small splash is missing, but not when a coast is', () => {
    const box = (min: readonly number[], max: readonly number[]): typeof cloud => ({ ...cloud, min, max }) as unknown as typeof cloud, sea = box([-9000, -30, -9000], [9000, 40, 9000]), land = box([-9000, -30, -9000], [9000, 4000, 9000]);
    expect(standsIn(scene([set(ball), set(sea)]))).toBe('waves'); expect(standsIn(scene([set(sea)]))).toBe('waves');
    expect(standsIn(scene([set(sea), set(box([-900, -90, -400], [900, 700, 400]))]))).toBe('parts'); expect(standsIn(scene([set(box([-900, -90, -400], [900, 700, 400]))]))).toBe(false);
    expect(standsIn(scene([set(sea), set(land)]))).toBe(false); expect(standsIn(scene([set(ball)]))).toBe(false); expect(standsIn(scene([set(box([-9000, 10, -9000], [9000, 40, 9000]))]))).toBe(false);
  });
  it('traces every scene with a shape that it cannot draw', () => { expect(needsTracing(scene([set(ball, 900), set(cloud)]))).toBe(true); });
  it('names what it leaves out', () => {
    expect(notInPreview(scene([set(ball, 9)]))).toBe(''); expect(notInPreview(scene([set(ball, 9)], { beams: [{}], medium: {} }))).toBe('beams of light and haze');
    expect(notInPreview(scene([set(cloud)], { beams: [{}], medium: {} }))).toBe('');
  });
});
