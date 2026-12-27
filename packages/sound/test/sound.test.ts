import { describe, expect, it } from 'vitest';
import { contacts, crossings, type CameraPose, type EventStream } from '@genesis/sdk';
import { musicPlan, mixDown, renderVoice, definePhrase, defineBody, defineMelody, defineMix, defineRoll, defineRoom, defineSoundtrack, defineStrike, encodeWav, measure, networkOf, pitchOf, planOf, RATE, renderPlan, stageOf, type Soundtrack, type Stage, type Stereo } from '../src/index.ts';

const pose: CameraPose = { position: [0, 0, 100], target: [0, 0, 0], up: [0, 1, 0], focalLength: 50, fStop: 8, focusDistance: 100 };
const beats = (times: readonly number[], x = 0): EventStream => contacts('Beat', '', () => times.map((t, i) => ({ t, at: [x, 0, 0], speed: 20, part: i })));
const stage = (streams: Record<string, EventStream>, over: Partial<Stage> = {}): Stage => ({ duration: 2, loop: true, seed: 7, metresPerUnit: 0.001, pose: () => pose, stream: (n) => streams[n], names: Object.keys(streams), ...over });
const bar = (over = {}): ReturnType<typeof defineBody> => defineBody({ id: 'bar', title: 'Bar', material: 'steel', values: { thick: 4, long: 100, ring: 0.2, ...over } });
const track = (sounds: Soundtrack['sounds'], amount = 0): Soundtrack => defineSoundtrack({ scene: 'test', title: 'Test', sounds, room: defineRoom({ id: 'room', title: 'Room', values: { decay: 0.5, amount } }), mix: defineMix({ id: 'mix', title: 'Mix', values: { level: 1, distance: 1 } }) });
const strike = (values = {}, body = bar()): Soundtrack['sounds'][number] => defineStrike({ id: 'tick', title: 'Tick', on: ['a.beat'], body, values: { hardness: 0.8, level: 0.5, uneven: 0, ...values } });
const firstLoud = (s: Stereo, from = 0): number => { for (let i = from; i < s.left.length; i++) if (Math.abs(s.left[i]) > 1e-3) return i / RATE; return -1; };

describe('crossings', () => {
  it('finds each whole number once, and not the twin at the end of a loop', () => {
    expect(crossings((t) => 4 * t, 2)).toHaveLength(8);
    expect(crossings((t) => 4 * t, 2)[3]).toBeCloseTo(0.75, 9);
    expect(crossings((t) => 0.5 - 4 * t, 2).map((x) => +x.toFixed(6))).toEqual([0.125, 0.375, 0.625, 0.875, 1.125, 1.375, 1.625, 1.875]);
  });
  it('follows a function that turns round', () => { expect(crossings((t) => 1.5 * Math.sin(Math.PI * t), 2)).toHaveLength(6); });
});

