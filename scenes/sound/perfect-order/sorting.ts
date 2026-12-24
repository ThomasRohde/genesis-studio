import { defineStrike } from '@genesis/sound';
import { floor, tile } from './bodies.ts';
import { degree } from './scale.ts';

/** Up to a third of a tone away from the true note, different for each of 16 notes. */
const astray = (note: number): number => (((note * 7) % 16) / 15 - 0.5) * 1.4;

/**
 * Each line that lands is a note, from low on one side of the sheet to high on the other. The further its pieces had to
 * travel, the further the note is out of tune. So the sorting also tunes the instrument, and the unrest at the end spoils it again.
 */
export const lines = defineStrike({
  id: 'lines', title: 'Lines land',
  on: ['pieces.landing'], body: tile,
  values: { hardness: 0.5, uneven: 0.3, level: 0.35 },
  play: (e) => { const note = Math.floor((e.part ?? 0) / 4), far = Math.round((e.weight ?? 1) * 6) / 6; return { pitch: degree(note) + astray(note) * far, level: 0.25 + 0.75 * far }; },
});

/** A stage begins. The longer the way of the pieces, the lower and heavier the beat. */
export const beat = defineStrike({
  id: 'beat', title: 'Exchanges',
  on: ['pieces.exchange'], body: floor,
  values: { hardness: 0.12, uneven: 0, level: 0.8 },
  play: (e) => { const w = e.weight ?? 1; return { pitch: degree(Math.round((1 - w) * 6)), level: 0.4 + 0.6 * w }; },
});
