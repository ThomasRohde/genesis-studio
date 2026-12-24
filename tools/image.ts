import { deflateSync, inflateSync } from 'node:zlib';
import { encodePng } from '../packages/agent/src/png.ts';

export interface Picture { readonly width: number; readonly height: number; readonly rgba: Uint8Array; readonly text: Readonly<Record<string, string>> }

/** Reads 8-bit RGB and RGBA files without interlacing, which covers everything that the studio writes. */
export function decodePng(file: Uint8Array): Picture {
  const b = Buffer.from(file.buffer, file.byteOffset, file.byteLength), text: Record<string, string> = {}, data: Buffer[] = [];
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG file');
  let width = 0, height = 0, channels = 0;
  for (let at = 8; at < b.length;) {
    const size = b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8), body = b.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3;
      if (body[8] !== 8 || (body[9] !== 2 && body[9] !== 6) || body[12] !== 0) throw new Error('only 8-bit RGB and RGBA without interlacing');
    } else if (type === 'tEXt') { const z = body.indexOf(0); text[body.toString('latin1', 0, z)] = body.toString('latin1', z + 1); } else if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels, rgba = new Uint8Array(width * height * 4).fill(255);
  const row = new Uint8Array(stride), above = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1), filter = raw[o];
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0, up = above[i], c = i >= channels ? above[i - channels] : 0;
      const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
      row[i] = raw[o + 1 + i] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][filter];
      rgba[(y * width + Math.floor(i / channels)) * 4 + (i % channels)] = row[i];
    }
    above.set(row);
  }
  return { width, height, rgba, text };
}

/** Björn Ottosson's OKLab, scaled so that 1 is about half of a just visible step between large patches. */
function toLab({ width, height, rgba }: Picture): Float32Array {
  const linear = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const out = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const r = linear[rgba[i * 4]], g = linear[rgba[i * 4 + 1]], b = linear[rgba[i * 4 + 2]];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    out[i * 3] = 100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s);
    out[i * 3 + 1] = 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s);
    out[i * 3 + 2] = 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s);
  }
  return out;
}

export const samePixels = (a: Picture, b: Picture): boolean => a.width === b.width && a.height === b.height && Buffer.compare(a.rgba, b.rgba) === 0;

/** Overlapping square windows, in pixels. */
const WINDOW = 8, STRIDE = 4, FEATURES = 4;
const gridOf = (width: number, height: number): { columns: number; rows: number } => ({ columns: Math.floor((width - WINDOW) / STRIDE) + 1, rows: Math.floor((height - WINDOW) / STRIDE) + 1 });
/** Mean colour and local contrast of every window. Noise averages out of these, faults do not. */
function featuresOf(p: Picture): Float32Array {
  const lab = toLab(p), { width: w } = p, { columns, rows } = gridOf(w, p.height), out = new Float32Array(columns * rows * FEATURES), n = WINDOW * WINDOW;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    let L = 0, A = 0, B = 0, square = 0;
    for (let y = r * STRIDE; y < r * STRIDE + WINDOW; y++) for (let x = c * STRIDE; x < c * STRIDE + WINDOW; x++) {
      const i = (y * w + x) * 3, l = lab[i];
      L += l; A += lab[i + 1]; B += lab[i + 2]; square += l * l;
    }
    const at = (r * columns + c) * FEATURES;
    out[at] = L / n; out[at + 1] = A / n; out[at + 2] = B / n; out[at + 3] = Math.sqrt(Math.max(0, square / n - (L / n) ** 2));
  }
  return out;
}

/** What a picture looks like, and how much each part of it varies from one random sequence to the next. */
export interface Statistics { readonly width: number; readonly height: number; readonly count: number; readonly mean: Float32Array; readonly variance: Float32Array }
export function statisticsOf(pictures: readonly Picture[]): Statistics {
  const all = pictures.map(featuresOf), n = all.length, { width, height } = pictures[0], mean = new Float32Array(all[0].length), variance = new Float32Array(all[0].length);
  if (n < 2) throw new Error('statistics need at least two pictures');
  for (let i = 0; i < mean.length; i++) {
    let m = 0, q = 0;
    for (const f of all) m += f[i] / n;
    for (const f of all) q += (f[i] - m) ** 2 / (n - 1);
    mean[i] = m; variance[i] = q;
  }
  return { width, height, count: n, mean, variance };
}

export interface Verdict {
  readonly ok: boolean; /** 1 is exactly at the limit. */ readonly excess: number;
  /** `spot` is one window that stands out. `drift` is a region where many windows moved a little. */ readonly kind: 'spot' | 'drift';
  /** Middle of the worst place, in pixels. */ readonly at: readonly [number, number];
  /** Share of all windows that stand out alone. */ readonly area: number;
}
/** Hundredths of OKLab lightness that count as invisible, however quiet the picture is. */
const INVISIBLE = 0.12;
/**
 * Limits, in standard errors for a spot and in mean squared standard errors for a region of 8 × 8 windows. Pairs of
 * calibration pictures that differ in noise only reached 4.9 and 1.02. A light that is 2% too bright reaches about 1.6
 * in a region. `quality.ts visual --prove` measures this again with planted faults.
 */
