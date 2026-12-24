import { defineRoll } from '@genesis/sound';
import { trough } from './bodies.ts';

/** Nine spheres roll without a pause. Their speed never changes, and light does not move them, so only the camera makes them swell and fade. */
export const spheres = defineRoll({
  id: 'spheres', title: 'Rolling spheres',
  on: ['wave.rolling'], body: trough,
  values: { grain: 0.06, level: 0.15 },
});
