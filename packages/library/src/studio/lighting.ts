import { defineGenerator, p, xform, type AreaLight, type InstanceSet, type Vec3 } from '@genesis/sdk';
import { extrude, circle } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { metals } from '../surface/metals.ts';

/** Linear RGB of a black body relative to 5000 K, normalised to equal luminance (Kang et al. 2002 fit). */
export function kelvin(k: number): Vec3 {
  const xy = (T: number): [number, number] => {
    const x = T <= 4000 ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991 : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
    const y = T <= 2222 ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683 : T <= 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867 : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
    return [x, y];
  };
  const rgb = (T: number): number[] => {
    const [x, y] = xy(T), X = x / y, Z = (1 - x - y) / y;
    return [3.2404542 * X - 1.5371385 - 0.4985314 * Z, -0.969266 * X + 1.8760108 + 0.041556 * Z, 0.0556434 * X - 0.2040259 + 1.0572252 * Z];
  };
  const a = rgb(k), w = rgb(5000), c = a.map((v, i) => Math.max(0, v / w[i])), l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [c[0] / l, c[1] / l, c[2] / l];
}

export const watchStudio = defineGenerator({
  id: 'lighting.product-studio', version: '1.0.0', category: 'lighting',
  title: 'Product photography studio',
  summary: 'A graded overhead key behind the subject, a cool strip, a small warm kicker, a weak fill, black flags and a dark floor.',
  notes: 'Metal shows what it reflects. The dark gaps between the lights matter as much as the lights do.',
  tags: ['light', 'softbox', 'product'], temporal: 'static', cost: { cookMs: 5, triangles: 2000, instances: 3 },
  params: {
    scale: p.float(1, { min: 0.1, max: 10, scale: 'log', group: 'Setup', locked: true, description: '1 suits a subject 360 units wide.' }),
    key: p.float(14, { min: 0, max: 60, group: 'Key' }),
    keyTemperature: p.float(5000, { min: 2200, max: 12000, unit: 'K', group: 'Key' }),
    keyHeight: p.float(480, { min: 100, max: 1500, group: 'Key' }),
    strip: p.float(22, { min: 0, max: 120, group: 'Strip' }),
    kicker: p.float(48, { min: 0, max: 200, group: 'Kicker' }),
    kickerTemperature: p.float(3200, { min: 1800, max: 12000, unit: 'K', group: 'Kicker' }),
    keyAzimuth: p.float(0, { min: -180, max: 180, unit: '°', group: 'Key', description: 'Swings the key round the subject. 0 is behind it, on the −Z side.' }),
    keyDepth: p.float(260, { min: 40, max: 1200, group: 'Key', description: 'Extent of the key towards the camera. A narrow key lets brushed metal fan out.' }),
    front: p.float(5, { min: 0, max: 60, group: 'Front', description: 'Low, wide strip near the camera. It draws the vertical faces.' }),
    well: p.float(40, { min: 0, max: 200, group: 'Front', description: 'Small warm lamp, low on the +Z side. It reaches into openings.' }),
    wellTemperature: p.float(3000, { min: 1800, max: 12000, unit: 'K', group: 'Front' }),
    fill: p.float(1.2, { min: 0, max: 30, group: 'Fill' }),
    ambient: p.float(0.03, { min: 0, max: 1, group: 'Fill' }),
    floor: p.bool(true, { group: 'Setup' }),
    flags: p.bool(true, { group: 'Setup', description: 'Black cards that give polished faces something dark to reflect.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const s = q.scale, at = (x: number, y: number, z: number): Vec3 => [x * s, y * s, z * s];
    const colour = (k: number, i: number): Vec3 => { const c = kelvin(k); return [c[0] * i, c[1] * i, c[2] * i]; };
    const light = (name: string, position: Vec3, target: Vec3, w: number, h: number, radiance: Vec3, falloff: number, roll = 0): AreaLight => ({ name, shape: 'rect', position, target, size: [w * s, h * s], radiance, falloff, roll });
    const swing = (q.keyAzimuth * Math.PI) / 180;
    const lights = [
      light('key', at(-690 * Math.sin(swing), q.keyHeight, -690 * Math.cos(swing)), at(0, 50, 0), 900, q.keyDepth, colour(q.keyTemperature, q.key), 0.85),
      light('strip', at(-800, 350, 100), at(0, 50, 0), 80, 900, colour(6800, q.strip), 0.4, Math.PI / 2),
      light('kicker', at(550, 130, -450), at(0, 55, 0), 130, 130, colour(q.kickerTemperature, q.kicker), 0.5),
      light('front', at(-420, 90, 760), at(0, 45, 0), 620, 110, colour(6000, q.front), 0.7),
      light('well', at(0, 60, 500), at(0, 28, 150), 220, 70, colour(q.wellTemperature, q.well), 0.5),
      light('fill', at(0, 1000, 160), at(0, 40, 0), 500, 500, colour(5600, q.fill), 0.6),
    ].filter((l) => Math.max(...l.radiance) > 0);
    const instances: InstanceSet[] = [];
    if (q.floor) instances.push(fixed('floor', extrude({ outer: circle(2600, 128) }, { y0: -20, y1: 0 }), metals.graphite, [xform().scale(s)]));
    if (q.flags) {
      const card = extrude({ outer: [[-150, -300], [150, -300], [150, 300], [-150, 300]] }, { y0: -1, y1: 1 });
      const black = { name: 'black card', baseColor: [0.004, 0.004, 0.004] as const, metallic: 0, roughness: 0.9 };
      instances.push(fixed('flags', card, black, [xform().scale(s).translate(620, 330, 330).rotateY(-0.9).rotateX(Math.PI / 2 - 0.4)]));
    }
    return { outputs: { scene: { kind: 'scene', instances, lights, environment: { wgsl: 'fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return a.x * mix(vec3f(0.10, 0.11, 0.14), vec3f(0.9, 0.97, 1.1), smoothstep(-0.1, 0.95, d.y)); }', a: [q.ambient, 0, 0, 0] } } } };
  },
});
