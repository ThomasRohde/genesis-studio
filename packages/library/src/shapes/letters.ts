import { unite, type Outline, type Region } from '@genesis/geometry';
import type { Vec2 } from '@genesis/sdk';

/**
 * The letters of the studio. No font file: every sign is a short recipe of bars, slanted strokes, rings, parts of rings and
 * pen lines, so weight and width are real settings and not a distortion. Units: a capital is 700 tall and stands on 0.
 */
export interface Hand { /** Thickness of upright strokes, 30 to 190. */ readonly weight: number; /** 1 is normal. */ readonly width: number }
export const CAPITAL = 700, SMALL = 500;
/** Half of the thinnest stroke that a sign may have, as a part of the weight. A round edge must stay below it. */
export const THINNEST = 0.25;
const TALL = 740, LOW = -200, OVER = 9, SQUARE = 2.2;

type Piece = Region;
interface Drawn { readonly pieces: Piece[]; readonly w: number }

const rad = Math.PI / 180;
/** A point on a slightly squared ellipse, which looks rounder in letters than a true one. */
const at = (cx: number, cy: number, rx: number, ry: number, deg: number): Vec2 => {
  const c = Math.cos(deg * rad), s = Math.sin(deg * rad), f = (x: number): number => (Math.abs(x) < 1e-9 ? 0 : Math.sign(x) * Math.abs(x) ** (2 / SQUARE));
  return [cx + rx * f(c), cy + ry * f(s)];
};
const sweep = (cx: number, cy: number, rx: number, ry: number, a: number, b: number): Vec2[] => { const n = Math.max(2, Math.ceil(Math.abs(b - a) / 5)); return Array.from({ length: n + 1 }, (_, i) => at(cx, cy, rx, ry, a + ((b - a) * i) / n)); };
const cut = (o: Outline, axis: 0 | 1, limit: number, keep: 1 | -1): Outline => o.flatMap((p, i) => {
  const q = o[(i + 1) % o.length], a = (p[axis] - limit) * keep, b = (q[axis] - limit) * keep, out: Vec2[] = a >= 0 ? [p] : [];
  if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  return out;
});

function tools(hand: Hand) {
  const v = hand.weight, h = v * 0.86, k = hand.width;
  const bar = (x0: number, x1: number, y0: number, y1: number): Piece => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
  /** A straight stroke with level ends. The places are the middles of the ends. */
  const slant = (x0: number, y0: number, x1: number, y1: number, thick = v * 0.94): Piece => { const w = (thick / 2) * (Math.hypot(x1 - x0, y1 - y0) / Math.abs(y1 - y0)); return { outer: [[x0 - w, y0], [x0 + w, y0], [x1 + w, y1], [x1 - w, y1]] }; };
  /** Half the level width of such a stroke. */
  const reach = (dx: number, dy: number, thick = v * 0.94): number => (thick / 2) * (Math.hypot(dx, dy) / Math.abs(dy));
  const ring = (x0: number, x1: number, y0: number, y1: number): Piece => { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2; return { outer: sweep(cx, cy, rx, ry, 0, 360).slice(1), holes: [sweep(cx, cy, Math.max(4, rx - v), Math.max(4, ry - h), 0, 360).slice(1)] }; };
  /** Part of a ring from angle a to b in degrees, counter-clockwise from the right. */
  const band = (cx: number, cy: number, rx: number, ry: number, a: number, b: number): Piece => ({ outer: [...sweep(cx, cy, rx, ry, a, b), ...sweep(cx, cy, Math.max(4, rx - v), Math.max(4, ry - h), b, a)] });
  const dot = (cx: number, cy: number, r: number): Piece => ({ outer: Array.from({ length: 40 }, (_, i) => [cx + r * Math.cos(i * 9 * rad), cy + r * Math.sin(i * 9 * rad)] as const) });
  /** A curved stroke. `way` is its middle: a start, then three points for every Bézier curve. */
  const pen = (way: readonly Vec2[], thick = 1): Piece => {
    const left: Vec2[] = [], right: Vec2[] = [];
    for (let c = 0; c + 3 < way.length; c += 3) for (let i = c ? 1 : 0; i <= 14; i++) {
      const [p, q, r, s] = way.slice(c, c + 4), t = i / 14, u = 1 - t, f = (n: 0 | 1): number => u * u * u * p[n] + 3 * u * u * t * q[n] + 3 * u * t * t * r[n] + t * t * t * s[n];
      const g = (n: 0 | 1): number => u * u * (q[n] - p[n]) + 2 * u * t * (r[n] - q[n]) + t * t * (s[n] - r[n]), l = Math.hypot(g(0), g(1)) || 1, x = (-g(1) / l) * (v / 2) * thick, y = (g(0) / l) * (h / 2) * thick;
      left.push([f(0) + x, f(1) + y]); right.push([f(0) - x, f(1) - y]);
    }
    return { outer: [...left, ...right.reverse()] };
  };
  const within = (p: Piece, y0: number, y1: number, x0 = -1e4): Piece => ({ outer: cut(cut(cut(p.outer, 1, y0, 1), 1, y1, -1), 0, x0, 1) });
  return { v, h, k, bar, slant, reach, ring, band, dot, pen, within };
}
type Tools = ReturnType<typeof tools>;

