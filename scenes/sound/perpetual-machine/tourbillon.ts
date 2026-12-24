import { defineStrike } from '@genesis/sound';
import { jewel } from './bodies.ts';

/** The cage rolls round its fixed crown, ten teeth a second. The jewels that carry it answer very shortly. */
export const cage = defineStrike({
  id: 'cage', title: 'Tourbillon',
  on: ['tourbillon.crown'], body: jewel,
  values: { hardness: 0.7, uneven: 0.4, level: 0.25 },
});
