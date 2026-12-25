import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { defineScene, type InstanceSet, type ParamValue, type SceneValue } from '@genesis/sdk';
import { createLibrary, groundHeight } from '../src/index.ts';
import { GROUNDS } from '../src/surroundings/land.ts';

const cook = async (params: Record<string, ParamValue> = {}): Promise<SceneValue> => (await new Cooker(createLibrary()).cook(defineScene({
  name: 'ground', title: 'Ground', seed: 3, duration: 6, fps: 24, loop: true, nodes: [{ id: 'ground', generator: 'surroundings.ground@1', params }, { id: 'camera', generator: 'camera.orbit@1' }],
  output: [{ node: 'ground', output: 'scene' }], shots: [{ id: 'main', start: 0, end: 6, camera: { node: 'camera', output: 'camera' } }],
}))).scene;
const placed = (s: InstanceSet, t = 0): Float32Array => { const o = new Float32Array(s.count * 12); s.sample(t, o, 0); return o; };

describe('surroundings.ground', () => {
  it.each(GROUNDS)('%s: the height function and the mesh are the same land, level in the middle', async (kind) => {
    const land = { kind, metre: 100, top: 12, hills: 2, hillWidth: 4, flat: 0.6, variant: 7 }, scene = await cook({ ...land, scatter: 0.1, horizon: 30 }), height = groundHeight(land), set = scene.instances[0];
    if (set.shape.kind !== 'mesh') throw new Error('The land is a mesh.');
    const { positions: p, normals: n } = set.shape, m = placed(set); let seen = 0, highest = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (n[i + 1] <= 0) continue; // the closed underside
      const at = [0, 4, 8].map((r) => m[r] * p[i] + m[r + 1] * p[i + 1] + m[r + 2] * p[i + 2] + m[r + 3]);
      expect(Math.abs(at[1] - height(at[0], at[2]))).toBeLessThan(0.02); seen++; highest = Math.max(highest, at[1] - 12);
    }
    expect(seen).toBeGreaterThan(500); expect(highest).toBeGreaterThan(60); expect(highest).toBeLessThan(340);
    for (let a = 0; a < 6; a += 0.4) expect(height(Math.cos(a) * 59, Math.sin(a) * 59)).toBe(12);
  });
  it('keeps the view free: low land in front, and nothing large in the level place', async () => {
    for (const kind of GROUNDS) {
      const height = groundHeight({ kind, hills: 0.5, hillWidth: 5, flat: 0.35 }); for (let z = 0; z < 4000; z += 100) expect(height(0, z)).toBeLessThan(130);
      for (const s of (await cook({ kind, scatter: 1 })).instances.slice(1)) {
        const m = placed(s); let inside = 0; for (let i = 0; i < s.count; i++) if (Math.hypot(m[i * 12 + 3], m[i * 12 + 11]) < 300 && Math.hypot(m[i * 12 + 1], m[i * 12 + 5], m[i * 12 + 9]) > 80) inside++;
        expect(inside, `${kind}: ${s.name}`).toBe(0);
      }
    }
  });
  it('gives another land for another variant, and a plain without hills', async () => {
    const one = groundHeight({ kind: 'sand' }), two = groundHeight({ kind: 'sand', variant: 2 }), plain = groundHeight({ kind: 'rock', hills: 0 });
    expect(one(-3000, -3000)).not.toBeCloseTo(two(-3000, -3000), 1); expect(plain(-3000, -3000)).toBe(0); expect((await cook({ scatter: 0 })).instances).toHaveLength(1);
  });
  it('moves the grass and closes the loop', async () => {
    const grass = (await cook({ kind: 'meadow' })).instances.find((s) => s.name === 'grass 1')!, a = placed(grass, 0), b = placed(grass, 1.3), c = placed(grass, 6);
    expect(Math.max(...a.map((x, i) => Math.abs(x - b[i])))).toBeGreaterThan(2); expect(Math.max(...a.map((x, i) => Math.abs(x - c[i])))).toBeLessThan(0.01);
  });
});
