import { defineStrike } from '@genesis/sound';
import { bell, gold, gong } from './bodies.ts';
import { degree, run } from './scale.ts';

/** 64 rows close to rings, one after another, and climb through three octaves. */
export const rings = defineStrike({
  id: 'rings', title: 'Rings close',
  on: ['pieces.close'], body: bell,
  values: { hardness: 0.45, uneven: 0.2, level: 0.16 },
  play: (e) => ({ pitch: degree(Math.floor((e.part ?? 0) / 5)), level: 1 }),
});

/**
 * The sheet bends into one ring without a gap. Soft low notes gather as long as it bends, and the deepest chord of the
 * film sounds once, in the moment when the last seam closes.
 */
export const whole = defineStrike({
  id: 'whole', title: 'The ring is whole',
  on: ['pieces.join'], body: gong,
  values: { hardness: 0.2, uneven: 0, level: 0.75 },
  play: (e) => {
    const end = (e.until ?? e.t) - e.t;
    return [...run(9, end, (k, u) => ({ pitch: degree(k), level: 0.04 + 0.16 * u * u })).slice(0, -1), ...[0, 7, 12, 16].map((pitch, k) => ({ pitch, level: 1 / (1 + 0.6 * k), after: end }))];
  },
});

/** The pieces turn over to gold, and later back to colour. A quiet run follows the wave as long as it lasts. */
export const turning = defineStrike({
  id: 'turning', title: 'Glaze and gold',
  on: ['pieces.flip'], body: gold,
  values: { hardness: 0.55, uneven: 0, level: 0.3 },
  play: (e) => { const up = e.part === 0, n = up ? 15 : 21; return run(n, (e.until ?? e.t) - e.t, (k, u) => ({ pitch: degree(up ? 14 - k + 2 * (k % 3) : 2 * (k % 4) + Math.floor(k / 3)), level: 0.5 + 0.5 * Math.sin(Math.PI * u) })); },
});
