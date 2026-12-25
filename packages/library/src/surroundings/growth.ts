import { MeshBuilder, tube } from '@genesis/geometry';
import type { MeshData, Random, Vec3 } from '@genesis/sdk';

/** A stone with worn edges: a ball that planes have cut. About 1 wide, lying flat. */
export function stone(r: Random): MeshData {
  const cuts = Array.from({ length: 15 }, () => { const z = r.range(-1, 1), a = r.range(0, 2 * Math.PI), k = Math.sqrt(1 - z * z); return { n: [k * Math.cos(a), z, k * Math.sin(a)] as Vec3, d: r.range(0.31, 0.47) }; });
  const flat = r.range(0.55, 0.85), long = r.range(0.75, 1);
  const at = (th: number, ph: number): Vec3 => {
    const d: Vec3 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; let sum = 0;
    for (const c of cuts) { const k = (d[0] * c.n[0] + d[1] * c.n[1] + d[2] * c.n[2]) / c.d; if (k > 0) sum += k ** 14; }
    const reach = 1 / (sum + 0.5 ** -14 * 1e-3) ** (1 / 14); return [d[0] * Math.min(reach, 0.56), d[1] * Math.min(reach, 0.56) * flat, d[2] * Math.min(reach, 0.56) * long];
  };
  const mesh = new MeshBuilder(), N = 18, M = 28, e = 0.02;
  const vertex = (i: number, j: number): number => {
    const th = (i / N) * Math.PI, ph = ((j % M) / M) * 2 * Math.PI, t = Math.min(Math.max(th, 0.03), Math.PI - 0.03), a = at(t + e, ph), b = at(t - e, ph), c = at(t, ph + e), d = at(t, ph - e);
    const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]], n: Vec3 = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]], l = Math.hypot(...n), p = at(th, ph), s = (n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) < 0 ? -1 : 1;
    return mesh.vertex(i === 0 || i === N ? [0, p[1], 0] : p, i === 0 ? [0, 1, 0] : i === N ? [0, -1, 0] : [(n[0] / l) * s, (n[1] / l) * s, (n[2] / l) * s]);
  };
  const ids = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: M + 1 }, (_, j) => vertex(i, j)));
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = ids[i][j], b = ids[i][j + 1], c = ids[i + 1][j + 1], d = ids[i + 1][j]; if (i > 0) mesh.triangle(a, b, c); if (i < N - 1) mesh.triangle(a, c, d); }
  return mesh.build();
}

/** Blades that grow from one place, about 1 high. Each is one thin surface, so that light can shine through it. */
export function tuft(r: Random, blades: number): MeshData {
  const mesh = new MeshBuilder(), S = 5;
  for (let b = 0; b < blades; b++) {
    const a = r.range(0, 2 * Math.PI), out = 0.30 * Math.sqrt(r.next()), root: Vec3 = [Math.cos(a) * out, -0.12, Math.sin(a) * out], way = a + r.range(-1.1, 1.1), lean = r.range(0.12, 0.75), high = r.range(0.5, 1.05), wide = r.range(0.018, 0.033), twist = r.range(-0.9, 0.9);
    const spine = (t: number): Vec3 => [root[0] + Math.cos(way) * lean * t * t, root[1] + high * (t - 0.30 * lean * t * t * t) + 0.12 * t, root[2] + Math.sin(way) * lean * t * t];
    // The blade is a shallow gutter: its two halves look a little apart, which gives it a round light.
    const pair = (i: number): [number, number] => {
      const t = i / S, c = spine(t), w = wide * (1 - t) ** 0.7, turn = way + Math.PI / 2 + twist * t, u: Vec3 = [Math.cos(turn), 0, Math.sin(turn)], steep = high * (1 - 0.9 * lean * t * t) + 0.12, bow = 2 * lean * t, l = Math.hypot(steep, bow), n: Vec3 = [(-Math.cos(way) * steep) / l, bow / l, (-Math.sin(way) * steep) / l];
      return [-1, 1].map((k) => { const m: Vec3 = [n[0] + 0.55 * k * u[0], n[1], n[2] + 0.55 * k * u[2]], q = Math.hypot(...m); return mesh.vertex([c[0] + k * w * u[0], c[1], c[2] + k * w * u[2]], [m[0] / q, m[1] / q, m[2] / q]); }) as [number, number];
    };
    const rows = Array.from({ length: S }, (_, i) => pair(i)), [x, y] = rows[S - 1], tip = mesh.vertex(spine(1), [-Math.cos(way) * 0.6, 0.8, -Math.sin(way) * 0.6]);
    for (let i = 0; i < S - 1; i++) mesh.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]);
    mesh.triangle(x, y, tip);
  }
  return mesh.build();
}

/** A daisy without its heart: stalk and petals are separate, because each has a colour of its own. About 1 high. */
export const stalk = (): MeshData => tube([[0, -0.1, 0], [0.015, 0.35, 0], [0.01, 0.7, 0.02], [0, 0.985, 0]], 0.011, 6);
export function petals(): MeshData {
  const mesh = new MeshBuilder(), P = 13, S = 5;
  for (let k = 0; k < P; k++) {
    const a = (k / P) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), up = 0.012 * (k % 3);
    const at = (i: number, j: number, y: number): Vec3 => { const t = i / S, u = 0.035 + 0.135 * t, w = 0.031 * Math.sin(Math.PI * Math.min(0.97, 0.18 + 0.8 * t)) * j; return [c * u - s * w, 0.985 + up + 0.05 * t - 0.055 * t * t + y, s * u + c * w]; };
    const ids = Array.from({ length: S + 1 }, (_, i) => [-1, 0, 1].map((j) => mesh.vertex(at(i, j, j === 0 && i > 0 && i < S ? 0.004 : 0), [c * -0.1 + s * 0.25 * j, 0.99, s * -0.1 - c * 0.25 * j].map((x) => x / Math.hypot(0.1, 0.99, 0.25 * j)) as unknown as Vec3)));
    for (let i = 0; i < S; i++) for (let j = 0; j < 2; j++) mesh.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]);
  }
  return mesh.build();
}

/** Places around the middle, dense near it and thin far away. `keep` says how likely a place is taken. */
export function scatter(r: Random, count: number, near: number, far: number, keep: (x: number, z: number, d: number) => number): { x: number; z: number; d: number }[] {
  const out: { x: number; z: number; d: number }[] = [];
  for (let i = 0; i < count * 4 && out.length < count; i++) { const d = near + (far - near) * r.next() ** 1.7, a = r.range(0, 2 * Math.PI), x = Math.cos(a) * d, z = Math.sin(a) * d; if (r.next() < keep(x, z, d)) out.push({ x, z, d }); }
  return out;
}