/** The S of all sizes: two hooks and a slanted spine, the same from both ends. */
const ess = ({ v, h, pen }: Tools, w: number, top: number): Piece => {
  const l = v / 2, r = w - v / 2, u = top + OVER - h / 2, m = top / 2, q = (u + m) / 2 + h * 0.06, c = w / 2, flip = ([x, y]: Vec2): Vec2 => [w - x, top - y];
  const half: Vec2[] = [[r - w * 0.05, top * 0.79], [r - w * 0.12, u - top * 0.05], [c + w * 0.16, u], [c, u], [c - (c - l) * 0.62, u], [l + v * 0.06, q + (u - q) * 0.62], [l + v * 0.06, q], [l + v * 0.06, q - (q - m) * 0.95], [c - w * 0.17, m + top * 0.045], [c, m]];
  return pen([...half, ...half.slice(0, -1).reverse().map(flip)]);
};
const arch = ({ v, bar, band }: Tools, x: number, w: number, r: number): Piece[] => [band(x + w / 2, SMALL + OVER - r, w / 2, r, 0, 180), bar(x + w - v, x + w, 0, SMALL + OVER - r)];

type Recipe = (t: Tools) => Drawn;
const one = (w: number, f: (t: Tools, w: number) => Piece[]): Recipe => (t) => { const x = Math.max(w * t.k, t.v * 2.5) + (t.v - 90) * 0.35; return { w: x, pieces: f(t, x) }; };
/** For signs whose width comes from the stroke itself. */
const thin = (f: (t: Tools) => Drawn): Recipe => f;
const C = CAPITAL, X = SMALL;

