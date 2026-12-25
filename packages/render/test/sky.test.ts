import { describe, expect, it } from 'vitest';
import type { SurfaceProgram } from '@genesis/sdk';
import { lightTracerWgsl } from '../src/lighttracer.wgsl.ts';
import { DEFAULT_ENVIRONMENT, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';

const plain: SurfaceProgram = { id: 'plain', wgsl: 'fn plain(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).roughness = a.x; }' };
const far: SurfaceProgram = { id: 'far', wgsl: 'fn far(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).sky = smoothstep(a.x, a.y, length((*s).p)); }' };

describe('a finish that lets the sky show through', () => {
  it('changes the kernels of its own scene', () => {
    expect(pathTracerWgsl([plain, far], DEFAULT_ENVIRONMENT)).toContain('beta *= 1.0 - s.sky');
    expect(lightTracerWgsl([far], DEFAULT_ENVIRONMENT, [], [], undefined, false)).toContain('sf.sky');
  });
  it('keeps the share of the sky out of the noise filter while the picture moves', () => {
    expect(pathTracerWgsl([far], DEFAULT_ENVIRONMENT, [], [], undefined, { live: true })).toMatch(/s\.sky \* surroundings[^;]*;\s*if \(bounce == 0u && frame\.live\.z > 0\.5\) \{ l_clean \+= c; \}/);
  });
  it('leaves those of every other scene alone', () => {
    expect(pathTracerWgsl([plain], DEFAULT_ENVIRONMENT)).not.toMatch(/s\.sky/);
    expect(lightTracerWgsl([plain], DEFAULT_ENVIRONMENT, [], [], undefined, false)).not.toMatch(/sf\.sky/);
  });
});
