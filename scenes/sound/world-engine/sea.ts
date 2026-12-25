import { defineRoll, defineStrike } from '@genesis/sound';
import { bronze, vapour } from './bodies.ts';
import { dark } from './scale.ts';

/** The sea boils where the lava enters it. */
export const steam = defineRoll({
  id: 'steam', title: 'Steam',
  on: ['land.steam'], body: vapour,
  values: { grain: 0.01, level: 1 },
});

/** The first touch of lava and water: a dark chord that falls. */
export const quench = defineStrike({
  id: 'quench', title: 'Lava meets the sea',
  on: ['land.lava'], body: bronze,
  values: { hardness: 0.2, uneven: 0, level: 0.34 },
  play: (e) => [4, 3, 1, 0].map((n, k) => ({ pitch: dark(n - 5 - (e.part ?? 0)), level: 0.9 - 0.12 * k, after: 0.13 * k })),
});