const RECIPES: Record<string, Recipe> = {
  A: one(640, ({ v, h, bar, slant, reach }, w) => { const r = reach(w / 2 - v / 2, C), y = 165, in_ = (y / C) * (w / 2 - r); return [slant(r, 0, w / 2, C), slant(w - r, 0, w / 2, C), bar(r + in_, w - r - in_, y, y + h)]; }),
  B: one(530, ({ v, h, bar, band }, w) => { const m = C * 0.53, a = (C - m + h / 2) / 2, b = (m + h / 2) / 2, ra = Math.min(a, w * 0.55), rb = Math.min(b, w * 0.6), wa = w * 0.93; return [bar(0, v, 0, C), bar(0, wa - ra, C - h, C), bar(0, w - rb, m - h / 2, m + h / 2), bar(0, w - rb, 0, h), band(wa - ra, C - a, ra, a, -90, 90), band(w - rb, b, rb, b, -90, 90)]; }),
  C: one(640, ({ band }, w) => [band(w * 0.52, C / 2, w * 0.52, C / 2 + OVER, 44, 316)]),
  D: one(610, ({ v, h, bar, band }, w) => { const r = Math.min(w * 0.62, C / 2); return [bar(0, v, 0, C), bar(0, w - r, C - h, C), bar(0, w - r, 0, h), band(w - r, C / 2, r, C / 2, -90, 90)]; }),
  E: one(470, ({ v, h, bar }, w) => [bar(0, v, 0, C), bar(0, w, C - h, C), bar(0, w * 0.93, C * 0.52 - h / 2, C * 0.52 + h / 2), bar(0, w, 0, h)]),
  F: one(450, ({ v, h, bar }, w) => [bar(0, v, 0, C), bar(0, w, C - h, C), bar(0, w * 0.92, C * 0.49 - h / 2, C * 0.49 + h / 2)]),
  G: one(680, ({ h, bar, band, v }, w) => [band(w * 0.5, C / 2, w * 0.5, C / 2 + OVER, 44, 360), bar(w * 0.52, w - v * 0.3, C / 2 - h, C / 2)]),
  H: one(560, ({ v, h, bar }, w) => [bar(0, v, 0, C), bar(w - v, w, 0, C), bar(0, w, C * 0.52 - h / 2, C * 0.52 + h / 2)]),
  I: thin(({ v, bar }) => ({ w: v, pieces: [bar(0, v, 0, C)] })),
  J: one(400, ({ v, bar, band }, w) => [bar(w - v, w, w / 2, C), band(w / 2, w / 2 - OVER, w / 2, w / 2, 200, 360), bar(w - v, w, w / 2 - OVER - 1, w / 2 + 1)]),
  K: one(570, ({ v, bar, slant, reach, within }, w) => { const r = reach(w - v, C * 0.66), q = reach(w * 0.6, C * 0.62); return [bar(0, v, 0, C), within(slant(v * 0.6 - w * 0.1, C * 0.22, w - r - 6, C), 0, C, v * 0.5), slant(w - q, 0, w * 0.36 + v * 0.1, C * 0.57)]; }),
  L: one(440, ({ v, h, bar }, w) => [bar(0, v, 0, C), bar(0, w, 0, h)]),
  M: one(700, ({ v, bar, slant, reach }, w) => { const r = reach(w / 2 - v / 2, C - 60, v * 0.9); return [bar(0, v, 0, C), bar(w - v, w, 0, C), slant(r, C, w / 2, 60, v * 0.9), slant(w - r, C, w / 2, 60, v * 0.9)]; }),
  N: one(580, ({ v, bar, slant, reach }, w) => { const r = reach(w - v, C); return [bar(0, v, 0, C), bar(w - v, w, 0, C), slant(r, C, w - r, 0)]; }),
  O: one(720, ({ ring }, w) => [ring(0, w, -OVER, C + OVER)]),
  P: one(510, ({ v, h, bar, band }, w) => { const b = C * 0.43, a = (C - b + h * 0.3) / 2, r = Math.min(a, w * 0.6); return [bar(0, v, 0, C), bar(0, w - r, C - h, C), bar(0, w - r, C - 2 * a, C - 2 * a + h), band(w - r, C - a, r, a, -90, 90)]; }),
  Q: one(720, ({ ring, slant }, w) => [ring(0, w, -OVER, C + OVER), slant(w * 0.93, -30, w * 0.58, C * 0.27)]),
  R: one(540, ({ v, h, bar, band, slant, reach }, w) => { const a = (C * 0.57 + h * 0.3) / 2, r = Math.min(a, w * 0.6), u = w * 0.97, y = C - 2 * a, q = reach(w * 0.4, y + h / 2); return [bar(0, v, 0, C), bar(0, u - r, C - h, C), bar(0, u - r, y, y + h), band(u - r, C - a, r, a, -90, 90), slant(w - q + 8, 0, w * 0.5, y + h * 0.6)]; }),
  S: one(510, (t, w) => [ess(t, w, C)]),
  T: one(540, ({ v, h, bar }, w) => [bar(w / 2 - v / 2, w / 2 + v / 2, 0, C), bar(0, w, C - h, C)]),
  U: one(560, ({ v, bar, band }, w) => { const r = Math.min(w / 2, C * 0.45); return [bar(0, v, r - OVER, C), bar(w - v, w, r - OVER, C), band(w / 2, r - OVER, w / 2, r, 180, 360)]; }),
  V: one(630, ({ v, slant, reach }, w) => { const r = reach(w / 2 - v / 2, C); return [slant(r, C, w / 2, 0), slant(w - r, C, w / 2, 0)]; }),
  W: one(920, ({ v, slant, reach }, w) => { const r = reach(w / 4 - v / 4, C, v * 0.9), a = w * 0.27, t = v * 0.9; return [slant(r, C, a, 0, t), slant(a, 0, w / 2, C, t), slant(w / 2, C, w - a, 0, t), slant(w - a, 0, w - r, C, t)]; }),
  X: one(600, ({ v, slant, reach }, w) => { const r = reach(w - v, C); return [slant(r, 0, w - r - 14, C), slant(w - r, 0, r + 14, C)]; }),
  Y: one(600, ({ v, bar, slant, reach }, w) => { const r = reach(w / 2 - v / 2, C * 0.6); return [bar(w / 2 - v / 2, w / 2 + v / 2, 0, C * 0.42), slant(r, C, w / 2, C * 0.38), slant(w - r, C, w / 2, C * 0.38)]; }),
  Z: one(540, ({ h, v, bar, slant, reach }, w) => { const r = reach(w - v, C); return [bar(8, w - 6, C - h, C), bar(0, w, 0, h), slant(r, 0, w - 6 - r, C)]; }),

  a: one(490, ({ v, bar, ring }, w) => [ring(0, w - v * 0.12, -OVER, X + OVER), bar(w - v, w, 0, X)]),
  b: one(490, ({ v, bar, ring }, w) => [ring(v * 0.12, w, -OVER, X + OVER), bar(0, v, 0, TALL)]),
  c: one(440, ({ band }, w) => [band(w * 0.54, X / 2, w * 0.54, X / 2 + OVER, 46, 314)]),
  d: one(490, ({ v, bar, ring }, w) => [ring(0, w - v * 0.12, -OVER, X + OVER), bar(w - v, w, 0, TALL)]),
  e: one(490, ({ v, h, bar, band, within }, w) => { const y = X * 0.48 - h * 0.2; return [within(band(w / 2, X / 2, w / 2, X / 2 + OVER, -30, 180), y, X + 99), band(w / 2, X / 2, w / 2, X / 2 + OVER, 180, 318), bar(v / 2, w - v * 0.45, y, y + h * 0.9)]; }),
  f: one(290, ({ v, h, bar, band }, w) => { const s = w * 0.2, r = v + 75; return [bar(s, s + v, 0, TALL - r + 1), band(s + r, TALL - r, r, r, 90, 180), bar(s + r - 1, Math.max(w, s + r + 20), TALL - h, TALL), bar(0, w * 0.96, X - h, X)]; }),
  g: one(490, ({ v, bar, ring, band }, w) => { const r = w * 0.42; return [ring(0, w - v * 0.12, -OVER, X + OVER), bar(w - v, w, LOW + r - OVER, X), band(w / 2, LOW + r - OVER, w / 2, r, 212, 360)]; }),
  h: one(450, (t, w) => [t.bar(0, t.v, 0, TALL), ...arch(t, 0, w, X * 0.46)]),
  i: thin(({ v, bar, dot }) => { const r = v * 0.62; return { w: r * 2, pieces: [bar(r - v / 2, r + v / 2, 0, X), dot(r, X + 70 + r, r)] }; }),
  j: thin(({ v, h, bar, dot, band }) => { const r = v * 0.62, s = v + 65, x = r + v / 2 + 40; return { w: x + r - v / 2, pieces: [bar(x - v, x, LOW + s, X), band(x - s, LOW + s, s, s, 270, 360), bar(x - s - 24, x - s + 1, LOW, LOW + h), dot(x - v / 2, X + 70 + r, r)] }; }),
  k: one(450, ({ v, bar, slant, reach, within }, w) => { const r = reach(w - v, X * 0.72), q = reach(w * 0.6, X * 0.62); return [bar(0, v, 0, TALL), within(slant(v * 0.6 - w * 0.1, X * 0.18, w - r - 4, X), 0, X, v * 0.5), slant(w - q, 0, w * 0.4 + v * 0.08, X * 0.52)]; }),
  l: thin(({ v, bar }) => ({ w: v, pieces: [bar(0, v, 0, TALL)] })),
  m: one(730, (t, w) => { const a = (w + t.v) / 2; return [t.bar(0, t.v, 0, X), ...arch(t, 0, a, X * 0.46), ...arch(t, a - t.v, a, X * 0.46)]; }),
  n: one(450, (t, w) => [t.bar(0, t.v, 0, X), ...arch(t, 0, w, X * 0.46)]),
  o: one(510, ({ ring }, w) => [ring(0, w, -OVER, X + OVER)]),
  p: one(490, ({ v, bar, ring }, w) => [ring(v * 0.12, w, -OVER, X + OVER), bar(0, v, LOW, X)]),
  q: one(490, ({ v, bar, ring }, w) => [ring(0, w - v * 0.12, -OVER, X + OVER), bar(w - v, w, LOW, X)]),
  r: one(290, ({ v, bar, band }, w) => { const r = X * 0.46, x = Math.max(w * 0.72, v * 1.5); return [bar(0, v, 0, X), band(x, X + OVER - r, x, r, 62, 180)]; }),
  s: one(400, (t, w) => [ess(t, w, X)]),
  t: one(300, ({ v, h, bar, band }, w) => { const s = w * 0.2, r = v + 60; return [bar(s, s + v, r - 1, X + 150), band(s + r, r, r, r, 180, 270), bar(s + r - 1, Math.max(w, s + r + 20), 0, h), bar(0, w * 0.98, X - h, X)]; }),
  u: one(450, ({ v, bar, band }, w) => { const r = X * 0.46; return [bar(w - v, w, 0, X), bar(0, v, r - OVER, X), band(w / 2, r - OVER, w / 2, r, 180, 360)]; }),
  v: one(460, ({ v, slant, reach }, w) => { const r = reach(w / 2 - v / 2, X); return [slant(r, X, w / 2, 0), slant(w - r, X, w / 2, 0)]; }),
  w: one(710, ({ v, slant, reach }, w) => { const r = reach(w / 4 - v / 4, X, v * 0.88), a = w * 0.27, t = v * 0.88; return [slant(r, X, a, 0, t), slant(a, 0, w / 2, X, t), slant(w / 2, X, w - a, 0, t), slant(w - a, 0, w - r, X, t)]; }),
  x: one(450, ({ v, slant, reach }, w) => { const r = reach(w - v, X); return [slant(r, 0, w - r - 10, X), slant(w - r, 0, r + 10, X)]; }),
  y: one(460, ({ v, slant, reach }, w) => { const r = reach(w / 2 - v / 2, X), x = w - r, d = (x - w / 2) / X; return [slant(r, X, w / 2, 0), slant(w / 2 + LOW * d, LOW, x, X)]; }),
  z: one(420, ({ h, v, bar, slant, reach }, w) => { const r = reach(w - v, X); return [bar(6, w - 4, X - h, X), bar(0, w, 0, h), slant(r, 0, w - 4 - r, X)]; }),

  '0': one(530, ({ ring }, w) => [ring(0, w, -OVER, C + OVER)]),
  '1': one(300, ({ v, h, bar, slant, reach }, w) => [bar(w - v, w, 0, C), slant(w * 0.12, C * 0.76, w - reach(w * 0.7, C * 0.24, h * 0.95), C, h * 0.95)]),
  '2': one(500, ({ v, h, bar, pen, within }, w) => { const u = C + OVER - h / 2, l = v / 2, r = w - v * 0.62, m = C * 0.7; return [within(pen([[l + 6, C * 0.72], [l + 14, u - 60], [w * 0.3, u], [w * 0.49, u], [w * 0.75, u], [r, u - 60], [r, m], [r, m - 130], [w * 0.62, C * 0.36], [v * 0.62, -10]]), 0, C + 99, 0), bar(0, w, 0, h)]; }),
  '3': one(500, ({ v, h, bar, band }, w) => { const m = C * 0.53, a = (C + OVER - m + h / 2) / 2, b = (m + h / 2 + OVER) / 2, c = w * 0.47; return [band(c, C + OVER - a, w * 0.49, a, -90, 152), band(c, b - OVER, w - c, b, -152, 90), bar(c - v * 0.7, c + 1, m - h / 2, m + h / 2)]; }),
  '4': one(560, ({ v, h, bar, slant, reach }, w) => { const x = w * 0.72, y = C * 0.2, r = reach(x - v, C - y); return [bar(x - v / 2, x + v / 2, 0, C), bar(0, w, y, y + h), slant(r, y, x + v / 2 - r, C)]; }),
  '5': one(500, ({ v, h, bar, band }, w) => { const b = C * 0.325, x = w * 0.09, c = w * 0.47; return [bar(x, w * 0.94, C - h, C), bar(x, x + v * 0.95, C * 0.44, C), band(c, b - OVER, w - c, b, -150, 122)]; }),
  '6': one(520, ({ ring, band }, w) => { const t = C * 0.62; return [ring(0, w, -OVER, t), band(w * 0.56, t / 2, w * 0.56, C + OVER - t / 2, 62, 180)]; }),
  '7': one(490, ({ v, h, bar, slant, reach }, w) => { const r = reach(w * 0.55, C); return [bar(0, w, C - h, C), slant(w * 0.24 + v * 0.1, 0, w - r, C)]; }),
  '8': one(510, ({ h, ring }, w) => { const m = C * 0.53; return [ring(w * 0.045, w * 0.955, m - h / 2, C + OVER), ring(0, w, -OVER, m + h / 2)]; }),
  '9': (t) => { const { w, pieces } = RECIPES['6'](t), f = (o: Outline): Outline => o.map(([x, y]) => [w - x, C - y] as const); return { w, pieces: pieces.map((p) => ({ outer: f(p.outer), ...(p.holes ? { holes: p.holes.map(f) } : {}) })) }; },

  '.': thin(({ v, dot }) => ({ w: v * 1.24, pieces: [dot(v * 0.62, v * 0.62, v * 0.62)] })),
  ',': thin(({ v, dot, slant }) => ({ w: v * 1.24, pieces: [dot(v * 0.62, v * 0.62, v * 0.62), slant(v * 0.42, -v * 0.95, v * 0.82, v * 0.55, v * 0.6)] })),
  ':': thin(({ v, dot }) => ({ w: v * 1.24, pieces: [dot(v * 0.62, v * 0.62, v * 0.62), dot(v * 0.62, X - v * 0.62, v * 0.62)] })),
  ';': thin((t) => ({ w: t.v * 1.24, pieces: [...RECIPES[','](t).pieces, t.dot(t.v * 0.62, X - t.v * 0.62, t.v * 0.62)] })),
  '!': thin(({ v, dot }) => ({ w: v * 1.24, pieces: [dot(v * 0.62, v * 0.62, v * 0.62), { outer: [[v * 0.27, C * 0.3], [v * 0.97, C * 0.3], [v * 1.12, C], [v * 0.12, C]] }] })),
  '?': one(430, ({ v, h, bar, band, dot }, w) => { const a = C * 0.25, c = w * 0.47; return [band(c, C + OVER - a, w - c, a, -90, 158), bar(c - v / 2, c + v / 2, C * 0.29, C + OVER - 2 * a + h), dot(c, v * 0.62, v * 0.62)]; }),
  "'": thin(({ v }) => ({ w: v, pieces: [{ outer: [[v * 0.15, C * 0.64], [v * 0.85, C * 0.64], [v, C], [0, C]] }] })),
  '"': thin(({ v }) => ({ w: v * 2.6, pieces: [0, v * 1.6].map((x) => ({ outer: [[x + v * 0.15, C * 0.64], [x + v * 0.85, C * 0.64], [x + v, C], [x, C]] })) })),
  '-': one(260, ({ h, bar }, w) => [bar(0, w, X * 0.5 - h / 2, X * 0.5 + h / 2)]),
  '–': one(500, ({ h, bar }, w) => [bar(0, w, X * 0.5 - h / 2, X * 0.5 + h / 2)]),
  '—': one(850, ({ h, bar }, w) => [bar(0, w, X * 0.5 - h / 2, X * 0.5 + h / 2)]),
  _: one(500, ({ h, bar }, w) => [bar(0, w, -120 - h, -120)]),
  '+': one(460, ({ v, h, bar }, w) => [bar(0, w, C * 0.45 - h / 2, C * 0.45 + h / 2), bar(w / 2 - v * 0.46, w / 2 + v * 0.46, C * 0.45 - w / 2, C * 0.45 + w / 2)]),
  '×': one(400, ({ slant }, w) => [slant(w * 0.12, C * 0.45 - w * 0.4, w * 0.88, C * 0.45 + w * 0.4), slant(w * 0.88, C * 0.45 - w * 0.4, w * 0.12, C * 0.45 + w * 0.4)]),
  '=': one(460, ({ h, bar }, w) => [bar(0, w, C * 0.45 + h * 0.5, C * 0.45 + h * 1.5), bar(0, w, C * 0.45 - h * 1.5, C * 0.45 - h * 0.5)]),
  '/': one(380, ({ slant, reach }, w) => { const r = reach(w * 0.8, C + 100); return [slant(r, -60, w - r, C + 40)]; }),
  '\\': one(380, ({ slant, reach }, w) => { const r = reach(w * 0.8, C + 100); return [slant(r, C + 40, w - r, -60)]; }),
  '(': one(230, ({ band }, w) => [band(w * 1.25, C / 2 - 20, w * 1.25, C * 0.72, 124, 236)]),
  ')': one(230, ({ band }, w) => [band(-w * 0.25, C / 2 - 20, w * 1.25, C * 0.72, -56, 56)]),
  '[': one(220, ({ v, h, bar }, w) => [bar(0, v, -120, TALL), bar(0, w, TALL - h, TALL), bar(0, w, -120, -120 + h)]),
  ']': one(220, ({ v, h, bar }, w) => [bar(w - v, w, -120, TALL), bar(0, w, TALL - h, TALL), bar(0, w, -120, -120 + h)]),
  '<': one(430, ({ slant, reach }, w) => { const r = reach(w * 0.8, w * 0.45); return [slant(w - r, C * 0.45 - w * 0.48, r, C * 0.45), slant(r, C * 0.45, w - r, C * 0.45 + w * 0.48)]; }),
  '>': one(430, ({ slant, reach }, w) => { const r = reach(w * 0.8, w * 0.45); return [slant(r, C * 0.45 - w * 0.48, w - r, C * 0.45), slant(w - r, C * 0.45, r, C * 0.45 + w * 0.48)]; }),
  '*': one(300, ({ v }, w) => Array.from({ length: 3 }, (_, i) => { const a = (90 + i * 60) * rad, c = Math.cos(a), s = Math.sin(a), l = w * 0.52, t = v * 0.32, y = C - w * 0.5; return { outer: [[w / 2 + c * l - s * t, y + s * l + c * t], [w / 2 - c * l - s * t, y - s * l + c * t], [w / 2 - c * l + s * t, y - s * l - c * t], [w / 2 + c * l + s * t, y + s * l - c * t]] as Vec2[] }; })),
  '#': one(560, ({ h, bar, slant, v }, w) => [slant(w * 0.24, 0, w * 0.38, C, v * 0.8), slant(w * 0.62, 0, w * 0.76, C, v * 0.8), bar(0, w * 0.96, C * 0.28, C * 0.28 + h * 0.85), bar(w * 0.04, w, C * 0.61, C * 0.61 + h * 0.85)]),
  '%': one(760, ({ v, h, slant }, w) => { const s = Math.min(1, 100 / v), small = tools({ weight: v * 0.72 * (0.6 + 0.4 * s), width: 1 }), r = w * 0.4, y = C * 0.47; void h; return [small.ring(0, r, C + OVER - y, C + OVER), small.ring(w - r, w, -OVER, y - OVER), slant(w * 0.26, 0, w * 0.74, C, v * 0.72)]; }),
  '&': one(620, ({ v, h, pen, within }, w) => { const u = C + OVER - h / 2, d = h / 2 - OVER, l = v / 2, c = w * 0.4; return [within(pen([[w * 0.97, -20], [w * 0.72, C * 0.26], [w * 0.2, C * 0.62], [w * 0.2, C * 0.77], [w * 0.2, u - 20], [w * 0.31, u], [c, u], [w * 0.51, u], [w * 0.61, u - 30], [w * 0.61, C * 0.79], [w * 0.61, C * 0.56], [l, C * 0.5], [l, C * 0.24], [l, d + 40], [w * 0.2, d], [w * 0.38, d], [w * 0.62, d], [w * 0.84, C * 0.17], [w * 0.88, C * 0.42]], 0.95), 0 - OVER, C + 99)]; }),
  '@': one(860, ({ v }, w) => { const t = tools({ weight: v * 0.72, width: 1 }), cy = C * 0.4, x = w * 0.68; return [t.band(w / 2, cy, w / 2, C * 0.56, 0, 302), t.ring(w * 0.27, x, cy - w * 0.2, cy + w * 0.2), t.band((x + w) / 2 - t.v / 2, cy - w * 0.02, (w - x) / 2 + t.v / 2, w * 0.19, 180, 360), t.bar(w - t.v, w, cy - w * 0.02 - 1, cy + 1), t.bar(x - t.v, x, cy - w * 0.02, cy + w * 0.2)]; }),
  '°': thin(({ v }) => { const t = tools({ weight: v * 0.7, width: 1 }), r = v * 0.7 + 62; return { w: r * 2, pieces: [t.ring(0, r * 2, C + OVER - r * 2, C + OVER)] }; }),
  '·': thin(({ v, dot }) => ({ w: v * 1.24, pieces: [dot(v * 0.62, C * 0.4, v * 0.62)] })),
  '…': thin(({ v, dot }) => ({ w: v * 5.6, pieces: [0.62, 2.8, 4.98].map((x) => dot(v * x, v * 0.62, v * 0.62)) })),
  $: one(510, (t, w) => [ess(t, w, C), t.bar(w / 2 - t.v * 0.4, w / 2 + t.v * 0.4, C - 40, C + 95), t.bar(w / 2 - t.v * 0.4, w / 2 + t.v * 0.4, -95, 40)]),
  '€': one(600, ({ h, band, bar }, w) => [band(w * 0.6, C / 2, w * 0.5, C / 2 + OVER, 46, 314), bar(0, w * 0.72, C * 0.5 + h * 0.25, C * 0.5 + h * 1.05), bar(0, w * 0.68, C * 0.5 - h * 1.05, C * 0.5 - h * 0.25)]),
  '£': one(500, ({ v, h, bar, band }, w) => { const x = w * 0.18, r = w * 0.36; return [bar(0, w, 0, h), bar(x, x + v, h / 2, C + OVER - r), band(x + r, C + OVER - r, r, r, 28, 180), bar(0, w * 0.76, C * 0.42, C * 0.42 + h * 0.9)]; }),

  Æ: one(880, ({ v, h, bar, slant, reach }, w) => { const x = w * 0.5, r = reach(x - v, C), y = 165; return [slant(r, 0, x + v - r, C), bar(x, x + v, 0, C), bar(x + v - 2 * r, w, C - h, C), bar(x, w * 0.97, C * 0.52 - h / 2, C * 0.52 + h / 2), bar(x, w, 0, h), bar(r + (y / C) * (x + v - 2 * r), x + 1, y, y + h)]; }),
  Ø: one(720, ({ v, ring, slant }, w) => [ring(0, w, -OVER, C + OVER), slant(w * 0.1, -36, w * 0.9, C + 36, v * 0.72)]),
  æ: one(820, ({ v, h, ring, bar, band, within }, w) => { const m = w * 0.5 + v * 0.44, y = X * 0.48 - h * 0.2, c = (m - v * 0.88 + w) / 2, r = w - c; return [ring(0, m, -OVER, X + OVER), within(band(c, X / 2, r, X / 2 + OVER, -30, 180), y, X + 99), band(c, X / 2, r, X / 2 + OVER, 180, 318), bar(m - v * 0.88, m, 0, X), bar(m - v / 2, w - v * 0.45, y, y + h * 0.9)]; }),
  ø: one(510, ({ v, ring, slant }, w) => [ring(0, w, -OVER, X + OVER), slant(w * 0.08, -36, w * 0.92, X + 36, v * 0.66)]),
  ß: one(480, ({ v, h, bar, band }, w) => { const m = TALL * 0.53, a = (TALL + OVER - m + h / 2) / 2, b = (m + h / 2 + OVER) / 2, c = w * 0.46; return [bar(0, v, 0, TALL + OVER - a), band(c, TALL + OVER - a, c, a, 0, 180), band(c, TALL + OVER - a, w * 0.46, a, -90, 90), band(c, b - OVER, w - c, b, -118, 90), bar(c - v * 0.2, c + 1, m - h / 2, m + h / 2)]; }),
  ı: thin(({ v, bar }) => ({ w: v, pieces: [bar(0, v, 0, X)] })),
  ȷ: thin(({ v, h, bar, band }) => { const s = v + 65, x = v + 40; return { w: x, pieces: [bar(x - v, x, LOW + s, X), band(x - s, LOW + s, s, s, 270, 360), bar(x - s - 24, x - s + 1, LOW, LOW + h)] }; }),
};
const SAME: Record<string, string> = { '’': "'", '‘': "'", '“': '"', '”': '"', '−': '–', '⋅': '·', '\u00a0': ' ' };

