import { expect, it } from 'vitest';
import { atCut, playheadOf, taskChoices, progressOf, type TaskFilm } from '../src/ui/task-films.ts';

const film: TaskFilm = { out: 'out/films/a.mp4', id: 'one', state: 'done', title: 'Bell', done: 50, total: 50, mode: 'preview' };
const other = { ...film, id: 'two', out: 'out/films/b.mp4' };
const next = { ...film, out: 'out/films/c.mp4' };
it('matches the production even when titles repeat, keeping the correct disclosures', () => {
  expect(taskChoices([])).toBeUndefined();
  expect(taskChoices([film, other])).toMatchObject({ latest: other, finished: [other] });
  const marked = { ...film, recording: 'Imported recording' };
  expect(taskChoices([marked, other, next])).toMatchObject({ latest: next, finished: [marked, next] });
});
it('shows an earlier export while the next is still cooking or has stopped', () => {
  for (const state of ['running', 'cancelled', 'failed', 'missing', 'interrupted', 'paused'] as const) {
    const active = { ...next, state };
    expect(taskChoices([film, active])).toMatchObject({ latest: active, finished: [film] });
    expect(taskChoices([active])?.finished).toEqual([]);
    expect(progressOf(active)).toBeTruthy();
  }
});
it('describes the actual phase, not a finished file when the last frame is drawn', () => {
  expect(progressOf({ ...film, state: 'running', phase: 'drawing', done: 18 })).toContain('18 of 50');
  expect(progressOf({ ...film, state: 'running', phase: 'encoding' })).toMatch(/encoding/i);
  expect(progressOf({ ...film, state: 'running', phase: 'queued' })).toMatch(/queued/i);
});
it('keeps elapsed time and clamps at the last visible frame in a shorter cut', () => {
  expect(atCut(3, 8, 24)).toBe(3);
  expect(atCut(8, 2, 30)).toBeCloseTo(59 / 30);
  expect(atCut(-1, 2, 25)).toBe(0);
});
it('carries time and transport back through a second switch while another cut is opening', () => {
  const film = { readyState: 2, currentTime: 3, paused: true, ended: false, playbackRate: 0.5, muted: true, loop: false };
  const pending = playheadOf(film);
  expect(pending).toEqual({ at: 3, playing: false, speed: 0.5, quiet: true, loop: false });
  expect(playheadOf(null, pending)).toEqual(pending);
  expect(playheadOf({ ...film, readyState: 0, currentTime: 0 }, pending)).toEqual(pending);
  expect(playheadOf({ ...film, currentTime: 5, paused: false }, pending)).toMatchObject({ at: 5, playing: true });
});