describe('synthesis', () => {
  it('is the same to the last bit for the same plan, and another seed gives another plan', () => {
    const s = stage({ 'a.beat': beats([0.1, 0.9]) }), t = track([strike({ uneven: 0.6 })], 0.3);
    expect(renderPlan(planOf(t, s))).toEqual(renderPlan(planOf(t, s)));
    expect(planOf(t, { ...s, seed: 8 })).not.toEqual(planOf(t, s));
  });
  it('starts a sound at the moment of its event', () => {
    const out = renderPlan(planOf(track([strike()]), stage({ 'a.beat': beats([0.5]) })));
    expect(firstLoud(out)).toBeGreaterThanOrEqual(0.5); expect(firstLoud(out)).toBeLessThan(0.501);
  });
  it('swells with a value of the scene, and says when there is none', () => {
    const document = { duration: 2, loop: false, seed: 7, metresPerUnit: 0.001, nodes: [{ id: 'light', label: 'Light', generator: 'x' }], tracks: [{ node: 'light', param: 'key', keys: [{ t: 0, value: 1 }, { t: 1, value: 1, ease: 'linear' as const }, { t: 1.5, value: 4 }] }] };
    const s = { ...stageOf({ document, shotAt: () => 0, pose: () => pose, outputOf: () => undefined }), stream: () => beats([0.5, 1.6]) }, one = (name: string): Soundtrack => track([{ ...strike(), with: name } as Soundtrack['sounds'][number]]);
    const [[, , dark], [, , bright]] = planOf(one('light.key'), s).voices[0].banks[0].touches;
    expect(dark / bright).toBeCloseTo(0.5, 5);
    const [[, , a], [, , b]] = planOf(one('light.fill'), s).voices[0].banks[0].touches; expect(a).toBe(b);
    expect(() => planOf(one('lamp.key'), s)).toThrow(/lamp\.key/);
    expect(networkOf(one('light.key'), s.stream, s.value)).toMatchObject({ boxes: expect.arrayContaining([expect.objectContaining({ id: 'light.key', title: 'Light, key' })]), lines: expect.arrayContaining([['light.key', 'tick']]) });
  });
  it('plays several notes for one event, over the end of a loop too', () => {
    const run = { ...strike(), play: () => [{ level: 1 }, { level: 1, pitch: 7, after: 0.3 }] } as Soundtrack['sounds'][number], s = stage({ 'a.beat': beats([1.8]) });
    const notes = (loop: boolean): [number, number][] => planOf(track([run]), { ...s, loop }).voices[0].banks.flatMap((b) => b.touches.map((x): [number, number] => [+(b.modes[0].hz / pitchOf(bar())).toFixed(3), +x[0].toFixed(6)]));
    expect(notes(true)).toEqual([[1, 1.8], [1.498, 0.1]]); expect(notes(false)).toEqual([[1, 1.8]]);
    expect(() => planOf(track([{ ...run, play: () => ({ after: -1 }) } as typeof run]), s)).toThrow(/did not return numbers/);
  });
  it('rings at the pitch of its bar', () => {
    const b = bar({ ring: 1 }), m = measure(renderPlan(planOf(track([strike({ hardness: 0.3 }, b)]), stage({ 'a.beat': beats([0.1]) }))));
    expect(Math.abs(m.pitch / pitchOf(b) - 1)).toBeLessThan(0.002);
  });
  it('is darker with a softer strike and louder when nearer', () => {
    const s = stage({ 'a.beat': beats([0.1, 1.1]) }), hard = measure(renderPlan(planOf(track([strike()]), s))), soft = measure(renderPlan(planOf(track([strike({ hardness: 0.3 })]), s)));
    expect(soft.brightness).toBeLessThan(hard.brightness * 0.8);
    const near = measure(renderPlan(planOf(track([strike()]), stage({ 'a.beat': contacts('Beat', '', () => [0.1, 1.1].map((t) => ({ t, at: [0, 0, 50], speed: 20, part: 0 }))) }))));
    expect(near.peak - hard.peak).toBeCloseTo(6, 0);
  });
  it('goes on over the seam of a loop', () => {
    const p = planOf(track([strike({}, bar({ ring: 1 }))], 0.4), stage({ 'a.beat': beats([1.9]) })), out = renderPlan(p), open = renderPlan({ ...p, loop: false });
    const step = Math.abs(out.left[0] - out.left[out.left.length - 1]), usual = Math.max(...Array.from({ length: 400 }, (_, i) => Math.abs(out.left[i + 1] - out.left[i])));
    expect(step).toBeLessThanOrEqual(usual * 1.2); expect(measure(out).peak).toBeGreaterThan(-60); expect(open.left[100]).toBe(0);
  });
  it('rolls with the speed of the part, and stops with it', () => {
    const roll: EventStream = { kind: 'sliding', title: 'Roll', says: '', parts: 1, sample: (t) => ({ at: [0, 0, 0], speed: t < 1 ? 30 : 0 }) };
    const out = renderPlan(planOf(track([defineRoll({ id: 'roll', title: 'Roll', on: ['a.roll'], body: bar({ ring: 0.05 }), values: { grain: 0.05, level: 0.8 } })]), stage({ 'a.roll': roll })));
    const power = (a: number, b: number): number => { let e = 0; for (let i = a * RATE; i < b * RATE; i++) e += out.left[i] ** 2; return e; };
    expect(power(0.3, 0.8)).toBeGreaterThan(1000 * power(1.3, 1.8));
  });
  it('plays a melody on every so many moments, and once for parts that meet together', () => {
    const p = planOf(track([defineMelody({ id: 'tune', title: 'Tune', on: ['a.beat'], body: bar(), scale: [0, 4, 7], values: { every: 2, stride: 1, hardness: 0.5, level: 0.5 } })]), stage({ 'a.beat': beats([0, 0, 0.25, 0.25, 0.5, 0.75, 1, 1.25]) }));
    expect(p.voices[0].banks.map((b) => b.touches.map((t) => t[0]))).toEqual([[0], [0.5], [1]]);
  });
  it('measures a full-scale sine as the standard says', () => {
    const n = 2 * RATE, left = Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / RATE)), m = measure({ left, right: new Float32Array(n) });
    expect(m.loudness).toBeCloseTo(-3, 0); expect(m.peak).toBeCloseTo(0, 1); expect(m.pitch).toBeCloseTo(997, 0);
  });
  it('writes a WAV file that says how long it is', () => {
    const wav = encodeWav({ left: new Float32Array(480), right: new Float32Array(480).fill(1) }), v = new DataView(wav.buffer);
    expect(wav).toHaveLength(44 + 480 * 6); expect(v.getUint32(24, true)).toBe(RATE); expect([...wav.slice(44, 50)]).toEqual([0, 0, 0, 255, 255, 127]);
  });
});

