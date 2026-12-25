import { describe, expect, it } from 'vitest';
import type { TracedShape } from '@genesis/sdk';
import { DEFAULT_ENVIRONMENT, pathTracerWgsl, tracedBuffers } from '../src/pathtracer.wgsl.ts';
import { lightTracerWgsl } from '../src/lighttracer.wgsl.ts';

const buffer = (): GPUBuffer => ({}) as GPUBuffer;
const shape = (id: string, ...storage: [name: string, type: string, buffer: GPUBuffer][]): TracedShape => ({
  kind: 'traced', min: [0, 0, 0], max: [1, 1, 1], program: { id, wgsl: `fn ${id}() -> f32 { return ${storage.map(([name]) => `${id}_${name}[0] + ${id}_${name}_other`).join(' + ')}; }` },
  storage: storage.map(([name, type, b]) => ({ name, type, buffer: b })),
});
const bound = (code: string): number => [...code.matchAll(/var<storage/g)].length;

/** What WebGPU promises on every computer. A device may offer more, and many offer only 10. */
const PROMISED = 8;
describe('storage buffers of the path tracer', () => {
  it('leave room for a simulation on every computer', () => {
    const cloud = shape('cloud', ['nodes', 'u32', buffer()], ['bodies', 'vec4f', buffer()], ['state', 'f32', buffer()]);
    expect(bound(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [cloud]))).toBeLessThanOrEqual(PROMISED);
    expect(bound(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { maps: true, holes: true }))).toBeLessThanOrEqual(PROMISED);
    expect(bound(lightTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, false))).toBeLessThanOrEqual(PROMISED);
  });
  it('are bound once when several shapes read the same one', () => {
    const field = buffer(), blocks = buffer(), a = shape('la', ['field', 'u32', field], ['blocks', 'vec2f', blocks]), b = shape('lb', ['field', 'u32', field], ['blocks', 'vec2f', blocks]);
    expect(tracedBuffers([a, b]).map((x) => x.names)).toEqual([['la_field', 'lb_field'], ['la_blocks', 'lb_blocks']]);
    const code = pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [a, b]);
    expect(code).toContain('fn lb() -> f32 { return la_field[0] + lb_field_other + la_blocks[0] + lb_blocks_other; }');   // only the name of the buffer changes
    expect(code).not.toMatch(/\blb_field\b/);
  });
  it('stay apart when they are read as different types', () => {
    const one = buffer();
    expect(tracedBuffers([shape('a', ['x', 'u32', one]), shape('b', ['x', 'f32', one])])).toHaveLength(2);
  });
});
