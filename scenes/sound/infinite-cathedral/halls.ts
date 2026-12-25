import { defineStrike } from '@genesis/sound';
import { bourdon, pane } from './bodies.ts';
import { note } from './scale.ts';

/** How many notes higher a hall sounds that looks this small. A third of the size is eight notes. */
const height = (size: number): number => Math.round((-8 * Math.log(size)) / Math.log(3));

/** A smaller hall opens in the wall. The smaller it looks, the higher and quieter it answers, twice, as if from its far end. */
export const openings = defineStrike({
  id: 'openings', title: 'Openings pass',
  on: ['camera.opening'], body: pane,
  values: { hardness: 0.5, uneven: 0, level: 0.7 },
  play: (e) => { const size = e.weight ?? 1, n = height(size) - 12, level = 0.3 + 0.7 * Math.sqrt(size); return [{ pitch: note(n), level }, { pitch: note(n + 3), level: level * 0.5, after: 0.32 }, { pitch: note(n + 5), level: level * 0.28, after: 0.72 }]; },
});

/** The arch that ends a wall, on the way into the crossing and out of it. */
export const ribs = defineStrike({
  id: 'ribs', title: 'Ribs pass',
  on: ['camera.rib'], body: bourdon,
  values: { hardness: 0.06, uneven: 0, level: 0.4 },
  play: (e) => (e.index % 2 === 0 ? [{ pitch: 0, level: 0.7 }, { pitch: 7, level: 0.35, after: 0.05 }] : [{ pitch: -5, level: 0.7 }, { pitch: 2, level: 0.35, after: 0.05 }]),
});
