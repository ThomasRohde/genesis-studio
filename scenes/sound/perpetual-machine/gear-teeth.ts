import { defineStrike } from '@genesis/sound';
import { plate } from './bodies.ts';

/** Six planets turn between the sun and the ring. Each tooth that meets another gives one small tick. */
export const gearTeeth = defineStrike({
  id: 'teeth', title: 'Gear teeth',
  on: ['train.ring', 'train.sun'], body: plate,
  values: { hardness: 0.55, uneven: 0.5, level: 0.05 },
});
