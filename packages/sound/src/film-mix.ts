import { RATE, type Stereo } from './render.ts';

export interface GainPoint { frame: number; db: number }
export interface Fader {
  frames: number; gain: number; points: readonly GainPoint[]; fadeIn: number; fadeOut: number;
  /** Frames of this sound in other pieces after a split. Its fades run on across the join. */
  before?: number; after?: number;
}
export const frameSample = (frame: number, fps: number): number => Math.round(frame * RATE / fps);

/** A level key holds outside the curve. Between keys interpolate in decibels. */
export function levelAt(keys: readonly GainPoint[], frame: number): number {
  if (!keys.length) return 0;
  let a = 0, b = keys.length - 1;
  if (frame <= keys[a].frame) return keys[a].db;
  if (frame >= keys[b].frame) return keys[b].db;
  while (a + 1 < b) {
    const m = (a + b) >> 1;
    if (keys[m].frame <= frame) a = m; else b = m;
  }
  const x = keys[a], y = keys[b];
  return x.db + (y.db - x.db) * (frame - x.frame) / (y.frame - x.frame);
}
export function gainAt(f: Fader, frame: number): number {
  if (frame < 0 || frame >= f.frames) return 0;
  const gain = 10 ** ((f.gain + levelAt(f.points, frame)) / 20);
  const since = frame + (f.before ?? 0), left = f.frames + (f.after ?? 0) - frame;
  return gain * (since < f.fadeIn ? since / f.fadeIn : 1) * (left < f.fadeOut ? left / f.fadeOut : 1);
}
/** Sum a source block into an output block. Keep source and film positions in samples. */
export function addToMix(out: Stereo, offset: number, source: Stereo, start: number, length: number, fps: number,
  fader: Fader, edge: { head: boolean; tail: boolean }): void {
  // A 4 ms ramp suppresses clicks at a hard cut. Leave adjoining pieces of one sound intact.
  const ramp = Math.min(192, length / 2);
  const fixed = !fader.points.length && !fader.fadeIn && !fader.fadeOut ? 10 ** (fader.gain / 20) : undefined;
  for (let i = 0; i < source.left.length; i++) {
    const t = start + i;
    const gain = fixed ?? gainAt(fader, t * fps / RATE);
    const level = gain * Math.min(1, edge.head ? t / ramp : 1, edge.tail ? (length - t - 1) / ramp : 1);
    out.left[offset + i] += source.left[i] * level;
    out.right[offset + i] += source.right[i] * level;
  }
}
