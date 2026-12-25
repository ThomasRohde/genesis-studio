import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { defineScene, type InstanceSet, type ParamValue, type SceneValue } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';

const cook = async (params: Record<string, ParamValue> = {}): Promise<SceneValue> => (await new Cooker(createLibrary()).cook(defineScene({
  name: 'room', title: 'Room', seed: 3, duration: 6, fps: 24, loop: true, nodes: [{ id: 'room', generator: 'surroundings.room@1', params }, { id: 'camera', generator: 'camera.orbit@1' }],
  output: [{ node: 'room', output: 'scene' }], shots: [{ id: 'main', start: 0, end: 6, camera: { node: 'camera', output: 'camera' } }],
}))).scene;
const placed = (s: InstanceSet, t = 0): Float32Array => { const o = new Float32Array(s.count * 12); s.sample(t, o, 0); return o; };
/** Whether the segment from o to e meets a set of meshes at time t. */
function meets(s: InstanceSet, o: readonly number[], e: readonly number[], t = 0): boolean {
  if (s.shape.kind !== 'mesh') return false;
  const { positions: p, indices: f } = s.shape, m = placed(s, t), d = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
  for (let i = 0; i < s.count; i++) {
    const at = (v: number): number[] => [0, 4, 8].map((r) => m[i * 12 + r] * p[v * 3] + m[i * 12 + r + 1] * p[v * 3 + 1] + m[i * 12 + r + 2] * p[v * 3 + 2] + m[i * 12 + r + 3]);
    for (let k = 0; k < f.length; k += 3) {
      const a = at(f[k]), b = at(f[k + 1]), c = at(f[k + 2]), u = b.map((x, j) => x - a[j]), v = c.map((x, j) => x - a[j]), w = o.map((x, j) => x - a[j]);
      const h = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]], det = u[0] * h[0] + u[1] * h[1] + u[2] * h[2];
      if (Math.abs(det) < 1e-9) continue;
      const q = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], x = (w[0] * h[0] + w[1] * h[1] + w[2] * h[2]) / det, y = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det, z = (v[0] * q[0] + v[1] * q[1] + v[2] * q[2]) / det;
      if (x >= 0 && y >= 0 && x + y <= 1 && z > 1e-6 && z < 1) return true;
    }
  }
  return false;
}

describe('surroundings.room', () => {
  it('lets the sun reach the middle of the table, whatever its height and side', async () => {
    for (const [sunHeight, sunSide] of [[30, 18], [14, 0], [48, 24], [14, 24], [48, -35], [20, -35], [40, -10]]) {
      const scene = await cook({ sunHeight, sunSide, leaves: 0 }), sun = scene.lights.find((l) => l.name === 'sun')!;
      for (const height of [2, 60]) for (const set of scene.instances) expect(meets(set, [0, height, 0], sun.position), `${set.name} at ${sunHeight}°, ${sunSide}°, ${height} mm above the table`).toBe(false);
    }
  });
  it('puts the table top, or without a table the floor, at the height that somebody asked for', async () => {
    for (const [params, name] of [[{ top: 250 }, 'table top'], [{ top: 250, table: 'none' }, 'floor boards'], [{ top: 2.5, metre: 10, table: 'marble' }, 'table top']] as const) {
      const set = (await cook(params)).instances.find((s) => s.name === name)!, m = placed(set), p = set.shape.kind === 'mesh' ? set.shape.positions : [];
      let top = -Infinity; for (let k = 0; k < p.length; k += 3) top = Math.max(top, m[4] * p[k] + m[5] * p[k + 1] + m[6] * p[k + 2] + m[7]);
      expect(top).toBeCloseTo(params.top, 3);
    }
  });
  it('moves its leaves, and comes back to where it began', async () => {
    const leaves = (await cook()).instances.find((s) => s.name === 'leaves')!, begin = placed(leaves, 0), end = placed(leaves, 6), middle = placed(leaves, 2);
    let away = 0; begin.forEach((x, i) => { expect(Math.abs(x - end[i])).toBeLessThan(1e-3); away = Math.max(away, Math.abs(x - middle[i])); });
    expect(away).toBeGreaterThan(1);
  });
});
