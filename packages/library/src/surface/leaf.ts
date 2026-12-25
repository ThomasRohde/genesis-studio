import { MeshBuilder } from '@genesis/geometry';
import type { MeshData, Vec3 } from '@genesis/sdk';

/** One leaf for the material `stock.leaf`: the stalk ends at the origin, the tip is at +x, and the upper side looks up. `curl` bends it down to the tip and up at its sides. */
export function leafBlade(length: number, width: number, curl = 0.2): MeshData {
  const mesh = new MeshBuilder(), N = 28, M = 12;
  const at = (i: number, j: number): Vec3 => {
    const u = i / N, v = (j / M) * 2 - 1, half = (width / 2) * Math.sin(Math.PI * u ** 0.72) ** 0.85 * (1 + 0.05 * Math.sin(u * 50) * Math.abs(v)) + length * 0.006 * (1 - u);
    return [u * length, length * curl * (0.55 * u - 0.95 * u * u) + Math.abs(v) ** 1.5 * half * curl * 1.3, v * half];
  };
  const thick = length * 0.008; // it runs out to nothing at the rim, so the two sides close there
  const id = (i: number, j: number, side: 1 | -1): number => {
    const e = 0.01, a = at(Math.min(N - e, i + e), j), b = at(Math.max(e, i - e), j), c = at(i, Math.min(M, j + e)), d = at(i, Math.max(0, j - e));
    const x: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], z: Vec3 = [c[0] - d[0], c[1] - d[1], c[2] - d[2]], n: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], l = Math.hypot(...n);
    const o: Vec3 = l > 1e-9 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 1, 0], p = at(i, j), down = side === 1 || i === 0 || i === N || j === 0 || j === M ? 0 : thick;
    return mesh.vertex([p[0] - o[0] * down, p[1] - o[1] * down, p[2] - o[2] * down], [o[0] * side, o[1] * side, o[2] * side]);
  };
  for (const side of [1, -1] as const) {
    const ids = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: M + 1 }, (_, j) => id(i, j, side)));
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const [a, b, c, d] = [ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]]; if (side === 1) mesh.quad(a, b, c, d); else mesh.quad(d, c, b, a); }
  }
  return mesh.build();
}
