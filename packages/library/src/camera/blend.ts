import { defineGenerator, mix, mix3 } from '@genesis/sdk';
import { blendAxes, blendFocus, poseOf, progress, rigOf, timing } from './rig.ts';

export const blendCameras = defineGenerator({
  id: 'camera.blend', version: '1.0.0', category: 'camera',
  title: 'Camera blend',
  summary: 'Travels from one camera to another within a given time, so that two shots become a single take.',
  notes: 'Both cameras keep moving during the blend. The place goes in a straight line, the direction turns by the shortest way, and focal length and focus change evenly to the eye. When the straight line would pass through the subject, put a third camera between the two, or use camera.path.',
  tags: ['camera', 'transition', 'one take'], temporal: 'closed-form',
  params: { ...timing },
  inputs: { from: { type: 'camera' }, to: { type: 'camera' } }, outputs: { camera: { type: 'camera' } },
  examples: { 'there and back': { after: 'return' } },
  cook({ signals: s, inputs, context }) {
    const along = progress(s, context.duration);
    return { outputs: { camera: { kind: 'camera', sample: (t) => {
      const k = along(t);
      if (k <= 0 || k >= 1) return (k <= 0 ? inputs.from : inputs.to).sample(t);
      const a = rigOf(inputs.from.sample(t)), b = rigOf(inputs.to.sample(t));
      return poseOf({ ...blendAxes(a, b, k), position: mix3(a.position, b.position, k), focalLength: a.focalLength * (b.focalLength / a.focalLength) ** k, fStop: 1 / mix(1 / a.fStop, 1 / b.fStop, k), focus: blendFocus(a.focus, b.focus, k) });
    } } } };
  },
});
