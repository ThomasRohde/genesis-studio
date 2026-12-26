import { it, expect } from 'vitest';
import { gainAt } from '@genesis/sound';
import { currentAt, editSequence, emptySequence, timeline } from '../src/sequence.ts';
import { arrange, changeMix, emptyMix, followCut, mixEdit, type Mix, type MixEdit } from '../src/mix.ts';
const id = 's-000000000001', other = 's-000000000002', shot = 'a';
const scenes = [id, other].map((id, i) => ({ id, title: 'Scene ' + i, duration: 12, shots: [{ id: shot, start: 0, end: 12 }], score: i ? [] : ['index.ts'] }));
let n = 0;
const key = () => String(++n).padStart(12, '0'), clip = () => 'c-' + key();
const cut = editSequence(emptySequence(), [
  { op: 'insert', scene: id, shot, from: 6, frames: 40 },
  { op: 'insert', scene: other, shot, frames: 45, over: 5 },
  { op: 'insert', scene: id, shot, from: 70, frames: 35, hold: 5 },
], scenes, 24, clip), line = timeline(cut);
const update = (m: Mix, ...e: MixEdit[]) => changeMix(m, e, line, scenes, 24, () => 'a-' + key(), () => { throw Error('unapproved'); });
const place = (m: Mix) => arrange(m, line, scenes, 24);
const first = line.clips[0].id;

