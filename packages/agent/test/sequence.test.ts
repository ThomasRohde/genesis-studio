import { expect, it } from 'vitest';
import { currentAt, editSequence, emptySequence, timecode, timeline, type CutEdit } from '../src/sequence.ts';

const a = 's-000000000001', b = 's-000000000002';
const sources = [a, b].map((id, i) => ({ id, title: 'Scene ' + i, duration: 5, shots: [{ id: 'rail', start: 0, end: 3 }, { id: 'high', start: 3, end: 5 }] }));
let serial = 0;
const next = () => 'c-' + String(++serial).padStart(12, '0');
const build = (...changes: CutEdit[]) => editSequence(emptySequence(), changes, sources, 24, next);
const three = () => build({ op: 'insert', scene: a, shot: 'rail' }, { op: 'insert', scene: a, shot: 'high', over: 8 }, { op: 'insert', scene: b, shot: 'rail', from: 6, frames: 40, hold: 3 });

it('switches between scene and film frames without losing the last frame or the overlap', () => {
  const cut = three(), line = timeline(cut);
  expect(line.clips.map((c) => [c.at, c.until])).toEqual([[0, 72], [64, 112], [112, 155]]);
  expect(line.total).toBe(155);
  expect(currentAt(line, 63)).toMatchObject({ frame: 63, mix: 1 });
  expect(currentAt(line, 64)).toMatchObject({ frame: 72, previous: { frame: 64 }, mix: 1 / 9 });
  expect(currentAt(line, 72)).toMatchObject({ frame: 80, mix: 1 });
  expect(currentAt(line, 154)).toMatchObject({ frame: 45, mix: 1 });
  expect(currentAt(line, 155)).toBeUndefined();
  expect(timecode(155, 24)).toBe('00:06:11');
  expect(timecode(86410, 24)).toBe('1:00:00:10');
});
it('splits, duplicates, moves, retimes, swaps cameras and removes without touching the old cut', () => {
  const cut = three(), [x, y, z] = cut.clips;
  const apply = (...edits: CutEdit[]) => editSequence(cut, edits, sources, 24, next);
  const split = apply({ op: 'split', clip: z.id, offset: 23 });
  expect(split.clips.slice(2).map((c) => [c.from, c.frames, c.hold])).toEqual([[6, 23, 0], [29, 17, 3]]);
  expect(timeline(split).total).toBe(155);
  const copy = apply({ op: 'duplicate', clip: y.id });
  expect(copy.clips[2].id).not.toBe(y.id);
  const edited = apply({ op: 'update', clip: x.id, from: 5, frames: 32, shot: 'high' }, { op: 'move', clip: z.id, before: x.id }, { op: 'remove', clip: y.id });
  expect(edited.clips.map((c) => c.id)).toEqual([z.id, x.id]);
  expect(edited.clips[1]).toMatchObject({ from: 5, frames: 32, shot: 'high' });
  expect(cut).toMatchObject({ clips: [x, y, z] });
  expect(cut.clips[0].frames).toBe(72);
});
it('fades from and to black and keeps named film frames in order', () => {
  const cut = build({ op: 'insert', scene: a, shot: 'rail', over: 6 }, { op: 'fade', frames: 5 },
    { op: 'mark', frame: 60, title: 'Lift' }, { op: 'mark', frame: 6, title: 'Bell' });
  expect(cut.moments.map((m) => m.title)).toEqual(['Bell', 'Lift']);
  expect(currentAt(timeline(cut), 0)?.mix).toBe(0);
  expect(currentAt(timeline(cut), 71)?.mix).toBe(0);
  const less = editSequence(cut, [{ op: 'unmark', frame: 6 }], sources, 24, next);
  expect(less.moments).toHaveLength(1);
});
it('refuses invalid sources, triple overlaps, bad splits and stale targets as one edit', () => {
  const cut = three(), [x, y, z] = cut.clips;
  for (const change of [{ op: 'update', clip: y.id, frames: 51 }, { op: 'update', clip: x.id, shot: 'gone' },
    { op: 'split', clip: y.id, offset: 2 }, { op: 'move', clip: y.id, before: 'c-000000000000' },
    { op: 'update', clip: z.id, over: 41 }, { op: 'mark', frame: 155, title: 'Outside' }] as const) {
    expect(() => editSequence(cut, [{ op: 'mark', frame: 1, title: 'First' }, change], sources, 24, next)).toThrow();
  }
  expect(cut.moments).toEqual([]);
});
it('repairs two stale cameras and trims one at a time without making a different problem', () => {
  const cut = three(), [x,, z] = cut.clips;
  const missing = sources.map((s) => ({ ...s, shots: s.shots.slice(1) }));
  const fix = (clip: string): CutEdit => ({ op: 'update', clip, shot: 'high' });
  const first = editSequence(cut, [fix(x.id)], missing, 24, next);
  expect(first.clips.map((v) => v.shot)).toEqual(['high', 'high', 'rail']);
  expect(() => editSequence(first, [{ op: 'update', clip: z.id, shot: 'lost' }], missing, 24, next)).toThrow();
  expect(editSequence(first, [fix(z.id)], missing, 24, next).clips[2].shot).toBe('high');
  const short = sources.map((s) => ({ ...s, duration: 1 }));
  const second = editSequence(cut, [{ op: 'update', clip: x.id, frames: 22 }], short, 24, next);
  expect(() => editSequence(second, [{ op: 'update', clip: z.id, frames: 44 }], short, 24, next)).toThrow();
  expect(editSequence(second, [{ op: 'remove', clip: z.id }], short, 24, next).clips).toHaveLength(2);
});
