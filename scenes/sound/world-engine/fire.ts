import { defineRoll, defineStrike } from '@genesis/sound';
import { depth, stone, throat, water } from './bodies.ts';
import { chance } from './scale.ts';

/** The melt pushes up through the rock. It rumbles louder the faster it moves, so one hears the eruption before one sees it. */
export const melt = defineRoll({
  id: 'melt', title: 'Melt in the conduit',
  on: ['land.melt'], body: throat,
  values: { grain: 0.12, level: 0.62 },
});

/** The crater breaks open: one great blow, and the rock answers for a second. */
export const blast = defineStrike({
  id: 'blast', title: 'Eruption',
  on: ['land.blast'], body: depth,
  values: { hardness: 0.1, uneven: 0, level: 0.75 },
  play: () => [{ level: 1, pitch: 0 }, { level: 0.8, pitch: 7, hardness: 0.3 }, ...Array.from({ length: 14 }, (_, k) => ({ pitch: Math.round(chance(k) * 14) - 4, level: 0.55 * (1 - k / 14), hardness: 0.1 + 0.25 * chance(k + 40), after: 0.06 + 0.085 * k + 0.05 * chance(k + 20) }))],
});

/** Glowing rocks hit the slopes. Large ones are lower and louder. */
export const rocks = defineStrike({
  id: 'rocks', title: 'Rocks on land',
  on: ['bombs.fall'], body: stone,
  values: { hardness: 0.45, uneven: 0.4, level: 0.62 },
  play: (e) => (e.part === 1 ? null : { pitch: 14 - 24 * (e.weight ?? 0.5) + 4 * chance(e.index), level: 0.2 + (e.weight ?? 0.5) }),
});

/** Those that fall into the sea. */
export const plunges = defineStrike({
  id: 'plunges', title: 'Rocks in the sea',
  on: ['bombs.fall'], body: water,
  values: { hardness: 0.3, uneven: 0.4, level: 0.95 },
  play: (e) => (e.part !== 1 ? null : [{ pitch: 2 - 16 * (e.weight ?? 0.5), level: 0.3 + (e.weight ?? 0.5) }, { pitch: 10 - 16 * (e.weight ?? 0.5), level: 0.35, after: 0.06 }]),
});
