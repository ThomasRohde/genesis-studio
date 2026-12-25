import { smoothstep } from '@genesis/sdk';
import { fbm, gradientNoise, hash2, type Noise2 } from '../world/noise.ts';

export const GROUNDS = ['sand', 'rock', 'snow', 'meadow', 'paper'] as const;
export type GroundKind = (typeof GROUNDS)[number];
export interface LandOptions {
  readonly kind: GroundKind;
  /** Height of the hills and distance between them, in metres. */
  readonly hills: number; readonly hillWidth: number;
  /** Radius of the level place in the middle, in metres. */
  readonly flat: number;
  /** Another number gives another land of the same kind. */
  readonly variant: number;
}
/** Side of one fold of the paper, in metres. */
export const foldOf = (o: Pick<LandOptions, 'hillWidth'>): number => o.hillWidth / 7;

/** Height of the land in metres at x, z in metres. It is exactly 0 in the level place. */
export function landOf(o: LandOptions): Noise2 {
  const seed = 9176 + o.variant * 7919, w = o.hillWidth, big = gradientNoise(seed), other = gradientNoise(seed + 1), fine = fbm(seed + 2, 5, 0.52), soft = fbm(seed + 3, 2, 0.35);
  // Hills rise around the middle. They stay low in front, at +z, where the camera stands, so that none stands in the way.
  const rise = (x: number, z: number): number => { const r = Math.hypot(x, z); return r <= o.flat ? 0 : o.hills * smoothstep(o.flat, o.flat + w * 0.75, r) * (1 - 0.86 * smoothstep(-0.15, 0.55, z / r)); };
  const shapes: Record<GroundKind, Noise2> = {
    sand: (x, z) => {
      // Dunes: long crests across the wind, with a gentle side and a steep one.
      const crest = (u: number): number => { const bend = other(u * 0.35, z / w * 0.35) * 0.9, n = big(u + bend, z / w * 0.42 + 3.7); return (1 - Math.min(1, Math.abs(n) * 1.25)) ** 1.7; };
      const u = x / w * 0.95 + z / w * 0.35; return crest(u + 0.22 * crest(u)) * 0.92 + 0.12 * soft(x / w * 2.1, z / w * 2.1);
    },
    rock: (x, z) => {
      let s = 0, a = 0.56, f = 0.85 / w; for (let k = 0; k < 6; k++) { s += a * (1 - Math.abs((k % 2 ? other : big)(x * f + k * 3.1, z * f - k * 5.3)) * 1.5) ** 2; a *= 0.46; f *= 2.13; }
      // Beds of stone wear into steps.
      const bed = s * 6.5, i = Math.floor(bed), step = (i + smoothstep(0.25, 0.95, bed - i)) / 6.5; return s * 0.45 + step * 0.55 - 0.15 + 0.06 * fine(x / w * 5, z / w * 5);
    },
    snow: (x, z) => 0.5 + 0.62 * soft(x / w * 0.85 + 0.3 * big(x / w, z / w), z / w * 0.85) + 0.07 * big(x / w * 3.3, z / w * 1.2),
    meadow: (x, z) => 0.42 + 0.66 * soft(x / w * 0.8, z / w * 0.8) + 0.05 * fine(x / w * 3, z / w * 3),
    paper: () => 0,
  };
  if (o.kind !== 'paper') { const shape = shapes[o.kind]; return (x, z) => { const up = rise(x, z); return up === 0 ? 0 : up * shape(x, z); }; }
  // Folded paper: triangles between the corners of a grid, and every corner has a height of its own.
  const c = foldOf(o), corner = (i: number, j: number): number => { const x = i * c, z = j * c; return Math.hypot(x, z) < o.flat + c * 1.5 ? 0 : rise(x, z) * ((hash2(i, j, seed) >>> 8) / 0xffffff) * 1.15; };
  return (x, z) => {
    const i = Math.floor(x / c), j = Math.floor(z / c), u = x / c - i, v = z / c - j, a = corner(i, j), d = corner(i + 1, j + 1), up = foldsUp(i, j);
    if (up) return u > v ? a + (corner(i + 1, j) - a) * u + (d - corner(i + 1, j)) * v : a + (corner(i, j + 1) - a) * v + (d - corner(i, j + 1)) * u;
    const b = corner(i + 1, j), e = corner(i, j + 1); return u + v < 1 ? a + (b - a) * u + (e - a) * v : d + (e - d) * (1 - u) + (b - d) * (1 - v);
  };
}
/** Which way the square of paper folds. They alternate, as in a real sheet. */
export const foldsUp = (i: number, j: number): boolean => ((i + j) & 1) === 0;
