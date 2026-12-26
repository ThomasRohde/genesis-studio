import { MeshBuilder } from '@genesis/geometry';
import { defineGenerator, p, xform, type InstanceSet, type Material, type MeshData, type Random, type Vec3 } from '@genesis/sdk';
import { fixed } from '../instances.ts';

/** A point of a closed form: u runs round it from 0 to 1, v from its lower end to its upper end. */
type Form = (u: number, v: number) => Vec3;
const TAU = Math.PI * 2, ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t, bump = (x: number, at: number, w: number): number => Math.exp(-(((x - at) / w) ** 2));

/** Smooth curve through rows of numbers. The first number of each row says where it applies, and curves never swing beyond the rows. */
function through(rows: readonly (readonly number[])[]): (x: number) => number[] {
  const n = rows[0].length, d = rows.slice(1).map((r, i) => r.map((y, k) => (y - rows[i][k]) / (r[0] - rows[i][0])));
  const slope = rows.map((_, i) => Array.from({ length: n }, (_, k) => { const a = d[i - 1]?.[k] ?? d[i]![k], b = d[i]?.[k] ?? a; return a * b <= 0 ? 0 : (2 * a * b) / (a + b); }));
  return (x) => {
    let i = 0; while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
    const a = rows[i], b = rows[i + 1], h = b[0] - a[0], t = Math.min(1, Math.max(0, (x - a[0]) / h)), t2 = t * t, t3 = t2 * t;
    return a.map((y, k) => (2 * t3 - 3 * t2 + 1) * y + (t3 - 2 * t2 + t) * h * slope[i][k] + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * h * slope[i + 1][k]);
  };
}
/** A closed skin over a form. Both ends are drawn together to a point. */
function skin(at: Form, nu: number, nv: number): MeshData {
  const mesh = new MeshBuilder(), e = 1e-3, sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const normal = (u: number, v: number): Vec3 => {
    const x = sub(at(u + e, v), at(u - e, v)), y = sub(at(u, Math.min(1, v + e)), at(u, Math.max(0, v - e))), n: Vec3 = [y[1] * x[2] - y[2] * x[1], y[2] * x[0] - y[0] * x[2], y[0] * x[1] - y[1] * x[0]], l = Math.hypot(...n);
    return l > 1e-9 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 1, 0];
  };
  const centre = (v: number): Vec3 => { const s: [number, number, number] = [0, 0, 0]; for (let i = 0; i < 32; i++) { const q = at(i / 32, v); for (let k = 0; k < 3; k++) s[k] += q[k] / 32; } return s; };
  const ring = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu }, (_, i) => mesh.vertex(at(i / nu, j / nv), normal(i / nu, j / nv))));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = (i + 1) % nu; mesh.quad(ring[j][i], ring[j + 1][i], ring[j + 1][k], ring[j][k]); }
  for (const v of [0, 1]) {
    const c = centre(v), inner = sub(centre(v ? 0.98 : 0.02), c), l = Math.hypot(...inner) || 1, n: Vec3 = [-inner[0] / l, -inner[1] / l, -inner[2] / l], m = mesh.vertex(c, n), rim = Array.from({ length: nu }, (_, i) => mesh.vertex(at(i / nu, v), n));
    for (let i = 0; i < nu; i++) { const k = (i + 1) % nu; if (v) mesh.triangle(m, rim[k], rim[i]); else mesh.triangle(m, rim[i], rim[k]); }
  }
  return mesh.build();
}
/** A limb along a curve. rows: [v, x, y, z, radius across, radius deep]. */
const limb = (rows: readonly (readonly number[])[], swell: (u: number, v: number) => number = () => 0): Form => {
  const path = through(rows);
  return (u, v) => {
    const c = path(v), a = path(Math.max(0, v - 0.01)), b = path(Math.min(1, v + 0.01)), t: Vec3 = [b[1] - a[1], b[2] - a[2], b[3] - a[3]], l = Math.hypot(...t) || 1, d: Vec3 = [t[0] / l, t[1] / l, t[2] / l];
    // Two directions across the limb. The first stays as near to x as it can.
    const s: Vec3 = [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]], sl = Math.hypot(...s) || 1, x: Vec3 = [s[0] / sl, s[1] / sl, s[2] / sl], y: Vec3 = [d[1] * x[2] - d[2] * x[1], d[2] * x[0] - d[0] * x[2], d[0] * x[1] - d[1] * x[0]];
    const g = TAU * u, w = 1 + swell(u, v), p1 = Math.cos(g) * c[4] * w, p2 = -Math.sin(g) * c[5] * w;
    return [c[1] + x[0] * p1 + y[0] * p2, c[2] + x[1] * p1 + y[1] * p2, c[3] + x[2] * p1 + y[2] * p2];
  };
};

