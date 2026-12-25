import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRandom, xform, type AreaLight, type InstanceSet, type Material, type SceneValue } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { LEAF } from '../src/bvh.ts';
import { PathTracer } from '../src/pathtracer.ts';

// A device that only remembers what is written to its buffers. The tests look at what the shader would find in them.
interface Memory { label: string; data: Uint8Array }
const written: { label: string; bytes: number }[] = [];
function standIn(): Gpu {
  const make = (label: string, size: number): Memory => ({ label, data: new Uint8Array(size) }), nothing = (): object => ({});
  const queue = { writeBuffer: (b: Memory, at: number, from: Float32Array | ArrayBuffer, first = 0, n?: number) => {
    const f = from instanceof ArrayBuffer ? new Uint8Array(from) : new Uint8Array(from.buffer, from.byteOffset + first * 4, (n ?? from.length - first) * 4);
    b.data.set(f, at); written.push({ label: b.label, bytes: f.length });
  } };
  return {
    device: { limits: { maxStorageBuffersPerShaderStage: 16 }, queue, createBindGroupLayout: nothing, createPipelineLayout: nothing },
    compute: async () => ({}), free: () => {}, buffer: (label: string, size: number) => make(label, size),
    storage: (label: string, x: number | Float32Array) => { const m = make(label, typeof x === 'number' ? x : x.byteLength); if (typeof x !== 'number') m.data.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)); return m; },
  } as unknown as Gpu;
}
interface Inside { static_: { nodes: Memory; table: Memory }; pose(t: number): void }
const floats = (m: Memory): Float32Array => new Float32Array(m.data.buffer);

/** Centres of the balls that a walk through the whole tree meets, each of which must lie inside all boxes above it. */
function walk(tracer: PathTracer): string[] {
  const { nodes, table } = (tracer as unknown as Inside).static_, n = floats(nodes), bits = new Uint32Array(n.buffer), f = floats(table), met: string[] = [];
  const visit = (node: number, lo: number[], hi: number[]): void => {
    for (const s of [0, 8]) {
      const o = node * 16 + s, r = bits[o + 3], a = [0, 1, 2].map((k) => Math.max(lo[k], n[o + k])), b = [0, 1, 2].map((k) => Math.min(hi[k], n[o + 4 + k]));
      if (!(r & LEAF)) { visit(r, a, b); continue; }
      for (let i = r & 0xffffff; i < (r & 0xffffff) + ((r >>> 24) & 0x3f); i++) {
        // The rows hold the inverse of a shift and a scale.
        const size = 1 / f[i * 16], c = [0, 1, 2].map((k) => -f[i * 16 + k * 4 + 3] * size);
        for (let k = 0; k < 3; k++) { expect(c[k] - size).toBeGreaterThan(a[k] - 1e-3); expect(c[k] + size).toBeLessThan(b[k] + 1e-3); }
        met.push(c.map((x) => x.toFixed(2)).join(' '));
      }
    }
  };
  visit(0, [-1e30, -1e30, -1e30], [1e30, 1e30, 1e30]);
  return met.sort();
}
const grey: Material = { name: 'grey', baseColor: [0.5, 0.5, 0.5], metallic: 0, roughness: 0.5 };
const balls = (name: string, places: readonly (readonly number[])[], moves?: number): InstanceSet => ({
  name, shape: { kind: 'sphere' }, material: { ...grey, name }, count: places.length, dynamic: moves !== undefined,
  sample: (t: number, out: Float32Array, at: number) => places.forEach((p, i) => out.set(xform().translate(p[0] + (moves ?? 0) * t, p[1], p[2]).scale(0.5, 0.5, 0.5).m, at + i * 12)),
}) as unknown as InstanceSet;
const scatter = (n: number, seed: number): number[][] => { const r = createRandom(seed); return Array.from({ length: n }, () => [r.range(-50, 50), r.range(0, 5), r.range(-50, 50)]); };
const scene = (instances: InstanceSet[], lights: AreaLight[] = []): SceneValue => ({ kind: 'scene', instances, lights }) as SceneValue;
const names = (places: readonly (readonly number[])[], dx = 0): string[] => places.map((p) => [p[0] + dx, p[1], p[2]].map((x) => x.toFixed(2)).join(' ')).sort();

describe('placing a scene for the path tracer', () => {
  beforeAll(() => { vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 }); vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, COPY_DST: 8 }); });
  afterAll(() => { vi.unstubAllGlobals(); });
  const trees = scatter(1500, 1), bead = [[0, 9, 0]];
  it('keeps the tree over a crowd while something else moves and the scene is replaced', async () => {
    const tracer = new PathTracer(standIn()), t = tracer as unknown as Inside, crowd = balls('trees', trees);
    await tracer.prepare(scene([crowd, balls('bead', bead, 3)])); t.pose(0);
    expect(walk(tracer)).toEqual([...names(trees), ...names(bead)].sort());
    written.length = 0; t.pose(2);
    expect(walk(tracer)).toEqual([...names(trees), ...names(bead, 6)].sort());
    expect(written.reduce((n, w) => n + w.bytes, 0)).toBeLessThan(400);   // only the bead goes to the GPU again
    await tracer.prepare(scene([crowd, balls('bead', bead, 3), balls('stone', [[4, 4, 4]])])); t.pose(1);
    expect(walk(tracer)).toEqual([...names(trees), ...names(bead, 3), '4.00 4.00 4.00'].sort());
  });
  it('sorts again when the crowd is another one or has other numbers', async () => {
    const tracer = new PathTracer(standIn()), t = tracer as unknown as Inside, crowd = balls('trees', trees), others = scatter(1300, 2);
    for (const [sets, all] of [[[crowd], names(trees)], [[balls('stone', [[4, 4, 4]]), crowd], ['4.00 4.00 4.00', ...names(trees)]], [[balls('others', others)], names(others)], [[balls('few', bead)], names(bead)], [[crowd], names(trees)]] as const) {
      await tracer.prepare(scene([...sets])); t.pose(0);
      expect(walk(tracer)).toEqual([...all].sort());
    }
  });
  it('lets go of the last crowd in a scene without one', async () => {
    const tracer = new PathTracer(standIn()), t = tracer as unknown as Inside & { crowdTree: unknown };
    await tracer.prepare(scene([balls('trees', trees), balls('bead', bead, 3)])); t.pose(0); expect(t.crowdTree).not.toBeNull();
    await tracer.prepare(scene([balls('few', bead)])); t.pose(0); expect(t.crowdTree).toBeNull();
  });
  it('refuses a tree that is deeper than the stack of the shader', async () => {
    // Each ball is twelve times nearer to the middle than the one before, so every split takes off only one.
    const line = Array.from({ length: 40 }, (_, i) => [1e30 * 12.01 ** -i, 0, 0]), deep = new PathTracer(standIn()), flat = new PathTracer(standIn());
    await deep.prepare(scene([balls('line', line)]));
    expect(() => (deep as unknown as Inside).pose(0)).toThrow(/levels deep/);
    await flat.prepare(scene([balls('trees', trees), balls('bead', bead, 3)])); (flat as unknown as Inside).pose(0);
    expect(flat.stats.topLevels).toBeGreaterThan(8); expect(flat.stats.topLevels).toBeLessThan(25);
  });
});
