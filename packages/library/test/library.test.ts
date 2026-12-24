import { describe, expect, it } from 'vitest';
import { inspectMesh } from '@genesis/geometry';
import { Cooker } from '@genesis/runtime';
import { add, createRandom, cross, defineScene, GenesisError, length, ref, resolveParams, scale, sub, varyParams, type AnyGenerator, type InstanceSet, type MeshData, type ParamValue, type SceneDocument, type SceneValue, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import * as library from '../src/index.ts';

const registry = library.createLibrary(), all = registry.list();
/** Those that cook without a GPU and without other nodes. The shader check in tools/ covers the rest. */
const alone = all.filter((g) => !g.requires?.gpu && Object.values(g.inputs).every((i) => i.optional || i.many) && Object.values(g.outputs).some((o) => o.type === 'scene'));
const documentOf = (g: AnyGenerator, params: Record<string, ParamValue>): SceneDocument => defineScene({
  name: 'x', title: 'x', seed: 1, duration: 12, fps: 24, loop: true, nodes: [{ id: 'a', generator: g.id, params }, { id: 'c', generator: 'camera.orbit' }],
  output: Object.entries(g.outputs).filter(([, o]) => o.type === 'scene').map(([name]) => ref('a', name)), shots: [{ id: 's', start: 0, end: 12, camera: ref('c', 'camera') }],
});
const cook = async (g: AnyGenerator, params: Record<string, ParamValue> = {}): Promise<SceneValue> => (await new Cooker(registry).cook(documentOf(g, params))).scene;
const placed = (s: InstanceSet, t: number): Float32Array => { const out = new Float32Array(s.count * 12); s.sample(t, out, 0); return out; };

/**
 * Area of the holes in a surface. Edges without a partner are joined into loops, and each loop spans an area. A loop of
 * area 0 is a seam where one long edge meets several short ones: exact on paper, and no ray gets through.
 */
function holes(m: MeshData): number {
  const ids = new Map<string, number>(), at: Vec3[] = [], net = new Map<string, [number, number, number]>();
  const weld = Array.from({ length: m.positions.length / 3 }, (_, i) => {
    const q: Vec3 = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]], key = q.map((x) => Math.round(x * 1e4)).join();
    if (!ids.has(key)) { ids.set(key, at.length); at.push(q); }
    return ids.get(key)!;
  });
  for (let i = 0; i < m.indices.length; i += 3) {
    const w = [0, 1, 2].map((k) => weld[m.indices[i + k]]);
    if (new Set(w).size === 3) for (let k = 0; k < 3; k++) { const a = w[k], b = w[(k + 1) % 3], lo = Math.min(a, b), hi = Math.max(a, b), e = net.get(`${lo},${hi}`) ?? [lo, hi, 0]; e[2] += a < b ? 1 : -1; net.set(`${lo},${hi}`, e); }
  }
  const open = [...net.values()].filter((e) => e[2] !== 0), parent = new Map<number, number>();
  const root = (x: number): number => { let r = x; while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!; return r; };
  for (const [a, b] of open) parent.set(root(a), root(b));
  const loops = new Map<number, Vec3>();
  for (const [a, b, n] of open) { const r = root(a); loops.set(r, add(loops.get(r) ?? [0, 0, 0], scale(cross(sub(at[a], at[r]), sub(at[b], at[r])), n / 2))); }
  return [...loops.values()].reduce((sum, v) => sum + length(v), 0);
}
/** Bores that were left out because another part fills them. Anything else that is open is a mistake. */
const FILLED = new Set(['balance staff', 'crown boss']);
/** The bevel is wider than half the wall in a corner, so the inset outline crosses itself and the cap misses its rim. To repair: delete a name when its shape is right. */
const CROSSED = new Set(['balance weights', 'cage screws', 'bezel screws', 'planet screws', 'ring screws', 'ring gear', 'cock screw', 'lyre']);
const seen = new Set<string>();
/** Each different mesh once, because most sets share a few. */
const checkMesh = (m: MeshData, name: string, where = name): void => {
  if (seen.has(m.key)) return;
  seen.add(m.key);
  const { badNormals, triangles } = inspectMesh(m);
  expect(badNormals, `${where}: normals that are not unit vectors`).toBe(0);
  expect(triangles).toBeGreaterThan(0);
  if (!FILLED.has(name) && !CROSSED.has(name)) expect(holes(m), `${where}: area of its holes`).toBeLessThan(1e-3);
};
const cases = alone.flatMap((g) => [[g.id, 'defaults', g, {}] as const, ...Object.entries(g.examples ?? {}).map(([n, v]) => [g.id, n, g, v as Record<string, ParamValue>] as const)]);

