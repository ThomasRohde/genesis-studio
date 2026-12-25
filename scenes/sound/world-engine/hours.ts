import { defineStrike } from '@genesis/sound';
import { bronze } from './bodies.ts';
import { dark, degree } from './scale.ts';

/** One note for each hour. It climbs and sinks with the sun, and at night it turns to minor and nearly fades. */
export const hours = defineStrike({
  id: 'hours', title: 'Hours',
  on: ['ring.hour'], body: bronze,
  values: { hardness: 0.32, uneven: 0, level: 0.7 },
  play: (e) => {
    const high = e.weight ?? 0, night = high < 0.5, n = Math.round(high * 7) - 2, note = night ? dark(n) : degree(n);
    return [{ pitch: note, level: 0.35 + 0.65 * high }, { pitch: note + 7, level: 0.3 * high, after: 0.5 }];
  },
});
