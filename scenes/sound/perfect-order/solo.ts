import { defineStrike } from '@genesis/sound';
import { bell } from './bodies.ts';

/** Everything rests. One piece jumps and lands a fifth lower, and nothing else is heard. */
export const solo = defineStrike({
  id: 'solo', title: 'One piece alone',
  on: ['pieces.solo'], body: bell,
  values: { hardness: 0.6, uneven: 0, level: 0.5 },
  play: (e) => [{ pitch: 7, level: 0.6 }, { pitch: 0, level: 1, after: (e.until ?? e.t) - e.t }],
});
