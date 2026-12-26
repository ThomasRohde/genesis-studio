import { RATE, type Stereo } from './render.ts';

/** Numbers that say what changed. They never say whether it sounds good. */
export interface Measured {
  /** Highest sample in decibels below full scale. */
  readonly peak: number;
  /** Loudness by ITU-R BS.1770 with its two gates, in LUFS. */
  readonly loudness: number;
  /** Middle of the spectrum in hertz: higher is brighter. */
  readonly brightness: number;
  /** Strongest tone in hertz. */
  readonly pitch: number;
  /** Share of the energy in octaves, in decibels, with the middle of each octave in hertz. */
  readonly octaves: readonly (readonly [hz: number, db: number])[];
}
const SILENT = -120, db = (power: number): number => (power > 1e-12 ? 10 * Math.log10(power) : SILENT);
const round = (x: number, to = 10): number => Math.round(x * to) / to;

function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: readonly number[]): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
// Coefficients of the standard for 48 kHz: the head, then the low cut.
const HEAD = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], LOW = [1, -2, 1, -1.99004745483398, 0.99007225036621];
export function loudness(s: Stereo): number {
  const block = Math.round(0.4 * RATE), hop = block / 4, powers: number[] = [], both = [s.left, s.right].map((c) => biquad(biquad(c, HEAD), LOW));
  for (let at = 0; at + block <= s.left.length; at += hop) { let p = 0; for (const c of both) for (let i = at; i < at + block; i++) p += c[i] * c[i]; powers.push(p / block); }
  return gated(powers);
}
function gated(powers: number[]): number {
  const of = (p: number): number => -0.691 + db(p), mean = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
  const loud = powers.filter((p) => of(p) > -70);
  if (!loud.length) return SILENT;
  const gate = of(mean(loud)) - 10, kept = loud.filter((p) => of(p) > gate);
  return round(of(mean(kept)));
}


function section([b0, b1, b2, a1, a2]: readonly number[]) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (v: number): number => {
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    return Math.fround(y);
  };
}
/** Streaming equivalent of loudness(). Keep 100 ms hops and filter history, independent of block boundaries. */
export class Meter {
  private readonly head = [section(HEAD), section(HEAD)];
  private readonly low = [section(LOW), section(LOW)];
  private readonly hops: number[] = [];
  private readonly powers: number[] = [];
  private count = 0;
  private power = 0;
  push(s: Stereo): void {
    const hop = RATE / 10;
    for (let i = 0; i < s.left.length; i++) {
      const l = this.low[0](this.head[0](s.left[i])), r = this.low[1](this.head[1](s.right[i]));
      this.power += l * l + r * r;
      if (++this.count === hop) {
        this.hops.push(this.power); this.power = 0; this.count = 0;
        if (this.hops.length === 4) {
          this.powers.push(this.hops.reduce((a, b) => a + b, 0) / (4 * hop));
          this.hops.shift();
        }
      }
    }
  }
  value(): number { return gated(this.powers); }
}

/** In place, for a length that is a power of two. */
export function fft(re: Float64Array, im: Float64Array, turn = turnsOf(re.length)): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const a = re[i], b = im[i]; re[i] = re[j]; re[j] = a; im[i] = im[j]; im[j] = b; } }
  for (let half = 1, stride = n >> 1; half < n; half <<= 1, stride >>= 1) for (let i = 0; i < n; i += half * 2) for (let k = 0; k < half; k++) {
    const c = turn[k * stride * 2], s = turn[k * stride * 2 + 1], a = i + k, b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
const turnsOf = (n: number): Float64Array => { const t = new Float64Array(n); for (let k = 0; k < n / 2; k++) { t[k * 2] = Math.cos((-2 * Math.PI * k) / n); t[k * 2 + 1] = Math.sin((-2 * Math.PI * k) / n); } return t; };
const SIZE = 8192;
/** Mean power of the whole length per bin of 5.9 Hz. */
export function spectrum(s: Stereo): Float64Array {
  const out = new Float64Array(SIZE / 2), hop = SIZE / 2, n = s.left.length, re = new Float64Array(SIZE), im = new Float64Array(SIZE), turn = turnsOf(SIZE), hann = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  let count = 0;
  for (let at = 0; at < n; at += hop) {
    // Left and right travel as one complex signal. The two halves of the result hold both powers.
    for (let i = 0; i < SIZE; i++) { re[i] = at + i < n ? s.left[at + i] * hann[i] : 0; im[i] = at + i < n ? s.right[at + i] * hann[i] : 0; }
    fft(re, im, turn); count++;
    for (let k = 1; k < SIZE / 2; k++) out[k] += (re[k] ** 2 + im[k] ** 2 + re[SIZE - k] ** 2 + im[SIZE - k] ** 2) / 2;
  }
  for (let k = 0; k < out.length; k++) out[k] /= Math.max(1, count);
  return out;
}
export function measure(s: Stereo): Measured {
  let top = 0;
  for (const c of [s.left, s.right]) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > top) top = a; }
  const p = spectrum(s), hz = RATE / SIZE;
  let all = 0, moment = 0, best = 1;
  for (let k = 1; k < p.length; k++) { all += p[k]; moment += p[k] * k * hz; if (p[k] > p[best]) best = k; }
  const a = Math.log(p[best - 1] + 1e-30), b = Math.log(p[best] + 1e-30), c = Math.log((p[best + 1] ?? 0) + 1e-30), bend = a - 2 * b + c;
  const octaves = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((mid) => { let e = 0; for (let k = Math.max(1, Math.ceil(mid / Math.SQRT2 / hz)); k < p.length && k * hz < mid * Math.SQRT2; k++) e += p[k]; return [mid, all > 0 ? round(Math.max(SILENT, db(e / all))) : SILENT] as const; });
  return { peak: round(Math.max(SILENT, 2 * db(top))), loudness: loudness(s), brightness: all > 0 ? Math.round(moment / all) : 0, pitch: all > 0 ? round((best + (bend < 0 ? (a - c) / (2 * bend) : 0)) * hz) : 0, octaves };
}
