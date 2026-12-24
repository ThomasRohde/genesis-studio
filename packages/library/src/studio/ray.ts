import { defineGenerator, p, type AreaLight, type Vec3 } from '@genesis/sdk';
import { kelvin } from './lighting.ts';

export const rayToStone = defineGenerator({
  id: 'lighting.ray-to-stone', version: '1.0.0', category: 'lighting',
  title: 'Ray to a stone',
  summary: 'A small lamp near the centre throws a narrow cone at a clear ball on a ring round it. Behind the ball, a small coloured lamp stands for the light that the ball gathers.',
  notes: 'A ball of ruby or glass brings a ray to a focus just outside its far side. The second lamp sits there, faces outwards and is hidden from the camera, so only what it lights is seen. Animate the azimuth to follow a ball that moves.',
  tags: ['light', 'jewel', 'accent'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    power: p.float(500, { min: 0, max: 5000, group: 'Ray', description: 'Radiance of the lamp. At 0 both lamps are off.' }),
    temperature: p.float(3900, { min: 1800, max: 12000, unit: 'K', group: 'Ray' }),
    size: p.float(14, { min: 0.5, max: 200, group: 'Ray', description: 'Diameter of the lamp. The ball shows it as a small, inverted disc.' }),
    cone: p.float(11, { min: 1, max: 90, unit: '°', group: 'Ray', description: 'Half angle. A little wider than the ball lets the light spill onto what surrounds it.' }),
    spark: p.float(0.02, { min: 0, max: 1, group: 'Ray', description: 'Radiance of the lamp as seen from outside its cone, as a share of the ray. It shows where the ray comes from.' }),
    height: p.float(96.5, { min: -2000, max: 2000, group: 'Ray' }),
    start: p.float(34, { min: 0, max: 2000, group: 'Ray', description: 'Distance of the lamp from the axis.' }),
    azimuth: p.float(0, { min: -720, max: 720, unit: '°', group: 'Stone', description: 'Where the ball is. −90° is +Z, as for cameras.' }),
    radius: p.float(120, { min: 0, max: 5000, group: 'Stone', description: 'Distance of the ball from the axis.' }),
    stoneHeight: p.float(65.33, { min: -2000, max: 2000, group: 'Stone' }),
    stoneRadius: p.float(40 / 3, { min: 0.1, max: 500, group: 'Stone' }),
    gathered: p.float(0.1, { min: 0, max: 2, group: 'Stone', description: 'Radiance of the lamp behind the ball, as a share of the ray.' }),
    colour: p.color([1, 0.03, 0.05], { group: 'Stone' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const a = (q.azimuth * Math.PI) / 180, on = (r: number, y: number): Vec3 => [Math.cos(a) * r, y, -Math.sin(a) * r];
    const from = on(q.start, q.height), stone = on(q.radius, q.stoneHeight), d = stone.map((x, k) => x - from[k]), l = Math.hypot(...d) || 1;
    const past = (s: number): Vec3 => [stone[0] + (d[0] / l) * s, stone[1] + (d[1] / l) * s, stone[2] + (d[2] / l) * s], c = kelvin(q.temperature);
    const lights = ([
      { name: 'ray', shape: 'disc', position: from, target: stone, size: [q.size, q.size], radiance: [c[0] * q.power, c[1] * q.power, c[2] * q.power], falloff: 0.7, spread: q.cone },
      { name: 'spark', shape: 'disc', position: on(q.start + 0.5, q.height), target: stone, size: [q.size * 0.35, q.size * 0.35], radiance: [c[0] * q.power * q.spark, c[1] * q.power * q.spark, c[2] * q.power * q.spark], falloff: 0.8, spread: 60, visible: true },
      { name: 'gathered light', shape: 'disc', position: past(q.stoneRadius * 1.2), target: past(q.stoneRadius * 3), size: [q.stoneRadius * 0.5, q.stoneRadius * 0.5], radiance: [q.colour[0] * q.power * q.gathered, q.colour[1] * q.power * q.gathered, q.colour[2] * q.power * q.gathered], falloff: 0.5, visible: false },
    ] satisfies AreaLight[]).filter((x) => Math.max(...x.radiance) > 0);
    return { outputs: { scene: { kind: 'scene', instances: [], lights } } };
  },
});
