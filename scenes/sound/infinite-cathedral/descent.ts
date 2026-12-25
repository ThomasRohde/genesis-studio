import { defineStrike } from '@genesis/sound';
import { choir } from './bodies.ts';
import { note, window } from './scale.ts';

/** With each step the camera is a little smaller and the hall around it a little larger. The line climbs all the time, in four copies, and closes where it began. */
export const descent = defineStrike({
  id: 'descent', title: 'Steps down',
  on: ['camera.step'], body: choir,
  values: { hardness: 0.24, uneven: 0, level: 0.72 },
  play: (e) => {
    // Up two notes and back one: 16 steps make eight notes, which is one hall.
    const k = e.part ?? 0, n = Math.floor(k / 2) + 2 * (k % 2);
    return [-1, 0, 1, 2].map((hall) => { const pitch = note(n + 8 * hall); return { pitch, level: window(pitch, 24, 30) }; });
  },
});
