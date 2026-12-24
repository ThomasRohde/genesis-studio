import { refractiveIndex } from '@genesis/sdk';

/** Directions and points in the plane of the beams: [x, z]. */
export type Flat = readonly [number, number];
const add = (a: Flat, b: Flat, k = 1): Flat => [a[0] + b[0] * k, a[1] + b[1] * k];
const dot = (a: Flat, b: Flat): number => a[0] * b[0] + a[1] * b[1];
const unit = (a: Flat): Flat => { const l = Math.hypot(a[0], a[1]); return [a[0] / l, a[1] / l]; };
export const direction = (angle: number): Flat => [Math.cos(angle), Math.sin(angle)];
export const bearing = (d: Flat): number => Math.atan2(d[1], d[0]);

/** Bends d at a face whose normal n points against it. Null means total reflection. */
export function bend(d: Flat, n: Flat, ratio: number): Flat | null {
  const c = -dot(d, n), k = 1 - ratio * ratio * (1 - c * c);
  return k < 0 ? null : unit([ratio * d[0] + (ratio * c - Math.sqrt(k)) * n[0], ratio * d[1] + (ratio * c - Math.sqrt(k)) * n[1]]);
}

export interface PrismSpec {
  /** Middle of the way through the glass, for the wavelength that crosses symmetrically. */
  readonly at: Flat;
  /** Where that wavelength leaves to, in radians. */
  readonly out: number;
  readonly apex: number;
  readonly nd: number; readonly abbe: number;
  /** Way from the apex to `at`, and height of the triangle. */
  readonly depth: number; readonly height: number;
  readonly middle: number;
}
export interface Ray { readonly from: Flat; readonly dir: Flat; /** Optical length from the plane where the light enters the glass. */ readonly optical: number }
export interface Prism { readonly corners: readonly [Flat, Flat, Flat]; readonly entry: Flat; readonly incoming: Flat; /** Where the light goes that the first face reflects. */ readonly glance: Flat; trace(lambda: number): Ray }

/** A prism in the position of least deviation for `middle`. Light arrives along `incoming` at `entry`. */
export function placePrism(s: PrismSpec): Prism {
  const n = refractiveIndex(s.nd, s.abbe, s.middle), turn = 2 * Math.asin(n * Math.sin(s.apex / 2)) - s.apex;
  const incoming = direction(s.out + turn), inside = direction(s.out + turn / 2), up = direction(s.out + turn / 2 + Math.PI / 2);
  const tip = add(s.at, up, s.depth), foot = add(tip, up, -s.height), half = s.height * Math.tan(s.apex / 2), left = add(foot, inside, -half), right = add(foot, inside, half);
  const outward = (a: Flat, b: Flat): Flat => { const e = unit(add(b, a, -1)), m: Flat = [e[1], -e[0]]; return dot(m, add(s.at, a, -1)) > 0 ? [-m[0], -m[1]] : m; };
  const n1 = outward(tip, left), n2 = outward(tip, right), entry = add(s.at, inside, -s.depth * Math.tan(s.apex / 2));
  return {
    corners: [tip, left, right], entry, incoming, glance: add(incoming, n1, -2 * dot(incoming, n1)),
    trace(lambda) {
      const k = refractiveIndex(s.nd, s.abbe, lambda), d = bend(incoming, n1, 1 / k);
      if (!d) throw new RangeError('light cannot enter the prism');
      const t = dot(add(tip, entry, -1), n2) / dot(d, n2), from = add(entry, d, t), dir = bend(d, [-n2[0], -n2[1]], k);
      if (!dir) throw new RangeError(`the prism reflects ${lambda} nm totally. Use a smaller apex angle`);
      return { from, dir, optical: k * t };
    },
  };
}

export interface Facet { readonly lambda: number; readonly at: Flat; readonly normal: Flat; readonly width: number; /** Optical length from the prism's entry to the mirror. */ readonly optical: number }

/**
 * Flat mirrors that send every colour to one point. Each stands where the whole optical way from the entry of the prism
 * to that point has the same length, so that a pulse of white light falls apart into colours and is whole again when they
 * meet. For light from a single point the mirrors stand on an ellipse. The delay inside the glass moves them a little.
 */
export function gather(prism: Prism, count: number, range: readonly [number, number], goal: Flat, reach: number): Facet[] {
  const ends = range.map((l) => bearing(prism.trace(l).dir)) as [number, number];
  const middle = prism.trace((range[0] + range[1]) / 2), first = add(middle.from, middle.dir, reach), whole = middle.optical + reach + Math.hypot(goal[0] - first[0], goal[1] - first[1]);
  const place = (share: number): Omit<Facet, 'width'> => {
    const want = ends[0] + (ends[1] - ends[0]) * share, sign = Math.sign(ends[1] - ends[0]);
    let lo = range[0], hi = range[1];
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if ((bearing(prism.trace(m).dir) - want) * sign < 0) lo = m; else hi = m; }
    const lambda = (lo + hi) / 2, r = prism.trace(lambda), left = whole - r.optical, q = add(r.from, goal, -1);
    const t = (left * left - dot(q, q)) / (2 * (left + dot(q, r.dir))), at = add(r.from, r.dir, t);
    return { lambda, at, normal: unit(add(unit(add(goal, at, -1)), r.dir, -1)), optical: r.optical + t };
  };
  return Array.from({ length: count }, (_, i) => {
    const m = place((i + 0.5) / count), a = place(i / count).at, b = place((i + 1) / count).at, along: Flat = [-m.normal[1], m.normal[0]];
    return { ...m, width: Math.abs(dot(add(b, a, -1), along)) };
  });
}
