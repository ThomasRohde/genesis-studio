import { beforeAll, describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { createRandom, ref, sampleTrack, type ContactStream, type EventsValue, type SceneDocument, type SceneValue } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';
import { sortingNetwork } from '../src/order/network.ts';
import type { Moment } from '../src/order/moments.ts';
import { placeOn, type Bend, type Place } from '../src/order/form.ts';
import film from '../../../scenes/perfect-order.scene.ts';

const SPACING = 10, SIDE = 64, FPS = 24;
let scene: SceneValue, events: EventsValue;
/** Object to world of all pieces, in the order of their numbers. */
const pieces = (t: number): Float32Array => { const cups = scene.instances.find((s) => s.name === 'gilt cups')!, out = new Float32Array(cups.count * 12); cups.sample(t, out, 0); return out; };
beforeAll(async () => { const cooked = await new Cooker(createLibrary()).cook(film as SceneDocument); scene = cooked.scene; events = cooked.outputOf(ref('pieces', 'events')) as EventsValue; });

/** The longest way that any piece is apart from itself. */
const way = (a: Float32Array, b: Float32Array): number => { let w = 0; for (let o = 0; o < a.length; o += 12) w = Math.max(w, Math.hypot(a[o + 3] - b[o + 3], a[o + 7] - b[o + 7], a[o + 11] - b[o + 11])); return w; };

/** Least distance between two centres, up to two spacings. Only pieces in neighbouring cubes are compared. */
function closest(m: Float32Array): number {
  const cubes = new Map<number, number[]>(), size = SPACING * 1.01, cube = (v: number): number => Math.floor(v / size) + 512, key = (x: number, y: number, z: number): number => (x * 1024 + y) * 1024 + z;
  let least = 4 * SPACING * SPACING;
  for (let o = 0; o < m.length; o += 12) {
    const x = m[o + 3], y = m[o + 7], z = m[o + 11], cx = cube(x), cy = cube(y), cz = cube(z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const q of cubes.get(key(cx + a, cy + b, cz + c)) ?? []) {
      least = Math.min(least, (m[q + 3] - x) ** 2 + (m[q + 7] - y) ** 2 + (m[q + 11] - z) ** 2);
    }
    const own = key(cx, cy, cz), there = cubes.get(own);
    if (there) there.push(o); else cubes.set(own, [o]);
  }
  return Math.sqrt(least);
}

describe('the sorting network', () => {
  it.each([3, 4, 5, 6])('sorts its own disorder with 2^%i pieces a side, and ends where it began', (bits) => {
    for (const seed of [1, 2, 3]) {
      const { cells, stages, side } = sortingNetwork(bits, createRandom(seed)), sorted = cells[2 * bits];
      expect(stages).toHaveLength(4 * bits);
      expect([...sorted]).toEqual(Array.from({ length: side * side }, (_, i) => i));
      expect([...cells[4 * bits]]).toEqual([...cells[0]]);
      for (const at of cells) expect(new Set(at).size).toBe(side * side); // one piece in every cell, always
      expect(cells[0].filter((c, i) => c === i).length).toBeLessThan(side); // and the disorder is a real one
    }
  });
});

describe('the kinds of disorder', () => {
  it.each(['tiles', 'weave'] as const)('%s is sorted by the same network', (disorder) => {
    for (const bits of [3, 4, 5, 6]) {
      const { cells } = sortingNetwork(bits, createRandom(1), disorder), count = 4 ** bits;
      expect([...cells[2 * bits]]).toEqual(Array.from({ length: count }, (_, i) => i));
      expect([...cells[4 * bits]]).toEqual([...cells[0]]);
      for (const at of cells) expect(new Set(at).size).toBe(count);
      // A real disorder: at the size of the film hardly any piece starts at home. Smaller sheets have fewer digits to ask, so more do.
      expect(cells[0].filter((c, i) => c === i).length).toBeLessThanOrEqual(bits === 6 ? 2 ** bits : count / 8);
    }
  });
  it('weave moves whole lines, and half of them in every stage', () => {
    const { cells, stages, side } = sortingNetwork(6, createRandom(1), 'weave');
    stages.forEach(({ axis }, k) => {
      const moved = new Array<number>(side).fill(0);
      cells[k].forEach((c, piece) => { if (cells[k + 1][piece] !== c) moved[axis === 0 ? Math.floor(c / side) : c % side]++; });
      expect(moved.filter((m) => m === side), `stage ${k}`).toHaveLength(side / 2);
      expect(moved.filter((m) => m === 0), `stage ${k}`).toHaveLength(side / 2);
    });
  });
});

describe('the film', () => {
  it('never lets two pieces touch', () => {
    // A piece fits in a ball of one spacing. Neighbours on a bent sheet are a chord apart, which is 0.04 % shorter.
    const bad: string[] = [];
    for (let f = 0; f < film.duration * FPS; f += 5) { const d = closest(pieces(f / FPS)); if (d < SPACING * 0.999) bad.push(`${(f / FPS).toFixed(2)} s: ${d.toFixed(3)}`); }
    expect(bad).toEqual([]);
  }, 30_000);
  it('keeps every piece above the floor', () => {
    let low = Infinity;
    for (let f = 0; f < film.duration * FPS; f += 5) { const m = pieces(f / FPS); for (let o = 7; o < m.length; o += 12) low = Math.min(low, m[o]); }
    expect(low).toBeGreaterThan(SPACING / 2);
  });
  it('moves without a jump, also from the last frame to the first', () => {
    // Just before and just after every key of the score, and at both ends of the film, all pieces are in the same place.
    const times = [...new Set(film.tracks!.filter((x) => x.node === 'pieces').flatMap((x) => x.keys.map((k) => k.t)))].filter((t) => t > 0 && t < film.duration), e = 1e-5;
    for (const [a, b] of [...times.map((t) => [t - e, t + e]), [film.duration - e, 0]]) expect(way(pieces(a), pieces(b)), `${b} s`).toBeLessThan(0.05);
    // Between keys nothing leaps either: a tenth of a millisecond brings a piece less than half a millimetre.
    for (let f = 0; f < film.duration * FPS; f += 11) { const t = f / FPS + 0.013; expect(way(pieces(t), pieces(t + 1e-4)), `${t} s`).toBeLessThan(0.5); }
  });
  it('lets the rings run apart and brings them together again', () => {
    expect(way(pieces(14), pieces(15.75))).toBeGreaterThan(8 * SPACING);
    expect(way(pieces(14), pieces(17.75))).toBeLessThan(1e-3);
  });
  it('ends with one piece that moves alone, and that piece takes part in the first exchange', () => {
    const rest = pieces(28.2), turn = pieces(29.025), moved = (a: Float32Array, b: Float32Array): number[] => { const out: number[] = []; for (let o = 0; o < a.length; o += 12) if (Math.hypot(a[o + 3] - b[o + 3], a[o + 7] - b[o + 7], a[o + 11] - b[o + 11]) > 0.01) out.push(o); return out; };
    const alone = moved(rest, turn);
    expect(alone).toHaveLength(1);
    const o = alone[0], solo = events.streams['solo'] as ContactStream, at = solo.events()[0].at;
    expect(Math.hypot(rest[o + 3] - at[0], rest[o + 7] - at[1], rest[o + 11] - at[2])).toBeLessThan(0.01);
    expect(moved(pieces(0), pieces(0.7))).toContain(o);
  });
  it('has rings that are whole when they open', () => {
    const at = (param: string, t: number): number => { const k = film.tracks!.find((x) => x.node === 'pieces' && x.param === param); return k ? (sampleTrack(k, t) as number) : 0; };
    for (const t of [18, 20, 23.5, 29.99]) { expect(at('wave', t)).toBe(0); expect(at('turn', t) % 1).toBe(0); }
  });
});

describe('the forms', () => {
  const bend: Bend = { side: SIDE, spacing: SPACING, sheetHeight: 205, ringHeight: 175, sunHeight: 95, lag: 0.3, openLag: 0.5, petals: 2 };
  const at = (form: number, i: number, j: number): Place => { const out: Place = { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0, nx: 0, ny: 0, nz: 0 }; placeOn(form, bend, i, j, 0, 0, out); return out; };
  it.each([1, 2, 3])('meet without a step at %i', (form) => {
    for (let k = 0; k < SIDE * SIDE; k += 7) {
      const a = at(form - 1e-7, k % SIDE, Math.floor(k / SIDE)), b = at(form, k % SIDE, Math.floor(k / SIDE)), c = at(form + 1e-7, k % SIDE, Math.floor(k / SIDE));
      for (const key of Object.keys(a) as (keyof Place)[]) { expect(a[key]).toBeCloseTo(b[key], 2); expect(c[key]).toBeCloseTo(b[key], 2); }
    }
  });
  it('end with the sheet that they began with', () => {
    for (let k = 0; k < SIDE * SIDE; k += 7) { const a = at(0, k % SIDE, Math.floor(k / SIDE)), b = at(4, k % SIDE, Math.floor(k / SIDE)); for (const key of Object.keys(a) as (keyof Place)[]) expect(b[key]).toBeCloseTo(a[key], 4); }
  });
});

describe('the events', () => {
  const of = (name: string): readonly Moment[] => (events.streams[name] as ContactStream).events() as readonly Moment[];
  it('are in order, inside the film, and have a place and a speed', () => {
    for (const name of Object.keys(events.streams)) {
      const all = of(name);
      expect(all.length, name).toBeGreaterThan(0);
      all.forEach((e, i) => {
        expect(e.t >= (all[i - 1]?.t ?? 0) && e.t < film.duration && e.speed > 0 && e.at.every(Number.isFinite), `${name} ${i}`).toBe(true);
        expect(e.weight).toBeGreaterThan(0); expect(e.weight).toBeLessThanOrEqual(1);
        if (e.until !== undefined) { expect(e.until).toBeGreaterThan(e.t); expect(e.until).toBeLessThanOrEqual(film.duration); }
      });
    }
  });
  it('follow the score', () => {
    const near = (name: string, ...spans: [number, number?][]): void => { const all = of(name); expect(all).toHaveLength(spans.length); spans.forEach(([t, until], i) => { expect(all[i].t).toBeCloseTo(t, 1); if (until) expect(all[i].until).toBeCloseTo(until, 1); }); };
    expect(of('exchange').map((e) => e.part)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    near('ripple', [9.5, 11]); near('join', [12, 14]); near('turn', [14, 17.5]); near('flip', [15.75, 17.5], [18, 20.5]); near('fold', [22, 23.5]); near('solo', [28.4, 29.65]); near('pulse', [20.6, 22]);
    expect(of('close')).toHaveLength(SIDE); expect(of('open')).toHaveLength(SIDE);
    expect(of('open')[0].t).toBeGreaterThan(19); expect(of('open')[SIDE - 1].t).toBeCloseTo(20.75, 1);
    const landings = of('landing');
    expect(landings[landings.length - 1].t).toBeLessThan(28.01); expect(landings).toHaveLength(24 * SIDE / 2);
  });
  it('happen where and when the pieces come to rest', () => {
    const moved = (t: number, dt: number, near: readonly number[], reach: number): number => {
      const a = pieces(t), b = pieces(t + dt); let w = 0;
      for (let o = 0; o < a.length; o += 12) if (Math.hypot(b[o + 3] - near[0], b[o + 7] - near[1], b[o + 11] - near[2]) < reach) w = Math.max(w, Math.hypot(a[o + 3] - b[o + 3], a[o + 7] - b[o + 7], a[o + 11] - b[o + 11]));
      return w;
    };
    // The end of a ray stands still after it lands, and was on its way before.
    for (const e of of('open').filter((_, i) => i % 9 === 0 && i < 60)) { expect(moved(e.t, 0.05, e.at, 6)).toBeLessThan(0.05); expect(moved(e.t - 0.6, 0.6, e.at, 6)).toBeGreaterThan(5); }
  });
  it('move with the rhythm', async () => {
    const slow = { ...film, duration: 60, shots: film.shots.map((x) => ({ ...x, start: x.start * 2, end: x.end * 2 })), tracks: film.tracks!.map((x) => ({ ...x, keys: x.keys.map((k) => ({ ...k, t: k.t * 2 })) })) } as SceneDocument;
    const cooked = await new Cooker(createLibrary()).cook(slow), other = (cooked.outputOf(ref('pieces', 'events')) as EventsValue).streams['exchange'] as ContactStream;
    other.events().forEach((e, i) => expect(e.t / 2).toBeCloseTo(of('exchange')[i].t, 3));
  });
});
