import { defineMix, defineRoom, defineSoundtrack } from '@genesis/sound';
import { beat } from './balance.ts';
import { gearTeeth } from './gear-teeth.ts';
import { score } from './music.ts';
import { glow } from './ray.ts';
import { ruby } from './ruby.ts';
import { spheres } from './spheres.ts';
import { cage } from './tourbillon.ts';

const room = defineRoom({ id: 'room', title: 'Room', values: { decay: 1.4, amount: 0.25 } });
const mix = defineMix({ id: 'mix', title: 'Mix', values: { level: 0.85, distance: 0.8 } });

export default defineSoundtrack({
  scene: 'perpetual-machine', title: 'Perpetual Machine',
  sounds: [score, ruby, glow, beat, gearTeeth, cage, spheres], room, mix,
});
