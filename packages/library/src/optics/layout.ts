import { bearing, direction, gather, placePrism, type Facet, type Flat, type Prism } from './spectrum-path.ts';

/** Heavy flint of the prism, like N-SF66. */
export const FLINT = { nd: 1.9229, abbe: 20.9 } as const;
export const VISIBLE = [408, 688] as const;

export interface LayoutParams { readonly apex: number; readonly mirrors: number; readonly reach: number; readonly fan: number; readonly prismX: number; readonly prismZ: number; readonly crystalX: number; readonly crystalZ: number; readonly rail: number }
export interface Layout {
  readonly prism: Prism; readonly facets: readonly Facet[]; readonly crystal: Flat;
  /** Where the beam of the lamp is divided, and the direction in which half of it goes on. */
  readonly splitter: Flat; readonly onward: Flat; readonly splitterNormal: number;
  /** Optical way from the splitter to the mirrors and to the crystal. */
  readonly toMirrors: number; readonly toCrystal: number;
}

/** Angle for `rotateY` that turns +Z into a direction in the plane of the table. */
export const yaw = (d: Flat): number => Math.atan2(d[0], d[1]);
export const DEFAULT_LAYOUT: LayoutParams = { apex: 57, mirrors: 36, reach: 545, fan: -4, prismX: -225, prismZ: 45, crystalX: 55, crystalZ: 185, rail: -255 };

/** Places everything that the white beam meets. The lamp shines along +X at z = `rail`. */
export function layOut(q: LayoutParams): Layout {
  const prism = placePrism({ at: [q.prismX, q.prismZ], out: (q.fan * Math.PI) / 180, apex: (q.apex * Math.PI) / 180, ...FLINT, depth: 19, height: 46, middle: 548 });
  const crystal: Flat = [q.crystalX, q.crystalZ], facets = gather(prism, q.mirrors, VISIBLE, crystal, q.reach);
  const lead = (prism.entry[1] - q.rail) / prism.incoming[1], splitter: Flat = [prism.entry[0] - prism.incoming[0] * lead, q.rail];
  const n: Flat = [prism.incoming[0] - 1, prism.incoming[1]], middle = facets[Math.floor(facets.length / 2)];
  const back = Math.hypot(middle.at[0] - crystal[0], middle.at[1] - crystal[1]);
  return { prism, facets, crystal, splitter, onward: [1, 0], splitterNormal: yaw(n), toMirrors: lead + middle.optical, toCrystal: lead + middle.optical + back };
}
export { bearing, direction };
