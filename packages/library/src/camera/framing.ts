import { defineGenerator, dot, p, TAU, type Vec3 } from '@genesis/sdk';
import { DEG, poseOf, SENSOR } from './rig.ts';

/** Yaw and pitch that bring direction `d` to the place (x, y) of the picture, both as tangents from its centre. */
export function aim(d: Vec3, x: number, y: number): { right: Vec3; up: Vec3; forward: Vec3 } {
  const n = Math.sqrt(1 + x * x + y * y), high = Math.min(1, Math.max(-1, (n * d[1]) / Math.sqrt(1 + y * y)));
  const pitch = Math.asin(high) - Math.atan(y), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const yaw = Math.atan2(d[0], -d[2]) - Math.atan2(x, cp - y * sp), cy = Math.cos(yaw), sy = Math.sin(yaw);
  return { right: [cy, 0, sy], up: [-sy * sp, cp, cy * sp], forward: [sy * cp, sp, -cy * cp] };
}

export const framing = defineGenerator({
  id: 'camera.framing', version: '1.0.0', category: 'camera',
  title: 'Framing camera',
  summary: 'Says what the picture shows instead of where the camera stands: a subject, how much of the frame it fills and where in the frame it sits.',
  notes: 'The distance follows from the size of the subject, the fill and the focal length. So a longer lens gives the same framing from further away, and keys on focalLength alone are a dolly zoom. Shares are of the frame width, which is the same subject size in 16:9 and in 9:16. A third line is at 0.167 across, and in 16:9 at 0.094 up or down. Azimuth −90° looks from +Z.',
  tags: ['camera', 'composition', 'dolly zoom'], temporal: 'closed-form',
  params: {
    subject: p.vec3([0, 0, 0], { min: -100_000, max: 100_000, group: 'Subject', live: true, description: 'Its centre.' }),
    size: p.float(100, { min: 0.001, max: 100_000, scale: 'log', group: 'Subject', live: true, description: 'Its diameter in scene units.' }),
    fill: p.float(0.4, { min: 0.01, max: 4, scale: 'log', group: 'Picture', live: true, description: 'Share of the frame width that the subject takes.' }),
    across: p.float(0, { min: -0.5, max: 0.5, group: 'Picture', live: true, description: 'Place of the subject, in frame widths to the right of the centre.' }),
    above: p.float(0, { min: -0.9, max: 0.9, group: 'Picture', live: true, description: 'Place of the subject, in frame widths above the centre.' }),
    azimuth: p.float(-90, { min: -720, max: 720, unit: '°', group: 'View', live: true }),
    elevation: p.float(12, { min: -85, max: 85, unit: '°', group: 'View', live: true }),
    turns: p.int(0, { min: -8, max: 8, group: 'View', live: true, description: 'Whole revolutions per loop.' }),
    focalLength: p.float(50, { min: 8, max: 600, unit: 'mm', scale: 'log', group: 'Lens', live: true }),
    fStop: p.float(5.6, { min: 0.7, max: 64, scale: 'log', group: 'Lens', live: true }),
    focus: p.float(0, { min: -2, max: 2, group: 'Lens', live: true, description: 'Sharp plane relative to the centre of the subject, in sizes of the subject. −0.5 is its front.' }),
  },
  inputs: {}, outputs: { camera: { type: 'camera' } },
  examples: {
    'left third, long lens': { fill: 0.3, across: -0.167, above: 0.05, focalLength: 100, fStop: 2.8 },
    'from below, wide': { fill: 0.8, elevation: -25, focalLength: 20 },
  },
  cook({ signals: s, context }) {
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const az = s.azimuth(t) * DEG + (s.turns(t) * TAU * t) / context.duration, el = s.elevation(t) * DEG, focal = s.focalLength(t), size = s.size(t);
      const distance = (size * focal) / (SENSOR * s.fill(t)), q = s.subject(t), per = SENSOR / focal;
      const out: Vec3 = [Math.cos(az) * Math.cos(el), Math.sin(el), -Math.sin(az) * Math.cos(el)], to: Vec3 = [-out[0], -out[1], -out[2]];
      const axes = aim(to, s.across(t) * per, s.above(t) * per);
      return poseOf({ ...axes, position: [q[0] + out[0] * distance, q[1] + out[1] * distance, q[2] + out[2] * distance], focalLength: focal, fStop: s.fStop(t), focus: Math.max(distance * dot(axes.forward, to) + s.focus(t) * size, distance * 0.01) });
    } } } };
  },
});
