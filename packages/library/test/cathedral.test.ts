import { describe, expect, it } from 'vitest';
import { createRandom, type Vec3 } from '@genesis/sdk';
import { cathedralDistance, cathedralField } from '../src/implicit/cathedral-field.ts';
import { cathedral, CATHEDRAL_PATH, shapeOf } from '../src/implicit/cathedral.ts';
import { FOCUS } from '../src/implicit/cathedral.wgsl.ts';
import { similarity, similarPath } from '../src/implicit/cathedral-path.ts';
import { defaultsOf } from '@genesis/sdk';

const shape = shapeOf(defaultsOf(cathedral.params));
const sampler = (name: string, count: number, reach: number): Vec3[] => {
  const r = createRandom(name);
  return Array.from({ length: count }, () => [r.range(-reach, reach), r.range(0.01, reach), r.range(-reach, reach)] as Vec3);
};

describe('infinite cathedral', () => {
  it('is its own image under the similarity', () => {
    let worst = 0;
    for (const p of sampler('image', 20000, 2.5)) {
      const a = cathedralField(p, shape), b = cathedralField(similarity(p, 1), shape);
      for (const k of ['stone', 'trim', 'glass'] as const) if (Math.abs(a[k]) < 1e6) worst = Math.max(worst, Math.abs(a[k] - 3 * b[k]));
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('never lets a march step land deep inside stone', () => {
    const r = createRandom('steps');
    let bad = 0, open = 0;
    for (const p of sampler('march', 150000, 2.5)) {
      const d = cathedralDistance(p, shape);
      if (d <= 0) continue;
      open++;
      const v: Vec3 = [r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)], l = Math.hypot(...v), step = Math.min(d * 0.9, 0.02) / l;
      if (cathedralDistance([p[0] + v[0] * step, p[1] + v[1] * step, p[2] + v[2] * step], shape) < -2e-3 && p[1] + v[1] * step > 0) bad++;
    }
    expect(open).toBeGreaterThan(20000);
    expect(bad / open).toBeLessThan(1e-4);
  });

  it('carries the camera through open air and back to its own image', () => {
    const path = similarPath(CATHEDRAL_PATH);
    for (let i = 0; i <= 400; i++) {
      const u = i / 400, at = path(u), k = 3 ** -u;
      expect(cathedralDistance([at[0], 0.1 * k, at[2]], shape) / k, `u = ${u}`).toBeGreaterThan(0.012);
    }
    const end = path(1), image = similarity(path(0), 1);
    for (const a of [0, 1, 2] as const) expect(end[a]).toBeCloseTo(image[a], 9);
    expect(FOCUS).toHaveLength(3);
  });
});