export interface Pose {
  /** How far the head is bowed, in degrees, and how far it is turned to the left. */
  readonly bow: number; readonly look: number;
  /** 0 stands straight, 1 rests on one leg. */
  readonly rest: number;
  /** Width of the skirt at the floor against the usual. */
  readonly skirt: number;
}
export interface Cloth { readonly dress: Material; readonly skin: Material; readonly hair: Material; readonly shade: Material; readonly gleam: Material }

/**
 * A standing woman in a long dress of about 1890. As drawn here she measures 1700 to the top of her hair. She looks towards -z, so a camera at +z sees her back. Feet at the origin.
 * Her hands are in front of her. She is made to be seen from behind and from the side: there is no face.
 */
export function standingFigure(q: Pose, r: Random): { readonly name: string; readonly mesh: MeshData; readonly part: keyof Cloth }[] {
  const ph = Array.from({ length: 24 }, () => r.next() * TAU), lean = q.rest;
  // height, half width, half depth, x, z of the middle, how square the section is
  const body = through([
    [0, 335, 345, 6, 62, 2], [60, 326, 334, 6, 58, 2], [260, 288, 292, 8, 42, 2], [520, 244, 246, 12, 28, 2], [760, 207, 214, 16, 20, 2.05], [900, 180, 182, 17, 15, 2.1], [985, 150, 146, 14, 8, 2.1], [1040, 122, 108, 9, 1, 2.1], [1072, 113, 94, 6, -3, 2.1],
    [1110, 117, 95, 3, -4, 2.15], [1180, 134, 104, -2, -4, 2.25], [1260, 152, 110, -5, 0, 2.35], [1325, 160, 104, -7, 6, 2.35], [1368, 152, 88, -7, 9, 2.25], [1396, 124, 73, -6, 8, 2.1], [1416, 100, 64, -5, 5, 2.05], [1432, 80, 57, -4, 1, 2],
  ]);
  const flare = (y: number): number => 1 + (q.skirt - 1) * (1 - ease(0, 900, y));
  const dress: Form = (u, v) => {
    // More rings where the form changes quickly. The hem lies on the floor.
    const y = 1432 * v, [, a, b, cx, cz, n] = body(y), g = TAU * u, c = Math.cos(g), s = Math.sin(g), square = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
    const back = ease(-0.3, 0.95, s), low = 1 - ease(180, 1010, y);
    // Pleats start close together behind the waist, open downwards and wander. A few run out on the way.
    const at = g + 0.10 * Math.sin(3 * g + ph[0]) + 0.05 * Math.sin(y / 210 + ph[1] + 2 * g) * low, fold = (k: number, f: number): number => 1 - 2 * Math.abs(Math.sin((k * at) / 2 + f)) ** 1.25;
    const big = fold(9, ph[2]) * 0.62 + fold(14, ph[3]) * 0.38, small = fold(30, ph[4]) * (0.6 + 0.4 * Math.sin(2 * g + ph[5]));
    const own = 0.55 + 0.45 * Math.sin(4 * g + ph[6]), gather = bump(y, 960, 105) * (0.25 + 0.75 * back);
    let d = -big * (4 + 27 * low) * low ** 0.7 * (0.5 + 0.5 * own) * (0.75 + 0.4 * back) - small * 5.5 * gather;
    // The skirt springs out behind, below the waist.
    d += 20 * back * bump(y, 905, 120) + 9 * Math.sin(5 * g + ph[7]) * bump(y, 25, 60);
    // Bodice: the cloth is drawn towards the waist, the spine is a shallow valley, and the shoulder blades stand out a little.
    const up = ease(1075, 1110, y) * (1 - ease(1330, 1410, y)), dx = c * a;
    d += up * (-6.5 * Math.exp(-((dx / 20) ** 2)) * back + 5 * back * bump(Math.abs(dx), 74, 34) * bump(y, 1290, 52));
    d += -1.8 * up * Math.abs(Math.sin(y / 12 + 2.6 * Math.abs(c) + ph[8])) * bump(y, 1110, 34) - 5 * bump(y, 1068, 9);
    const k = flare(y), hip = lean * (15 * bump(y, 930, 190) - 7 * bump(y, 1330, 150)), slant = lean * 0.05 * c * a * (ease(1200, 1390, y) - bump(y, 960, 120));
    return [cx + hip + c * (a * k * square + d), Math.max(0, y + slant), cz + s * (b * k * square + d)];
  };
  const parts: { name: string; mesh: MeshData; part: keyof Cloth }[] = [{ name: 'dress', mesh: skin(dress, 420, 260), part: 'dress' }];
  // Sleeves are full at the shoulder and close at the wrist. The elbows stand a little away from the waist.
  for (const s of [-1, 1]) {
    const f = s < 0 ? 0 : 6, drop = -s * lean * 9, crease = (u: number, v: number): number => 0.05 * Math.sin(5 * TAU * u + ph[9 + f] + 6 * v) * (bump(v, 0.05, 0.11) + 0.35) + 0.07 * Math.sin(26 * v + 2.2 * Math.cos(TAU * u + ph[10 + f])) * bump(v, 0.53, 0.13) + 0.035 * Math.sin(41 * v + 3 * Math.sin(TAU * u + ph[11 + f])) * ease(0.55, 0.9, v);
    parts.push({ name: s < 0 ? 'left sleeve' : 'right sleeve', part: 'dress', mesh: skin(limb([
      [0, s * 84 - 6, 1392 + drop, 6, 26, 34], [0.07, s * 116 - 6, 1374 + drop, 7, 45, 53], [0.17, s * 143 - 6, 1318 + drop, 8, 53, 60], [0.32, s * 162 - 5, 1232 + drop, 12, 48, 55], [0.46, s * 177 - 3, 1146 + drop, 14, 42, 48], [0.54, s * 180 - 2, 1102 + drop, 2, 41, 46],
      [0.62, s * 172, 1082 + drop, -36, 39, 42], [0.78, s * 138, 1080 + drop * 0.6, -122, 35, 36], [0.92, s * 92, 1094, -190, 30, 30], [1, s * 66, 1102, -216, 27, 27]], crease), 72, 200) });
  }
  // The head sits on the neck and turns with it. All its parts share one place.
  const bow = (q.bow * Math.PI) / 180, look = (q.look * Math.PI) / 180, base: Vec3 = [-1, 1486, -16];
  const turn = ([x, y, z]: Vec3, share = 1): Vec3 => {
    const cb = Math.cos(bow * share), sb = Math.sin(bow * share), cl = Math.cos(look * share), sl = Math.sin(look * share), y1 = y * cb + z * sb, z1 = -y * sb + z * cb;
    return [base[0] + x * cl + z1 * sl, base[1] + y1, base[2] - x * sl + z1 * cl];
  };
// The neck widens in a soft slope towards the shoulders and vanishes in the low, round neckline.
  const neck = limb([[0, -5, 1392, 6, 104, 58], [0.16, -4, 1416, 5, 90, 56.5], [0.28, -3, 1434, 1, 71, 53], [0.42, -2, 1456, -5, 54, 48], [0.58, -1, 1482, -11, 46.5, 46], [0.76, 0, 1514, -13, 47, 51], [1, 0, 1562, -9, 53, 62]]);
  parts.push({ name: 'neck', part: 'skin', mesh: skin((u, v) => { const g = neck(u, v), t = turn([g[0] - base[0], g[1] - base[1], g[2] - base[2]]), k = ease(0.35, 0.92, v); return [mix(g[0], t[0], k), mix(g[1], t[1], k), mix(g[2], t[2], k)]; }, 96, 90) });
  // Skull: a ball that narrows to the jaw. Its middle lies 104 above the base of the neck.
  const skull = (dir: Vec3, more = 0): Vec3 => {
    const [x, y, z] = dir, jaw = ease(0.05, -0.95, y), rx = (75 - 20 * jaw) + more, ry = (y > 0 ? 104 : 112) + more, rz = (z > 0 ? 97 - 46 * ease(-0.12, -0.85, y) : 88 + 6 * jaw) + more;
    return [x * rx, 104 + y * ry, -8 + z * rz - 10 * jaw];
  };
  const ball = (u: number, v: number): Vec3 => { const e = Math.PI * (v - 0.5), g = TAU * u; return [Math.cos(e) * Math.cos(g), Math.sin(e), Math.cos(e) * Math.sin(g)]; };
  const e0 = 0.004, inside = (v: number): number => mix(e0, 1 - e0, v);
  parts.push({ name: 'head', part: 'skin', mesh: skin((u, v) => turn(skull(ball(u, inside(v)))), 96, 64) });
  // Hair is combed loosely over the ears and up to a flat knot at the back of the head. A dark cushion lies below, and thousands of thin
  // strands above it. They end outside it, so the outline frays into the air and no light can lie on it as on a shell.
  const knot: Vec3 = [-0.10, 0.33, 0.938], dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const edge = (d: Vec3): number => d[1] - (0.42 - 0.40 * ease(-0.95, -0.30, d[2]) - 0.44 * ease(-0.20, 0.75, d[2]) - 0.46 * ease(0.50, 0.90, Math.abs(d[0])) * (1 - ease(0.2, 0.8, d[2])));
  const full = (d: Vec3): number => { const f = ease(0, 0.6, edge(d)); return 1.5 + 6 * f + 4 * ease(0.1, 0.8, d[1]) + 6 * bump(Math.abs(d[0]), 0.95, 0.4) * bump(d[1], -0.25, 0.42) * ease(-0.05, 0.25, edge(d)); };
  parts.push({ name: 'hair', part: 'shade', mesh: skin((u, v) => { const d = ball(u, inside(v)), on = ease(-0.05, 0.14, edge(d)); return turn(skull(d, mix(-8, full(d) - 2.5, on))); }, 160, 110) });
  // The knot stands out only a little: a flat ring of rolled hair.
  const side = unit([knot[2], 0, -knot[0]]), high: Vec3 = [knot[1] * side[2] - knot[2] * side[1], knot[2] * side[0] - knot[0] * side[2], knot[0] * side[1] - knot[1] * side[0]], seat = skull(knot, 9);
  const coil = (a: number, ring: number, out: number): Vec3 => { const x = Math.cos(a) * ring, y = Math.sin(a) * ring * 0.9; return [seat[0] + side[0] * x + high[0] * y + knot[0] * out, seat[1] + side[1] * x + high[1] * y + knot[1] * out, seat[2] + side[2] * x + high[2] * y + knot[2] * out]; };
  parts.push({ name: 'knot', part: 'shade', mesh: skin((u, v) => { const b = ball(u, inside(v)); return turn(coil(Math.atan2(b[1], b[0]), 34 * Math.hypot(b[0], b[1]), 13 * b[2] - 5 * bump(Math.hypot(b[0], b[1]), 0, 0.3))); }, 72, 48) });
  const locks = { shade: new MeshBuilder(), hair: new MeshBuilder(), gleam: new MeshBuilder() };
  /** One thin strand that ends in a point on both sides. */
  const strand = (line: readonly Vec3[], thin: number, light: number): void => {
    const mesh = light < 0.34 ? locks.shade : light < 0.88 ? locks.hair : locks.gleam, at = line.map((q0) => turn(q0)), n = at.length - 1, rings: number[][] = [], tip = (k: number, m: number): number => mesh.vertex(at[k], unit([at[k][0] - at[m][0], at[k][1] - at[m][1], at[k][2] - at[m][2]]));
    for (let k = 1; k < n; k++) {
      const t = unit([at[k + 1][0] - at[k - 1][0], at[k + 1][1] - at[k - 1][1], at[k + 1][2] - at[k - 1][2]]), a = unit(Math.abs(t[1]) < 0.9 ? [t[2], 0, -t[0]] : [0, -t[2], t[1]]), b: Vec3 = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
      rings.push([0, 1, 2].map((i) => { const g = (TAU * i) / 3, c = Math.cos(g), s = Math.sin(g), o: Vec3 = [a[0] * c + b[0] * s, a[1] * c + b[1] * s, a[2] * c + b[2] * s]; return mesh.vertex([at[k][0] + o[0] * thin, at[k][1] + o[1] * thin, at[k][2] + o[2] * thin], o); }));
    }
    const first = tip(0, 1), last = tip(n, n - 1);
    for (let i = 0; i < 3; i++) { const j = (i + 1) % 3; mesh.triangle(first, rings[0][j], rings[0][i]); mesh.triangle(last, rings[n - 2][i], rings[n - 2][j]); for (let k = 0; k < n - 2; k++) mesh.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]); }
  };
  const spot = (low: number, up: number): Vec3 => { for (;;) { const e = 2 * r.next() - 1, g = TAU * r.next(), c = Math.sqrt(1 - e * e), d: Vec3 = [c * Math.cos(g), e, c * Math.sin(g)], l = edge(d); if (l > low && l < up) return d; } };
  // Neighbours share a wave, so strands gather in locks.
  const wave = (d: Vec3, k: number): number => Math.sin(7 * d[0] + 5 * d[1] + ph[k]) + 0.7 * Math.sin(17 * d[0] - 13 * d[2] + ph[k + 1]) + 0.5 * Math.sin(31 * d[1] + 23 * d[0] + ph[k + 2]), any = (): number => r.next() + r.next() - 1;
  /** Dark round the knot, lighter towards the outline, in locks. */
  const glow = (d: Vec3, chance: number): number => 0.05 + 0.66 * ease(0.35, 1.45, Math.acos(Math.min(1, dot(d, knot)))) + 0.17 * wave(d, 19) + 0.34 * chance;
  for (let i = 0; i < 7000; i++) {
    const d = i % 5 < 2 ? spot(-0.03, 0.17) : spot(0.02, 2), far = Math.acos(Math.min(1, dot(d, knot))); if (far < 0.35) continue;
    const go = Math.min(1 - 0.22 / far, 0.35 + 0.65 * r.next()), up = 1.6 * any() + 1.2 * wave(d, 12), w = 0.030 * wave(d, 15) + 0.05 * any(), loose = 5 * r.next() ** 5, across = unit([d[1] * knot[2] - d[2] * knot[1], d[2] * knot[0] - d[0] * knot[2], d[0] * knot[1] - d[1] * knot[0]]), s = Math.sin(far);
    const line = Array.from({ length: 9 }, (_, k): Vec3 => { const t = (k / 8) * go, a = Math.sin((1 - t) * far) / s, b = Math.sin(t * far) / s, m = w * Math.sin(Math.PI * t * 1.3 + ph[18]) , o = unit([d[0] * a + knot[0] * b + across[0] * m, d[1] * a + knot[1] * b + across[1] * m, d[2] * a + knot[2] * b + across[2] * m]); return skull(o, full(o) + (up + 1.2) * ease(0, 0.12, t) + loose * Math.sin(Math.PI * Math.min(1, t * 1.2)) - (k ? 0 : 1.5)); });
    strand(line, 0.45 + 0.25 * r.next(), glow(d, r.next()));
  }
  for (let i = 0; i < 1500; i++) {
    const a = TAU * r.next(), long = 0.9 + 2.0 * r.next(), f = TAU * r.next(), turns = 1.2 + 0.8 * r.next(), fat = 9 + 3.2 * r.next() + (r.next() < 0.12 ? 4 * r.next() : 0), up = any();
    strand(Array.from({ length: 10 }, (_, k) => { const t = k / 9, g = f + turns * TAU * 0.35 * t; return coil(a + long * t, 23 + 2 * up + fat * Math.cos(g), 3 + 0.95 * fat * Math.sin(g)); }), 0.40 + 0.2 * r.next(), r.next() ** 2 * 0.6);
  }
  // Short hair has come loose at the nape and before the ears. It hangs down, bends and thins out.
  for (let i = 0; i < 2300; i++) {
    const d = spot(-0.04, 0.16); if (d[2] < -0.35) { continue; }
    const from = skull(d, full(d) * 0.8), long = (7 + 27 * r.next() ** 2) * (0.7 + 0.8 * ease(0.4, 0.9, Math.abs(d[0]))), bend = any(), out = 0.02 + 0.26 * r.next() ** 2, sway = 0.30 * any() + 0.10 * wave(d, 12), curl = 0.30 * wave(d, 15) + 0.4 * any();
    strand(Array.from({ length: 6 }, (_, k): Vec3 => { const t = k / 5, l = long * t; return [from[0] + d[0] * l * (out - 0.35 * t) + sway * l + curl * l * t * t, from[1] - l * (0.92 - 0.35 * t * Math.abs(bend)), from[2] + d[2] * l * (out - 0.45 * t)]; }), 0.30 + 0.28 * r.next(), 0.30 + 0.70 * r.next());
  }
  // Very fine hair stands away from the whole outline and gets thinner outwards, so the head has no hard edge anywhere.
  for (let i = 0; i < 15000; i++) {
    const d = spot(0.02, 2), h = full(d), long = 0.05 + 0.20 * r.next(), dir = unit([any() + 0.5 * (knot[0] - d[0]), any() + 0.3 * (knot[1] - d[1]), any()]), lift = 1 + 19 * r.next() ** 1.15;
    strand(Array.from({ length: 5 }, (_, k) => { const t = k / 4; return skull(unit([d[0] + dir[0] * long * t, d[1] + dir[1] * long * t, d[2] + dir[2] * long * t]), h + lift * (0.25 + 0.75 * t)); }), 0.20 + 0.14 * r.next(), 0.22 + 0.76 * r.next());
  }
  for (const part of ['shade', 'hair', 'gleam'] as const) parts.push({ name: `strands, ${part}`, part, mesh: locks[part].build() });
  return parts;
}

