import type { Ease, EaseCurve, EaseName, Keyframe, ParamTrack } from './document.ts';
import { mix } from './math.ts';
import type { ParamValue } from './params.ts';

const EASE: Record<EaseName, (x: number) => number> = {
  hold: () => 0,
  linear: (x) => x,
  smooth: (x) => x * x * x * (x * (x * 6 - 15) + 10),
  in: (x) => x * x * x,
  out: (x) => 1 - (1 - x) ** 3,
};
const cubic = (a: number, b: number, s: number): number => { const m = 1 - s; return 3 * m * m * s * a + 3 * m * s * s * b + s * s * s; };
/** Bisection with a fixed count: the same bits every time, and no trouble where the curve stands upright. */
function bezier([x1, y1, x2, y2]: EaseCurve, x: number): number {
  if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
  let lo = 0, hi = 1;
  for (let i = 0; i < 48; i++) { const s = (lo + hi) / 2; if (cubic(x1, x2, s) < x) lo = s; else hi = s; }
  return cubic(y1, y2, (lo + hi) / 2);
}
export const ease = (kind: Ease, x: number): number => { const c = Math.min(1, Math.max(0, x)); return typeof kind === 'string' ? EASE[kind](c) : bezier(kind, c); };

/** Lowest and highest value that an ease reaches. Beyond 0…1 it overshoots its keys. */
export function easeRange(kind: Ease): readonly [number, number] {
  if (typeof kind === 'string') return [0, 1];
  const [, a, , b] = kind, out = [0, 1];
  // Roots of the derivative of y: (3a − 3b + 1)s² + (2b − 4a)s + a = 0
  const p = 3 * a - 3 * b + 1, q = 2 * b - 4 * a, d = q * q - 4 * p * a;
  const roots = Math.abs(p) < 1e-12 ? [-a / q] : d >= 0 ? [(-q + Math.sqrt(d)) / (2 * p), (-q - Math.sqrt(d)) / (2 * p)] : [];
  for (const s of roots) if (s > 0 && s < 1) out.push(cubic(a, b, s));
  return [Math.min(...out), Math.max(...out)];
}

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
