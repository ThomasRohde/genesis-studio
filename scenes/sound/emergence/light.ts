import { defineRoll, defineStrike, type Heard } from '@genesis/sound';
import { ember, heart, heat } from './bodies.ts';
import { grown, loose } from './scale.ts';

/** Size of the colony, in millimetres. */
const RADIUS = 95;

/**
 * Each ember is a zone that lights up by itself in the scene. The higher it lies, the higher it sounds. The two notes
 * after it are the front that runs on from there. The embers sing in minor until the coral holds the bodies, then in major.
 */
const run = (e: Heard): readonly { pitch: number; level: number; after: number }[] => {
  const note = e.part >= 2 ? grown : loose, n = Math.round((e.at[1] / RADIUS) * 6) + 1, up = e.index % 2 === 0 ? 1 : -1;
  return [{ pitch: note(n), level: 1, after: 0 }, { pitch: note(n + 2 * up), level: 0.5, after: 0.17 }, { pitch: note(n + 3 * up), level: 0.27, after: 0.38 }];
};

export const embers = defineStrike({
  id: 'embers', title: 'Embers',
  on: ['colony.spark'], body: ember, with: 'colony.shine',
  values: { hardness: 0.42, uneven: 0, level: 0.44 },
  play: (e) => (e.part % 2 === 1 ? null : run(e)),
});

export const deep = defineStrike({
  id: 'deep', title: 'Embers in the heart',
  on: ['colony.spark'], body: heart, with: 'colony.shine',
  values: { hardness: 0.3, uneven: 0, level: 0.5 },
  play: (e) => (e.part % 2 === 0 ? null : run(e).map((n) => ({ ...n, pitch: n.pitch + 5 }))),
});

/** The light of the whole colony is a low warmth under everything. It beats when the fronts fall into step. */
export const warmth = defineRoll({
  id: 'warmth', title: 'Warmth',
  on: ['colony.glow'], body: heat,
  values: { grain: 0.06, level: 0.5 },
});

/** For one moment all of it burns. The chord opens while the light rises, and rings out into the dark. */
export const blaze = defineStrike({
  id: 'blaze', title: 'All of it burns',
  on: ['colony.blaze'], body: heart,
  values: { hardness: 0.3, uneven: 0, level: 0.95 },
  play: (e) => (e.part !== 0 ? null : [0, 12, 19, 24, 28, 31, 36].map((pitch, k) => ({ pitch, level: 1 / (1 + 0.35 * k), after: (((e.until ?? e.t) - e.t) * k) / 6 }))),
});
