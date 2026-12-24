import { defineGenerator, dot, GenesisError, p, sub } from '@genesis/sdk';
import { blendFocus, poseOf, progress, rigOf, timing } from './rig.ts';

export const rackFocus = defineGenerator({
  id: 'camera.focus', version: '1.0.0', category: 'camera',
  title: 'Focus puller',
  summary: 'Keeps any camera sharp on a point in space while both move, and racks the focus from one point to another within a given time.',
  notes: 'Give both points the same place to follow one subject. The points take keys, so they can travel with a part. The focus moves as the ring of a lens does, evenly in the reciprocal of the distance. A lower fStop makes the rack easier to see.',
  tags: ['camera', 'focus', 'depth of field'], temporal: 'closed-form',
  params: {
    from: p.vec3([0, 0, 0], { min: -100_000, max: 100_000, group: 'Focus', live: true }),
    to: p.vec3([0, 0, 0], { min: -100_000, max: 100_000, group: 'Focus', live: true }),
    aperture: p.float(0, { min: 0, max: 64, group: 'Lens', live: true, description: 'f-number. 0 keeps the one of the camera.' }),
    ...timing,
  },
  inputs: { camera: { type: 'camera' } }, outputs: { camera: { type: 'camera' } },
  examples: { 'from front to back': { from: [0, 0, 60], to: [0, 0, -60], aperture: 2 } },
  cook({ signals: s, inputs, context }) {
    const along = progress(s, context.duration);
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const r = rigOf(inputs.camera.sample(t)), depth = (q: readonly [number, number, number]): number => dot(sub(q, r.position), r.forward);
      const k = along(t), a = k < 1 ? depth(s.from(t)) : Infinity, b = k > 0 ? depth(s.to(t)) : Infinity;
      if (Math.min(a, b) <= 0) throw new GenesisError({ severity: 'error', code: 'camera.focus-behind', message: `the point in focus is behind the camera at ${t.toFixed(2)} s`, hint: 'move the point, or end the rack before the camera passes it' });
      const f = s.aperture(t);
      return poseOf({ ...r, focus: k <= 0 ? a : k >= 1 ? b : blendFocus(a, b, k), fStop: f || r.fStop });
    } } } };
  },
});
