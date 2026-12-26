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
export interface Cloth { readonly dress: Material; readonly collar: Material; readonly skin: Material; readonly hair: Material }

/**
 * A standing woman in a long dress of about 1890, 1.66 m tall. She looks towards -z, so a camera at +z sees her back. Feet at the origin.
 * Her hands are in front of her. She is made to be seen from behind and from the side: there is no face.
 */
export function standingFigure(q: Pose, r: Random): { readonly name: string; readonly mesh: MeshData; readonly part: keyof Cloth }[] {
  const ph = Array.from({ length: 24 }, () => r.next() * TAU), lean = q.rest;
  // height, half width, half depth, x, z of the middle, how square the section is
  const body = through([
    [0, 335, 345, 6, 62, 2], [60, 326, 334, 6, 58, 2], [260, 288, 292, 8, 42, 2], [520, 244, 246, 12, 28, 2], [760, 207, 214, 16, 20, 2.05], [900, 180, 182, 17, 15, 2.1], [985, 150, 146, 14, 8, 2.1], [1040, 122, 108, 9, 1, 2.1], [1072, 113, 94, 6, -3, 2.1],
    [1110, 117, 95, 3, -4, 2.15], [1180, 134, 104, -2, -4, 2.25], [1260, 152, 110, -5, 0, 2.35], [1325, 160, 104, -7, 6, 2.35], [1368, 152, 88, -7, 9, 2.25], [1398, 126, 73, -6, 8, 2.1], [1424, 90, 61, -4, 3, 2.0], [1446, 62, 53, -2, -4, 2], [1470, 51, 49, -1, -10, 2],
  ]);
  const flare = (y: number): number => 1 + (q.skirt - 1) * (1 - ease(0, 900, y));
  const dress: Form = (u, v) => {
    // More rings where the form changes quickly. The hem lies on the floor.
    const y = 1470 * v, [, a, b, cx, cz, n] = body(y), g = TAU * u, c = Math.cos(g), s = Math.sin(g), square = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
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
  const neck = limb([[0, -2, 1425, 4, 48, 46], [0.35, -1, 1466, -8, 43, 44], [0.7, 0, 1506, -15, 40.5, 45], [1, 0, 1556, -18, 42, 50]]);
  parts.push({ name: 'neck', part: 'skin', mesh: skin((u, v) => { const g = neck(u, v), t = turn([g[0] - base[0], g[1] - base[1], g[2] - base[2]]), k = ease(0.2, 0.9, v); return [mix(g[0], t[0], k), mix(g[1], t[1], k), mix(g[2], t[2], k)]; }, 64, 40) });
  parts.push({ name: 'collar', part: 'collar', mesh: skin(limb([[0, -1, 1455, -8, 50, 49], [0.12, -1, 1458, -8, 54, 52.5], [0.6, -1, 1472, -11, 50.5, 50], [0.88, -1, 1482, -13, 48, 48.5], [1, -1, 1483, -13, 43, 44]], (u) => 0.004 * Math.sin(11 * TAU * u + ph[21])), 96, 16) });
  // Skull: a ball that narrows to the jaw. Its middle lies 104 above the base of the neck.
  const skull = (dir: Vec3, more = 0): Vec3 => {
    const [x, y, z] = dir, jaw = ease(0.05, -0.95, y), rx = (75 - 20 * jaw) + more, ry = (y > 0 ? 104 : 112) + more, rz = (z > 0 ? 97 - 46 * ease(-0.12, -0.85, y) : 88 + 6 * jaw) + more;
    return [x * rx, 104 + y * ry, -8 + z * rz - 10 * jaw];
  };
  const ball = (u: number, v: number): Vec3 => { const e = Math.PI * (v - 0.5), g = TAU * u; return [Math.cos(e) * Math.cos(g), Math.sin(e), Math.cos(e) * Math.sin(g)]; };
  const e0 = 0.004, inside = (v: number): number => mix(e0, 1 - e0, v);
  parts.push({ name: 'head', part: 'skin', mesh: skin((u, v) => turn(skull(ball(u, inside(v)))), 96, 64) });
  for (const s of [-1, 1]) parts.push({ name: s < 0 ? 'left ear' : 'right ear', part: 'skin', mesh: skin((u, v) => { const b = ball(u, inside(v)), rim = 1 - 0.35 * Math.exp(-((b[1] ** 2 + b[2] ** 2) / 0.25)) * (b[0] * s > 0 ? 1 : 0); return turn([s * (70 + 0.24 * b[2] * 14) + b[0] * 7 * rim, 88 + b[1] * 29 + b[2] * 4, 4 + b[2] * (17 + 4 * b[1])]); }, 40, 28) });
  // Hair is combed from the forehead and from the nape up to a knot at the back of the crown. Strands run towards the knot.
  const knot: Vec3 = [0, 0.50, 0.866];
  const strands = (d: Vec3): number => { const x = d[0], y = d[1] * knot[2] - d[2] * knot[1], a = Math.atan2(y, x), far = Math.acos(Math.min(1, Math.max(-1, d[1] * knot[1] + d[2] * knot[2]))); return (Math.sin(31 * a + ph[12] + 1.5 * Math.sin(3 * a + ph[13])) * 0.9 + Math.sin(74 * a + ph[14] + 2 * far) * 0.5) * ease(0.15, 0.7, far) + 1.6 * Math.sin(7 * a + ph[15]) * ease(0.3, 1.2, far); };
  parts.push({ name: 'hair', part: 'hair', mesh: skin((u, v) => {
    const d = ball(u, inside(v)), line = d[1] - (0.42 - 0.40 * ease(-0.95, -0.30, d[2]) - 0.50 * ease(-0.20, 0.75, d[2])), on = ease(-0.09, 0.12, line);
    const full = ease(0.0, 0.75, line);
    return turn(skull(d, mix(-7, 2.5 + 11 * full + 5 * ease(0.1, 0.8, d[1]) + 5 * Math.abs(d[0]) * full, on) + strands(d) * on * (0.35 + 0.65 * full)));
  }, 260, 170) });
  parts.push({ name: 'knot', part: 'hair', mesh: skin((u, v) => {
    const b = ball(u, inside(v)), a = Math.atan2(b[1], b[0]), far = Math.acos(Math.min(1, Math.max(-1, b[2]))), w = 1 + 0.085 * Math.abs(Math.sin(1.5 * a + 2.5 * far + ph[16])) + 0.012 * Math.sin(17 * a + 22 * far + ph[17]), l: Vec3 = [b[0] * 47 * w, b[1] * 42 * w, b[2] * 33 * w];
    const m = skull(knot, 24), c = knot[2], s = knot[1]; return turn([m[0] + l[0], m[1] + l[1] * c + l[2] * s, m[2] - l[1] * s + l[2] * c]);
  }, 160, 110) });
  return parts;
}

const linen = (color: Vec3): Material => ({ name: 'white linen', baseColor: color, metallic: 0, roughness: 0.9 });
export const quietFigure = defineGenerator({
  id: 'interior.standing-woman', version: '1.0.0', category: 'interior',
  title: 'Quiet figure from behind',
  summary: 'A woman in a long dark dress of about 1890, standing still and seen from behind, with her head bowed over something in her hands and her hair in a knot.',
  notes: 'Made to be seen from behind and from behind at the side, up to about 40 degrees. There is no face, and the hands are only hinted at in front of her. She is 1.66 m tall, stands at x, y, z and looks towards -z, so a camera at +z sees her back. A turn of 90 lets her look towards -x. She lives from light that comes from in front of her: put her between the camera and a window. One small light place, such as the nape and the collar, is enough. Path traced pictures suit her best.',
  tags: ['figure', 'woman', 'person', 'human', 'dress', 'back', 'quiet', 'portrait', 'painting', 'old', 'still'], temporal: 'static', cost: { cookMs: 900, triangles: 430000, instances: 11 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre.' }), height: p.float(1.66, { min: 1.2, max: 2.1, unit: 'm', group: 'Size', description: 'From the floor to the top of the hair.' }),
    bow: p.float(16, { min: -10, max: 35, unit: '°', group: 'Pose', description: 'How far she bows her head.' }), look: p.float(14, { min: -45, max: 45, unit: '°', group: 'Pose', description: 'Turns the head to her left, or with less than 0 to her right.' }),
    rest: p.float(0.8, { min: -1, max: 1, group: 'Pose', description: 'Rests on one leg, and with less than 0 on the other. 0 stands straight, which looks stiff.' }), skirt: p.float(1, { min: 0.7, max: 1.35, group: 'Dress', description: 'Width of the skirt at the floor.' }),
    dress: p.color([0.0095, 0.0078, 0.0085], { group: 'Dress' }), collar: p.color([0.62, 0.59, 0.54], { group: 'Dress' }), hair: p.color([0.060, 0.034, 0.021], { group: 'Colour' }), skin: p.color([0.52, 0.335, 0.255], { group: 'Colour' }),
    x: p.float(0, { min: -100000, max: 100000, group: 'Place' }), y: p.float(0, { min: -100000, max: 100000, group: 'Place' }), z: p.float(0, { min: -100000, max: 100000, group: 'Place' }), turn: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place' }),
  },
  inputs: { cloth: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const k = (q.metre * q.height) / 1660, at = xform().translate(q.x, q.y, q.z).rotateY((q.turn * Math.PI) / 180).scale(k);
    const cloth: Cloth = {
      dress: inputs.cloth ?? { name: 'black wool', baseColor: q.dress as Vec3, metallic: 0, roughness: 0.85, ior: 1.15 }, collar: linen(q.collar as Vec3),
      skin: { name: 'skin', baseColor: q.skin as Vec3, metallic: 0, roughness: 0.55 }, hair: { name: 'hair', baseColor: q.hair as Vec3, metallic: 0, roughness: 0.42 },
    };
    const instances: InstanceSet[] = standingFigure(q, context.random.stream('folds')).map((f) => fixed(f.name, f.mesh, cloth[f.part], [at]));
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
