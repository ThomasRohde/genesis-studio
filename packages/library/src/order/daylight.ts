import { defineGenerator, p, xform, type AreaLight, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import { lathe } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { kelvin } from '../studio/lighting.ts';

/**
 * Dark plaster with the ground plan of the choreography inlaid in brass: the circles of the torus
 * and the rays and rim of the sun. a = [spacing, pieces per side, line width, strength].
 */
export const GROUND_PLAN: SurfaceProgram = {
  id: 'fin_ground_plan',
  wgsl: /* wgsl */ `
fn fin_ground_plan_h(i: vec2f) -> f32 { return fract(sin(dot(i, vec2f(127.1, 311.7))) * 43758.5453); }
fn fin_ground_plan_n(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(fin_ground_plan_h(i), fin_ground_plan_h(i + vec2f(1.0, 0.0)), u.x), mix(fin_ground_plan_h(i + vec2f(0.0, 1.0)), fin_ground_plan_h(i + 1.0), u.x), u.y);
}
fn fin_ground_plan_line(d: f32, w: f32, f: f32) -> f32 { let e = max(f, 0.05); return clamp((w * 0.5 + e * 0.5 - abs(d)) / e, 0.0, min(1.0, w / e)); }
fn fin_ground_plan(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p.xz; let f = (*s).footprint; let side = a.x * a.y; let ring = side / 6.2831853; let r = length(q);
  var v = 0.0; var w = 0.5; var c = q * 0.012;
  for (var i = 0; i < 4; i++) { v += fin_ground_plan_n(c) * w; c = vec2f(c.x * 0.8 - c.y * 0.6, c.x * 0.6 + c.y * 0.8) * 2.07; w *= 0.5; }
  (*s).base *= 1.0 + (v - 0.47) * 0.05;
  if (abs((*s).n.y) < 0.99) { return; }
  var k = 0.0;
  for (var i = 0; i < 3; i++) { k = max(k, fin_ground_plan_line(r - ring * f32(i + 1), a.z, f)); }
  k = max(k, fin_ground_plan_line(r - ring - side, a.z * 1.6, f));
  if (r > ring && r < ring + side) {
    let t = atan2(q.y, q.x) / 6.2831853 * a.y; let d = (fract(t) - 0.5) * 6.2831853 * r / a.y;
    k = max(k, 0.5 * fin_ground_plan_line(d, a.z * 0.7, f));
  }
  (*s).base = mix((*s).base, vec3f(0.62, 0.40, 0.17), k * a.w); (*s).roughness = mix((*s).roughness, 0.4, k * a.w);
}`,
};

export const daylightStudio = defineGenerator({
  id: 'lighting.daylight-studio', version: '1.0.0', category: 'lighting',
  title: 'Daylight studio',
  summary: 'A seamless petrol-blue room under an even sky. One small warm sun draws crisp shadows, a wide cool window stands behind as a rim, a long strip light draws a line of reflections, and a ground plan is inlaid in the floor in brass.',
  notes: 'Built for thousands of small matt and glazed parts: even light means little noise. sunAzimuth −90° shines from +Z, as for cameras.',
  tags: ['light', 'daylight', 'high key'], temporal: 'static', cost: { cookMs: 5, triangles: 8000, instances: 1 },
  params: {
    sun: p.float(1300, { min: 0, max: 20000, group: 'Sun', description: 'Radiance. The light on the floor grows with this and with the square of the size.' }), sunTemperature: p.float(4200, { min: 1800, max: 12000, unit: 'K', group: 'Sun' }),
    sunAzimuth: p.float(-168, { min: -720, max: 720, unit: '°', group: 'Sun' }), sunElevation: p.float(35, { min: 5, max: 89, unit: '°', group: 'Sun' }),
    sunSize: p.float(200, { min: 5, max: 1500, group: 'Sun', description: 'Diameter. A larger sun has softer shadows.' }),
    window: p.float(4, { min: 0, max: 60, group: 'Window' }), windowTemperature: p.float(7200, { min: 1800, max: 12000, unit: 'K', group: 'Window' }), windowAzimuth: p.float(80, { min: -720, max: 720, unit: '°', group: 'Window' }),
    strip: p.float(12, { min: 0, max: 200, group: 'Strip', description: 'A long narrow light. Polished parts show it as a line that travels when its height changes.' }), stripTemperature: p.float(6000, { min: 1800, max: 12000, unit: 'K', group: 'Strip' }),
    stripAzimuth: p.float(90, { min: -720, max: 720, unit: '°', group: 'Strip' }), stripElevation: p.float(35, { min: 5, max: 89, unit: '°', group: 'Strip' }),
    sky: p.float(0.2, { min: 0, max: 10, group: 'Sky' }),
    floor: p.color([0.008, 0.013, 0.023], { group: 'Room' }), floorIor: p.float(1.2, { min: 1.05, max: 2, group: 'Room', description: 'Sheen of the floor. Under a strong sun a dark floor of 1.5 looks grey, because it reflects 4 % of the light whatever its colour. 1.2 reflects 0.8 %.' }), plan: p.float(0.55, { min: 0, max: 1, group: 'Room', description: 'Strength of the lines on the floor.' }),
    spacing: p.float(10, { min: 1, max: 100, group: 'Room', locked: true }), side: p.int(64, { min: 8, max: 64, group: 'Room', locked: true }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const colour = (k: number, i: number): Vec3 => { const c = kelvin(k); return [c[0] * i, c[1] * i, c[2] * i]; }, deg = Math.PI / 180;
    const from = (az: number, el: number, d: number): Vec3 => [Math.cos(az * deg) * Math.cos(el * deg) * d, Math.sin(el * deg) * d, -Math.sin(az * deg) * Math.cos(el * deg) * d];
    const lights: AreaLight[] = ([
      { name: 'sun', shape: 'disc', position: from(q.sunAzimuth, q.sunElevation, 2300), target: [0, 100, 0], size: [q.sunSize, q.sunSize], radiance: colour(q.sunTemperature, q.sun), falloff: 0, visible: false },
      { name: 'window', shape: 'rect', position: from(q.windowAzimuth, 34, 2300), target: [0, 120, 0], size: [1500, 900], radiance: colour(q.windowTemperature, q.window), falloff: 0.6, visible: false },
      { name: 'strip', shape: 'rect', position: from(q.stripAzimuth, q.stripElevation, 1900), target: [0, 120, 0], size: [2600, 130], radiance: colour(q.stripTemperature, q.strip), falloff: 0, visible: false },
    ] satisfies AreaLight[]).filter((l) => l.radiance[1] > 0);
    // A floor that rises into a wall without an edge.
    const flat = 2500, bend = 1100, top = 2000, inner = Array.from({ length: 25 }, (_, i): [number, number] => { const a = (i / 24) * (Math.PI / 2); return [flat + bend * Math.sin(a), bend * (1 - Math.cos(a))]; });
    const room = lathe([[0, -30], [flat + bend + 30, -30], [flat + bend + 30, top], [flat + bend, top], ...inner.reverse(), [1200, 0], [0, 0]], 128);
    return { outputs: { scene: {
      kind: 'scene', lights,
      instances: [fixed('room', room, { name: 'plaster', baseColor: q.floor, metallic: 0, roughness: 0.85, ior: q.floorIor, finish: { program: GROUND_PLAN, a: [q.spacing, q.side, 2, q.plan] } }, [xform()])],
      environment: { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.x * mix(vec3f(0.95, 0.93, 0.9), vec3f(0.86, 0.96, 1.1), smoothstep(0.0, 0.9, d.y)); }', a: [q.sky, 0, 0, 0] },
    } } };
  },
});
