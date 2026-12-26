import { expect, it } from 'vitest';
import { beatFrame, bottom, frameBeat, initial, noteAt, pageOf, pitchName } from '../src/ui/notes.ts';

it('places notes on the film clock, including a trimmed cue and a fractional beat', () => {
  expect(pitchName(60)).toBe('C4');
  expect(pitchName(69.25)).toBe('A4 +25¢');
  expect(beatFrame(2, 24, 96, 38 - 8)).toBe(60);
  expect(frameBeat(60, 24, 96, 38 - 8)).toBe(2);
  expect(beatFrame(.5, 24, 96, 0)).toBe(8);
  expect(pageOf(15.999)).toBe(0);
  expect(pageOf(16)).toBe(16);
  expect(noteAt(1, 0, 16, bottom(127), .25)).toEqual({ pitch: 127, beat: 31.75 });
  expect(noteAt(-1, 1, 0, bottom(1), .5)).toEqual({ pitch: 0, beat: 0 });
  expect(initial().notes).not.toBe(initial().notes);
});