const SPOT = 7, DRIFT = 1.25, REGION = 8;
/** Is this the same picture apart from noise? A two-sample test in every window, then in every region. */
export function judge(a: Statistics, b: Statistics): Verdict {
  if (a.width !== b.width || a.height !== b.height) throw new Error('the pictures differ in size');
  const { columns, rows } = gridOf(a.width, a.height), scores = new Float32Array(columns * rows);
  let excess = 0, kind: Verdict['kind'] = 'spot', at: [number, number] = [0, 0], above = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const error = [0, 0, 0, 0], here = (r * columns + c) * FEATURES;
    let n = 0;
    for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(columns - 1, c + 1); x++, n++) for (let k = 0; k < FEATURES; k++) {
      const i = (y * columns + x) * FEATURES + k;
      error[k] += a.variance[i] / a.count + b.variance[i] / b.count;
    }
    const square = error.map((e, k) => (a.mean[here + k] - b.mean[here + k]) ** 2 / (Math.max(e / n, a.variance[here + k] / a.count + b.variance[here + k] / b.count) + INVISIBLE ** 2));
    const spot = Math.sqrt(Math.max(square[0] + square[1] + square[2], square[3])) / SPOT;
    scores[r * columns + c] = square.reduce((s, v) => s + Math.min(25, v), 0) / FEATURES; // one firefly must not decide for a region
    if (spot > 1) above++;
    if (spot > excess) { excess = spot; at = [c * STRIDE + WINDOW / 2, r * STRIDE + WINDOW / 2]; }
  }
  for (let r = 0; r + REGION <= rows; r += REGION / 2) for (let c = 0; c + REGION <= columns; c += REGION / 2) {
    let sum = 0;
    for (let y = r; y < r + REGION; y++) for (let x = c; x < c + REGION; x++) sum += scores[y * columns + x];
    const drift = sum / REGION ** 2 / DRIFT;
    if (drift > excess) { excess = drift; kind = 'drift'; at = [(c + REGION / 2) * STRIDE, (r + REGION / 2) * STRIDE]; }
  }
  return { ok: excess <= 1, excess, kind, at, area: above / scores.length };
}

const HEAD = 12, STEP = 200;
/** Means as 16-bit steps of 0.005, variances as half-precision floats, deflated. */
export function encodeStatistics(s: Statistics): Buffer {
  const n = s.mean.length, raw = Buffer.alloc(HEAD + n * 4);
  raw.writeUInt32LE(s.width, 0); raw.writeUInt32LE(s.height, 4); raw.writeUInt32LE(s.count, 8);
  const half = new Uint8Array(Float16Array.from(s.variance).buffer);
  for (let i = 0; i < n; i++) raw.writeInt16LE(Math.round(s.mean[i] * STEP), HEAD + i * 2);
  raw.set(half, HEAD + n * 2);
  return deflateSync(raw, { level: 9 });
}
export function decodeStatistics(file: Uint8Array): Statistics {
  const raw = inflateSync(file), n = (raw.length - HEAD) / 4;
  return {
    width: raw.readUInt32LE(0), height: raw.readUInt32LE(4), count: raw.readUInt32LE(8),
    mean: Float32Array.from({ length: n }, (_, i) => raw.readInt16LE(HEAD + i * 2) / STEP),
    variance: Float32Array.from(new Float16Array(new Uint8Array(raw.subarray(HEAD + n * 2)).buffer)),
  };
}

/** Before, after, and their difference on a dark-to-bright scale, side by side. */
export function differencePng(before: Picture, after: Picture, text: Readonly<Record<string, string>> = {}): Buffer {
  const { width: w, height: h } = before, gap = 6, W = w * 3 + gap * 2, out = new Uint8Array(W * h * 4).fill(255), A = toLab(before), B = toLab(after);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, d = Math.min(1, Math.hypot(A[i * 3] - B[i * 3], A[i * 3 + 1] - B[i * 3 + 1], A[i * 3 + 2] - B[i * 3 + 2]) / 20);
    out.set(before.rgba.subarray(i * 4, i * 4 + 3), (y * W + x) * 4);
    out.set(after.rgba.subarray(i * 4, i * 4 + 3), (y * W + x + w + gap) * 4);
    out.set([255 * Math.min(1, d * 2), 255 * d ** 1.5, 255 * Math.max(0, d * 2 - 1.4)], (y * W + x + (w + gap) * 2) * 4);
  }
  return encodePng(W, h, out, text);
}
