import { add, defineGenerator, GenesisError, p, scale } from '@genesis/sdk';
import { DEG, poseOf, progress, rigOf, timing, turnRig, type Rig } from './rig.ts';

const share = (description: string): ReturnType<typeof p.float> => p.float(0, { min: -20, max: 20, group: 'Travel', live: true, description });
const angle = (group: string, description: string): ReturnType<typeof p.float> => p.float(0, { min: -720, max: 720, unit: '°', group, live: true, description });

export const move = defineGenerator({
  id: 'camera.move', version: '1.0.0', category: 'camera',
  title: 'Camera move',
  summary: 'Adds a move to any camera, in the words of a film crew: dolly, truck, pedestal, arc, pan, tilt, roll and zoom, within a given time.',
  notes: 'Travel is in shares of the distance to the point in focus, so the same move works at every scale: dolly 0.3 goes 30% of the way to the subject. The parts run together, in this order: arc about the point in focus, travel, pan and tilt, roll, zoom. Chain several moves for several times. In a scene that loops in one shot, use after = return or bring the camera back with a second move.',
  tags: ['camera', 'move', 'dolly', 'pan', 'crane'], temporal: 'closed-form',
  params: {
    ...timing,
    dolly: p.float(0, { min: -20, max: 0.98, group: 'Travel', live: true, description: 'Towards the point in focus, which stays sharp. 1 would arrive there.' }),
    truck: share('To the right.'),
    pedestal: share('Up, along the upright of the picture.'),
    arc: angle('Travel', 'Round the point in focus, to the right, about the vertical of the world.'),
    crane: p.float(0, { min: -170, max: 170, unit: '°', group: 'Travel', live: true, description: 'Round the point in focus, upwards.' }),
    pan: angle('Turn', 'To the right, on the spot.'),
    tilt: p.float(0, { min: -170, max: 170, unit: '°', group: 'Turn', live: true, description: 'Up, on the spot.' }),
    roll: angle('Turn', 'Clockwise, so the picture turns the other way.'),
    zoom: p.float(1, { min: 0.05, max: 20, scale: 'log', group: 'Lens', live: true, description: 'Factor on the focal length at the end.' }),
    keepSize: p.bool(false, { group: 'Lens', live: true, description: 'Dolly zoom: the lens makes up for the dolly, so the subject keeps its size and the space behind it stretches.' }),
  },
  inputs: { camera: { type: 'camera' } }, outputs: { camera: { type: 'camera' } },
  examples: { 'push in': { dolly: 0.35 }, 'dolly zoom': { dolly: 0.6, keepSize: true }, 'crane up and over': { crane: 35, dolly: -0.2 }, 'slow arc': { arc: 40, ramp: 0.2 } },
  cook({ signals: s, inputs, context }) {
    const along = progress(s, context.duration);
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const k = along(t), start = rigOf(inputs.camera.sample(t));
      if (k === 0) return poseOf(start);
      const centre = add(start.position, scale(start.forward, start.focus));
      let r: Rig = turnRig(start, [0, 1, 0], s.arc(t) * k * DEG);
      r = turnRig(r, r.right, -s.crane(t) * k * DEG);
      const near = 1 - s.dolly(t) * k, d = start.focus;
      if (near <= 0) throw new GenesisError({ severity: 'error', code: 'camera.dolly', message: 'the dolly passes the point in focus', hint: 'keep dolly below 1' });
      r = { ...r, position: add(add(add(centre, scale(r.forward, -d * near)), scale(r.right, s.truck(t) * k * d)), scale(r.up, s.pedestal(t) * k * d)), focus: d * near };
      r = turnRig(r, [0, 1, 0], -s.pan(t) * k * DEG);
      r = turnRig(r, r.right, s.tilt(t) * k * DEG);
      r = turnRig(r, r.forward, s.roll(t) * k * DEG);
      return poseOf({ ...r, focalLength: r.focalLength * s.zoom(t) ** k * (s.keepSize(t) ? near : 1) });
    } } } };
  },
});
