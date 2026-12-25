import { defineMix, defineRoom, defineSoundtrack } from '@genesis/sound';
import { dust, wind } from './dust.ts';
import { blaze, deep, embers, warmth } from './light.ts';
import { coral, flock, veins } from './orders.ts';

const room = defineRoom({ id: 'room', title: 'Dark space', values: { decay: 3.4, amount: 0.4 } });
const mix = defineMix({ id: 'mix', title: 'Mix', values: { level: 0.85, distance: 0.6 } });

export default defineSoundtrack({
  scene: 'emergence', title: 'Emergence',
  sounds: [dust, wind, flock, veins, embers, deep, coral, warmth, blaze], room, mix,
});
