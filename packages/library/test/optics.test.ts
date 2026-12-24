import { describe, expect, it } from 'vitest';
import { inspectMesh } from '@genesis/geometry';
import { DEFAULT_LAYOUT, layOut } from '../src/optics/layout.ts';
import { cutStone } from '../src/optics/parts.ts';

const L = layOut(DEFAULT_LAYOUT);
describe('light laboratory', () => {
  it('gives every colour the same optical way to the crystal', () => {
    for (const f of L.facets) expect(f.optical + Math.hypot(f.at[0] - L.crystal[0], f.at[1] - L.crystal[1])).toBeCloseTo(L.toCrystal - (L.prism.entry[1] - L.splitter[1]) / L.prism.incoming[1], 6);
  });
  it('reflects every colour onto the crystal', () => {
    for (const f of L.facets) {
      const d = L.prism.trace(f.lambda).dir, k = 2 * (d[0] * f.normal[0] + d[1] * f.normal[1]), r = [d[0] - k * f.normal[0], d[1] - k * f.normal[1]], to = [L.crystal[0] - f.at[0], L.crystal[1] - f.at[1]];
      expect(Math.abs(r[0] * to[1] - r[1] * to[0])).toBeLessThan(1e-6);
      expect(r[0] * to[0] + r[1] * to[1]).toBeGreaterThan(0);
    }
  });
  it('spreads the light widely, with mirrors that nearly touch', () => {
    const [a, b] = [L.facets[0], L.facets.at(-1)!];
    expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1])).toBeGreaterThan(100);
    for (const f of L.facets) expect(f.width).toBeGreaterThan(2.5);
  });
  it('cuts a closed stone without parallel facets, unchanged by an eleventh of a turn', () => {
    const m = cutStone(17, 11), i = inspectMesh(m);
    expect([i.triangles, i.openEdges, i.flipped]).toEqual([132, 0, 0]);
    const key = (x: number, y: number, z: number): string => [x, y, z].map((v) => (Math.round(v * 1e3) + 0).toString()).join(), points = new Set<string>(), c = Math.cos((2 * Math.PI) / 11), s = Math.sin((2 * Math.PI) / 11);
    for (let k = 0; k < m.positions.length; k += 3) points.add(key(m.positions[k], m.positions[k + 1], m.positions[k + 2]));
    const turned = Array.from(points, (p) => p.split(',').map((v) => +v / 1e3)).map(([x, y, z]) => [x * c + z * s, y, z * c - x * s]);
    const all = Array.from(points, (p) => p.split(',').map((v) => +v / 1e3));
    for (let a = 0; a < m.normals.length; a += 9) for (let b = 0; b < a; b += 9) expect(m.normals[a] * m.normals[b] + m.normals[a + 1] * m.normals[b + 1] + m.normals[a + 2] * m.normals[b + 2]).toBeGreaterThan(-0.98);
    for (const t of turned) expect(Math.min(...all.map((p) => Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2])))).toBeLessThan(0.01);
  });
});
