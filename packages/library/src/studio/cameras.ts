import { defineGenerator, p, TAU, type Vec3 } from '@genesis/sdk';

const deg = Math.PI / 180;

export const orbitCamera = defineGenerator({
  id: 'camera.orbit', version: '1.0.0', category: 'camera',
  title: 'Orbit camera',
  summary: 'Looks at a point from an azimuth, elevation and distance. It can sway, push in or turn with the subject, and it always returns at the end of the loop.',
  notes: 'All parameters are live, so moving the camera never cooks geometry again. Azimuth −90° looks from +Z.',
  tags: ['camera', 'loop'], temporal: 'closed-form',
  params: {
    azimuth: p.float(-90, { min: -360, max: 360, unit: '°', group: 'Position', live: true }),
    elevation: p.float(28, { min: -20, max: 89, unit: '°', group: 'Position', live: true }),
    distance: p.float(1200, { min: 5, max: 20000, scale: 'log', group: 'Position', live: true }),
    targetX: p.float(0, { min: -2000, max: 2000, group: 'Target', live: true }),
    targetY: p.float(50, { min: -2000, max: 2000, group: 'Target', live: true }),
    targetZ: p.float(0, { min: -2000, max: 2000, group: 'Target', live: true }),
    targetRadius: p.float(0, { min: 0, max: 2000, group: 'Target', live: true, description: 'Moves the target outwards along the azimuth, to look at a rim.' }),
    focalLength: p.float(85, { min: 14, max: 300, unit: 'mm', group: 'Lens', live: true }),
    fStop: p.float(11, { min: 0.7, max: 64, scale: 'log', group: 'Lens', live: true }),
    focusOffset: p.float(0, { min: -2000, max: 2000, group: 'Lens', live: true, description: 'Added to the distance of the target.' }),
    sway: p.float(0, { min: 0, max: 180, unit: '°', group: 'Move', live: true, description: 'Half-angle of a slow swing over the loop.' }),
    lift: p.float(0, { min: -40, max: 40, unit: '°', group: 'Move', live: true }),
    push: p.float(0, { min: -0.9, max: 0.9, group: 'Move', live: true, description: 'Fraction of the distance travelled at mid-loop.' }),
    turns: p.int(0, { min: -8, max: 8, group: 'Move', live: true, description: 'Whole revolutions per loop. 1 rides along with a cam that turns once.' }),
    roll: p.float(0, { min: -45, max: 45, unit: '°', group: 'Lens', live: true }),
  },
  inputs: {}, outputs: { camera: { type: 'camera' } },
  cook({ signals: s, context }) {
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const u = (TAU * t) / context.duration, arc = (1 - Math.cos(u)) / 2;
      const az = (s.azimuth(t) + s.sway(t) * Math.sin(u)) * deg + s.turns(t) * u, el = (s.elevation(t) + s.lift(t) * arc) * deg;
      const d = s.distance(t) * (1 - s.push(t) * arc), r = s.targetRadius(t);
      const target: Vec3 = [s.targetX(t) + Math.cos(az) * r, s.targetY(t), s.targetZ(t) - Math.sin(az) * r];
      const position: Vec3 = [target[0] + Math.cos(az) * Math.cos(el) * d, target[1] + Math.sin(el) * d, target[2] - Math.sin(az) * Math.cos(el) * d];
      const k = s.roll(t) * deg;
      const up: Vec3 = [Math.sin(az) * Math.sin(k), Math.cos(k), Math.cos(az) * Math.sin(k)];
      return { position, target, up, focalLength: s.focalLength(t), fStop: s.fStop(t), focusDistance: d + s.focusOffset(t) };
    } } } };
  },
});
