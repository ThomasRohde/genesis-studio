import { defineGenerator, p, xform, type AreaLight, type FourNumbers, type Material, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import { moving, UNIT_SPHERE } from '../instances.ts';
import { thickness } from './mist.ts';

const DEG = Math.PI / 180, FAR = 50000;
/** Light that waves gather on its way down: a net of bright lines. `turn` is an angle, so a loop of whole turns has no seam. The mean is near 1. */
const net = (id: string): string => /* wgsl */ `
fn ${id}_net(at: vec2f, turn: f32) -> f32 {
  var q = at; var c = 0.0;
  for (var i = 0; i < 4; i++) {
    let k = f32(i); let s = turn * (1.0 + f32(i % 2));
    q = vec2f(0.8 * q.x - 0.6 * q.y, 0.6 * q.x + 0.8 * q.y) * 1.13 + vec2f(1.7 * k + 0.4, 2.3);
    q += vec2f(cos(s + 1.1 * q.y) + sin(1.3 * q.y - s + 2.0 * k), sin(s + k - 1.2 * q.x) + cos(1.1 * q.x + s)) * 0.55;
    c += 1.0 / (0.16 + length(vec2f(sin(q.x), cos(q.y))));
  }
  let v = c * 0.235; return v * v * v * v * 0.6;
}`;

/** Clear water below a surface. a = [extinction, height of the surface, rays, width of the net], b = [turn per second, way that takes the light, 0, 0]. */
export const WATER: SurfaceProgram = {
  id: 'deep_water',
  wgsl: /* wgsl */ `${net('deep_water')}
fn deep_water(p: vec3f, a: vec4f, b: vec4f) -> f32 {
  return a.x * (1.0 + 0.22 * sin(p.x * a.x * 1.9 + 0.7) * sin(p.z * a.x * 1.6 + 2.0 * sin(p.y * a.x * 1.3))) * step(p.y, a.y);
}
fn deep_water_depth(o: vec3f, d: vec3f, t: f32, a: vec4f, b: vec4f) -> f32 {
  if (t < 2e4) { return 0.8 * a.x * t; }
  let under = max(a.y - o.y, 0.0); var tau = under / b.y;
  if (t < 1e20 && a.z > 0.0) {
    let q = o.xz + d.xz * (under / max(d.y, 0.08)); let soft = 1.0 / (1.0 + 0.12 * under / max(a.y, a.w));
    tau -= log(max(mix(1.0, deep_water_net(q / a.w, frame.time * b.x), a.z * soft), 0.02));
  }
  return tau;
}
fn deep_water_reach(o: vec3f, d: vec3f, a: vec4f, b: vec4f) -> f32 { if (d.y > 0.0) { return max(a.y - o.y, 0.0) / max(d.y, 1e-6); } return 1e30; }`,
};
/** What lies behind the water. a = [strength, turn, height of the sun, its direction], b = [colour, surface in widths of the net]. */
const BEHIND = /* wgsl */ `${net('under')}
fn under_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let up = d.y * 0.5 + 0.5; let blue = b.xyz; let light = mix(vec3f(1.0), blue / max(max(blue.x, blue.y), max(blue.z, 0.001)), 0.62);
  return a.x * (blue * (0.03 + 0.5 * up * up) + light * 0.8 * smoothstep(0.3, 1.0, d.y));
}
fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  var c = under_soft(d, a, b); if (d.y <= 0.02) { return c; }
  // The whole sky above is squeezed into a round window, and waves break its edge.
  let q = d.xz * (b.w / d.y); let wave = under_net(q, a.y); let sun = vec3f(cos(a.w) * cos(a.z), sin(a.z), -sin(a.w) * cos(a.z));
  let window = smoothstep(0.58, 0.74, d.y + 0.05 * (min(wave, 3.0) - 1.0)); let v = max(dot(d, sun), 0.0);
  return c * mix(0.75, 1.25, window) + a.x * window * vec3f(0.75, 0.95, 1.0) * (0.35 * min(wave, 6.0) + 6.0 * pow(v, 60.0) * min(wave, 4.0));
}
fn environment_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return under_soft(d, a, b); }`;

export const underwater = defineGenerator({
  id: 'surroundings.underwater', version: '1.0.0', category: 'surroundings',
  title: 'Under water',
  summary: 'The world below the surface of the sea or a lake: blue depth, rays of sunlight that dance through the water and over the ground, the bright surface above, and small floating particles.',
  notes: 'It is the whole light of the scene. Do not add `surroundings.sky` or `surroundings.mist` to it, because the last of them in `output` replaces the others. Things stand round y = 0, and `surface` says how high above them the waves are. Upwards it gets lighter and downwards darker. Rays show best against the light: put the sun behind the subject and let the camera look slightly up. Give the ground a pale colour, such as sand, so that the net of light on it shows. The quick preview shows the colours, but neither rays nor distance.',
  tags: ['underwater', 'deep water', 'ocean', 'sea', 'lake', 'aquarium', 'reef', 'diving', 'god rays', 'caustics', 'fish', 'blue', 'particles'], temporal: 'closed-form', cost: { cookMs: 2, instances: 900 },
  params: {
    distance: p.float(4500, { min: 50, max: 1000000, scale: 'log', group: 'Water', description: 'How far one can see, in scene units. Water is never clear: three to five times as far as the subject looks right.' }),
    color: p.color([0.03, 0.34, 0.5], { group: 'Water', description: 'Turquoise for a lagoon, blue for the open sea, green for a lake.' }),
    surface: p.float(1500, { min: 1, max: 100000, scale: 'log', group: 'Water', description: 'Height of the surface, in scene units.' }),
    light: p.float(1, { min: 0, max: 5, group: 'Light', description: 'How bright it is at y = 0. 0.15 is the deep sea.' }),
    rays: p.float(0.85, { min: 0, max: 1, group: 'Light', description: 'Rays of light, and the net of light on the ground.' }),
    waveSize: p.float(130, { min: 1, max: 100000, scale: 'log', group: 'Light', description: 'Width of the waves that make them, in scene units.' }),
    sunHeight: p.float(62, { min: 25, max: 90, unit: '°', group: 'Light' }),
    sunDirection: p.float(75, { min: -360, max: 360, unit: '°', group: 'Light', description: '90 behind the subject, −90 behind the usual camera, 0 on the right.' }),
    particles: p.float(0.4, { min: 0, max: 1, group: 'Particles', description: 'Small things that float in the water.' }),
    particleSize: p.float(2.4, { min: 0.01, max: 1000, scale: 'log', group: 'Particles', description: 'In scene units.' }),
  },
  examples: {
    lagoon: { color: [0.05, 0.5, 0.52], distance: 8000, surface: 700, light: 1.4 }, 'open sea': { color: [0.02, 0.2, 0.55], surface: 3000 }, 'deep sea': { color: [0.02, 0.13, 0.32], light: 0.16, rays: 0.3, surface: 20000, waveSize: 700, particles: 0.9, distance: 3500 },
    lake: { color: [0.16, 0.27, 0.1], distance: 2600, surface: 900, light: 0.8, particles: 0.8 },
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const k = thickness(q.distance), long = Math.max(context.duration, 0.1), most = Math.max(...q.color, 1e-3), tint = q.color.map((x) => 0.3 + (0.7 * x) / most) as unknown as Vec3;
    // Down here the light falls off slowly, over the depth or over the distance that one can see, whichever is more.
    const way = Math.max(q.surface * 1.2, q.distance * 0.6), here = Math.exp(q.surface / way), turn = (2 * Math.PI * Math.max(1, Math.round(long * 0.16))) / long;
    const size = 1.2, r = Math.tan((size * DEG) / 2), el = q.sunHeight * DEG, az = q.sunDirection * DEG, at: Vec3 = [Math.cos(az) * Math.cos(el) * FAR, Math.sin(el) * FAR, -Math.sin(az) * Math.cos(el) * FAR];
    const sun: AreaLight = { name: 'sun', shape: 'disc', position: at, target: [0, 0, 0], size: [2 * r * FAR, 2 * r * FAR], radiance: tint.map((x) => (x * 6.2 * q.light * here) / (Math.PI * r * r)) as unknown as Vec3, falloff: 0, visible: false };
    const numbers = (t: number): FourNumbers => [q.light, turn * (((t % long) + long) % long), el, az];
    const n = Math.round(q.particles * 900), rnd = context.random, room = Math.min(q.distance * 0.3, 1800), tau = 2 * Math.PI;
    const motes = Array.from({ length: n }, () => ({
      x: rnd.range(-room, room), y: rnd.range(-0.45 * room, Math.min(q.surface, 0.8 * room)), z: rnd.range(-room, room), s: q.particleSize * 0.5 * (0.45 + 1.1 * rnd.range(0, 1) ** 3), a: rnd.range(0, tau), b: rnd.range(0, tau), n: rnd.range(0, 1) < 0.5 ? 1 : -1, w: q.particleSize * rnd.range(8, 24),
    }));
    const dust: Material = { name: 'floating particles', baseColor: [0.75, 0.78, 0.7], metallic: 0, roughness: 0.9 };
    return { outputs: { scene: {
      kind: 'scene', lights: q.light > 0 ? [sun] : [],
      instances: n ? [moving('floating particles', UNIT_SPHERE, dust, n, (t, i) => { const m = motes[i], u = (tau * t) / long; return xform().translate(m.x + m.w * Math.sin(m.n * u + m.a), m.y + 0.6 * m.w * Math.sin(m.n * u + m.b), m.z + m.w * Math.cos(m.n * u + m.a)).scale(m.s); })] : [],
      environment: { wgsl: BEHIND, a: numbers, b: [...q.color, q.surface / q.waveSize] as unknown as FourNumbers },
      medium: { program: WATER, a: [k, q.surface, q.rays, q.waveSize], b: [turn, way, 0, 0], albedo: q.color.map((x) => 0.08 + (0.8 * x) / most) as unknown as Vec3, anisotropy: 0.6, maxDistance: 5 / k, sky: true },
    } } };
  },
});