describe('definitions', () => {
  it('refuses values out of range, unknown streams and two parts with one name', () => {
    expect(() => strike({ hardness: 2 })).toThrow(/from 0 to 1/);
    expect(() => planOf(track([strike()]), stage({ 'b.beat': beats([0]) }))).toThrow(/a\.beat.*\n?.*b\.beat/s);
    expect(() => track([strike(), strike()])).toThrow(/two parts/);
  });
  it('shows itself as a network', () => {
    const n = networkOf(track([strike()]));
    expect(n.boxes.map((b) => b.id)).toEqual(['a.beat', 'tick', 'bar', 'room', 'mix']);
    expect(n.lines).toEqual([['a.beat', 'tick'], ['tick', 'bar'], ['bar', 'room'], ['room', 'mix']]);
    expect(n.boxes[1].values.find((v) => v.id === 'tick.hardness')?.value).toBe(0.8);
  });
});
describe('a continuous instrument in the film', () => {
  it.each(['felt', 'glass', 'bowed', 'organ'] as const)('uses the same synthesis as a scene with %s', (instrument) => {
    const notes = [{ beat: .5, beats: 1.25, pitch: 61, pan: -.2 }, { beat: .5, beats: 1.25, pitch: 67, pan: .3 }];
    const values = { level: .34, colour: .63, tempo: 96, attack: .03, release: .45 };
    const plan = musicPlan({ ...values, instrument, notes, amount: .21, decay: .5 }, 2);
    const shot = planOf(track([definePhrase({ instrument, title: 'Music', id: 'notes', notes, values })], .21),
      stage({}, { duration: 2, loop: false }));
    expect(plan.voices).toEqual(shot.voices);
    const voice = renderVoice(plan.voices[0], plan);
    const phrase = mixDown(plan, new Map([['notes', voice]]));
    const other = mixDown(shot, new Map([['notes', renderVoice(shot.voices[0], shot)]]));
    expect(phrase.left.length).toBe(2 * RATE);
    expect(firstLoud(phrase)).toBeCloseTo(.3125, 1);
    expect(Buffer.from(encodeWav(phrase)).equals(Buffer.from(encodeWav(other)))).toBe(true);
  });
});

describe('an editable phrase on a quiet scene', () => {
  const part = { id: 'flute', title: 'Bellows', values: { tempo: 90, level: 0.6, attack: 0.03, release: 0.4, colour: 0.55 },
    notes: [{ beat: 1.5, pitch: 69, beats: 0.7, pan: -1 }, { beat: 1.5, pitch: 60, beats: 0.3, pan: 0.4 }] };
  it.each(['felt', 'organ', 'bowed', 'glass'] as const)('plays %s on a beat and survives a plan round trip', (instrument) => {
    const phrase = definePhrase({ ...part, instrument }), score = track([phrase]);
    const plan = planOf(score, stage({}, { loop: false }));
    const first = renderPlan(plan), copy = encodeWav(renderPlan(JSON.parse(JSON.stringify(plan))));
    expect(encodeWav(first).every((v, i) => v === copy[i])).toBe(true);
    expect(first.left.subarray(0, RATE).every((v) => v === 0)).toBe(true);
    expect(measure(first).peak).toBeGreaterThan(-40);
    expect(networkOf(score).lines).toContainEqual(['flute', 'room']);
  });
  it('releases a held note smoothly at the end of a scene', () => {
    const score = track([definePhrase({ ...part, instrument: 'organ', notes: [{ beat: 0, beats: 20, pitch: 60 }] })]);
    const plan = planOf(score, stage({}, { loop: false }));
    const dry = renderVoice(plan.voices[0], plan);
    expect(dry.left.at(-1)).toBeCloseTo(0, 7);
  });
  it('refuses infinite, negative and out of range notes', () => {
    for (const pitch of [Infinity, -1, 150]) expect(() => definePhrase({ ...part, instrument: 'glass', notes: [{ beat: 0, beats: 1, pitch }] })).toThrow();
  });
});