it('follows simulation time and carries its tail into a silent shot while music keeps film time', () => {
  expect(place(emptyMix()).map((x) => [x.at, x.from, x.frames])).toEqual([[0, 6, 40], [80, 70, 35]]);
  const m = update(emptyMix(), { op: 'link', clip: first, tail: 12, gain: -3 },
    { op: 'add', role: 'music', title: 'Dawn', scene: id, from: 14, at: 20, frames: 85, fadeIn: 6, fadeOut: 8 });
  const a = place(m);
  expect(a[0]).toMatchObject({ frames: 52, from: 6, gain: -3 });
  expect(currentAt(line, 41)?.clip.scene).toBe(other);
  const next = editSequence(cut, [{ op: 'move', clip: first }], scenes, 24, clip), changed = arrange(m, timeline(next), scenes, 24);
  expect(changed.find((x) => x.id === first)).toMatchObject({ at: 85, from: 6, gain: -3 });
  expect(changed.find((x) => x.role === 'music')).toMatchObject({ at: 20, from: 14, frames: 85, fadeIn: 6, fadeOut: 8 });
});
it('keeps linked levels and a continuous edit on a split, copies settings, removes stale overrides', () => {
  const m = update(emptyMix(), { op: 'link', clip: first, gain: -9, tail: 12 });
  const [split] = cut.clips, copies: import('../src/sequence.ts').ClipCopy[] = [];
  const next = editSequence(cut, [{ op: 'split', clip: split.id, offset: 13 }], scenes, 24, clip, copies);
  const match = followCut(m, next, copies), lanes = arrange(match, timeline(next), scenes, 24);
  expect(lanes.slice(0, 2).map((x) => [x.from, x.frames, x.gain])).toEqual([[6, 13, -9], [19, 39, -9]]);
  copies.length = 0;
  const copy = editSequence(cut, [{ op: 'duplicate', clip: first }], scenes, 24, clip, copies);
  expect(arrange(followCut(m, copy, copies), timeline(copy), scenes, 24)[1].gain).toEqual(-9);
  expect(followCut(m, emptySequence(), []).links).toEqual([]);
});
it('plays every fade at the same level after splits inside and outside of it', () => {
  const heard = (lanes: ReturnType<typeof arrange>, t: number) => lanes.reduce((sum, l) => sum + gainAt(l, t - l.at), 0);
  const alone = editSequence(emptySequence(), [{ op: 'insert', scene: id, shot, from: 90, frames: 6 }, { op: 'insert', scene: other, shot, frames: 20 },
    { op: 'insert', scene: id, shot, from: 20, frames: 40, hold: 4 }], scenes, 24, clip), at = timeline(alone), last = alone.clips[2].id;
  for (const [fadeIn, fadeOut, lead, tail] of [[30, 0, 0, 0], [0, 30, 0, 0], [40, 40, 0, 0], [25, 33, 8, 12], [undefined, 30, 0, 9], [12, undefined, 6, 0]]) {
    const m = changeMix(emptyMix(), [{ op: 'link', clip: last, gain: -4, lead, tail, ...(fadeIn === undefined ? {} : { fadeIn }), ...(fadeOut === undefined ? {} : { fadeOut }) }], at, scenes, 24, clip, () => { throw Error(); });
    const whole = arrange(m, at, scenes, 24);
    for (const cuts of [[10], [31], [20, 8], [30, 20, 10], [5, 1]]) {
      const copies: import('../src/sequence.ts').ClipCopy[] = [];
      const next = editSequence(alone, cuts.map((offset) => ({ op: 'split' as const, clip: last, offset })), scenes, 24, clip, copies);
      const pieces = arrange(followCut(m, next, copies), timeline(next), scenes, 24);
      expect(pieces).toHaveLength(whole.length + cuts.length);
      for (let t = 0; t < at.total; t += 0.5) expect(heard(pieces, t)).toBeCloseTo(heard(whole, t), 9);
    }
  }
});
it('starts a new fade in one piece of a split without the rest of the old one', () => {
  const copies: import('../src/sequence.ts').ClipCopy[] = [], m = update(emptyMix(), { op: 'link', clip: first, fadeIn: 30, fadeOut: 35 });
  const next = editSequence(cut, [{ op: 'split', clip: first, offset: 13 }], scenes, 24, clip, copies), split = followCut(m, next, copies), b = copies[0].created;
  expect(split.links.map((x) => [x.fadeIn, x.before, x.fadeOut, x.after])).toEqual([[30, undefined, 35, 27], [30, 13, 35, undefined]]);
  const set = changeMix(split, [{ op: 'link', clip: b, fadeIn: 4 }, { op: 'link', clip: first, fadeOut: 0 }], timeline(next), scenes, 24, clip, () => { throw Error(); });
  const [x, y] = arrange(set, timeline(next), scenes, 24);
  expect([gainAt(x, 12), gainAt(y, 0), gainAt(y, 4)].map((v) => +v.toFixed(3))).toEqual([0.4, 0, 0.657]);
});
it('places, trims, moves and automates a voice and protects earlier work on refusal', () => {
  const m = update(emptyMix(), { op: 'add', role: 'voice', title: 'Story', scene: id, at: 20, frames: 85 });
  const track = m.tracks[0].id, k = update(m, { op: 'set', track, gain: -5, from: 7, at: 10, frames: 33, mute: true, points: [{ frame: 10, db: -6 }, { frame: 20, db: 0 }] });
  expect(place(k).at(-1)).toMatchObject({ mute: true, gain: -5, at: 10, from: 7, frames: 33 });
  expect(() => update(k, { op: 'add', take: 'random.wav', at: 0, role: 'music', frames: 20, title: 'Fake' })).toThrow();
  expect(() => update(k, { op: 'add', scene: other, at: 0, role: 'music', frames: 20, title: 'Silent' })).toThrow();
  expect(m.tracks[0].at).toEqual(20);
  expect(update(k, { op: 'remove', track }).tracks).toEqual([]);
});
it('keeps an instrument on film time and changes the notes without replacing the track', () => {
  const cue = { op: 'add', role: 'music', title: 'The vault', at: 8, frames: 81, gain: -4,
    music: { instrument: 'felt', notes: [{ beat: 0, beats: .5, pitch: 60 }] } };
  const m = update(emptyMix(), mixEdit.parse(cue)), t = m.tracks[0];
  expect(t.source).toMatchObject({ music: { tempo: 96, attack: .012, instrument: 'felt' } });
  const n = update(m, mixEdit.parse({ op: 'set', track: t.id, music: { instrument: 'bowed', tempo: 75,
    notes: [{ beat: .25, beats: 2, pitch: 64.3, level: .4, pan: -.5 }] } }));
  const again = followCut(n, editSequence(cut, [{ op: 'move', clip: first }], scenes, 24, clip), []);
  expect(again.tracks[0]).toMatchObject({ id: t.id, at: 8, frames: 81, gain: -4, source: { music: { tempo: 75, instrument: 'bowed' } } });
  expect(t.source).toMatchObject({ music: { instrument: 'felt' } });
  for (const patch of [{ scene: id }, { take: 'take.wav' }, { frames: 7201 }, { at: line.total }])
    expect(() => update(m, mixEdit.parse({ ...cue, ...patch }))).toThrow();
  for (const patch of [{ tempo: 0 }, { notes: [] }, { notes: [{ beat: -1, beats: .2, pitch: 60 }] }, { instrument: 'flute' }])
    expect(() => mixEdit.parse({ ...cue, music: { ...cue.music, ...patch } })).toThrow();
  const linked = update(emptyMix(), mixEdit.parse({ ...cue, music: undefined, scene: id }));
  expect(() => update(linked, mixEdit.parse({ op: 'set', track: linked.tracks[0].id, music: cue.music }))).toThrow();
});
