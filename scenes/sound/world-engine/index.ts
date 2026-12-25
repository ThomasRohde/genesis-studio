import { defineMix, defineRoom, defineSoundtrack } from '@genesis/sound';
import { blast, melt, plunges, rocks } from './fire.ts';
import { hours } from './hours.ts';
import { quench, steam } from './sea.ts';
import { crack, rain, thunder } from './storm.ts';
import { sunrise, sunset } from './sun.ts';

const room = defineRoom({ id: 'room', title: 'Open air', values: { decay: 2.6, amount: 0.24 } });
const mix = defineMix({ id: 'mix', title: 'Mix', values: { level: 0.85, distance: 0.5 } });

export default defineSoundtrack({
  scene: 'world-engine', title: 'World Engine',
  sounds: [hours, melt, blast, rocks, plunges, quench, steam, sunset, thunder, crack, rain, sunrise], room, mix,
});
