import { MeshBuilder } from '@genesis/geometry';
import { defineGenerator, p, smoothstep, xform, type InstanceSet, type Material, type MeshData, type SurfaceProgram, type Vec3, type Xform } from '@genesis/sdk';
import { fixed, moving, UNIT_SPHERE } from '../instances.ts';
import { stock } from '../surface/stock.ts';
import { MEADOW, ROCK, SAND, SHEET, SNOW } from './ground.wgsl.ts';
import { petals, scatter, stalk, stone, tuft } from './growth.ts';
import { foldOf, foldsUp, GROUNDS, landOf, type GroundKind, type LandOptions } from './land.ts';

const LOOK: Record<GroundKind, { program: SurfaceProgram; base: Vec3; other: Vec3; roughness: number; ior: number }> = {
  sand: { program: SAND, base: [0.56, 0.385, 0.225], other: [0.40, 0.235, 0.12], roughness: 0.92, ior: 1.12 },
  rock: { program: ROCK, base: [0.235, 0.22, 0.205], other: [0.135, 0.118, 0.105], roughness: 0.85, ior: 1.08 },
  snow: { program: SNOW, base: [0.86, 0.885, 0.915], other: [0.76, 0.81, 0.88], roughness: 0.75, ior: 1.2 },
  meadow: { program: MEADOW, base: [0.062, 0.108, 0.020], other: [0.115, 0.130, 0.034], roughness: 0.95, ior: 1 },
  paper: { program: SHEET, base: [0.80, 0.775, 0.715], other: [0.74, 0.71, 0.645], roughness: 0.92, ior: 1.3 },
};
const DEFAULTS = { hills: 0.5, hillWidth: 5, flat: 0.35, variant: 1 };

/**
 * Height y of `surroundings.ground` at a place of the scene, all in scene units, so that a generator can stand things on the hills.
 * Pass the same values as to the node: `const land = groundHeight({ kind: 'snow', metre: 1000 }); land(x, z)`.
 */
export function groundHeight({ metre = 1000, top = 0, ...o }: Partial<LandOptions> & { readonly kind: GroundKind; readonly metre?: number; readonly top?: number }): (x: number, z: number) => number {
  const land = landOf({ ...DEFAULTS, ...o }); return (x, z) => top + metre * land(x / metre, z / metre);
}

/** Closes a land from below: every edge of `rim`, in the order in which it runs around seen from above, goes to one point. */
function close(mesh: MeshBuilder, rim: readonly Vec3[], depth: number): void {
  const low = mesh.vertex([0, depth, 0], [0, -1, 0]), ids = rim.map((v) => mesh.vertex(v, [0, -1, 0]));
  ids.forEach((a, i) => mesh.triangle(low, a, ids[(i + 1) % ids.length]));
}
function rolling(land: (x: number, z: number) => number, far: number, near: number): MeshData {
  // Rings that grow outwards, so that every part of the land has about the same detail in the picture.
  const M = 256, grow = 1 + (2 * Math.PI) / M, first = near * 0.16, rings: number[] = []; for (let r = first; r < far; r = Math.max(r * grow, r + first * 0.5)) rings.push(r); rings.push(far);
  const mesh = new MeshBuilder(), point = (r: number, j: number): Vec3 => { const a = (j / M) * 2 * Math.PI, x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, land(x, z), z]; };
  const vertex = (r: number, j: number): number => { const [x, y, z] = point(r, j), e = Math.max(r * 0.012, first * 0.1), n: Vec3 = [land(x - e, z) - land(x + e, z), 2 * e, land(x, z - e) - land(x, z + e)], l = Math.hypot(...n); return mesh.vertex([x, y, z], [n[0] / l, n[1] / l, n[2] / l]); };
  const middle = mesh.vertex([0, land(0, 0), 0], [0, 1, 0]); let last: number[] | null = null;
  for (const r of rings) {
    const ids = Array.from({ length: M }, (_, j) => vertex(r, j));
    for (let j = 0; j < M; j++) { const k = (j + 1) % M; if (last) mesh.quad(last[j], last[k], ids[k], ids[j]); else mesh.triangle(middle, ids[k], ids[j]); }
    last = ids;
  }
  close(mesh, Array.from({ length: M }, (_, j) => point(far, j)), -far * 0.2 - 1);
  return mesh.build();
}
function folded(land: (x: number, z: number) => number, far: number, fold: number): MeshData {
  const mesh = new MeshBuilder(), N = Math.min(90, Math.ceil(far / fold)), at = (i: number, j: number): Vec3 => [i * fold, land(i * fold, j * fold), j * fold];
  const face = (a: Vec3, b: Vec3, c: Vec3): void => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n), m: Vec3 = [n[0] / l, n[1] / l, n[2] / l]; mesh.triangle(mesh.vertex(a, m), mesh.vertex(b, m), mesh.vertex(c, m)); };
  for (let i = -N; i < N; i++) for (let j = -N; j < N; j++) { const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1); if (foldsUp(i, j)) { face(a, d, b); face(a, c, d); } else { face(a, c, b); face(d, b, c); } }
  const side = Array.from({ length: 2 * N }, (_, i) => i - N);
  close(mesh, [...side.map((i) => at(i, -N)), ...side.map((j) => at(N, j)), ...side.map((i) => at(-i, N)), ...side.map((j) => at(-N, -j))], -far * 0.2 - 1);
  return mesh.build();
}

