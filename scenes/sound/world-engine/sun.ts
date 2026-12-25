import { defineStrike } from '@genesis/sound';
import { bronze, dawn } from './bodies.ts';
import { dark, degree } from './scale.ts';

/** The light goes. Three low notes, and the storm has the word. */
export const sunset = defineStrike({
  id: 'sunset', title: 'Sunset',
  on: ['sky.sunset'], body: bronze,
  values: { hardness: 0.12, uneven: 0, level: 0.4 },
  play: () => [0, -2, -5].map((n, k) => ({ pitch: dark(n), level: 0.9 - 0.15 * k, after: 0.28 * k })),
});

/** The sun comes up, and the notes climb with it until the rainbow stands. */
export const sunrise = defineStrike({
  id: 'sunrise', title: 'Sunrise',
  on: ['sky.sunrise'], body: dawn,
  values: { hardness: 0.3, uneven: 0, level: 0.27 },
  play: (e) => {
    const long = (e.until ?? e.t) - e.t, n = 13;
    return [...Array.from({ length: n }, (_, k) => ({ pitch: degree(k - 2 + (k % 3 === 1 ? 2 : 0)), level: 0.35 + (0.65 * k) / n, after: (long * k) / n })), ...[0, 5, 7, 9, 10].map((d, k) => ({ pitch: degree(d - 5), level: 0.9 - 0.1 * k, after: long + 0.03 * k }))];
  },
});
