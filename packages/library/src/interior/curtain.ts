import { MeshBuilder } from '@genesis/geometry';
import { defineGenerator, p, xform, type InstanceSet, type Material, type MeshData, type Random, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import { fixed } from '../instances.ts';

/** Fine cloth seen from some way off: thicker threads and thin places. a = [units per mm, strength, how much the folds shade, _]. */
const VOILE: SurfaceProgram = { id: 'int_voile', wgsl: /* wgsl */ `
fn int_voile_h(p: vec2i) -> f32 { var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u); h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u; return f32(h >> 8u) / 16777216.0; }
fn int_voile_n(p: vec2f) -> f32 { let c = vec2i(floor(p)); let f = fract(p); let u = f * f * (3.0 - 2.0 * f); return mix(mix(int_voile_h(c), int_voile_h(c + vec2i(1, 0)), u.x), mix(int_voile_h(c + vec2i(0, 1)), int_voile_h(c + vec2i(1, 1)), u.x), u.y); }
fn int_voile(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x; let pixel = (*s).footprint / a.x; let see = 1.0 - smoothstep(1.5, 5.0, pixel);
  let warp = int_voile_n(vec2f((q.x + q.z) * 0.35, q.y * 0.012)); let weft = int_voile_n(vec2f((q.x + q.z) * 0.010, q.y * 0.30)); let cloud = int_voile_n(q.xy * 0.02 + 31.0);
  // Light takes a longer way through a fold that turns away, so its sides are darker and warmer than its front.
  let front = abs(normalize((*s).shade_n).z); (*s).base *= mix(vec3f(1.0), mix(vec3f(0.50, 0.46, 0.40), vec3f(1.0), smoothstep(0.10, 0.92, front)), a.z);
  (*s).base *= 1.0 + a.y * (((warp - 0.5) * 0.10 + (weft - 0.5) * 0.08) * see + (cloud - 0.5) * 0.07);
}` };
/** Thin curtain cloth that the sun shines through. */
export const sheer = ({ scale = 1, color = [0.86, 0.835, 0.775] as Vec3, translucency = 0.55, openness = 0.12 } = {}): Material => ({
  name: 'sheer cloth', baseColor: color, metallic: 0, roughness: 0.95, ior: 1.3, translucency, openness, finish: { program: VOILE, a: [scale, 1, 0.85, 0] },
});

export interface Drape {
  /** Width of the opening that this cloth covers, its height, and how much wider than the opening the cloth is. */
  readonly width: number; readonly height: number; readonly fullness?: number;
  /** 0 hangs straight, 1 is pulled wholly to its side. */
  readonly drawn?: number;
  /** Height of the band that holds it, from the lower edge, as a share of the whole. */
  readonly tie?: number; readonly folds?: number;
  /** For a pair: how much less the right one is drawn, and how much lower its band sits. 0 makes both alike. */
  readonly uneven?: number;
}
/**
 * A cloth that hangs from a rod in the plane z = 0 and is drawn to the left. It is one surface: its upper left corner is at the origin,
 * and it hangs to y = -height. Folds keep the length of the cloth, so they get deeper where it is pushed together.
 */
export function drape({ width, height, fullness = 1.7, drawn = 0.75, tie = 0.3, folds = 9 }: Drape, r: Random): MeshData {
  const NU = 60 * folds >> 1, NV = 150, mesh = new MeshBuilder(), phase = Array.from({ length: 6 }, () => r.next() * 6.283), own = Array.from({ length: folds + 2 }, () => 0.3 + 1.3 * r.next());
  const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // The inner edge runs in a soft bow from the top to the band, and widens a little below it.
  const inner = (v: number): number => { const at = 1 - tie; if (v < at) { const s = v / at; return 1 - drawn * (0.90 * s + 0.10 * s * s * s) - 0.05 * drawn * Math.sin(Math.PI * s); } const s = (v - at) / tie; return 1 - drawn * (1 - 0.055 * smooth(0, 0.8, s)); };
  const outer = (v: number): number => 0.015 + 0.035 * drawn * smooth(0.3, 1 - tie, v) * (1 - 0.8 * smooth(1 - tie, 1, v));
  const at = (u: number, v: number): Vec3 => {
    const x0 = outer(v) * width, x1 = Math.max(x0 + width * 0.08, inner(v) * width), w = x1 - x0, wave = w / folds, tight = Math.min(5.5, (fullness * width) / w);
    const deep = Math.min(wave * 1.5, (wave / Math.PI) * Math.sqrt(Math.max(0.02, tight - 1)) * 0.8);
    const wander = 0.85 * Math.sin(u * 5.1 + phase[0] + v * 1.7) + 0.38 * Math.sin(u * 11.3 + phase[1] - v * 2.9), f = u * folds + wander * (0.25 + 0.5 * v), k = Math.min(folds + 1, Math.max(0, Math.floor(u * folds))), g = u * folds - k, size = own[k] + ((own[k + 1] ?? 1) - own[k]) * (g * g * (3 - 2 * g));
    const a = 2 * Math.PI * f, z = deep * size * (Math.sin(a) + 0.28 * Math.sin(2 * a + phase[2] + 2 * v) + 0.12 * Math.sin(3 * a + phase[3] - 5 * v)) * (0.35 + 0.65 * smooth(0, 0.25, v));
    const sag = drawn * width * 0.05 * u * smooth(0, 1 - tie, v) * (1 - smooth(1 - tie, 1, v));
    return [x0 + w * (u - (0.08 / folds) * Math.sin(2 * a) * Math.min(1, tight - 1)), -height * v - sag, z];
  };
  const ids = Array.from({ length: NU + 1 }, (_, i) => Array.from({ length: NV + 1 }, (_, j) => {
    const u = i / NU, v = j / NV, e = 1e-3, a = at(u + e, v), b = at(u - e, v), c = at(u, v - e), d = at(u, v + e), x = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], y = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    const n: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.hypot(...n) || 1;
    return mesh.vertex(at(u, v), [n[0] / l, n[1] / l, n[2] / l]);
  }));
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) mesh.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]);
  return mesh.build();
}

