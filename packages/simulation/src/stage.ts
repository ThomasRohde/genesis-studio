import { defineGenerator, p, type AreaLight, type Vec3 } from '@genesis/sdk';

/** Three soft sources around the origin in an almost black room. */
export const voidStage = defineGenerator({
  id: 'lighting.void', version: '1.0.0', category: 'lighting',
  title: 'Void with three soft lights', summary: 'A large key above, a cold rim behind and a weak warm fill from below, in an almost black room. Made for subjects that float.',
  tags: ['light', 'dark'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    size: p.float(100, { min: 1, max: 5000, scale: 'log', group: 'Setup', locked: true, description: 'Radius of the subject.' }),
    key: p.float(9, { min: 0, max: 200, group: 'Key' }), keyColor: p.color([1, 0.93, 0.84], { group: 'Key' }), keyAzimuth: p.float(-140, { min: -360, max: 360, unit: '°', group: 'Key' }), keyElevation: p.float(52, { min: -90, max: 90, unit: '°', group: 'Key' }),
    rim: p.float(14, { min: 0, max: 200, group: 'Rim' }), rimColor: p.color([0.5, 0.74, 1], { group: 'Rim' }), rimAzimuth: p.float(48, { min: -360, max: 360, unit: '°', group: 'Rim' }), rimElevation: p.float(12, { min: -90, max: 90, unit: '°', group: 'Rim' }),
    fill: p.float(0.5, { min: 0, max: 50, group: 'Fill' }), fillColor: p.color([1, 0.62, 0.42], { group: 'Fill' }),
    ambient: p.float(0.012, { min: 0, max: 1, group: 'Fill' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const rad = Math.PI / 180, R = q.size;
    const light = (name: string, az: number, el: number, distance: number, w: number, h: number, colour: Vec3, power: number): AreaLight => ({
      name, shape: 'rect', target: [0, 0, 0], size: [w * R, h * R], radiance: [colour[0] * power, colour[1] * power, colour[2] * power], falloff: 0.7,
      position: [Math.cos(az * rad) * Math.cos(el * rad) * distance * R, Math.sin(el * rad) * distance * R, -Math.sin(az * rad) * Math.cos(el * rad) * distance * R],
    });
    return { outputs: { scene: { kind: 'scene', instances: [], environment: { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.x * mix(vec3f(0.35, 0.42, 0.6), vec3f(1.0, 0.95, 0.9), smoothstep(-0.6, 1.0, d.y)); }', a: [q.ambient, 0, 0, 0] }, lights: [
      light('key', q.keyAzimuth, q.keyElevation, 4, 3, 2, q.keyColor, q.key), light('rim', q.rimAzimuth, q.rimElevation, 4, 0.8, 3.4, q.rimColor, q.rim), light('fill', -90, -55, 4, 3, 3, q.fillColor, q.fill),
    ].filter((l) => Math.max(...l.radiance) > 0) } } };
  },
});

/** Surroundings for mirrors and glass. They only live in the environment, because a mirror needs something soft to look at, not something bright. */
export const mirrorStage = defineGenerator({
  id: 'lighting.mirror-room', version: '1.0.0', category: 'lighting',
  title: 'Room for mirrors', summary: 'Soft panels overhead, two coloured strips at the sides and a warm floor, with a dark belt at eye level so that the background stays quiet.',
  notes: 'There are no area lights in it, so rough and diffuse surfaces look noisy here. Use lighting.void for those.',
  tags: ['light', 'reflection', 'studio'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    top: p.float(5, { min: 0, max: 100, group: 'Overhead' }), topColor: p.color([1, 0.95, 0.88], { group: 'Overhead' }), panels: p.float(2.2, { min: 0.2, max: 12, group: 'Overhead', description: 'Number of panels across the ceiling.' }),
    left: p.float(7, { min: 0, max: 100, group: 'Sides' }), leftColor: p.color([1, 0.42, 0.12], { group: 'Sides' }), leftAzimuth: p.float(175, { min: -360, max: 360, unit: '°', group: 'Sides' }),
    right: p.float(8, { min: 0, max: 100, group: 'Sides' }), rightColor: p.color([0.22, 0.55, 1], { group: 'Sides' }), rightAzimuth: p.float(20, { min: -360, max: 360, unit: '°', group: 'Sides' }), stripWidth: p.float(9, { min: 1, max: 90, unit: '°', group: 'Sides' }),
    floor: p.float(0.35, { min: 0, max: 20, group: 'Floor' }), floorColor: p.color([1, 0.6, 0.35], { group: 'Floor' }),
    horizon: p.float(0.018, { min: 0, max: 2, group: 'Floor' }), horizonColor: p.color([0.4, 0.55, 0.9], { group: 'Floor' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const n = (x: number): string => x.toFixed(5), c = (v: Vec3, power: string): string => `(vec3f(${v.map(n).join(', ')}) * ${power})`, rad = Math.PI / 180;
    const strip = (az: string, colour: Vec3, power: string): string => `
  { let turn = dot(normalize(vec2f(d.x, -d.z) + vec2f(1e-6, 0.0)), vec2f(cos(${az}), sin(${az})));
    let across = acos(clamp(turn, -1.0, 1.0)) / ${n(q.stripWidth * rad)};
    c += ${c(colour, power)} * smoothstep(1.0, 0.55, across) * smoothstep(-0.55, -0.2, d.y) * smoothstep(0.72, 0.4, d.y) * (0.55 + 0.45 * d.y); }`;
    return { outputs: { scene: { kind: 'scene', instances: [], lights: [], environment: { wgsl: /* wgsl */ `
// a = strength of overhead, left, right, floor. b = strength of the horizon, panels, azimuths of left and right.
fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  var c = ${c(q.horizonColor, 'b.x')} * (0.35 + 0.65 * exp(-abs(d.y + 0.08) * 5.0));
  c += ${c(q.floorColor, 'a.w')} * smoothstep(-0.26, -0.58, d.y) * (1.0 - 0.85 * smoothstep(-0.5, -0.92, d.y)); // a ring of light, darker right below the subject
  if (d.y > 0.0) { // panels on a flat ceiling, so they run together towards the horizon like real ones
    let q = d.xz / max(d.y, 0.05);
    let row = abs(fract(q.x * b.y / 4.0 + 0.5) - 0.5) * 2.0;
    let along = 0.35 + 0.65 * smoothstep(1.9, -0.6, abs(q.y - 0.3));                 // brighter in the middle, like a lamp behind cloth
    c += ${c(q.topColor, 'a.x')} * along * smoothstep(0.66, 0.22, row) * smoothstep(1.9, 1.3, abs(q.x)) * smoothstep(1.9, 1.3, abs(q.y)) * smoothstep(0.36, 0.55, d.y);
  }${strip('b.z', q.leftColor, 'a.y')}${strip('b.w', q.rightColor, 'a.z')}
  return c;
}`, a: [q.top, q.left, q.right, q.floor], b: [q.horizon, q.panels, q.leftAzimuth * rad, q.rightAzimuth * rad] } } } };
  },
});
