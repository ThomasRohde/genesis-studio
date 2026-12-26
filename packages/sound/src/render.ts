import type { Bank, Plan, Tone, Track, Voice } from './plan.ts';

/** Turns a plan into samples. It uses only arithmetic, so the studio, a worker and Node give the same result. */
export const RATE = 48000;
export interface Stereo { readonly left: Float32Array; readonly right: Float32Array }
/** Samples that are skipped together while nothing sounds. */
const BLOCK = 512;
const stereo = (n: number): Stereo => ({ left: new Float32Array(n), right: new Float32Array(n) });
const lengthOf = (p: Plan): number => Math.round(p.duration * RATE);

/** Presses the contact into the signal. Its area is the strength, so a shorter contact is not weaker, only sharper. */
function press(touches: Bank['touches'], into: Stereo, loop: boolean, busy: Uint8Array): void {
  const n = into.left.length;
  for (const [t, contact, l, r] of touches) {
    const width = Math.max(2, contact * RATE), start = t * RATE, first = Math.ceil(start), last = Math.floor(start + width);
    let sum = 0;
    for (let i = first; i <= last; i++) sum += 1 - Math.cos((2 * Math.PI * (i - start)) / width);
    if (sum <= 0) continue;
    for (let i = first; i <= last; i++) {
      if (i >= n && !loop) break;
      const w = (1 - Math.cos((2 * Math.PI * (i - start)) / width)) / sum, k = i % n;
      into.left[k] += w * l; into.right[k] += w * r;
      if (into.left[k] !== 0 || into.right[k] !== 0) busy[(k / BLOCK) | 0] = 1;
    }
  }
}

