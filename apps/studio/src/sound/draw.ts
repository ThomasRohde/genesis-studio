import type { Contact, EventStream } from '@genesis/sdk';
import { contactTime, modesOf, type AnyPart, type Column, type Measured, type Network, type NetworkBox, type Swell } from '@genesis/sound';

/** Shapes of the sound panels as SVG paths. The small graphs show what a number does, from the same formulas that make the sound. */
export const GRAPH = { w: 160, h: 34 } as const;
const f = (x: number): string => x.toFixed(1), clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const line = (y: (u: number) => number, n = 96): string => Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${f((i / n) * GRAPH.w)} ${f(GRAPH.h - 1 - clamp(y(i / n), 0, 1) * (GRAPH.h - 3))}`).join('');

export function graphOfPart(p: AnyPart, values: Readonly<Record<string, number>>, measured: Measured | null = null): string {
  switch (p.family) {
    // One contact, over 2.5 thousandths of a second. A hard touch is short.
    case 'strike': { const long = contactTime(values['hardness']) / 0.0025; return line((u) => (u > 0.04 && u < 0.04 + long * 0.94 ? Math.sin((Math.PI * (u - 0.04)) / (long * 0.94)) : 0) * (0.35 + 0.65 * Math.sqrt(values['level']))); }
    // The surface that the part runs over.
    case 'roll': { const n = clamp(1.6 / values['grain'], 3, 40); return line((u) => 0.5 + (0.12 + 0.3 * Math.sqrt(values['level'])) * (Math.sin(u * n * 6.283) + 0.6 * Math.sin(u * n * 10.3 + 1.7) + 0.3 * Math.sin(u * n * 17.1 + 4)) / 1.4, 160); }
    case 'phrase': {
      const beats = Math.max(1, ...p.notes.map((n) => n.beat + n.beats)), w = GRAPH.w / beats;
      const pitches = p.notes.map((n) => n.pitch), low = Math.min(...pitches), range = Math.max(12, Math.max(...pitches) - low);
      return p.notes.map((n) => `M${f(n.beat * w)} ${f(GRAPH.h - 4 - (n.pitch - low) * (GRAPH.h - 8) / range)}h${f(n.beats * w)}`).join('');
    }
    // The first notes as steps of the scale.
    case 'melody': {
      const every = values['every'], n = Math.max(2, Math.ceil(36 / every)), top = Math.max(1, ...p.scale), low = Math.min(...p.scale);
      return Array.from({ length: n }, (_, i) => { const y = GRAPH.h - 3 - ((p.scale[(i * values['stride']) % p.scale.length] - low) / (top - low || 1)) * (GRAPH.h - 7), x = (i * every * GRAPH.w) / 36; return `M${f(x)} ${f(y)}H${f(Math.min(GRAPH.w, x + Math.max(3, (every * GRAPH.w) / 36 - 1.5)))}`; }).join('');
    }
    // Partials from 20 Hz to 20 kHz. The slope of each shows how long it rings.
    case 'bar': {
      const all = modesOf({ ...p, values: { ...p.values, ...values } });
      return `M0 ${GRAPH.h - 1}${all.map((m) => { const x = clamp((Math.log(m.hz / 20) / Math.log(1000)) * GRAPH.w, 0, GRAPH.w - 2), y = GRAPH.h - 1 - Math.sqrt(m.gain / all[0].gain) * (GRAPH.h - 4), long = 2 + 22 * clamp(Math.log(m.decay / 0.005) / Math.log(1600), 0, 1); return `M${f(x)} ${GRAPH.h - 1}V${f(y)}L${f(Math.min(GRAPH.w, x + long))} ${GRAPH.h - 1}`; }).join('')}`;
    }
    case 'room': return line((u) => values['amount'] * Math.exp((-6.9 * u * 4) / values['decay']));
    case 'mix': return measured ? measured.octaves.map(([, db], i, a) => `${i ? 'L' : 'M'}${f((i / (a.length - 1)) * GRAPH.w)} ${f(GRAPH.h - 1 - clamp((db + 48) / 48, 0, 1) * (GRAPH.h - 3))}`).join('') : '';
  }
}
/** How many contacts there are over the length of the film, or how fast the parts move. */
export const graphOfSwell = (s: Swell, duration: number): string => line((u) => 0.9 * s.at(u * duration), 96);
export function graphOfStream(s: EventStream, duration: number): string {
  if (s.kind === 'sliding') {
    const at = Array.from({ length: 49 }, (_, i) => { let v = 0; for (let p = 0; p < s.parts; p++) v += s.sample(Math.min(duration - 1e-6, (i / 48) * duration), p).speed; return v / Math.max(1, s.parts); }), top = Math.max(...at, 1e-9);
    return line((u) => 0.8 * (at[Math.round(u * 48)] / top), 48);
  }
  const all = s.events();
  if (all.length <= 60) return all.map((e) => `M${f((e.t / duration) * GRAPH.w)} ${GRAPH.h - 1}V${f(GRAPH.h - 4 - 26 * (e.weight ?? 0.8))}`).join('');
  const bins = new Float64Array(80);
  for (const e of all) bins[Math.min(79, Math.floor((e.t / duration) * 80))]++;
  const top = Math.max(...bins);
  return Array.from(bins, (n, i) => `M${f((i + 0.5) * 2)} ${GRAPH.h - 1}V${f(GRAPH.h - 1 - (n / top) * (GRAPH.h - 6))}`).join('');
}
/** Seconds since the last contact before `t`, across the seam of a loop. */
export function since(events: readonly Contact[], t: number, duration: number): number {
  if (!events.length) return Infinity;
  let lo = 0, hi = events.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (events[mid].t <= t) lo = mid + 1; else hi = mid; }
  return lo ? t - events[lo - 1].t : t + duration - events[events.length - 1].t;
}

export interface Placed { readonly box: NetworkBox; readonly x: number; readonly y: number }
export interface Layout { readonly w: number; readonly h: number; readonly bw: number; readonly bh: number; readonly boxes: readonly Placed[]; readonly lines: readonly { readonly from: string; readonly to: string; readonly d: string }[] }
const COLUMNS: readonly Column[] = ['event', 'sound', 'body', 'room', 'mix'], EDGE = 14, LEAST = 146;
/** Five columns from left to right. Boxes stand in the order of the sounds, so that few lines cross, and shrink until all rows fit. */
export function layout(net: Network, width: number, height: number): Layout {
  const order = new Map(net.boxes.filter((b) => b.column === 'sound').map((b, i) => [b.id, i])), rank = (b: NetworkBox): number => (b.column === 'sound' ? order.get(b.id)! : b.sounds.reduce((s, x) => s + (order.get(x) ?? 0), 0) / Math.max(1, b.sounds.length));
  const columns = COLUMNS.map((c) => net.boxes.filter((b) => b.column === c).map((b, i) => ({ b, i })).sort((p, q) => rank(p.b) - rank(q.b) || p.i - q.i).map((x) => x.b));
  const bw = clamp((width - 2 * EDGE) / 5 - 30, LEAST, 230), w = Math.max(width, 2 * EDGE + 5 * bw + 4 * 24), gap = (w - 2 * EDGE - 5 * bw) / 4, rows = Math.max(...columns.map((c) => c.length)), BOX = Math.round(clamp((height - 12) / rows - 12, 51, 88)), h = Math.max(height, rows * (BOX + 8) + 12);
  const boxes = columns.flatMap((c, i) => c.map((box, k) => ({ box, x: Math.round(EDGE + i * (bw + gap)), y: Math.round(6 + ((k + 0.5) * (h - 12)) / c.length - BOX / 2) }))), at = new Map(boxes.map((p) => [p.box.id, p]));
  const lines = net.lines.flatMap(([from, to]) => { const a = at.get(from), b = at.get(to); if (!a || !b) return []; const x0 = a.x + bw, y0 = a.y + BOX / 2, x1 = b.x, y1 = b.y + BOX / 2, mid = (x0 + x1) / 2; return [{ from, to, d: `M${f(x0)} ${f(y0)}C${f(mid)} ${f(y0)} ${f(mid)} ${f(y1)} ${f(x1)} ${f(y1)}` }]; });
  return { w, h, bw, bh: BOX, boxes, lines };
}
export interface Fitted extends Layout { /** The network is wider, or higher, than the view, so this direction scrolls. */ readonly across: boolean; readonly down: boolean }
/**
 * The network in a view of this size, whose scroll bars are `bar` thick. The bars are decided here and never by the browser: measured without them,
 * a size with half pixels, as on a screen at 150 %, brought them up and took them away again with every picture.
 */
export function fit(net: Network, width: number, height: number, bar: number): Fitted {
  const least = layout(net, 0, 0), w = Math.floor(width), h = Math.floor(height);
  let across = w < least.w; const down = h - (across ? bar : 0) < least.h; across ||= down && w - bar < least.w;
  const tall = down || (across && h - bar < least.h);
  return { ...layout(net, w - (tall ? bar : 0), h - (across ? bar : 0)), across, down: tall };
}
/** A line belongs to a sound when both of its ends do. A line between a stream and a sound belongs to that sound alone. */
export function onPath(net: Network, from: string, to: string, sound: string): boolean {
  const a = net.boxes.find((b) => b.id === from), b = net.boxes.find((x) => x.id === to);
  if (!a || !b) return false;
  return a.column === 'event' ? to === sound : a.column === 'sound' ? from === sound : a.sounds.includes(sound) && b.sounds.includes(sound);
}

/** Highest samples over time as one closed shape around the middle. */
export function area(peaks: Float32Array, width: number, height: number, top: number): string {
  const n = Math.max(1, Math.floor(width / 1.5)), mid = height / 2, at = Array.from({ length: n }, (_, i) => { let m = 0; for (let k = Math.floor((i * peaks.length) / n); k < Math.max(Math.floor((i * peaks.length) / n) + 1, Math.floor(((i + 1) * peaks.length) / n)); k++) if (peaks[k] > m) m = peaks[k]; return Math.max(0.4, (m / (top || 1)) * (mid - 1)); });
  const x = (i: number): string => f(((i + 0.5) * width) / n);
  return `M${at.map((a, i) => `${x(i)} ${f(mid - a)}`).join('L')}L${at.map((_, i) => `${x(n - 1 - i)} ${f(mid + at[n - 1 - i])}`).join('L')}Z`;
}
/** A few thousandths of a second around one contact, lowest and highest sample per column. */
export function wave(samples: Float32Array, from: number, count: number, width: number, height: number, top: number): string {
  let d = '';
  for (let x = 0; x < width; x++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = Math.floor((x * count) / width); i <= Math.floor(((x + 1) * count) / width); i++) { const v = samples[(from + i) % samples.length]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const y = (v: number): string => f(height / 2 - (v / (top || 1)) * (height / 2 - 1));
    d += `${x ? 'L' : 'M'}${x} ${y(hi)}L${x} ${y(lo)}`;
  }
  return d;
}
