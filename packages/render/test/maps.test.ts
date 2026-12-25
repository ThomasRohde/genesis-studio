import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InstanceSet, MapImage, Material, MeshData, SceneValue } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { Atlas, mapPlan, mapRoom, MapStore, trianglePlaces } from '../src/maps.ts';
import { MAPS_WGSL } from '../src/maps.wgsl.ts';
import { lightTracerWgsl } from '../src/lighttracer.wgsl.ts';
import { DEFAULT_ENVIRONMENT, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';
import { PathTracer } from '../src/pathtracer.ts';

const image = (key: string, width = 4, height = width): MapImage => ({ key, type: 'image/png', bytes: new Uint8Array(1), width, height });
const plain: Material = { name: 'plain', baseColor: [1, 1, 1], metallic: 0, roughness: 0.5 };
/** Two triangles whose places on an image are the numbers of their corners. */
const sheet = (key: string, uvs = true, shift = 0): MeshData => ({ kind: 'mesh', key, positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 50, 0, 0, 51, 0, 0, 51, 1, 0]), normals: new Float32Array(18).map((_, i) => (i % 3 === 2 ? 1 : 0)), indices: new Uint32Array([3, 4, 5, 0, 1, 2]), ...(uvs ? { uvs: new Float32Array(12).map((_, i) => shift + Math.floor(i / 2) + (i % 2) / 2) } : {}) });
const put = (shape: MeshData, material: Material): InstanceSet => ({ name: material.name, shape, material, count: 1, dynamic: false, sample: (_t: number, out: Float32Array, at: number) => { out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], at); } });
const scene = (...instances: InstanceSet[]): SceneValue => ({ kind: 'scene', instances, lights: [] });
const texels = (n: number): number => { let sum = 0; for (; n >= 1; n >>= 1) sum += n * n; return sum; };

describe('images of materials', () => {
  it('leave the shaders of every other scene as they are', () => {
    const kernels = (o: object): string => pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, o) + lightTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, false, false, 'maps' in o, 'holes' in o);
    const without = kernels({}), some = kernels({ maps: true }), holes = kernels({ maps: true, holes: true });
    expect(/\bmaps\b|\bplaces\b|\bmap_|\bdress\b|is_hole|undefined/.test(without)).toBe(false); expect(without.includes('let m = mat_at(it.material)')).toBe(true);
    // The other scenes lose nothing either: every line of theirs is still there, apart from the two that images change.
    const lines = new Set(some.split('\n').map((l) => l.trim())), gone = [...new Set(without.split('\n').map((l) => l.trim()))].filter((l) => !lines.has(l));
    expect(gone).toHaveLength(5); for (const l of gone) expect(l).toMatch(/let m = mat_at\(it\.material\)|^return Mat\(|^fn mat_at\(/);
    expect([some.includes('fn dress('), some.includes('is_hole')]).toEqual([true, false]); expect(holes.match(/is_hole\(inst_at/g)).toHaveLength(2);
    expect(MAPS_WGSL).not.toContain('/**');
  });
  it('lie on the card once, for colours and for numbers apart', () => {
    const a = image('a', 8), m: Material = { ...plain, maps: { base: { image: a }, emission: { image: { ...a } }, surface: { image: a }, normal: { image: image('n', 16) } } };
    const p = mapPlan(scene(put(sheet('s'), m), put(sheet('t'), { ...m, name: 'again' })))!;
    expect(p.images.map((i) => [i.image.key, i.light])).toEqual([['a', true], ['a', false], ['n', false]]); expect(p.smaller).toBe(0);
    expect(p.bytes).toBe((2 * texels(8) + texels(16) + 3 * 4) * 4);
    expect(mapPlan(scene(put(sheet('s', false), m), put(sheet('t'), plain)))).toBeNull();
  });
  it('get smaller until they fit, the largest first', () => {
    const many = Array.from({ length: 30 }, (_, i) => put(sheet(`s${i}`), { ...plain, maps: { base: { image: image(`i${i}`, 2048) } } })), little = put(sheet('l'), { ...plain, maps: { base: { image: image('l', 64) } } }), p = mapPlan(scene(...many, little))!;
    expect(p.bytes).toBeLessThanOrEqual(mapRoom()); expect(p.smaller).toBeGreaterThan(0); expect(p.smaller).toBeLessThan(30);
    expect(new Set(p.images.map((i) => i.width))).toEqual(new Set([1024, 2048, 64])); expect(mapPlan(scene(...many, little))).toEqual(p);
    expect(mapPlan(scene(put(sheet('w'), { ...plain, maps: { base: { image: image('w', 2048, 1) } } })), 200)!.images[0]).toMatchObject({ width: 16, height: 1 });
  });
  it('find the places of each triangle in the order of the tree', () => {
    const s = sheet('s'); expect([...trianglePlaces(s.uvs!, s.indices, new Uint32Array([1, 0]))]).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5]);
  });
});

