import type { Random } from '@genesis/sdk';

/** What makes one of many differ from the others. Use what fits, and scale it: the numbers are shares, not units. */
export interface Individual {
  readonly index: number;
  /** Middle of its place along a row or a ring, from 0 to 1. The places are not equally wide. */
  readonly at: number;
  /** Width of its place. 1 is the mean. */
  readonly width: number;
  /** Its size, 1 is the mean. Few are large, many are small. */
  readonly size: number;
  /** Length against thickness, 1 is the mean. */
  readonly stretch: number;
  /** From -1 to 1, mostly near 0. Times 15° for posts, 40° for grass. */
  readonly tilt: number;
  /** From 0 to 1, for the turn round its own axis. */
  readonly turn: number;
  /** From 0 to 1, for the time at which it begins to move. */
  readonly phase: number;
  /** 0 is new, 1 is old: more wear, darker, bent, open. */
  readonly age: number;
  /** Which of the different builds it has. Two neighbours never have the same one, if there are at least two. */
  readonly build: number;
}
export interface Uneven {
  /** 0 is a machine, 0.3 is grown or made by hand, 0.6 is wild. */
  readonly uneven?: number;
  /** How many different builds there are. */
  readonly builds?: number;
}
const bell = (r: Random): number => Math.max(-2, Math.min(2, r.gaussian()));

/**
 * One of each of `count` things in a row or a ring: folds, ribs, planks, petals, posts, books. Each has its own stream of chance,
 * so another count does not change how the first ones look.
 */
export function individuals(random: Random, count: number, { uneven = 0.3, builds = 3 }: Uneven = {}): Individual[] {
  const one = Array.from({ length: count }, (_, i) => random.stream(`individual ${i}`)), gap = one.map((r) => Math.exp(uneven * bell(r))), sum = gap.reduce((a, b) => a + b, 0);
  let from = 0, before = -1;
  return one.map((r, index) => {
    const share = gap[index] / sum, at = from + share / 2; from += share;
    const age = Math.min(1, Math.max(0, 0.5 + uneven * bell(r))), size = Math.exp(uneven * 0.8 * bell(r)), stretch = Math.exp(uneven * 0.5 * bell(r)), tilt = (Math.min(1, uneven / 0.3) * bell(r)) / 2;
    let build = r.int(0, Math.max(0, builds - 1)); if (build === before && builds > 1) build = (build + 1) % builds; before = build;
    return { index, at, width: share * count, size, stretch, tilt, turn: r.next(), phase: r.next(), age, build };
  });
}

export interface Crowd extends Uneven {
  /** Width, height and depth of the box round the middle that they stand or float in. Height 0 is a crowd on the ground. */
  readonly box: readonly [number, number, number];
  /** Least distance between two of the mean size. */
  readonly near: number;
  /** How strongly they stand together, from 0 (spread by chance) to 1 (only in groups). */
  readonly groups?: number;
  /** How welcome a place is, from 0 to 1. Keeps the subject and the view to it free. */
  readonly keep?: (x: number, y: number, z: number) => number;
}
export interface Placed extends Individual { readonly x: number; readonly y: number; readonly z: number }

/**
 * A swarm, a wood, stones, people: groups, single ones and empty places between them, as in nature. It gives fewer than `count`
 * where there is no room for more.
 */
export function crowd(random: Random, count: number, { box, near, groups = 0.65, keep, ...rest }: Crowd): Placed[] {
  const r = random.stream('crowd'), all: Placed[] = [], n = Math.max(1, Math.round(count / 7)), inside = (v: number, i: number): boolean => Math.abs(v) <= box[i] / 2;
  const spot = (): number[] => box.map((b) => (b ? r.range(-0.5, 0.5) * b : 0)), hearts = Array.from({ length: n }, () => ({ at: spot(), wide: r.range(0.5, 1.6), weight: r.range(0.3, 1.7) })), heavy = hearts.reduce((a, h) => a + h.weight, 0);
  // A group of seven fills about this much of the box when all stand at their least distance.
  const reach = near * 1.5;
  for (const one of individuals(random, count, rest)) for (let k = 0; k < 40; k++) {
    let pick = r.next() * heavy; const heart = hearts.find((h) => (pick -= h.weight) <= 0) ?? hearts[0], away = heart.wide * reach * (1 + k / 20);
    const p = r.next() < groups ? heart.at.map((v, i) => (box[i] ? v + away * bell(r) : 0)) : spot();
    if (!p.every(inside) || (keep && r.next() > keep(p[0], p[1], p[2]))) continue;
    if (all.some((o) => Math.hypot(o.x - p[0], o.y - p[1], o.z - p[2]) < (near * (o.size + one.size)) / 2)) continue;
    all.push({ ...one, x: p[0], y: p[1], z: p[2] }); break;
  }
  return all;
}

/**
 * The same for a finish or a traced shape in WGSL. `fn <id>_uneven(u: f32, count: f32, uneven: f32, seed: f32) -> vec3f` divides
 * u from 0 to 1 into `count` places that are not equally wide, and closes round a ring. x is the number of the place, y runs from
 * 0 to 1 across it, and z is its width, where 1 is the mean. `fn <id>_own(n: f32, seed: f32) -> f32` is a number from 0 to 1 that
 * belongs to place n: use it for its length, colour or strength.
 */
export const unevenWgsl = (id: string): string => /* wgsl */ `
fn ${id}_own(n: f32, seed: f32) -> f32 {
  var h = bitcast<u32>(i32(round(n))) * 0x9e3779b1u + bitcast<u32>(seed) * 0x85ebca6bu;
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h = h ^ (h >> 15u);
  return f32(h >> 8u) / 16777216.0;
}
fn ${id}_edge(k: f32, count: f32, uneven: f32, seed: f32) -> f32 {
  return k + min(uneven * 2.2, 0.95) * (${id}_own(k - count * floor(k / count), seed) - 0.5);
}
fn ${id}_uneven(u: f32, count: f32, uneven: f32, seed: f32) -> vec3f {
  let x = fract(u) * count; var k = floor(x);
  if (x < ${id}_edge(k, count, uneven, seed)) { k -= 1.0; } else if (x >= ${id}_edge(k + 1.0, count, uneven, seed)) { k += 1.0; }
  let a = ${id}_edge(k, count, uneven, seed); let b = ${id}_edge(k + 1.0, count, uneven, seed);
  return vec3f(k - count * floor(k / count), clamp((x - a) / max(b - a, 1e-4), 0.0, 1.0), b - a);
}`;
