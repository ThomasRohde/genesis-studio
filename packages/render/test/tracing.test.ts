import { describe, expect, it } from 'vitest';
import type { InstanceSet, SceneValue } from '@genesis/sdk';
import { needsTracing } from '../src/index.ts';

const scene = (...sets: [kind: string, count: number][]): SceneValue => ({ kind: 'scene', lights: [], instances: sets.map(([kind, count]) => ({ shape: { kind }, count }) as unknown as InstanceSet) });

describe('needsTracing', () => {
  it('leaves scenes of meshes and spheres to the raster preview', () => {
    expect(needsTracing(scene())).toBe(false);
    expect(needsTracing(scene(['mesh', 1], ['sphere', 400]))).toBe(false);
  });
  it('traces implicit shapes only when hardly anything stands beside them', () => {
    expect(needsTracing(scene(['implicit', 1], ['sphere', 3]))).toBe(true);
    expect(needsTracing(scene(['implicit', 1], ['mesh', 12]))).toBe(false);
  });
  it('traces simulations and landscapes in any company', () => {
    expect(needsTracing(scene(['traced', 1]))).toBe(true);
    expect(needsTracing(scene(['traced', 1], ['mesh', 9000]))).toBe(true);
  });
});
