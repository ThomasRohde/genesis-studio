import { defineMelody } from '@genesis/sound';
import { bars } from './bodies.ts';

/** The balance plays the score. A note falls on every third swing, so the music can never leave the machine. It grows with the light: in the dark only the clockwork is left. */
export const score = defineMelody({
  id: 'score', title: 'Score',
  on: ['tourbillon.balance'], body: bars,
  with: 'light.key',
  scale: [0, 2, 4, 7, 9, 12, 14, 16, 19],
  values: { every: 3, stride: 4, hardness: 0.35, level: 0.75 },
});
