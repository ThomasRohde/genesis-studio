import { add, defineGenerator, p, scale, TAU } from '@genesis/sdk';
import { DEG, poseOf, rigOf, turnRig } from './rig.ts';

/** Waves per channel. Few enough to feel like one body, many enough never to look like a pendulum. */
const WAVES = 7;

export const handheld = defineGenerator({
  id: 'camera.handheld', version: '1.0.0', category: 'camera',
  title: 'Handheld',
  summary: 'Gives any camera the small restless life of a person who holds it: it turns, drifts and breathes, always differently, and still closes with the loop.',
  notes: 'Turning is what the eye notices. 0.15° is a steady operator, 0.6° is a run. Amounts are root mean square, and peaks reach about 2.5 times that. The picture moves more in a longer lens, as it does in life. Set lens to true to keep the shake equal in the picture.',
  tags: ['camera', 'noise', 'loop'], temporal: 'closed-form',
  params: {
    turn: p.float(0.15, { min: 0, max: 10, unit: '°', group: 'Amount', live: true, description: 'Pan and tilt.' }),
    roll: p.float(0.08, { min: 0, max: 10, unit: '°', group: 'Amount', live: true }),
    drift: p.float(0.002, { min: 0, max: 0.5, group: 'Amount', live: true, description: 'Travel in shares of the distance to the point in focus.' }),
    breath: p.float(0, { min: 0, max: 0.2, group: 'Amount', live: true, description: 'Wandering of the focus, as a share of its distance.' }),
    lens: p.bool(false, { group: 'Amount', live: true, description: 'Turns less with a longer lens, so that the picture shakes as with 50 mm.' }),
    rate: p.float(0.7, { min: 0.05, max: 6, unit: 'Hz', scale: 'log', group: 'Rhythm', description: 'Typical speed. Slower waves are larger, faster ones smaller.' }),
  },
  inputs: { camera: { type: 'camera' } }, outputs: { camera: { type: 'camera' } },
  examples: { 'a run': { turn: 0.6, roll: 0.3, drift: 0.01, rate: 1.8 }, 'on a boat': { turn: 0.5, roll: 1.2, drift: 0.01, rate: 0.15 } },
  cook({ params, signals: s, inputs, context }) {
    const channel = (name: string): ((t: number) => number) => {
      const r = context.random.stream(name);
      const waves = Array.from({ length: WAVES }, (_, i) => {
        const wanted = params.rate * 2 ** (((i + r.next()) / WAVES) * 4 - 2.5);
        // In a loop every wave makes whole turns. Neighbours may then share a speed, which only changes the pattern.
        return { hz: context.loop ? Math.max(1, Math.round(wanted * context.duration)) / context.duration : wanted, phase: r.next() * TAU, size: (params.rate / wanted) ** 0.6 };
      });
      const rms = Math.sqrt(waves.reduce((q, w) => q + (w.size * w.size) / 2, 0));
      return (t) => waves.reduce((q, w) => q + w.size * Math.sin(TAU * w.hz * t + w.phase), 0) / rms;
    };
    const [pan, tilt, roll, x, y, z, focus] = ['pan', 'tilt', 'roll', 'x', 'y', 'z', 'focus'].map(channel);
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      let r = rigOf(inputs.camera.sample(t));
      const k = s.turn(t) * DEG * (s.lens(t) ? 50 / r.focalLength : 1), d = s.drift(t) * r.focus;
      r = { ...r, position: add(add(add(r.position, scale(r.right, x(t) * d)), scale(r.up, y(t) * d)), scale(r.forward, z(t) * d)) };
      r = turnRig(r, r.up, pan(t) * k); r = turnRig(r, r.right, tilt(t) * k); r = turnRig(r, r.forward, roll(t) * s.roll(t) * DEG);
      return poseOf({ ...r, focus: r.focus * Math.exp(focus(t) * s.breath(t)) });
    } } } };
  },
});
