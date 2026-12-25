import { defineRoll } from '@genesis/sound';
import { breath, grit } from './bodies.ts';

/** 1.4 million bodies in free flight. The hiss follows their speed, and it goes when veins and chemistry hold them. */
export const dust = defineRoll({
  id: 'dust', title: 'Dust',
  on: ['colony.flight'], body: grit,
  values: { grain: 0.03, level: 1 },
});

/** The same flight, heard from far below. */
export const wind = defineRoll({
  id: 'wind', title: 'Wind of the flock',
  on: ['colony.flight'], body: breath,
  values: { grain: 0.09, level: 0.38 },
});
