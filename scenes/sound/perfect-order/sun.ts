import { defineStrike } from '@genesis/sound';
import { bell, gold, tile } from './bodies.ts';
import { degree, run } from './scale.ts';

/** Four rays land at once, sixteen times. The chord opens as wide as the sun does. */
export const rays = defineStrike({
  id: 'rays', title: 'Rays land',
  on: ['pieces.open'], body: gold,
  values: { hardness: 0.4, uneven: 0.1, level: 0.22 },
  play: (e) => ({ pitch: degree(Math.floor(e.index / 4) - 5 + 5 * (e.index % 4) % 15), level: 1 }),
});

/** A swell runs outwards through all pieces: one small one over the sheet, and one great one through the sun. */
export const swell = defineStrike({
  id: 'swell', title: 'Swells',
  on: ['pieces.ripple', 'pieces.pulse'], body: bell,
  values: { hardness: 0.35, uneven: 0, level: 0.55 },
  play: (e) => { const w = e.weight ?? 0.5; return run(Math.round(28 * w), (e.until ?? e.t) - e.t, (k, u) => ({ pitch: degree(Math.floor(k * 0.6) + (k % 2) * 3), level: w * (1 - 0.7 * u) })); },
});

/** The rays draw together again, and the notes fall with them. */
export const fold = defineStrike({
  id: 'fold', title: 'The sun folds',
  on: ['pieces.fold'], body: tile,
  values: { hardness: 0.4, uneven: 0, level: 0.55 },
  play: (e) => run(16, (e.until ?? e.t) - e.t, (k, u) => ({ pitch: degree(15 - k), level: 0.4 + 0.6 * u })),
});
