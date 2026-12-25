import { defineStrike } from '@genesis/sound';
import { ember, heart, strand } from './bodies.ts';
import { grown, loose } from './scale.ts';

/** The bodies begin to fly together: three low notes, each sooner than the last. */
export const flock = defineStrike({
  id: 'flock', title: 'Murmuration',
  on: ['colony.order'], body: heart,
  values: { hardness: 0.1, uneven: 0, level: 0.5 },
  play: (e) => (e.part !== 0 ? null : [0, 7, 12].map((pitch, k) => ({ pitch, level: 0.6 + 0.2 * k, after: ((e.until ?? e.t) - e.t) * [0, 0.6, 1][k] }))),
});

/** The skin tears into strands. One line becomes two that part from each other, for as long as the trails take over. */
export const veins = defineStrike({
  id: 'veins', title: 'Veins',
  on: ['colony.order'], body: strand,
  values: { hardness: 0.34, uneven: 0, level: 0.36 },
  play: (e) => {
    if (e.part !== 1) return null;
    const long = (e.until ?? e.t) - e.t, n = 9;
    return Array.from({ length: n }, (_, k) => [k, -k].map((step, side) => ({ pitch: loose(step + 3), level: (0.45 + (0.55 * k) / n) * (side ? 0.8 : 1), after: ((long * k) / (n - 1)) * 1.4 + 0.045 * side }))).flat();
  },
});

/** The coral grows on the chemical skin. Notes gather into one chord, and the music turns to major. */
export const coral = defineStrike({
  id: 'coral', title: 'Coral',
  on: ['colony.order'], body: ember,
  values: { hardness: 0.22, uneven: 0, level: 0.5 },
  play: (e) => {
    if (e.part !== 2) return null;
    const long = (e.until ?? e.t) - e.t, notes = [-5, -2, 0, -3, 2, 1, 3, 5, 4, 7];
    return notes.map((n, k) => ({ pitch: grown(n), level: 0.5 + (0.5 * k) / notes.length, after: long * Math.sqrt(k / (notes.length - 1)) }));
  },
});