/** Rolling contact: the roughness of the surface is a fixed profile, and the speed of the part plays it like a needle. */
function rub(track: Track, into: Stereo): void {
  const n = into.left.length, last = track.points.length - 1, { left, right } = into;
  for (let o = 0; o < 4; o++) {
    // Heights of the grains. The number of grains is whole, so the profile closes with the loop.
    const size = track.grains * 2 ** o, heights = new Float32Array(size + 2), louder = 0.7 ** o;
    for (let i = 0; i < size; i++) heights[i] = grain(i, track.seed + o) * louder;
    heights[size] = heights[0]; heights[size + 1] = heights[1];
    for (let k = 0; k < last; k++) {
      const from = Math.ceil((k * n) / last), to = Math.min(n, Math.ceil(((k + 1) * n) / last)), a = track.points[k], b = track.points[k + 1], h = last / n;
      const dw = (b[0] - a[0]) * 2 ** o, w0 = a[0] * 2 ** o, dl = b[1] - a[1], dr = b[2] - a[2];
      for (let i = from; i < to; i++) {
        const f = i * h - k, u = Math.min(size, w0 + dw * f), j = u | 0, g = u - j, x = heights[j] + (heights[j + 1] - heights[j]) * g * g * (3 - 2 * g);
        left[i] += x * (a[1] + dl * f); right[i] += x * (a[2] + dr * f);
      }
    }
  }
}
/** Evenly spread between −1 and 1, from two whole numbers. */
function grain(i: number, seed: number): number {
  let h = Math.imul(i ^ seed, 0x9e3779b1); h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

/** Sets a part that rolls at the usual speed beside a strike of the usual strength. */
const RUBBED = 0.05;
/**
 * Adds a ringing body: one resonator per partial. What still rings at the end of a loop goes on at its start.
 * A body that is rubbed without a break builds up while it rings, so its drive is evened out. Ringing then changes the colour and not the level.
 */
function ring(bank: Bank, from: Stereo, into: Stereo, loop: boolean, rubbed: boolean, busy: Uint8Array): void {
  const n = from.left.length, tail = loop ? Math.min(n, Math.ceil(Math.max(0, ...bank.modes.map((m) => m.decay)) * 1.5 * RATE)) : 0;
  for (const m of bank.modes) {
    const w = (2 * Math.PI * m.hz) / RATE, r = Math.exp(-6.9078 / (m.decay * RATE)), a1 = 2 * r * Math.cos(w), a2 = r * r, b = m.gain * Math.sin(w) * (rubbed ? Math.sqrt(1 - a2) * RUBBED : 1);
    for (const [x, y] of [[from.left, into.left], [from.right, into.right]]) {
      let y1 = 0, y2 = 0;
      for (let start = 0, block = 0; start < n + tail; start += BLOCK, block++) {
        if (!busy[block] && y1 * y1 + y2 * y2 < 1e-16) { y1 = y2 = 0; continue; }
        const end = Math.min(n + tail, start + BLOCK);
        for (let i = start; i < end; i++) { const v = (i < n ? b * x[i] : 0) + a1 * y1 - a2 * y2; y2 = y1; y1 = v; y[i < n ? i : i - n] += v; }
      }
    }
  }
}


/** Frequency ratio, strength, decay rate. Slight detuning gives the sound a changing colour while a note holds. */
const partials: Record<Tone['instrument'], readonly (readonly [number, number, number])[]> = {
  glass: [[1, .77, .44], [1.0013, .23, .6], [2.756, .42, 2.3], [5.404, .18, 5], [8.933, .09, 9], [13.35, .045, 18]],
  felt: [[1, .71, .8], [.9991, .29, .72], [2.001, .6, 1.1], [3.006, .37, 1.8], [4.015, .18, 3.2], [5.029, .21, 8], [7.09, .12, 14], [9.18, .09, 26]],
  organ: [[1, .92, 0], [1.0008, .08, 0], [2, .37, 0], [3.0008, .25, 0], [4, .11, 0], [5.9992, .06, 0], [8, .035, 0]],
  bowed: [[1, .58, 0], [.9978, .23, 0], [1.0037, .19, 0], [2, .78, 0], [2.995, .47, 0], [4, .31, 0], [5.004, .2, 0], [6.012, .15, 0], [7, .1, 0], [9, .06, 0]],
};
function playTone(note: Tone, out: Stereo, loop: boolean): void {
  const size = out.left.length, first = Math.round(note.t * RATE), sustain = Math.round(note.hold * RATE);
  const last = Math.min(sustain + Math.round(note.release * RATE), loop ? size : size - first);
  if (last < 2) return;
  // Leave a short release at the edge, including a long note held past a loop.
  const hold = Math.max(1, Math.min(sustain, last - Math.min(Math.ceil(last / 2), 0.008 * RATE)));
  const attack = Math.max(1, Math.min(hold, note.attack * RATE)), line = new Float32Array(last);
  const tau = 2 * Math.PI, bowed = note.instrument === 'bowed';
  for (const [ratio, power, fall] of partials[note.instrument]) {
    const hz = note.hz * ratio;
    if (hz >= RATE * .45) continue;
    const omega = tau * hz / RATE, decay = Math.exp(-fall / RATE);
    let level = power * (ratio < 1.1 ? .33 : .33 * note.colour), phase = (ratio + note.hz * .007) % 1 * tau;
    // Vibrato widens after the bow has taken hold. Hold the speed for less than a millisecond.
    for (let i = 0; i < last; i += 32) {
      const t = i / RATE, step = bowed ? omega * (1 + .0028 * Math.min(1, 3 * t) * Math.sin(tau * (4.65 * t + .13 * note.t))) : omega;
      for (let k = i; k < Math.min(last, i + 32); k++) { line[k] += Math.sin(phase) * level; phase += step; level *= decay; }
    }
  }
  for (let i = 0; i < last; i++) {
    const up = Math.min(1, i / attack), down = i < hold ? 1 : (last - 1 - i) / Math.max(1, last - hold);
    const value = line[i] * up * up * (3 - 2 * up) * down ** 3;
    const k = (first + i) % size;
    out.left[k] += note.left * value; out.right[k] += note.right * value;
  }
}
/** One sound without its level and without the room. The level comes later, so turning it needs no new synthesis. */
export function renderVoice(voice: Voice, plan: Pick<Plan, 'duration' | 'loop'>): Stereo {
  const n = lengthOf(plan as Plan), out = stereo(n), drive = stereo(n), busy = new Uint8Array(Math.ceil((2 * n) / BLOCK) + 1);
  for (const tone of voice.tones ?? []) playTone(tone, out, plan.loop);
  for (const bank of voice.banks) {
    press(bank.touches, drive, plan.loop, busy);
    if (voice.tracks.length) busy.fill(1, 0, Math.ceil(n / BLOCK));
    for (const t of voice.tracks) rub(t, drive);
    ring(bank, drive, out, plan.loop, voice.tracks.length > 0, busy);
    // Most of the film is empty for one note, so only what was used is wiped.
    for (let b = 0; b < busy.length; b++) if (busy[b]) { drive.left.fill(0, b * BLOCK, (b + 1) * BLOCK); drive.right.fill(0, b * BLOCK, (b + 1) * BLOCK); busy[b] = 0; }
  }
  return out;
}

const LINES = [1423, 1777, 2137, 2473, 2851, 3259, 3623, 4019];
/** Eight echoes that feed each other. No echo repeats at the length of another, so the room has no pitch of its own. */
function room(dry: Stereo, decay: number, amount: number, loop: boolean): Stereo {
  const n = dry.left.length, wet = stereo(n);
  if (amount <= 0) return wet;
  const lines = LINES.map((d) => new Float32Array(d)), keep = LINES.map((d) => 10 ** ((-3 * d) / (decay * RATE))), heads = LINES.map(() => 0), soft = new Float64Array(8), y = new Float64Array(8);
  const tail = loop ? Math.min(n, Math.ceil(decay * 1.5 * RATE)) : 0, even = Math.sqrt(1 - (keep.reduce((s, x) => s + x * x, 0) / 8)) * amount;
  for (let i = 0; i < n + tail; i++) {
    let sum = 0;
    for (let k = 0; k < 8; k++) { soft[k] += (lines[k][heads[k]] - soft[k]) * 0.72; y[k] = soft[k]; sum += y[k]; }
    const l = i < n ? dry.left[i] : 0, r = i < n ? dry.right[i] : 0, j = i < n ? i : i - n;
    // Householder reflection: loses nothing, mixes everything.
    for (let k = 0; k < 8; k++) { lines[k][heads[k]] = (y[k] - sum / 4) * keep[k] + (k % 2 ? r : l) * 0.5; heads[k] = heads[k] + 1 === lines[k].length ? 0 : heads[k] + 1; }
    wet.left[j] += (y[0] - y[2] + y[4] - y[6]) * even; wet.right[j] += (y[1] - y[3] + y[5] - y[7]) * even;
  }
  return wet;
}

/** Seconds in which a film that does not loop becomes silent. */
const END = 0.3;
/** All sounds with their levels, the room and the level of the mix. `only` leaves one of them. */
export function mixDown(plan: Plan, voices: ReadonlyMap<string, Stereo>, only: string | null = null): Stereo {
  const out = stereo(lengthOf(plan));
  for (const v of plan.voices) {
    const from = voices.get(v.id);
    if (!from || (only !== null && only !== v.id) || v.level === 0) continue;
    for (let i = 0; i < out.left.length; i++) { out.left[i] += from.left[i] * v.level; out.right[i] += from.right[i] * v.level; }
  }
  const wet = room(out, plan.room.decay, plan.room.amount, plan.loop);
  for (let i = 0; i < out.left.length; i++) { out.left[i] = (out.left[i] + wet.left[i]) * plan.level; out.right[i] = (out.right[i] + wet.right[i]) * plan.level; }
  // A film that does not loop stops while something still rings. The last moment goes to silence, so that it does not end in a click.
  if (!plan.loop) for (let i = 0, n = Math.min(out.left.length, Math.round(END * RATE)); i < n; i++) { const k = out.left.length - 1 - i, g = 0.5 - 0.5 * Math.cos((Math.PI * i) / n); out.left[k] *= g; out.right[k] *= g; }
  return out;
}
export const renderPlan = (plan: Plan, only: string | null = null): Stereo => mixDown(plan, new Map(plan.voices.filter((v) => only === null || v.id === only).map((v) => [v.id, renderVoice(v, plan)])), only);
