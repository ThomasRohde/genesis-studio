import { expect, it } from 'vitest';
import { beatFrame, bottom, frameBeat, initial, nextBeat, noteAt, pageOf, scoreConflict, scoreEdit, pitchName } from '../src/ui/notes.ts';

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
it('adds across a page boundary and respects a move to an empty page', () => {
  expect(nextBeat({ beat: 15.5, beats: .5, pitch: 60 }, 0)).toBe(16);
  expect(nextBeat({ beat: 15.75, beats: 1.5, pitch: 60 }, 0)).toBe(17.25);
  expect(nextBeat({ beat: .5, beats: 1.5, pitch: 60 }, 16)).toBe(16);
  expect(nextBeat({ beat: 18, beats: 1, pitch: 60 }, 0)).toBe(0);
  expect(nextBeat({ beat: 100000, beats: 1, pitch: 60 }, 100000)).toBeUndefined();
});

it('keeps new mix settings but never replaces a changed or removed instrument', () => {
  const track = { title: 'Bell', at: 4, frames: 40, from: 6, id: 'a-aabbccddee99', source: { music: initial() },
    gain: -3, mute: false, role: 'music' as const, fadeIn: 2, fadeOut: 4, points: [{ frame: 2, db: -6 }] };
  const draft = { title: 'Bell', at: 4, frames: 42, music: { ...initial(), tempo: 104 } };
  expect(scoreConflict(track, [{ ...track, gain: -7, mute: true }])).toBe(false);
  expect(scoreEdit(draft, false, track)).toEqual({ op: 'set', track: track.id, ...draft });
  expect(scoreConflict(track, [{ ...track, frames: 39 }])).toBe(true);
  expect(scoreConflict(track, [{ ...track, source: { music: draft.music } }])).toBe(true);
  expect(scoreConflict(track, [])).toBe(true);
  const rescue = scoreEdit(draft, true, track);
  expect(rescue).toMatchObject({ ...draft, title: 'Bell · Draft', op: 'add', mute: true, from: 6, gain: -3, fadeIn: 2, fadeOut: 4, points: track.points });
  expect(rescue).not.toHaveProperty('track');
  expect(scoreEdit(draft, false)).toEqual({ op: 'add', role: 'music', ...draft });
});