/** Accents by their combining code. `x` is the middle of the letter and `y` its upper edge. */
const MARKS: Record<string, (t: Tools, x: number, y: number) => Piece[]> = {
  '\u0300': ({ v, slant }, x, y) => [slant(x + v * 0.3, y + 55, x - v * 0.55, y + 175, v * 0.8)],
  '\u0301': ({ v, slant }, x, y) => [slant(x - v * 0.3, y + 55, x + v * 0.55, y + 175, v * 0.8)],
  '\u0302': ({ v, slant }, x, y) => [slant(x - 70 - v * 0.4, y + 55, x, y + 175, v * 0.72), slant(x + 70 + v * 0.4, y + 55, x, y + 175, v * 0.72)],
  '\u030c': ({ v, slant }, x, y) => [slant(x - 70 - v * 0.4, y + 175, x, y + 55, v * 0.72), slant(x + 70 + v * 0.4, y + 175, x, y + 55, v * 0.72)],
  '\u0303': ({ pen }, x, y) => [pen([[x - 135, y + 85], [x - 90, y + 170], [x - 45, y + 150], [x, y + 115], [x + 45, y + 80], [x + 90, y + 60], [x + 135, y + 145]], 0.78)],
  '\u0308': ({ v, dot }, x, y) => [-1, 1].map((s) => dot(x + s * (58 + v * 0.42), y + 65 + v * 0.55, v * 0.55)),
  '\u030a': ({ v }, x, y) => { const t = tools({ weight: v * 0.66, width: 1 }), r = v * 0.55 + 52; return [t.ring(x - r, x + r, y + 32, y + 32 + 2 * r)]; },
  '\u0304': ({ v, h, bar }, x, y) => [bar(x - 60 - v * 0.6, x + 60 + v * 0.6, y + 75, y + 75 + h * 0.8)],
  '\u0307': ({ v, dot }, x, y) => [dot(x, y + 65 + v * 0.58, v * 0.58)],
  '\u0327': ({ v, slant }, x) => [slant(x - v * 0.35, -185, x + v * 0.2, 10, v * 0.72)],
};