describe('images in the path tracer', () => {
  beforeAll(() => { vi.stubGlobal('GPUShaderStage', { COMPUTE: 4 }); vi.stubGlobal('GPUBufferUsage', { UNIFORM: 64, COPY_DST: 8 }); });
  afterAll(() => { vi.unstubAllGlobals(); });
  interface Memory { label: string; data: Uint8Array }
  const standIn = (limit = 16): { gpu: Gpu; layouts: number[] } => {
    const layouts: number[] = [], make = (label: string, size: number): Memory => ({ label, data: new Uint8Array(size) });
    return { layouts, gpu: {
      device: { limits: { maxStorageBuffersPerShaderStage: limit }, queue: { writeBuffer: () => {} }, createPipelineLayout: () => ({}), createBindGroupLayout: (d: { entries: unknown[] }) => { layouts.push(d.entries.length); return {}; } },
      compute: async () => ({}), free: () => {}, buffer: make,
      storage: (label: string, x: number | Float32Array) => { const m = make(label, typeof x === 'number' ? x : x.byteLength); if (typeof x !== 'number') m.data.set(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)); return m; },
    } as unknown as Gpu };
  };
  type Inside = { static_: Record<'tris' | 'table' | 'places', Memory | undefined>; matsAt: number; lightsAt: number; pose(t: number): void };
  const releases = vi.fn(), keyOf = (s: SceneValue): string => (mapPlan(s)?.images ?? []).map((i) => i.image.key).join();
  const store = (room = 1e9, taken = vi.fn()): MapStore => ({
    room, plan: (s: SceneValue) => { const p = mapPlan(s); return p && { ...p, key: keyOf(s) }; },
    take: async (s: SceneValue) => { taken(releases.mock.calls.length); const p = mapPlan(s); return p && new Atlas(keyOf(s), { size: p.bytes } as GPUBuffer, new Map(p.images.map((i, k) => [`${i.image.key} ${i.light}`, k])), releases); },
  }) as unknown as MapStore;
  const maps = { base: { image: image('a'), wrap: ['clamp', 'mirror'] as const, nearest: true }, normal: { image: image('n'), scale: 0.5 }, cutoff: 0.25 };

  it('stand first among the triangles, and their materials name them', async () => {
    const { gpu, layouts } = standIn(), tracer = new PathTracer(gpu, store()), t = tracer as unknown as Inside, bare = sheet('bare'), seen = sheet('seen', true, 100);
    await tracer.prepare(scene(put(bare, plain), put(seen, { ...plain, name: 'pictured', maps })));
    const places = new Float32Array(t.static_.places!.data.buffer), tris = new Float32Array(t.static_.tris!.data.buffer), mats = new Uint32Array(t.static_.table!.data.buffer).slice(t.matsAt * 4, t.lightsAt * 4), rows = new Float32Array(mats.buffer);
    expect(places).toHaveLength(12); expect(tris).toHaveLength(4 * 12); expect(layouts).toEqual([6, 8]);
    // A corner at x = 0 has the number 0, and one at x = 50 the number 3. Both renderers read them by the number of the triangle.
    for (let i = 0; i < 2; i++) expect(places[i * 6]).toBe(tris[i * 12] < 25 ? 100 : 103);
    expect(mats).toHaveLength(2 * 36); expect([...mats.slice(28, 32)]).toEqual([0, 0, 0, 0]);
    expect([...mats.slice(36 + 28, 36 + 32)]).toEqual([1 | (2 << 16) | (1 << 18) | (1 << 20), 0, 2, 0]); expect([rows[36 + 32], rows[36 + 33]]).toEqual([0.5, 0.25]);
  });
  it('cost nothing where there are none, and go when the scene goes', async () => {
    const { gpu, layouts } = standIn(), tracer = new PathTracer(gpu, store()), t = tracer as unknown as Inside; releases.mockClear();
    await tracer.prepare(scene(put(sheet('seen'), { ...plain, maps }))); expect(releases).not.toHaveBeenCalled();
    await tracer.prepare(scene(put(sheet('bare', false), plain))); expect(releases).toHaveBeenCalledTimes(1);
    expect(t.static_.places).toBeUndefined(); expect(t.lightsAt - t.matsAt).toBe(7); expect(layouts).toEqual([6, 8]);
  });
  it('leave before the next ones come when there is no room for both, and nothing is drawn with them after a failure', async () => {
    const one = scene(put(sheet('seen'), { ...plain, maps })), other = scene(put(sheet('seen'), { ...plain, maps: { base: { image: image('b') } } })), size = mapPlan(one)!.bytes;
    for (const [room, before] of [[1e9, 0], [size, 1]] as const) {
      releases.mockClear(); const taken = vi.fn(), { gpu } = standIn(), tracer = new PathTracer(gpu, store(room, taken)), t = tracer as unknown as { static_: object | null };
      await tracer.prepare(one); await tracer.prepare(other); expect(taken.mock.calls.map((c) => c[0])).toEqual([0, before]); expect(releases).toHaveBeenCalledTimes(1);
      (gpu as unknown as { compute: () => Promise<never> }).compute = () => Promise.reject(new Error('no pipeline'));
      await expect(tracer.prepare(one)).rejects.toThrow('no pipeline'); expect(releases).toHaveBeenCalledTimes(room === size ? 3 : 2); expect(t.static_ === null).toBe(room === size);
    }
  });
  it('count among the buffers that a shader may bind', async () => {
    const tracer = new PathTracer(standIn(6).gpu, store()); await tracer.prepare(scene(put(sheet('bare'), plain)));
    await expect(tracer.prepare(scene(put(sheet('seen'), { ...plain, maps })))).rejects.toThrow('storage buffers'); expect(releases).toHaveBeenCalled();
  });
});
