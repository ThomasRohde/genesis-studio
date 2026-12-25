import { add, cross, length, scale, sub, type MeshData, type Vec3 } from '@genesis/sdk';

/**
 * Area of the holes in a surface. Edges without a partner are joined into loops, and each loop spans an area. A loop of
 * area 0 is a seam where one long edge meets several short ones: exact on paper, and no ray gets through.
 */
export function holes(m: MeshData): number {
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