export const quietFigure = defineGenerator({
  id: 'interior.standing-woman', version: '1.0.0', category: 'interior',
  title: 'Quiet figure from behind',
  summary: 'A woman in a long dark dress of about 1890, standing still and seen from behind, with her head bowed over something in her hands and her hair in a loose knot.',
  notes: 'Made to be seen from behind and from behind at the side, up to about 40 degrees. There is no face, and the hands are only hinted at in front of her. She is 1.66 m tall, stands at x, y, z and looks towards -z, so a camera at +z sees her back. A turn of 90 lets her look towards -x. She lives from light that comes from in front of her: put her between the camera and a window. One small light place, such as the nape, is enough. Path traced pictures suit her best.',
  tags: ['figure', 'woman', 'person', 'human', 'dress', 'back', 'quiet', 'portrait', 'painting', 'old', 'still'], temporal: 'static', cost: { cookMs: 1100, triangles: 1000000, instances: 10 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre.' }), height: p.float(1.66, { min: 1.2, max: 2.1, unit: 'm', group: 'Size', description: 'From the floor to the top of the hair.' }),
    bow: p.float(16, { min: -10, max: 35, unit: '°', group: 'Pose', description: 'How far she bows her head.' }), look: p.float(14, { min: -45, max: 45, unit: '°', group: 'Pose', description: 'Turns the head to her left, or with less than 0 to her right.' }),
    rest: p.float(0.8, { min: -1, max: 1, group: 'Pose', description: 'Rests on one leg, and with less than 0 on the other. 0 stands straight, which looks stiff.' }), skirt: p.float(1, { min: 0.7, max: 1.35, group: 'Dress', description: 'Width of the skirt at the floor.' }),
    dress: p.color([0.0095, 0.0078, 0.0085], { group: 'Dress' }), hair: p.color([0.070, 0.053, 0.053], { group: 'Colour', description: 'Middle tone. Deeper strands are darker, and loose ones catch more light.' }), skin: p.color([0.385, 0.280, 0.215], { group: 'Colour' }),
    x: p.float(0, { min: -100000, max: 100000, group: 'Place' }), y: p.float(0, { min: -100000, max: 100000, group: 'Place' }), z: p.float(0, { min: -100000, max: 100000, group: 'Place' }), turn: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place' }),
  },
  inputs: { cloth: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const k = (q.metre * q.height) / 1700, at = xform().translate(q.x, q.y, q.z).rotateY((q.turn * Math.PI) / 180).scale(k);
    const hair = (v: number, red = 1): Material => ({ name: 'hair', baseColor: [q.hair[0] * v * red, q.hair[1] * v, q.hair[2] * v], metallic: 0, roughness: 0.85, ior: 1.2 });
    const cloth: Cloth = {
      dress: inputs.cloth ?? { name: 'black wool', baseColor: q.dress as Vec3, metallic: 0, roughness: 0.85, ior: 1.15 },
      skin: { name: 'skin', baseColor: q.skin as Vec3, metallic: 0, roughness: 0.8, ior: 1.3 }, hair: hair(1.05), shade: hair(0.26), gleam: hair(2.3, 1.12),
    };
    const instances: InstanceSet[] = standingFigure(q, context.random.stream('folds')).map((f) => fixed(f.name, f.mesh, cloth[f.part], [at]));
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
