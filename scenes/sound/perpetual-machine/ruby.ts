import { defineMelody } from '@genesis/sound';
import { crystal } from './bodies.ts';

/** One of the nine spheres is a ruby. It answers the score from wherever it rolls: three notes against four. */
export const ruby = defineMelody({
  id: 'ruby', title: 'Ruby',
  on: ['wave.ruby'], body: crystal,
  with: 'light.key',
  scale: [0, 7, 4, 12, 9, 16],
  values: { every: 8, stride: 1, hardness: 0.5, level: 0.38 },
});
