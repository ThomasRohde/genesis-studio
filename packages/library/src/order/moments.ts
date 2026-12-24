import { contacts, TAU, type Contact, type EventsValue, type Vec3 } from '@genesis/sdk';
import { placeOn, type Bend, type Place } from './form.ts';
import type { Network } from './network.ts';

/** A contact that knows how much moves, and until when. */
export interface Moment extends Contact { readonly weight: number; readonly until?: number }
type Signal = (t: number) => number;

export interface Score {
  readonly net: Network; readonly bend: Bend; readonly duration: number;
  readonly order: Signal; readonly form: Signal; readonly flip: Signal; readonly ripple: Signal; readonly pulse: Signal; readonly solo: Signal; readonly soloAt: readonly [number, number];
  /** In turns. */
  readonly turn: Signal; readonly wave: Signal;
  /** Share of a stage by which the last line of an exchange starts later than the first, and the order in which they start. */
  readonly lag: number; readonly start: (stage: number, x: number) => number;
  /** When a petal starts, from 0 to 1. */
  readonly petal: (j: number) => number;
}

/** What happens and when, found from the numbers that also place the pieces. */
export function moments(q: Score): EventsValue {
  const { bend: b, duration } = q, n = b.side, S = b.spacing, c = (n - 1) / 2, R = (n * S) / TAU, STEPS = 4096, end = duration * (1 - 1e-9);
  const at = (form: number, i: number, j: number): Vec3 => { const o: Place = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0, nx: 0, ny: 1, nz: 0 }; placeOn(form, b, i, j, 0, 0, o); return [o.x, o.y, o.z]; };
  const time = (k: number): number => Math.min(end, (k / STEPS) * duration);
  const samples = new Map<Signal, Float64Array>(), sampled = (f: Signal): Float64Array => { let v = samples.get(f); if (!v) samples.set(f, v = Float64Array.from({ length: STEPS + 1 }, (_, k) => f(time(k)))); return v; };
  /** Every time at which a number rises to a level (arrive), or rises above it (leave). A number may rest on the level in between. */
  const rises = (f: Signal, level: number, arrive: boolean): number[] => {
    const v = sampled(f), edge = level + (arrive ? -1e-6 : 1e-6), out: number[] = [];
    for (let k = 0; k < STEPS; k++) if (v[k] < edge && v[k + 1] >= edge) {
      let lo = time(k), hi = time(k + 1);
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) < edge) lo = m; else hi = m; }
      out.push(hi);
    }
    return out;
  };
  /** Pairs of leaving one level and arriving at another. */
  const spans = (f: Signal, from: number, to: number): { t: number; until: number }[] => {
    const leave = rises(f, from, false);
    // A film may begin with the number already on its way.
    if (sampled(f)[0] > from + 1e-6 && sampled(f)[0] < to) leave.unshift(0);
    return rises(f, to, true).flatMap((until) => { const t = leave.filter((x) => x < until).pop(); return t === undefined ? [] : [{ t, until }]; });
  };
  /** An arrival at the very end belongs to the start of the next round. */
  const seam = (t: number): number => (t > duration - 1e-4 ? 0 : t);
  /** Mean speed of one place of the sheet while the form changes. */
  const pace = (t: number, until: number, i: number, j: number): number => {
    let way = 0, last = at(q.form(t), i, j);
    for (let k = 1; k <= 24; k++) { const p = at(q.form(t + ((until - t) * k) / 24), i, j); way += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]); last = p; }
    return way / (until - t);
  };
  const { stages, cells } = q.net, half = n / 2;
  const weigh = (distance: number): number => Math.sqrt(distance / half);
  const exchanges = (): Moment[] => stages.flatMap(({ distance }, k) => spans(q.order, k, k + 1).map(({ t, until }) => ({ t, until, at: at(q.form(t), c, c), speed: (Math.PI * (distance / 2) * S) / ((until - t) * (1 - q.lag)), part: k, weight: weigh(distance) })));
  const landings = (): Moment[] => stages.flatMap(({ axis, distance }, k) => {
    const busy = new Uint16Array(n);
    cells[k].forEach((a, piece) => { if (a !== cells[k + 1][piece]) busy[axis === 0 ? Math.floor(a / n) : a % n]++; });
    return [...busy].flatMap((count, line) => {
      if (!count) return [];
      const wait = q.start(k, line / (n - 1)) * q.lag;
      return spans(q.order, k + wait, k + wait + 1 - q.lag).map(({ t, until }) => ({ t: seam(until), at: axis === 0 ? at(q.form(until), c, line) : at(q.form(until), line, c), speed: (Math.PI * (distance / 2) * S) / (until - t), part: line, weight: weigh(distance) * Math.sqrt(count / n) }));
    });
  });
  /** One moment for each row, when it comes to rest at the end of a leg. */
  const rows = (leg: number, lag: number, wait: (j: number) => number, i: number): Moment[] => Array.from({ length: n }, (_, j) => j).flatMap((j) => spans(q.form, leg + wait(j) * lag, leg + wait(j) * lag + 1 - lag)
    .map(({ t, until }) => ({ t: seam(until), at: at(q.form(until), i, j), speed: pace(t, until, i, j), part: j, weight: 1 })));
  const whole = (leg: number, i: number, j: number): Moment[] => spans(q.form, leg, leg + 1).map(({ t, until }) => ({ t, until, at: at(leg + 0.5, i, j), speed: pace(t, until, i, j), part: leg, weight: 1 }));
  const turning = (): Moment[] => {
    const turn = sampled(q.turn), wave = sampled(q.wave), out: Moment[] = [];
    let from = -1, way = 0;
    for (let k = 0; k < STEPS; k++) {
      const step = Math.abs(turn[k + 1] - turn[k]) + Math.abs(wave[k + 1] - wave[k]), moves = step > 1e-9;
      if (moves && from < 0) { from = k; way = 0; }
      if (moves) way += step * TAU * R;
      if (from >= 0 && (!moves || k === STEPS - 1)) { const t = time(from), until = time(moves ? k + 1 : k); if (until - t > 0.1) out.push({ t, until, at: [0, b.ringHeight, 0], speed: way / (until - t), part: out.length, weight: Math.min(1, way / (Math.PI * R)) }); from = -1; }
    }
    return out;
  };
  return { kind: 'events', streams: {
    exchange: contacts('Exchanges', 'A stage of the network begins. Pairs of pieces trade places in half circles', exchanges),
    landing: contacts('Lines land', 'All pieces of one line come to rest in their new places', landings),
    close: contacts('Rings close', 'The two ends of a row meet', () => rows(0, b.lag, (j) => j / (n - 1), n - 0.5)),
    join: contacts('The torus closes', 'The cylinder bends until its ends meet', () => whole(1, 0, n - 1)),
    open: contacts('Rays land', 'An opened ring lies flat as a ray of the sun', () => rows(2, b.openLag, q.petal, n - 1)),
    fold: contacts('The sun folds', 'The rays draw together into the sheet', () => whole(3, n - 1, n - 1)),
    flip: contacts('Pieces turn over', 'A wave of pieces turns from glaze to gold or back', () => [0, 1].flatMap((k) => spans(q.flip, k, k + 1).map(({ t, until }): Moment => ({ t, until, at: at(q.form((t + until) / 2), c, c), speed: (Math.PI * 0.48 * S) / ((until - t) * 0.28), part: k, weight: 1 })))),
    ripple: contacts('A ripple', 'One swell runs from the middle over the edge', () => spans(q.ripple, 0, 1).map(({ t, until }, part): Moment => ({ t, until, at: at(q.form(t), c, c), speed: (Math.SQRT2 * c * S) / (until - t), part, weight: 0.5 }))),
    pulse: contacts('A pulse', 'One swell runs along all rows at once', () => spans(q.pulse, 0, 1).map(({ t, until }, part): Moment => ({ t, until, at: at(q.form(t), 0, c), speed: (n * S) / (until - t), part, weight: 0.9 }))),
    solo: contacts('One piece alone', 'A single piece jumps, turns over and lands', () => spans(q.solo, 0, 1).map(({ t, until }, part): Moment => ({ t, until, at: at(q.form(t), ...q.soloAt), speed: (6 * S) / (until - t), part, weight: 0.3 }))),
    turn: contacts('Rings run apart', 'The rings run ahead and behind, and meet again', turning),
  } };
}