export interface Glyph { readonly char: string; /** The box of the ink from left to right starts at 0. */ readonly w: number; readonly regions: readonly Region[]; readonly known: boolean }

/** One sign as joined outlines, or an empty frame when the studio has no recipe for it. */
export function glyph(char: string, hand: Hand): Glyph {
  const t = tools(hand), [first, ...marks] = [...(SAME[char] ?? char).normalize('NFD')], over = marks.some((m) => m !== '\u0327');
  const base = over && first === 'i' ? 'ı' : over && first === 'j' ? 'ȷ' : first, whole = RECIPES[SAME[char] ?? char] ?? RECIPES[base], known = !!whole && (RECIPES[SAME[char] ?? char] !== undefined || marks.every((m) => MARKS[m]));
  if (!known) return { char, w: 460, regions: [{ outer: [[0, 0], [460, 0], [460, C], [0, C]], holes: [[[40, 40], [40, C - 40], [420, C - 40], [420, 40]]] }], known };
  const { w, pieces } = whole(t), all = RECIPES[SAME[char] ?? char] ? pieces : [...pieces, ...marks.flatMap((m) => MARKS[m](t, w / 2, base === base.toLowerCase() ? X : C))];
  const regions = unite(all), left = Math.min(...regions.flatMap((r) => r.outer.map((p) => p[0]))), right = Math.max(...regions.flatMap((r) => r.outer.map((p) => p[0])));
  const shift = (o: Outline): Outline => o.map(([x, y]) => [x - left, y] as const);
  return { char, w: right - left, regions: regions.map((r) => ({ outer: shift(r.outer), holes: (r.holes ?? []).map(shift) })), known };
}
export const SIGNS: readonly string[] = Object.keys(RECIPES).filter((c) => c !== 'ı' && c !== 'ȷ');

