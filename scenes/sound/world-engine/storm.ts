import { defineStrike } from '@genesis/sound';
import { air, stone, water } from './bodies.ts';
import { chance } from './scale.ts';

/** Thunder rolls on after each flash. A strike to the ground begins hard, and one inside the cloud is only a low roll. */
export const thunder = defineStrike({
  id: 'thunder', title: 'Thunder',
  on: ['sky.lightning'], body: air,
  values: { hardness: 0.3, uneven: 0, level: 0.75 },
  play: (e) => {
    const power = e.weight ?? 0.5, ground = e.part === 0, n = ground ? 20 : 11, r = (k: number): number => chance(e.index * 57 + k);
    return Array.from({ length: n }, (_, k) => ({ pitch: Math.round((r(k) - 0.45) * (ground ? 16 : 9)), hardness: ground && k < 4 ? 0.62 - 0.1 * k : 0.05 + 0.18 * r(k + 90), level: power * (k === 0 ? 1 : 0.75 * (1 - k / n) * (0.5 + 0.5 * r(k + 30))), after: (ground ? 0 : 0.08) + 0.075 * k * (0.75 + 0.5 * r(k + 60)) }));
  },
});

/** The crack of a strike that reaches the ground. */
export const crack = defineStrike({
  id: 'crack', title: 'Crack',
  on: ['sky.lightning'], body: stone,
  values: { hardness: 0.95, uneven: 0, level: 0.6 },
  play: (e) => (e.part !== 0 ? null : Array.from({ length: 9 }, (_, k) => ({ pitch: Math.round(20 * chance(e.index * 31 + k)) - 4, level: (e.weight ?? 0.5) * (1 - k / 10), after: 0.011 * k * (1 + chance(k + e.index)) }))),
});

/** Every drop is one that falls in the scene. On the sea it is brighter than on the land. */
export const rain = defineStrike({
  id: 'rain', title: 'Rain',
  on: ['land.rain'], body: water,
  values: { hardness: 0.6, uneven: 0.5, level: 0.48 },
  play: (e) => ({ pitch: (e.part === 1 ? 7 : -5) + Math.round(9 * chance(e.index)), level: e.weight ?? 0.7 }),
});
