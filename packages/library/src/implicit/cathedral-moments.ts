import { contacts, type Contact, type EventsValue, type Vec3 } from '@genesis/sdk';
import { FOCUS } from './cathedral.wgsl.ts';

/** A place that the camera passes. `part` is the level of the hall, where one more is three times smaller. */
export interface Passage extends Contact { /** Size of the hall as the camera sees it: 1 for the hall in which the round begins, a third for the next smaller one. */ readonly weight: number }
type Streams = Record<'step' | 'opening' | 'rib' | 'crossing' | 'doorway', Passage[]>;

/** Half the width of a hall. The path is drawn for it, and the camera never flies as high as the arches begin. */
const HALF = 1 / 6;
/** Levels that the camera can meet in one round, and how many smaller ones it can still see in a wall. */
const LEVELS = [-1, 0, 1, 2], SEEN = 3, STEPS = 4096;
/** Notes of the way down: the camera becomes three times smaller in so many equal steps. */
const PARTS = 16;

/**
 * What the camera meets on its way: ribs, the crossings under the lanterns, the openings of smaller halls in the walls
 * beside it, and the doorway into the smaller copy. All of it follows from the lattice of the halls and from the path, so
 * it repeats itself exactly when the film does.
 */
export function passages(position: (t: number) => Vec3, duration: number): EventsValue {
  /** The place in units of one level, seen from a corner of its lattice, as in the field of the stone. */
  const local = (p: Vec3, k: number): Vec3 => {
    let ox = 0, oz = 0;
    for (let i = k; i < 0; i++) [ox, oz] = [1 - 3 * oz, 3 * ox - 1];
    const pitch = 3 ** -k;
    return [(p[0] + FOCUS[0] - ox) / pitch, p[1] / pitch, (p[2] + FOCUS[2] - oz) / pitch];
  };
  const off = (x: number): number => x - Math.round(x), within = (x: number): boolean => Math.abs(off(x)) < HALF;
  /** The level whose walls stand around the camera: the largest hall that it is in. */
  const around = (p: Vec3): number => LEVELS.find((k) => { const q = local(p, k); return within(q[0]) || within(q[2]); }) ?? LEVELS.at(-1)! + 1;
  const start = position(0)[1], shrunk = (p: Vec3): number => Math.log(start / p[1]) / Math.log(3);
  const pace = (t: number): number => { const a = position(t), b = position(t + 1e-3); return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 1e-3; };
  const walk = (): Streams => {
    const out: Streams = { step: [], opening: [], rib: [], crossing: [], doorway: [] }, dt = duration / STEPS;
    const first = around(position(0));
    let p = position(0), k = first;
    out.step.push({ t: 0, at: [0, p[1], 0], speed: pace(0), part: 0, weight: 1 });
    for (let i = 1; i <= STEPS; i++) {
      const next = position(Math.min(i * dt, duration * (1 - 1e-9))), level = around(next), a = local(p, k), b = local(next, k), pitch = 3 ** -k;
      const s0 = Math.floor(shrunk(p) * PARTS), s1 = Math.floor(shrunk(next) * PARTS), now = (i - 0.5) * dt;
      if (s1 > s0 && s1 < PARTS) out.step.push({ t: now, at: [0, next[1], 0], speed: pace(now), part: s1, weight: 1 });
      if (level > k) out.doorway.push({ t: now, at: next, speed: pace(now), part: level, weight: 3 ** (shrunk(next) + first - level) });
      // Along the hall: Z when the walls stand left and right in X.
      const axis = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]) ? 0 : 2, side = axis === 0 ? 2 : 0;
      if (level === k && within(b[side])) {
        const o = off(b[side]), wall = (o < 0 ? -HALF : HALF) - o, along = off(b[axis]);
        // The nearer wall is what the ear hears. In a crossing there is none.
        const foot = [next[0], next[1], next[2]] as [number, number, number];
        foot[side] += wall * pitch;
        const pass = (into: Passage[], cell: (x: number) => number, edge: (n: number) => number, part: number, where: Vec3 = foot): void => {
          const from = cell(a[axis]), to = cell(b[axis]);
          if (from === to) return;
          const t = (i - 1 + (edge(Math.max(from, to)) - a[axis]) / (b[axis] - a[axis])) * dt;
          into.push({ t, at: where, speed: pace(t), part, weight: 3 ** (shrunk(next) + first - part) });
        };
        pass(out.rib, (x) => Math.floor((x - HALF) * 3), (n) => n / 3 + HALF, k);
        pass(out.crossing, Math.floor, (n) => n, k, [next[0], next[1] * 3, next[2]]);
        if (Math.abs(along) > HALF) for (let j = 1; j <= SEEN; j++) {
          // An opening inside a larger opening is no opening.
          if (j > 1 && Array.from({ length: j - 1 }, (_, m) => 3 ** (m + 1)).some((m) => within(b[axis] * m))) continue;
          pass(out.opening, (x) => Math.floor(x * 3 ** j), (n) => n / 3 ** j, k + j);
        }
      }
      p = next; k = level;
    }
    return out;
  };
  let known: Streams | undefined;
  const all = (): Streams => (known ??= walk());
  return { kind: 'events', streams: {
    step: contacts('Steps down', `The camera becomes three times smaller in ${PARTS} equal steps`, () => all().step),
    opening: contacts('Openings pass', 'The camera passes a smaller hall that opens in the wall beside it', () => all().opening),
    rib: contacts('Ribs pass', 'The camera passes an arch of ribs of the hall around it', () => all().rib),
    crossing: contacts('Crossings', 'The camera passes under a lantern', () => all().crossing),
    doorway: contacts('Doorways', 'The camera enters a hall that is three times smaller', () => all().doorway),
  } };
}