/** Where a sign begins and ends in each row, so that two signs can be set by the room between them and not by a table. */
const ROW = 20, FROM = -200, ROWS = 58;
function profile(g: Glyph): { left: number[]; right: number[] } {
  const left = Array<number>(ROWS).fill(Infinity), right = Array<number>(ROWS).fill(-Infinity);
  for (const { outer } of g.regions) for (let i = 0; i < outer.length; i++) {
    const a = outer[i], b = outer[(i + 1) % outer.length], lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
    for (let r = Math.max(0, Math.floor((lo - FROM) / ROW)); r < ROWS && FROM + r * ROW <= hi; r++) {
      const at = (y: number): number => (hi - lo < 1e-6 ? a[0] : a[0] + ((b[0] - a[0]) * (Math.min(hi, Math.max(lo, y)) - a[1])) / (b[1] - a[1]));
      for (const x of [at(FROM + r * ROW), at(FROM + (r + 1) * ROW), ...(hi - lo < 1e-6 ? [b[0]] : [])]) { left[r] = Math.min(left[r], x); right[r] = Math.max(right[r], x); }
    }
  }
  return { left, right };
}
export interface Placed { readonly glyph: Glyph; readonly x: number }
/** Sets one line. `spacing` is added between all signs, in the same units. */
export function setLine(text: string, hand: Hand, spacing: number, known = new Map<string, Glyph>()): { placed: Placed[]; w: number } {
  // The room inside an n is what the eye compares with, so light and wide letters stand further apart.
  const want = 150 * (0.55 + 0.45 * hand.width) - (hand.weight - 90) * 0.42, far = want * 1.55, near = want * 0.6, placed: Placed[] = [];
  let pen = 0, last: { p: ReturnType<typeof profile>; x: number } | undefined, gap = 0;
  for (const char of text) {
    if (/\s/.test(char)) { pen += (char === '\t' ? 4 : 1) * (150 + 90 * hand.width) + (last ? want * 0.75 : 0) + spacing; if (last) gap = 1; last = undefined; continue; }
    let g = known.get(char); if (!g) known.set(char, (g = glyph(char, hand)));
    const p = profile(g);
    if (last) {
      const l = last, rooms: number[] = [], near_: number[] = [];
      for (let r = 0; r < ROWS; r++) {
        if (p.left[r] < Infinity && l.p.right[r] > -Infinity) rooms.push(p.left[r] - l.p.right[r]);
        for (let q = Math.max(0, r - 2); q <= Math.min(ROWS - 1, r + 2); q++) if (p.left[r] < Infinity && l.p.right[q] > -Infinity) near_.push(p.left[r] - l.p.right[q]);
      }
      // Moves the sign until the mean room is right. Deep bays count only up to a limit, and nothing comes too close.
      let lo = -g.w - 1000, hi = 3000;
      const mean = (x: number): number => rooms.reduce((s, d) => s + Math.min(far, d + x), 0) / rooms.length;
      for (let i = 0; i < 40 && rooms.length; i++) { const m = (lo + hi) / 2; if (mean(m) < want) lo = m; else hi = m; }
      const edge = Math.max(...l.p.right), least = near_.length ? near - Math.min(...near_) : -Infinity;
      pen = l.x + Math.max(rooms.length ? hi : edge + want * 0.5, least, edge - want * 0.75) + spacing;
    }
    placed.push({ glyph: g, x: pen });
    last = { p, x: pen };
    if (gap) gap = 0;
    pen += g.w;
  }
  const w = placed.length ? Math.max(...placed.map((q) => q.x + q.glyph.w)) - Math.min(...placed.map((q) => q.x)) : 0, first = placed.length ? Math.min(...placed.map((q) => q.x)) : 0;
  return { placed: placed.map((q) => ({ ...q, x: q.x - first })), w };
}