export const ground = defineGenerator({
  id: 'surroundings.ground', version: '1.0.0', category: 'surroundings',
  title: 'Ground',
  summary: 'Land that reaches to the horizon and dissolves into the sky there: sand with dunes, rock with stones, fresh snow, a meadow with grass and flowers, or folded paper.',
  notes: 'It brings no light, so put surroundings.sky beside it, or any light with an environment. The middle is level at y = `top`, which is 0, so a thing with y = 0 at x = 0, z = 0 stands on it; `flat` is the radius of that place. Hills rise at the sides and behind, and stay low in front (+Z), where the camera stands. All sizes are in metres: set `metre` to the units that make one metre. For a landscape in a scene of small numbers, lower it: with metre 10 a thing 100 units high is 10 m high, and hills of 20 m need hills 20, hillWidth 120, flat 8, horizon 2000. In a generator, `groundHeight({ kind, metre, hills, … })` gives the height at any x, z, for things on the hills.',
  tags: ['ground', 'floor', 'land', 'terrain', 'landscape', 'desert', 'dunes', 'sand', 'beach', 'rock', 'stone', 'mountain', 'snow', 'winter', 'ice', 'meadow', 'grass', 'flowers', 'field', 'paper', 'origami', 'planet', 'horizon', 'outdoor'], temporal: 'closed-form', cost: { cookMs: 400, triangles: 160000, instances: 4000 },
  params: {
    kind: p.choice<GroundKind>('sand', GROUNDS, { group: 'Ground' }),
    tint: p.color([1, 1, 1], { group: 'Ground', description: 'Multiplied into the natural colour. White changes nothing. [1, 0.35, 0.2] on sand is Mars.' }),
    scatter: p.float(0.5, { min: 0, max: 1, group: 'Ground', description: 'Stones on rock and sand, grass and flowers in the meadow. 0 is bare.' }),
    relief: p.float(1, { min: 0, max: 2, group: 'Ground', description: 'Strength of the fine structure: ripples, cracks, crystals.' }),
    hills: p.float(DEFAULTS.hills, { min: 0, max: 2000, scale: 'linear', group: 'Land', description: 'Height of the hills in metres. 0 is a plain.' }),
    hillWidth: p.float(DEFAULTS.hillWidth, { min: 0.2, max: 20000, scale: 'log', group: 'Land', description: 'From one hill to the next, in metres.' }),
    flat: p.float(DEFAULTS.flat, { min: 0.02, max: 5000, scale: 'log', group: 'Land', description: 'Radius of the level place in the middle, in metres.' }),
    variant: p.int(DEFAULTS.variant, { min: 1, max: 999, group: 'Land', description: 'Another number, another land.' }),
    horizon: p.float(80, { min: 1, max: 50000, scale: 'log', group: 'Distance', description: 'How far the land reaches, in metres. There it has dissolved into the sky.' }),
    haze: p.float(0.5, { min: 0, max: 1, group: 'Distance', description: '0: clear until shortly before the horizon. 1: the distance is pale at once.' }),
    wind: p.float(0.5, { min: 0, max: 2, group: 'Motion', description: 'Moves the grass near the middle.' }),
    metre: p.float(1000, { min: 0.01, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre. 1000 for scenes in millimetres.' }),
    top: p.float(0, { min: -100000, max: 100000, group: 'Size', description: 'Height y of the level place, in scene units.' }),
  },
  examples: {
    dunes: { kind: 'sand', hills: 0.7 }, 'red planet': { kind: 'rock', tint: [1.6, 0.62, 0.34], hills: 0.8 }, 'winter morning': { kind: 'snow' }, 'flower meadow': { kind: 'meadow', scatter: 0.9 }, origami: { kind: 'paper', hills: 1.1, hillWidth: 3 }, 'plain of salt': { kind: 'snow', hills: 0, relief: 0.5 },
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const kind = q.kind, far = Math.max(q.horizon, q.flat * 4), o: LandOptions = { kind, hills: q.hills, hillWidth: q.hillWidth, flat: q.flat, variant: q.variant }, land = landOf(o), at = (): Xform => xform().translate(0, q.top, 0).scale(q.metre);
    const tinted = (c: Vec3): Vec3 => c.map((x, i) => Math.min(0.95, Math.max(0, x * q.tint[i]))) as unknown as Vec3, look = LOOK[kind], fade = [far * (0.6 - 0.57 * q.haze), far * 0.97] as const;
    const wide = Math.min(1, DEFAULTS.hillWidth / q.hillWidth);
    const cover = (more: Partial<Material> = {}): Material => ({ name: kind, baseColor: tinted(look.base), metallic: 0, roughness: look.roughness, ior: look.ior, finish: { program: look.program, a: [fade[0], fade[1], q.relief, wide], b: [...tinted(look.other), 0] }, ...more });
    const instances: InstanceSet[] = [fixed(kind, kind === 'paper' ? folded(land, far, foldOf(o)) : rolling(land, far, q.flat), cover(), [at()])], r = context.random.stream(`${kind} ${q.variant}`);
    // Between the camera and the subject little may stand.
    const inFront = (x: number, z: number): boolean => z > -q.flat * 0.3 && Math.abs(x) < 0.35 * Math.max(z, 0) + q.flat * 1.15;
    // The land grows with the hills, but a stone or a blade of grass has its own size.
    const open = (x: number, z: number, d: number): number => (inFront(x, z) ? 0.25 : 1) * smoothstep(q.flat * 0.9, q.flat * 1.5, d);

    if ((kind === 'rock' || kind === 'sand') && q.scatter > 0) {
      const rock = kind === 'rock', size = (rock ? 0.32 : 0.09) / Math.sqrt(wide), reach = Math.min(far * 0.5, Math.max(22, q.flat * 6)), count = Math.round((rock ? 700 : 220) * q.scatter), places = scatter(r, count, q.flat, reach, open), shapes = Array.from({ length: 5 }, () => stone(r)), m = rock ? stock.slate({ color: tinted([0.20, 0.185, 0.17]), scale: 0.004 }) : stock.sandstone({ color: tinted([0.36, 0.24, 0.15]), scale: 0.012 });
      shapes.forEach((shape, k) => instances.push(fixed(`stones ${k + 1}`, shape, m, places.filter((_, i) => i % shapes.length === k).map(({ x, z, d }) => { const s = size * (0.12 + 0.95 * r.next() ** 4) * Math.min(1, 0.25 + d / (3 / Math.sqrt(wide))); return at().translate(x, land(x, z) + s * 0.12, z).rotateY(r.range(0, 6.283)).rotateZ(r.range(-0.25, 0.25)).scale(s); }))));
    }
    if (kind === 'meadow' && q.scatter > 0) {
      const reach = Math.min(far * 0.4, 14), green = (c: Vec3): Material => ({ name: 'grass', baseColor: tinted(c), metallic: 0, roughness: 0.65, ior: 1.18, translucency: 0.42 }), tall = 0.17, turn = (2 * Math.PI) / context.duration, slow = Math.max(1, Math.round(context.duration / 4));
      const gust = (t: number, x: number, z: number, own: number): number => q.wind * (0.10 * Math.sin(t * turn * slow - x * 1.7 - z * 0.6) + 0.05 * Math.sin(t * turn * (slow + 1) - x * 3.1 + own));
      const kinds = [[0.105, 0.175, 0.030], [0.135, 0.190, 0.040], [0.205, 0.200, 0.070]] as const, places = scatter(r, Math.round(8000 * q.scatter), 0, reach, (_x, z, d) => (d < q.flat ? 0.8 : 1) * (z > 0 ? 0.8 : 1)).map((o) => ({ ...o, yaw: r.range(0, 6.283), own: r.range(0, 6.283), size: tall * r.range(0.6, 1.15) * (d3(o.d, q.flat)) * (1 + o.d * 0.05) }));
      const spread = (d: number): number => 1 + 1.6 * smoothstep(1.5, 9, d), place = (o: (typeof places)[number], t: number): Xform => { const g = gust(t, o.x, o.z, o.own); return at().translate(o.x, land(o.x, o.z), o.z).rotateZ(-g).rotateX(g * 0.35).rotateY(o.yaw).scale(o.size * spread(o.d), o.size, o.size * spread(o.d)); };
      kinds.forEach((c, k) => { const mine = places.filter((_, i) => (i % 7 < 3 ? 0 : i % 7 < 6 ? 1 : 2) === k), close = mine.filter((o) => o.d < 3.2), wide = mine.filter((o) => o.d >= 3.2), shape = tuft(r, 15); if (close.length) instances.push(moving(`grass ${k + 1}`, shape, green(c), close.length, (t, i) => place(close[i], t))); if (wide.length) instances.push(fixed(`far grass ${k + 1}`, shape, green(c), wide.map((o) => place(o, 0)))); });
      const groups = context.random.stream('flowers'), beds = Array.from({ length: 16 }, () => ({ x: groups.range(-4, 4), z: groups.range(-5, 1.2), w: groups.range(0.25, 0.9) }));
      const flowers = scatter(groups, Math.round(420 * q.scatter), q.flat * 1.05, 5, (x, z) => (inFront(x, z) ? 0.03 : 1) * Math.min(1, 0.06 + beds.reduce((n, b) => n + Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / b.w ** 2), 0))).map((o) => ({ ...o, yaw: groups.range(0, 6.283), own: groups.range(0, 6.283), size: tall * groups.range(0.8, 1.3) }));
      if (flowers.length) {
        const head = (i: number, t: number): Xform => place(flowers[i], t), n = flowers.length;
        instances.push(moving('stalks', stalk(), { ...green([0.12, 0.19, 0.045]), name: 'stalk', translucency: 0 }, n, (t, i) => head(i, t)), moving('petals', petals(), { name: 'petals', baseColor: [0.80, 0.79, 0.75], metallic: 0, roughness: 0.7, translucency: 0.35 }, n, (t, i) => head(i, t)),
          moving('hearts', UNIT_SPHERE, { name: 'hearts', baseColor: [0.72, 0.40, 0.03], metallic: 0, roughness: 0.8 }, n, (t, i) => head(i, t).translate(0, 0.995, 0).scale(0.045, 0.026, 0.045)));
      }
    }
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
/** Short grass in the level place, so that whatever stands there can be seen. */
const d3 = (d: number, flat: number): number => 0.28 + 0.72 * smoothstep(flat * 0.8, flat * 2.2, d);
