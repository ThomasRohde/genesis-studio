import { defineMix, defineRoom, defineSoundtrack } from '@genesis/sound';
import { rings, turning, whole } from './closing.ts';
import { solo } from './solo.ts';
import { beat, lines } from './sorting.ts';
import { fold, rays, swell } from './sun.ts';

const room = defineRoom({ id: 'room', title: 'Room', values: { decay: 2.8, amount: 0.3 } });
const mix = defineMix({ id: 'mix', title: 'Mix', values: { level: 0.95, distance: 0.4 } });

export default defineSoundtrack({
  scene: 'perfect-order', title: 'Perfect Order',
  sounds: [lines, beat, rings, whole, turning, rays, swell, fold, solo], room, mix,
});
