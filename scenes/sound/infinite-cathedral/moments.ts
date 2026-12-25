import { defineStrike } from '@genesis/sound';
import { bourdon, pane } from './bodies.ts';
import { note } from './scale.ts';

/** Under the lantern the space is highest. The great bell of the film sounds once, and its chord opens upwards. */
export const crossing = defineStrike({
  id: 'crossing', title: 'Under the lantern',
  on: ['camera.crossing'], body: bourdon,
  values: { hardness: 0.14, uneven: 0, level: 0.46 },
  play: () => [0, 12, 19, 24, 28.02].map((pitch, k) => ({ pitch, level: 1 / (1 + 0.8 * k), after: 0.09 * k })),
});

/** The doorway leads into the same hall, three times smaller. Its notes rise through exactly this distance, and the film begins again. */
export const doorway = defineStrike({
  id: 'doorway', title: 'The smaller copy',
  on: ['camera.doorway'], body: pane,
  values: { hardness: 0.4, uneven: 0, level: 0.32 },
  play: () => [0, 2, 3, 5, 8].map((n, k) => ({ pitch: note(n - 8), level: 1 - 0.14 * k, after: 0.17 * k })),
});
