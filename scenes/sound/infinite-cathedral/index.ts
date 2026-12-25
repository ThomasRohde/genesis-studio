import { defineMix, defineRoom, defineSoundtrack } from '@genesis/sound';
import { descent } from './descent.ts';
import { openings, ribs } from './halls.ts';
import { crossing, doorway } from './moments.ts';

const room = defineRoom({ id: 'room', title: 'Stone', values: { decay: 6, amount: 0.55 } });
// Everything shrinks to a third on the way, so distances are measured by what the camera sees. Otherwise the loop would show.
const mix = defineMix({ id: 'mix', title: 'Mix', scales: true, values: { level: 0.9, distance: 0.5 } });

export default defineSoundtrack({
  scene: 'infinite-cathedral', title: 'Infinite Cathedral',
  sounds: [descent, crossing, openings, ribs, doorway], room, mix,
});
