import { createRandom, defineGenerator, mix, p, xform, type AreaLight, type InstanceSet, type MeshData, type Random, type Vec3 } from '@genesis/sdk';
import { mergeMeshes, tube } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { DAY, eruption, filling, flash, MOON, night, STRIKES, sunColour, sunDirection, type Strike } from './day.ts';

const far = (d: Vec3, k: number): Vec3 => [d[0] * k, d[1] * k, d[2] * k];
const times = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];

/** A branched channel from the cloud to the ground, found by halving the way again and again. */
function bolt(r: Random, from: Vec3, to: Vec3, thick: number, depth: number, parts: MeshData[]): void {
  let path: Vec3[] = [from, to], sway = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) * 0.17;
  for (let i = 0; i < 6; i++) {
    path = path.flatMap((a, k): Vec3[] => { const b = path[k + 1]; return b ? [a, [(a[0] + b[0]) / 2 + r.gaussian(0, sway * 0.6), (a[1] + b[1]) / 2 + r.gaussian(0, sway * 0.25), (a[2] + b[2]) / 2 + r.gaussian(0, sway * 0.6)]] : [a]; });
    sway *= 0.52;
  }
  parts.push(tube(path, (u) => thick * (1 - 0.45 * u), 5));
  if (depth === 0) return;
  for (let i = 0; i < 4 - depth; i++) {
    const k = r.int(8, path.length - 20), a = path[k], l = (path.length - k) / path.length, h = (from[1] - to[1]) * l;
    bolt(r, a, [a[0] + r.gaussian(0, h * 0.4), a[1] - h * r.range(0.35, 0.75), a[2] + r.gaussian(0, h * 0.4)], thick * 0.42, depth - 1, parts);
  }
}
const channels = new Map<string, MeshData>();
const channel = (s: Strike, ground: number, thick: number): MeshData => {
  const key = `${s.at}/${ground}/${thick}`; let m = channels.get(key);
  if (!m) { const r = createRandom(`strike ${s.at}`), parts: MeshData[] = []; bolt(r, [s.x, s.top, s.z], [s.x * 1.25 + r.gaussian(0, 3), ground, s.z * 1.25 + r.gaussian(0, 3)], thick, 2, parts); channels.set(key, (m = mergeMeshes(...parts))); }
  return m;
};