export const curtain = defineGenerator({
  id: 'interior.curtain', version: '1.0.0', category: 'interior',
  title: 'Thin curtain',
  summary: 'One or two thin white curtains that sunlight shines through: they glow against the light, show the window behind them and throw a soft shadow with folds.',
  notes: 'The rod runs along x, with its middle at x, z and its height at y + height, so the hem hangs at y. Put it between the window and the room, some 60 mm in front of the wall. A light behind it does the work: from the front it is only a white cloth. Path traced pictures show the light through it.',
  tags: ['cloth', 'window', 'drape', 'veil', 'fabric', 'home', 'light'], temporal: 'static', cost: { cookMs: 60, triangles: 160000, instances: 2 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre.' }),
    width: p.float(1.4, { min: 0.1, max: 10, unit: 'm', group: 'Size' }), height: p.float(2.4, { min: 0.1, max: 10, unit: 'm', group: 'Size' }),
    pair: p.bool(true, { group: 'Hang', description: 'Two curtains that part in the middle. Off: one, drawn to the left.' }),
    drawn: p.float(0.75, { min: 0, max: 0.92, group: 'Hang', description: '0 hangs closed, 0.9 is pulled wholly to the side.' }),
    tie: p.float(0.3, { min: 0.05, max: 0.7, group: 'Hang', description: 'Height of the band that holds them, as a share of the height.' }),
    folds: p.int(8, { min: 2, max: 30, group: 'Hang' }), fullness: p.float(1.7, { min: 1.05, max: 4, group: 'Hang', description: 'How much wider the cloth is than what it covers. More makes deeper folds.' }),
    color: p.color([0.86, 0.835, 0.775], { group: 'Cloth' }),
    translucency: p.float(0.55, { min: 0, max: 1, group: 'Cloth', description: 'Share of the scattered light that comes through. 0 is a heavy curtain.' }),
    openness: p.float(0.12, { min: 0, max: 0.95, group: 'Cloth', description: 'Gaps between the threads. More shows the window behind and lets sharp sunlight through.' }),
    x: p.float(0, { min: -100000, max: 100000, group: 'Place' }), y: p.float(0, { min: -100000, max: 100000, group: 'Place' }), z: p.float(0, { min: -100000, max: 100000, group: 'Place' }), turn: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place' }),
  },
  inputs: { material: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const k = q.metre / 1000, at = xform().translate(q.x, q.y, q.z).rotateY((q.turn * Math.PI) / 180).scale(k);
    return { outputs: { scene: { kind: 'scene', lights: [], instances: hang(at, { ...q, width: q.width * 1000, height: q.height * 1000 }, inputs.material ?? sheer({ color: q.color as Vec3, translucency: q.translucency, openness: q.openness }), (n) => context.random.stream(n)) } } };
  },
});
/** Curtains in millimetres, the middle of their hem at the origin of `at`. */
export function hang(at: ReturnType<typeof xform>, q: Drape & { readonly pair: boolean }, material: Material, stream: (name: string) => Random): InstanceSet[] {
  const one = { ...q, width: q.pair ? q.width / 2 : q.width }, side = (s: 1 | -1) => xform().matrix(Array.from(at.m) as never).translate((-s * q.width) / 2, q.height, 0).scale(s, 1, 1);
  return q.pair ? [fixed('left curtain', drape(one, stream('left')), material, [side(1)]), fixed('right curtain', drape({ ...one, drawn: (one.drawn ?? 0.75) * (1 - (q.uneven ?? 0)), tie: (one.tie ?? 0.3) * (1 - 0.6 * (q.uneven ?? 0)) }, stream('right')), material, [side(-1)])] : [fixed('curtain', drape(one, stream('left')), material, [side(1)])];
}
