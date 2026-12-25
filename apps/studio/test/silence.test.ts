import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RATE, type Plan } from '@genesis/sound';
import { CALM_MS, MOST_MS, PATIENCE_MS, Silence } from '../src/sound/silence.ts';
import { roomOf, type Room } from '../src/sound/room.ts';
import type { Session } from '../src/ui/session.ts';

const FRAME = 40;
/** Draws pictures for some seconds and returns the moments, in milliseconds, at which the sound went (-) or came back (+). */
const film = (seconds: number, behind: (ms: number) => boolean, s = new Silence()): number[] => {
  const out: number[] = []; let was = s.tick(0, true, behind(0)); if (was) out.push(-0);
  for (let t = FRAME; t <= seconds * 1000; t += FRAME) { const on = s.tick(t, true, behind(t)); if (on !== was) out.push(on ? -t : t); was = on; }
  return out;
};

test('one slow picture does not touch the sound, and a slow scene ends it soon', () => {
  expect(film(20, (t) => t % 2000 === 0 && t > 0)).toEqual([]);
  const [gone, ...rest] = film(20, (t) => t >= 5000);
  expect(-gone - 5000).toBeLessThanOrEqual(PATIENCE_MS + FRAME); expect(-gone).toBeGreaterThan(5000); expect(rest).toEqual([]);
});
test('a scene that is slow from the start makes no sound at all', () => {
  const s = new Silence();
  expect([s.tick(0, true, true), s.tick(40, true, true)]).toEqual([true, true]);
  // Also when somebody stops it and starts it again.
  s.tick(80, false, false); expect(s.tick(2000, true, true)).toBe(true);
  // A picture that only the preparation made slow costs one calm second.
  expect(film(5, (t) => t < 100)).toEqual([-0, 80 + CALM_MS]);
});
test('the sound comes back when the scene has been quick for a while', () => {
  const [gone, back, ...rest] = film(30, (t) => t >= 12_000 && t < 15_000);
  expect(gone).toBeLessThan(0); expect(back - 15_000).toBeGreaterThanOrEqual(CALM_MS - FRAME); expect(back - 15_000).toBeLessThanOrEqual(CALM_MS + FRAME); expect(rest).toEqual([]);
});
test('a scene that moves around the limit does not switch the sound on and off all the time', () => {
  // Every other picture, every third second, and by chance.
  let x = 1; const chance = (): boolean => (x = (x * 48271) % 2147483647) / 2147483647 < 0.5;
  for (const behind of [(t: number) => (t / FRAME) % 2 === 0, (t: number) => t % 3000 > 1500, chance]) expect(film(120, behind).length).toBeLessThanOrEqual(12);
  // It waits longer each time, but not for ever.
  const all = film(300, (t) => t < 60_000 && t % 3000 > 1500), back = all[all.length - 1];
  expect(back).toBeGreaterThan(60_000 - 1500); expect(back).toBeLessThanOrEqual(60_000 + MOST_MS + FRAME);
});
test('a window that drew nothing for a while proves nothing, and another scene starts afresh', () => {
  const s = new Silence(); s.tick(0, true, true);
  expect(s.tick(60_000, true, false)).toBe(true);
  s.forget(); expect(s.tick(60_040, true, false)).toBe(false);
});

