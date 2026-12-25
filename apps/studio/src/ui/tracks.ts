import { easeRange, type Ease, type EaseCurve, type EaseName, type Keyframe, type ParamDef, type ParamTrack, type ParamValue } from '@genesis/sdk';

/** Pure operations on keys. The curve editor and the timeline share them, and tests run them without a window. */

/** The named eases as handles. Smooth is a fit with an error below one percent, the others are exact. */
export const HANDLES: Record<Exclude<EaseName, 'hold'>, EaseCurve> = { linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3], smooth: [0.495, 0, 0.505, 1], in: [1 / 3, 0, 2 / 3, 0], out: [1 / 3, 1, 2 / 3, 1] };
export const handlesOf = (e: Ease | undefined): EaseCurve | null => (e === 'hold' ? null : typeof e === 'object' ? e : HANDLES[e ?? 'smooth']);

export interface Limits { readonly min: number; readonly max: number; readonly whole: boolean }
export const limitsOf = (d: ParamDef): Limits => ({ min: 'min' in d ? d.min : d.type === 'color' ? 0 : -Infinity, max: 'max' in d ? d.max : Infinity, whole: d.type === 'int' });
/** Numbers of a value: one for a number, three for a vector or a colour, none for everything else. */
export const partsOf = (v: ParamValue): readonly number[] => (typeof v === 'number' ? [v] : Array.isArray(v) ? (v as readonly number[]) : []);
const withPart = (v: ParamValue, part: number, x: number): ParamValue => (typeof v === 'number' ? x : ((v as readonly number[]).map((o, i) => (i === part ? x : o)) as unknown as ParamValue));
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Pulls the handles in until the curve stays inside the limits. Named eases never leave their keys. */
export function fitEase(e: Ease | undefined, a: ParamValue, b: ParamValue, l: Limits): Ease | undefined {
  if (typeof e !== 'object') return e;
  const from = partsOf(a), to = partsOf(b);
  const fits = (c: EaseCurve): boolean => { const r = easeRange(c); return from.every((x, i) => r.every((y) => { const v = x + (to[i] - x) * y; return v >= l.min && v <= l.max; })); };
  if (fits(e)) return e;
  const calm: EaseCurve = [e[0], clamp(e[1], 0, 1), e[2], clamp(e[3], 0, 1)];
  const at = (k: number): EaseCurve => [e[0], calm[1] + (e[1] - calm[1]) * k, e[2], calm[3] + (e[3] - calm[3]) * k];
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(at(m))) lo = m; else hi = m; }
  return at(lo);
}
const settle = (keys: readonly Keyframe[], l: Limits): Keyframe[] => keys.map((k, i) => { const e = i + 1 < keys.length ? fitEase(k.ease, k.value, keys[i + 1].value, l) : k.ease; return e === k.ease ? k : { ...k, ease: e! }; });

export interface Move { readonly dt: number; readonly dv: number; readonly part: number }
/** Moves the picked keys together. They stay on the frame grid, inside the limits and between their neighbours. */
export function moveKeys(keys: readonly Keyframe[], picked: ReadonlySet<number>, m: Move, time: { readonly fps: number; readonly duration: number }, l: Limits): Keyframe[] {
  if (picked.size === 0) return [...keys];
  const step = 1 / time.fps;
  let t0 = -Infinity, t1 = Infinity, v0 = -Infinity, v1 = Infinity;
  for (const i of picked) {
    const k = keys[i], x = partsOf(k.value)[m.part];
    t0 = Math.max(t0, (picked.has(i - 1) ? -Infinity : i > 0 ? keys[i - 1].t + step : 0) - k.t);
    t1 = Math.min(t1, (picked.has(i + 1) ? Infinity : i < keys.length - 1 ? keys[i + 1].t - step : time.duration) - k.t);
    if (x !== undefined) { v0 = Math.max(v0, l.min - x); v1 = Math.min(v1, l.max - x); }
  }
  const lead = keys[Math.min(...picked)].t, dt = m.dt === 0 ? 0 : Math.round((lead + clamp(m.dt, Math.min(0, t0), Math.max(0, t1))) * time.fps) / time.fps - lead;
  const dv = clamp(m.dv, Math.min(0, v0), Math.max(0, v1));
  return settle(keys.map((k, i) => {
    if (!picked.has(i)) return k;
    const x = partsOf(k.value)[m.part], v = x === undefined || dv === 0 ? undefined : l.whole ? Math.round(x + dv) : +(x + dv).toPrecision(6);
    return { ...k, t: k.t + dt, value: v === undefined ? k.value : withPart(k.value, m.part, clamp(v, l.min, l.max)) };
  }), l);
}

/** Moves the whole curve so that it has the value `to` where it has `now`. It keeps its shape and stops at the limits. */
export function shiftKeys(keys: readonly Keyframe[], now: ParamValue, to: ParamValue, time: { readonly fps: number; readonly duration: number }, l: Limits): Keyframe[] {
  const a = partsOf(now), b = partsOf(to), all = new Set(keys.keys());
  return a.reduce<Keyframe[]>((list, x, part) => moveKeys(list, all, { dt: 0, dv: b[part] - x, part }, time, l), [...keys]);
}

/** Moves one handle of the way from key `i` to the next. `end` 0 is the handle at the first key. */
export function moveHandle(keys: readonly Keyframe[], i: number, end: 0 | 1, x: number, y: number, l: Limits): Keyframe[] {
  const h = handlesOf(keys[i].ease);
  if (!h) return [...keys];
  const cx = +clamp(x, 0, 1).toFixed(4), cy = +y.toFixed(4), e: EaseCurve = end === 0 ? [cx, cy, h[2], h[3]] : [h[0], h[1], cx, cy];
  return settle(keys.map((k, j) => (j === i ? { ...k, ease: e } : k)), l);
}

/** Adds a key on the frame grid, or returns the keys as they are when that frame has one. */
export function addKey(keys: readonly Keyframe[], t: number, value: ParamValue, fps: number): { keys: Keyframe[]; index: number } {
  const at = Math.round(t * fps) / fps, there = keys.findIndex((k) => Math.abs(k.t - at) < 0.5 / fps);
  if (there >= 0) return { keys: [...keys], index: there };
  const index = keys.filter((k) => k.t < at).length;
  return { keys: [...keys.slice(0, index), { t: at, value, ease: 'smooth' }, ...keys.slice(index)], index };
}

export const idOf = (t: Pick<ParamTrack, 'node' | 'param'>): string => `${t.node}.${t.param}`;
/** Round steps for an axis, about `count` of them between a and b. */
export function ticks(a: number, b: number, count: number): number[] {
  const raw = (b - a) / Math.max(1, count);
  if (!(raw > 0)) return [];
  const p = 10 ** Math.floor(Math.log10(raw)), step = p * ([1, 2, 5, 10].find((m) => m * p >= raw * 0.999) ?? 10), out: number[] = [];
  for (let i = Math.ceil(a / step - 1e-9); i * step <= b + step * 1e-9; i++) out.push(+(i * step).toPrecision(12));
  return out;
}
