import { defineGenerator, p, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import { noiseWgsl } from '../world/day.ts';

/** Where one can see `distance` far, a twentieth of the light of a thing is left at that distance. */
export const thickness = (distance: number): number => 3 / distance;

/**
 * Fog that lies on a height and thins out above it, in banks that drift. a = [extinction, bottom, height, banks], b = [shafts, width of
 * a shaft, size of a bank, how far the banks go in one loop, in their own size, and how much of the loop one second is, see `pace`].
 */
export const MIST: SurfaceProgram = {
  id: 'air_mist',
  wgsl: /* wgsl */ `${noiseWgsl('air_mist')}
fn air_mist_phase(b: vec4f) -> f32 { return fract(frame.time * (b.w - floor(b.w))); }
// Two copies that drift, one fading out while the other fades in. So the loop closes at every speed.
fn air_mist_drift(p: vec3f, way: f32, phase: f32, octaves: i32) -> f32 {
  if (way == 0.0) { return air_mist_fbm(p, octaves); }
  return (air_mist_fbm(p - vec3f(phase * way, 0.0, 0.0), octaves) * (1.0 - phase) + air_mist_fbm(p - vec3f((phase - 1.0) * way, 0.0, 0.0), octaves) * phase) / sqrt(phase * phase + (1.0 - phase) * (1.0 - phase));
}
fn air_mist(p: vec3f, a: vec4f, b: vec4f) -> f32 {
  let h = max(p.y - a.y, 0.0) / a.z; let k = a.x * exp(-h); if (a.w <= 0.0 || k < 0.004 * a.x) { return k; }
  let n = air_mist_drift(p * vec3f(1.0, 1.9, 1.0) / b.z, floor(b.w) / 100.0, air_mist_phase(b), 2);
  return k * clamp(1.0 + 1.9 * a.w * n, 0.12, 2.4);
}
fn air_mist_sum(y: f32, a: vec4f) -> f32 { let h = y - a.y; return select(a.z * (1.0 - exp(-h / a.z)), h, h < 0.0); }
fn air_mist_depth(o: vec3f, d: vec3f, t: f32, a: vec4f, b: vec4f) -> f32 {
  // Fog hands light on many times. So what comes through falls with one over the thickness, much slower than the picture of a lamp.
  let far = min(t, 1e6); var tau = a.x * far * exp(-max(o.y - a.y, 0.0) / a.z);
  if (abs(d.y) * far > 1e-3 * a.z) { tau = a.x * (air_mist_sum(o.y + d.y * far, a) - air_mist_sum(o.y, a)) / d.y; }
  tau = log(1.0 + 0.42 * tau);
  // The sun falls through gaps, as those of leaves or clouds. They hang so far up that the shafts stand still while things move.
  if (b.x > 0.0 && t > 2e4 && t < 1e20) {
    let side = normalize(cross(d, vec3f(0.31, 0.17, 0.94))); let top = cross(d, side);
    let q = vec3f(dot(o, side), dot(o, top), 0.0) / b.y; let sway = 6.2832 * air_mist_phase(b);
    let n = air_mist_fbm(q + 5.3 + 0.12 * vec3f(sin(sway), cos(sway), 0.0), 2);
    tau += b.x * 5.0 * smoothstep(0.16, -0.14, n);
  }
  // Whatever makes the gaps also covers most of the sky.
  if (t >= 1e20) { tau += 1.1 * b.x; }
  return tau;
}
fn air_mist_reach(o: vec3f, d: vec3f, a: vec4f, b: vec4f) -> f32 {
  let top = a.y + 5.5 * a.z; if (d.y > 0.0) { return max(top - o.y, 0.0) / max(d.y, 1e-6); } return 1e30;
}`,
};
/** Way in hundredths and turns per second in one number. A 32-bit float holds both. */
export const pace = (way: number, seconds: number): number => (way <= 0 ? 0 : Math.round(Math.min(way, 40) * 100) + Math.min(0.96875, 1 / Math.max(seconds, 1e-3)));

export const mist = defineGenerator({
  id: 'surroundings.mist', version: '1.0.0', category: 'surroundings',
  title: 'Mist',
  summary: 'Mist, fog or haze around a scene. Far things fade, light beams show, and the air glows round the sun. From a thin veil that gives depth to thick fog on the ground.',
  notes: 'It takes its light from the lamps and the sky of the scene, so put it beside `surroundings.sky` or your own lamps. A scene has one mist, and the last one in `output` counts. Begin with `distance`: three times as far as the subject for a breath of depth, once for real fog. A low sun behind the subject shows it best. `shafts` lets the sun fall through gaps, as under trees. It works on suns only, that is on lamps more than 20000 units away. The quick preview does not show it.',
  tags: ['mist', 'fog', 'haze', 'air', 'atmosphere', 'depth', 'god rays', 'light beams', 'sunbeams', 'forest', 'morning', 'smoke', 'dust', 'steam'], temporal: 'closed-form', cost: { cookMs: 1 },
  params: {
    distance: p.float(14000, { min: 20, max: 1000000, scale: 'log', group: 'Mist', description: 'How far one can see, in scene units.' }),
    height: p.float(500, { min: 1, max: 100000, scale: 'log', group: 'Mist', description: 'How high it stands, in scene units. Small for fog on the ground, 100000 for air that is the same everywhere.' }),
    y: p.float(0, { min: -100000, max: 100000, group: 'Mist', description: 'Where it lies. Above it the mist thins out.' }),
    color: p.color([0.93, 0.95, 0.97], { group: 'Mist', description: 'White for mist, brown for dust, dark for smoke. Its light comes from the scene.' }),
    glow: p.float(0.5, { min: 0, max: 0.9, group: 'Light', description: 'How much brighter it is towards a lamp or the sun. 0 is even.' }),
    shafts: p.float(0, { min: 0, max: 1, group: 'Light', description: 'Shafts of sunlight, as through leaves or broken clouds.' }),
    shaftSize: p.float(140, { min: 1, max: 100000, scale: 'log', group: 'Light', description: 'Width of the shafts, in scene units.' }),
    banks: p.float(0.45, { min: 0, max: 1, group: 'Banks', description: '0 is even, 1 drifts in thick and thin banks.' }),
    bankSize: p.float(900, { min: 1, max: 100000, scale: 'log', group: 'Banks', description: 'Size of the banks, in scene units.' }),
    wind: p.float(0.6, { min: 0, max: 40, group: 'Banks', description: 'Way of the banks in one round of the scene, in their own size.' }),
  },
  examples: {
    'breath of depth': { distance: 12000, height: 3000, banks: 0.2 }, 'morning fog': { distance: 2200, height: 90, banks: 0.8, bankSize: 500 }, 'thick fog': { distance: 1300, height: 4000, banks: 0.5, glow: 0.3 },
    'sunbeams in a forest': { distance: 5000, height: 2500, shafts: 1, shaftSize: 110, glow: 0.7 }, 'dust storm': { distance: 1500, height: 2500, color: [0.86, 0.6, 0.36], banks: 0.9, wind: 4 }, smoke: { distance: 1800, height: 300, color: [0.35, 0.34, 0.34], banks: 1, glow: 0.3 },
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const k = thickness(q.distance);
    return { outputs: { scene: { kind: 'scene', instances: [], lights: [], medium: {
      program: MIST, a: [k, q.y, q.height, q.banks], b: [q.shafts, q.shaftSize, q.bankSize, pace(q.wind, context.duration)],
      albedo: q.color as Vec3, anisotropy: q.glow, maxDistance: 5 / k, sky: true,
    } } } };
  },
});
