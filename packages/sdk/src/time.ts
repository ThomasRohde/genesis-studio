import type { Ease, Keyframe, ParamTrack } from './document.ts';
import { mix } from './math.ts';
import type { ParamValue } from './params.ts';

const EASE: Record<Ease, (x: number) => number> = {
  hold: () => 0,
  linear: (x) => x,
  smooth: (x) => x * x * x * (x * (x * 6 - 15) + 10),
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
};
export const ease = (kind: Ease, x: number): number => EASE[kind](Math.min(1, Math.max(0, x)));

function blend(a: ParamValue, b: ParamValue, t: number): ParamValue {
  if (typeof a === 'number' && typeof b === 'number') return mix(a, b, t);
  if (Array.isArray(a) && Array.isArray(b)) return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  return t >= 1 ? b : a;
}

/** Value of a keyframe list at time t. The ease of a key shapes the segment that leaves it. */
export function sampleKeys(keys: readonly Keyframe[], t: number): ParamValue {
  if (keys.length === 0) throw new RangeError('a track needs at least one key');
  if (t <= keys[0].t) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t < b.t) return blend(a.value, b.value, ease(a.ease ?? 'smooth', (t - a.t) / (b.t - a.t)));
  }
  return keys[keys.length - 1].value;
}

export const sampleTrack = (track: ParamTrack, t: number): ParamValue => sampleKeys(track.keys, t);

/** Frame times on an exact grid. The last frame of a loop is one step before the first frame. */
export const frameTime = (index: number, fps: number): number => index / fps;
export const frameCount = (duration: number, fps: number): number => Math.round(duration * fps);
