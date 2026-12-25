import { defineGenerator, p, type AreaLight, type SurfaceProgram, type Vec3 } from '@genesis/sdk';
import { DEFAULT_LAYOUT } from './layout.ts';
import { kelvin } from '../studio/lighting.ts';

/** Thin smoke that lies over the table and thins out upwards. a = [extinction at the table per unit, height of the layer, wisps, size of a wisp]. */
export const HAZE: SurfaceProgram = {
  id: 'med_lab_haze',
  wgsl: /* wgsl */ `
fn med_lab_haze(p: vec3f, a: vec4f, b: vec4f) -> f32 {
  // b.x is the angle of the drift. A whole turn ends where it began.
  let q = p / a.w; let r = p / (a.w * 0.29); let h = max(p.y, 0.0) / a.y;
  let v = sin(q.x + 1.7 * sin(q.z * 0.8 + 0.6 + b.x)) * sin(q.z * 1.3 + 1.1 * sin(q.x * 0.7 - b.x)) * cos(q.y * 1.9 + q.x * 0.4 - q.z * 0.3);
  let w = sin(r.x + 2.1 * v + 1.3 * sin(r.y * 1.1 - b.x)) * sin(r.z * 1.2 + 1.6 * sin(r.x * 0.6 + 2.0 * b.x)) ;
  return a.x * exp(-h * h) * max(0.0, 1.0 + a.z * (v + 0.6 * w));
}`,
};

export const opticsLight = defineGenerator({
  id: 'lighting.optics-lab', version: '1.0.0', category: 'lighting',
  title: 'Dark laboratory',
  summary: 'A dark room with thin haze. One wide, dim lamp overhead, a cool edge light from behind and a small warm one from the side draw the metal and glass, and leave the beams as the brightest thing.',
  tags: ['light', 'haze', 'laboratory'], temporal: 'static',
  params: {
    top: p.float(0.5, { min: 0, max: 20, group: 'Lamps' }), rim: p.float(1.6, { min: 0, max: 60, group: 'Lamps' }), warm: p.float(1.2, { min: 0, max: 100, group: 'Lamps' }), film: p.float(10, { min: 0, max: 400, group: 'Lamps', description: 'A narrow lamp that shines only on the soap film, which reflects it to the front.' }),
    gem: p.float(200, { min: 0, max: 400, group: 'Lamps', description: 'Two narrow lamps that shine only on the crystal, so that its facets flash.' }),
    gemX: p.float(DEFAULT_LAYOUT.crystalX, { min: -2000, max: 2000, group: 'Lamps' }), gemZ: p.float(DEFAULT_LAYOUT.crystalZ, { min: -2000, max: 2000, group: 'Lamps' }),
    sparks: p.int(9, { min: 0, max: 24, group: 'Lamps' }), spark: p.float(2500, { min: 0, max: 20000, group: 'Lamps', description: 'Small lamps round the crystal, which shine only on it.' }),
    prism: p.float(0, { min: 0, max: 400, group: 'Lamps', description: 'Narrow strips behind the prism, which its faces bend into bright edges.' }),
    ambient: p.float(0.003, { min: 0, max: 1, group: 'Lamps' }),
    haze: p.float(0.00018, { min: 0, max: 0.01, group: 'Haze', description: 'Extinction per millimetre at the height of the table.' }),
    layer: p.float(210, { min: 20, max: 2000, group: 'Haze' }), drift: p.float(0, { min: 0, max: 1, group: 'Haze', description: 'Moves the wisps. 1 looks like 0, so a track from 0 to 1 closes the loop.' }), wisps: p.float(0.8, { min: 0, max: 0.9, group: 'Haze' }), forward: p.float(0.25, { min: -0.5, max: 0.9, group: 'Haze' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const colour = (k: number, i: number): Vec3 => { const c = kelvin(k); return [c[0] * i, c[1] * i, c[2] * i]; };
    const lights: AreaLight[] = ([
      { name: 'top', shape: 'rect', position: [-60, 900, -420], target: [0, 0, 0], size: [1100, 420], radiance: colour(6400, q.top), falloff: 0.8 },
      { name: 'rim', shape: 'rect', position: [150, 330, -1050], target: [0, 40, 0], size: [1300, 90], radiance: colour(8200, q.rim), falloff: 0.5 },
      { name: 'warm', shape: 'rect', position: [-900, 260, 240], target: [-60, 40, 0], size: [130, 260], radiance: colour(3000, q.warm), falloff: 0.5 },
      { name: 'film', shape: 'rect', position: [880, 290, 390], target: [-110, 80, -255], size: [1500, 900], radiance: colour(6000, q.film), falloff: 0.2, spread: 12 },
      { name: 'gem left', shape: 'rect', position: [q.gemX - 520, 420, q.gemZ - 520], target: [q.gemX, 50, q.gemZ], size: [60, 260], radiance: colour(6800, q.gem), falloff: 0.2, spread: 2 },
      { name: 'gem right', shape: 'rect', position: [q.gemX + 620, 300, q.gemZ + 160], target: [q.gemX, 50, q.gemZ], size: [50, 220], radiance: colour(4300, q.gem * 0.8), falloff: 0.2, spread: 2 },
      // Points of light round the crystal. A cut stone is only as lively as the small bright things that it can bend.
      ...Array.from({ length: q.sparks }, (_, i): AreaLight => {
        const a = i * 2.39996 + 0.4, up = 0.25 + (0.55 * (i + 0.5)) / Math.max(1, q.sparks), h = Math.sqrt(1 - up * up);
        return { name: `spark ${i + 1}`, shape: 'disc', position: [q.gemX + Math.cos(a) * h * 700, 50 + up * 700, q.gemZ + Math.sin(a) * h * 700], target: [q.gemX, 50, q.gemZ], size: [7, 7], radiance: colour(i % 3 ? 6800 : 3600, q.spark), falloff: 0.2, spread: 1.2 };
      }),
      ...[70, 166].map((a, i): AreaLight => {
        const x = DEFAULT_LAYOUT.prismX, z = DEFAULT_LAYOUT.prismZ, r = (a * Math.PI) / 180;
        return { name: `prism strip ${i + 1}`, shape: 'rect', position: [x + Math.cos(r) * 420, 170, z - Math.sin(r) * 420], target: [x, 60, z], size: [70, 240], radiance: colour(i ? 5600 : 7600, q.prism), falloff: 0.6, spread: 5 };
      }),
    ] satisfies AreaLight[]).filter((l) => l.radiance[1] > 0);
    return { outputs: { scene: {
      kind: 'scene', instances: [], lights,
      environment: { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.x * mix(vec3f(0.5, 0.6, 0.9), vec3f(0.9, 1.0, 1.25), smoothstep(-0.2, 0.9, d.y)); }', a: [q.ambient, 0, 0, 0] },
      ...(q.haze > 0 ? { medium: { program: HAZE, a: [q.haze, q.layer, q.wisps, 95] as const, b: [q.drift * 2 * Math.PI, 0, 0, 0] as const, albedo: [0.95, 0.95, 0.95] as const, anisotropy: q.forward, maxDistance: 1600 } } : {}),
    } } };
  },
});