// ---------------------------------------------------------------- the room, with a pretend window and a pretend loudspeaker
let clock = 0;
class Gain {
  value = 1;
  readonly events: { t: number; v: number; ramp: boolean }[] = [];
  setValueAtTime(v: number, t: number): void { this.events.push({ t, v, ramp: false }); }
  linearRampToValueAtTime(v: number, t: number): void { this.events.push({ t, v, ramp: true }); }
  cancelScheduledValues(t: number): void { this.events.splice(0, this.events.length, ...this.events.filter((e) => e.t < t)); }
}
interface Tone { gain: Gain; from: number; at: number; end: number; /** Its loudness is written down every millisecond, as it was planned at that moment. */ heard: Map<number, number> }
let tones: Tone[] = [];
const loud = (g: Gain, t: number): number => {
  let v = g.value, from = 0;
  for (const e of g.events) { if (e.t > t) return e.ramp ? v + (e.v - v) * ((t - from) / (e.t - from)) : v; v = e.v; from = e.t; }
  return v;
};
class Speaker {
  readonly state = 'running'; readonly outputLatency = 0; readonly destination = {};
  get currentTime(): number { return clock / 1000; }
  createBuffer(): object { return { copyToChannel: () => undefined }; }
  createGain(): object { return { gain: new Gain(), connect: (x: unknown) => x }; }
  createBufferSource(): object {
    let gain: Gain; const node = { buffer: null, loop: false, connect: (g: { gain: Gain }) => { gain = g.gain; return g; }, start: (at: number, from: number) => { tones.push({ gain, from, at, end: Infinity, heard: new Map() }); }, stop: (t: number) => { tones.find((x) => x.gain === gain)!.end = t; } };
    return node;
  }
}
/** A window with one scene of ten seconds. `heavy` says whether its simulation is too slow, as the real one does. */
class Pretend {
  time = 0; playing = false; heavy = false; clock: ((dt: number) => number | null) | null = null;
  readonly document = { name: 'pretend', duration: 10 }; readonly cooked = null; readonly token = null; readonly codeAt = null; readonly changes = new Map();
  readonly views = { open: new Set(['score']), layout: 'sound' };
  private readonly tickers: (() => void)[] = []; private readonly others: (() => void)[] = [];
  get behind(): boolean { return this.playing && this.heavy; }
  onHost(): void { /* No host. */ } onTick(f: () => void): void { this.tickers.push(f); } subscribe(f: () => void): void { this.others.push(f); }
  set(x: { playing: boolean }): void { this.playing = x.playing; for (const f of this.others) f(); }
  /** One picture that takes this long. A slow scene shows one frame of the film for it, as in the frame loop of the studio. */
  picture(ms: number): void {
    for (let i = 0; i < ms; i++, clock++) for (const x of tones) { const t = clock / 1000; if (t >= x.at && t < x.end) x.heard.set(clock, loud(x.gain, t)); }
    const dt = Math.min(this.heavy && this.playing ? 1 / 24 : 0.1, ms / 1000);
    if (this.playing) this.time = Math.max(0, this.clock?.(dt) ?? this.time + dt) % this.document.duration;
    for (const f of this.tickers) f();
  }
}
const plan = { voices: [] } as unknown as Plan, pcm = { left: new Float32Array(10 * RATE), right: new Float32Array(10 * RATE) };
let s: Pretend, r: Room;
beforeEach(() => {
  clock = 0; tones = [];
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.stubGlobal('AudioContext', Speaker); vi.spyOn(performance, 'now').mockImplementation(() => clock);
  s = new Pretend(); r = roomOf(s as unknown as Session);
  r.plans.now = plan; r.renders.set('now/', { of: plan, sound: pcm as never });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const run = (ms: number, step = FRAME): void => { for (let t = 0; t < ms; t += step) s.picture(step); };
const sounding = (): Tone[] => tones.filter((x) => clock / 1000 < x.end);
/** Largest step of the loudness from one millisecond to the next, with everything before and after a tone as silence. */
const click = (): number => Math.max(...tones.flatMap((x) => [...x.heard].map(([t, v]) => Math.max(Math.abs(v - (x.heard.get(t - 1) ?? 0)), t + 1 < clock ? Math.abs(v - (x.heard.get(t + 1) ?? 0)) : 0))));

test('the sound returns at the place of the picture, without a click', () => {
  s.set({ playing: true }); run(3000);
  expect(sounding()).toHaveLength(1); expect(r.silent).toBe(false);
  s.heavy = true; run(2000, 100);
  expect(sounding()).toHaveLength(0); expect(r.silent).toBe(true); expect(s.clock).toBeNull();
  const slow = s.time; run(1000, 100); expect(s.time - slow).toBeCloseTo(10 / 24, 5);
  s.heavy = false; const before = tones.length; while (tones.length === before) s.picture(FRAME);
  const at = s.time, tone = tones[before];
  expect(tone.from).toBeCloseTo(at, 6); expect(r.silent).toBe(false);
  // From here on the picture goes where the sound is.
  run(1000); expect(s.time).toBeCloseTo((tone.from + (clock / 1000 - tone.at)) % 10, 2);
  expect(click()).toBeLessThan(0.05);
  // A real loudspeaker takes one sample from before the start.
  for (const x of tones) expect(loud(x.gain, x.at - 1e-5)).toBe(0);
});
test('a short hiccup leaves the sound alone, and the picture leaps to it', () => {
  s.set({ playing: true }); run(3000);
  s.heavy = true; s.picture(180); s.heavy = false; run(1000);
  expect(tones).toHaveLength(1); expect(s.time).toBeCloseTo(tones[0].from + clock / 1000 - tones[0].at, 2);
});
test('a scene that is always too slow is never heard, and one around the limit seldom changes', () => {
  s.heavy = true; for (let i = 0; i < 3; i++) { s.set({ playing: true }); run(2000, 100); s.set({ playing: false }); run(200); }
  expect(tones).toHaveLength(0);
  s.heavy = false; s.set({ playing: true });
  for (let i = 0; i < 60; i++) { s.heavy = i % 2 === 0; run(1500); }
  expect(tones.length).toBeLessThanOrEqual(6); expect(click()).toBeLessThan(0.05);
});
test('stopping, and switching the sound off, still work at once', () => {
  s.set({ playing: true }); run(1000); expect(sounding()).toHaveLength(1);
  s.set({ playing: false }); run(80); expect(sounding()).toHaveLength(0);
  s.set({ playing: true }); run(400); expect(sounding()).toHaveLength(1);
  r.setHeard(false); run(80); expect(sounding()).toHaveLength(0);
});