describe('every generator', () => {
  it.each(all.map((g) => [g.id, g] as const))('%s has valid defaults and examples, and says what it is for', (_id, g) => {
    expect(resolveParams(g.params, Object.fromEntries(Object.entries(g.params).map(([k, d]) => [k, d.default]))).diagnostics).toEqual([]);
    for (const e of Object.values(g.examples ?? {})) expect(resolveParams(g.params, e as Record<string, unknown>).diagnostics).toEqual([]);
    expect(g.summary.length).toBeGreaterThan(20);
    expect(JSON.parse(JSON.stringify(registry.describe(g)))).toEqual(registry.describe(g)); // agents get it as JSON
  });
  it('has its own id', () => { expect(all.length).toBe(new Set(all.map((g) => g.id)).size); expect(alone.length).toBeGreaterThan(5); });
});

describe('cooked alone', () => {
  it.each(cases)('%s, %s: closed meshes, sane materials, motion that is a pure function of time', async (id, _name, g, params) => {
    const scene = await cook(g, params), again = await cook(g, params);
    expect(scene.instances.map((s) => [s.name, s.count])).toEqual(again.instances.map((s) => [s.name, s.count]));
    scene.instances.forEach((s, k) => {
      const where = `${id}/${s.name}`;
      if (s.shape.kind === 'mesh') { checkMesh(s.shape, s.name, where); expect((again.instances[k].shape as MeshData).key).toBe(s.shape.key); }
      const m = s.material;
      for (const x of [...m.baseColor, m.metallic, m.roughness, m.anisotropy ?? 0, m.transmission ?? 0, m.coat ?? 0]) { expect(x, where).toBeGreaterThanOrEqual(0); expect(x, where).toBeLessThanOrEqual(1); }
      const first = placed(s, 3.3), later = placed(s, 7.1);
      expect(placed(s, 3.3), where).toEqual(first);
      expect(placed(again.instances[k], 3.3), where).toEqual(first);
      expect(first.every(Number.isFinite), where).toBe(true);
      if (!s.dynamic) expect(later, `${where} says it is static`).toEqual(first);
      const shifted = new Float32Array(first.length + 24).fill(-7); // a backend packs many sets into one buffer
      s.sample(3.3, shifted, 12);
      expect(shifted.subarray(12, 12 + first.length), where).toEqual(first);
      expect([...shifted.subarray(0, 12), ...shifted.subarray(12 + first.length)].every((x) => x === -7), `${where} writes outside its place`).toBe(true);
    });
  });
  const finite = async (g: AnyGenerator, params: Record<string, ParamValue>): Promise<void> => {
    for (const s of (await cook(g, params)).instances) {
      if (s.shape.kind === 'mesh') expect(s.shape.positions.every(Number.isFinite), `${s.name} at ${JSON.stringify(params)}`).toBe(true);
      expect(placed(s, 1).every(Number.isFinite), s.name).toBe(true);
    }
  };
  it.each(alone.map((g) => [g.id, g] as const))('%s either cooks or explains, wherever the variation explorer goes', async (_id, g) => {
    const now = resolveParams(g.params, {}).values as Record<string, ParamValue>;
    for (let seed = 0; seed < 12; seed++) await finite(g, varyParams(g.params, now, createRandom(seed), 0.25) as Record<string, ParamValue>).catch((e: unknown) => { if (!(e instanceof GenesisError)) throw e; });
  }, 60_000);
  // Every value is inside its range, yet the tappets are full of NaN and nobody is told. Turn this into a normal test when it is repaired.
  it.fails('mechanics.wave-cam makes finite tappets for small balls with a high lift', () => finite(registry.resolve('mechanics.wave-cam'), { lobes: 6, ballRadius: 4.7, lift: 10, tappetsPerLobe: 6, width: 20, gap: 0.1 }));
});

describe('surface programs', () => {
  const programs = async (): Promise<Map<string, Set<string>>> => {
    const found = new Map<string, Set<string>>(), add = (x: SurfaceProgram): void => { found.set(x.id, (found.get(x.id) ?? new Set()).add(x.wgsl)); };
    for (const x of Object.values(library) as unknown[]) if (typeof x === 'object' && x && 'id' in x && 'wgsl' in x) add(x as SurfaceProgram);
    for (const [, , g, params] of cases) for (const s of (await cook(g, params)).instances) { if (s.material.finish) add(s.material.finish.program); if ('program' in s.shape) add(s.shape.program); }
    return found;
  };
  it('have one meaning per id and keep their names to themselves', async () => {
    const found = await programs();
    expect(found.size).toBeGreaterThan(3);
    for (const [id, texts] of found) {
      expect([id, texts.size]).toEqual([id, 1]);
      const [text] = texts, declared = [...text.matchAll(/^\s{0,2}(?:fn|const|struct|alias|override|var<[^>]*>)\s+(\w+)/gm)].map((m) => m[1]);
      expect(declared).toContain(id);
      expect(declared.filter((n) => n !== id && !n.startsWith(`${id}_`)), id).toEqual([]);
    }
  });
});
