import { defineMelody } from '@genesis/sound';
import { pins } from './bodies.ts';

/** The ray finds the ruby. Every pin that the ruby passes rings on, so single notes pile up to one bright chord, and the chord dies away with the ray. */
export const glow = defineMelody({
  id: 'glow', title: 'Ray on the ruby',
  on: ['wave.ruby'], body: pins, with: 'ray.power',
  scale: [0, 4, 7, 9, 12, 16, 19, 21],
  values: { every: 1, stride: 3, hardness: 0.5, level: 0.3 },
});
