import { defineStrike } from '@genesis/sound';
import { staff } from './bodies.ts';

/** The heart. The balance passes its middle three times a second, and it sounds deeper on its way back: tick, tock. */
export const beat = defineStrike({
  id: 'beat', title: 'Balance',
  on: ['tourbillon.balance'], body: staff,
  values: { hardness: 0.45, uneven: 0.1, level: 0.2 },
  play: (e) => ({ pitch: e.index % 2 ? -5 : 0 }),
});