export const sky = defineGenerator({
  id: 'world.sky', version: '1.0.0', category: 'lighting',
  title: 'Day and night of a small world', summary: 'Sun, sky, moon, the glare of the crater and volcanic lightning, all led by one clock that runs from 0 to 24.',
  notes: 'Lights stand still while a node is cooked, so give `clock` a straight track from 0 to 24 over the scene. The node then cooks again for every frame, which takes well under a millisecond.',
  tags: ['light', 'sun', 'moon', 'lightning'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    clock: p.float(2, { min: 0, max: DAY, unit: 'h', group: 'Day' }),
    sun: p.float(9, { min: 0, max: 60, group: 'Day', description: 'Irradiance of the sun when it stands high.' }), sunSize: p.float(2.6, { min: 0.5, max: 12, unit: '°', group: 'Day', description: 'Width of the sun. Larger is softer and less noisy.' }),
    sky: p.float(0.5, { min: 0, max: 10, group: 'Day' }), moon: p.float(0.42, { min: 0, max: 10, group: 'Night' }), fill: p.float(0.55, { min: 0, max: 10, group: 'Day', description: 'Irradiance of a wide, weak lamp in front of the cut, so that the beds of rock can be read at every hour.' }), space: p.float(1, { min: 0, max: 20, group: 'Night', description: 'Brightness of the dark around the world.' }),
    ember: p.float(26, { min: 0, max: 400, group: 'Fire', description: 'Glare of the jet on the slopes below it.' }), bolt: p.float(70, { min: 0, max: 4000, group: 'Fire', description: 'Radiance of lightning.' }), flash: p.float(420, { min: 0, max: 8000, group: 'Fire', description: 'Light that a strike throws on the land.' }), thickness: p.float(0.16, { min: 0.02, max: 1, group: 'Fire' }),
    peak: p.float(40, { min: 0, max: 100, group: 'Fire', description: 'Height of the crater.' }),
  },
  examples: { night: { clock: 14.9 }, dawn: { clock: 19.6 } },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const t = q.clock, dir = sunDirection(t), dark = night(t), c = sunColour(t), lights: AreaLight[] = [], instances: InstanceSet[] = [];
    const disc = (name: string, position: Vec3, target: Vec3, size: number, radiance: Vec3, falloff = 0, spread?: number): void => { if (Math.max(...radiance) > 1e-5) lights.push({ name, shape: 'disc', position, target, size: [size, size], radiance, falloff, visible: false, ...(spread ? { spread } : {}) }); };
    const width = 2 * 900 * Math.tan((q.sunSize * Math.PI) / 360), solid = Math.PI * Math.tan((q.sunSize * Math.PI) / 360) ** 2;
    disc('sun', far(dir, 900), [0, 0, 0], width, times(c, q.sun / solid));
    disc('sky', [dir[0] * 120, 430, dir[2] * 120], [0, 0, 0], 720, times([mix(0.24, 0.03, dark), mix(0.44, 0.05, dark), mix(1, 0.12, dark)], q.sky * mix(1, 0.16, dark)), 0.6);
    disc('moon', far(MOON, 800), [0, 0, 0], 150, times([0.5, 0.7, 1], (q.moon * dark) / (Math.PI * (75 / 800) ** 2)));
    disc('fill', [240, 110, 520], [0, -20, 0], 420, times([0.86, 0.93, 1], (q.fill * mix(1, 0.5, dark)) / (Math.PI * (210 / 583) ** 2)), 0.5);
    const jet = eruption(t);
    disc('jet', [0, q.peak + 12, 0], [0, 0, 0], 9, times([1, 0.3, 0.055], q.ember * jet), 0.3);
    if (jet === 0 && filling(t) > 0.86) disc('melt in the crater', [0, q.peak + 5, 0], [0, 0, 0], 5, times([1, 0.27, 0.045], q.ember * 0.2 * (filling(t) - 0.86) * 7), 0.3);
    for (const s of STRIKES) {
      const f = flash(s, t); if (f < 0.004) continue;
      disc(`strike ${s.at}`, [s.x, s.top, s.z], [s.x, 0, s.z], 11, times([0.62, 0.72, 1], q.flash * f), 0.2);
      if (!s.hidden) instances.push(fixed(`bolt ${s.at}`, channel(s, 0.4, q.thickness), { name: 'lightning', baseColor: [0, 0, 0], metallic: 0, roughness: 1, emission: times([0.72, 0.8, 1], q.bolt * f) }, [xform()]));
    }
    const n = (x: number): string => x.toFixed(6);
    return { outputs: { scene: { kind: 'scene', instances, lights, environment: { wgsl: /* wgsl */ `
fn environment(d: vec3f) -> vec3f {   // deep space: hardly any light, a faint band of dust, and stars
  let band = exp(-pow(dot(d, vec3f(0.36, 0.8, -0.48)) * 3.2, 2.0)); var c = vec3f(0.0011, 0.0014, 0.0024) + vec3f(0.0022, 0.0021, 0.0031) * band;
  let q = d * 170.0; let i = floor(q); let h = fract(sin(vec3f(dot(i, vec3f(12.99, 78.23, 37.72)), dot(i, vec3f(39.35, 11.14, 83.16)), dot(i, vec3f(73.16, 52.24, 9.15)))) * 43758.55);
  if (h.x > 0.982 - 0.012 * band) { let r = length(fract(q) - 0.3 - 0.4 * h.yzx); c += smoothstep(0.24, 0.0, r) * pow(h.y, 6.0) * mix(vec3f(1.0, 0.78, 0.6), vec3f(0.7, 0.82, 1.0), h.z) * 0.5; }
  return c * ${n(q.space)};
}` } } } };
  },
});
