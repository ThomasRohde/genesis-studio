import type { Picture } from './image.ts';

/**
 * Finds a fine regular grid: a pattern that changes at every second pixel. The passes of the noise filter look at pixels
 * 1, 2, 4, 8 and 16 apart. When near neighbours are refused and distant ones are not, the odd and the even pixels are
 * smoothed apart from each other, and the difference between them stays as a grid.
 *
 * Real detail and noise have about as much of the finest pitch as of the pitches next to it. A grid has much more. So each
 * tile is transformed, and the power at the finest pitch is compared with the power around it.
 * Measured on about 400 frames: pictures without the filter reach 1.4 times, sharp raster previews 2.0, and the grids of
 * Emergence up to 7.5 times. Two of these, at 2.7 and 7.4 times, were enlarged and are plain to see.
 */
const TILE = 32, STEP = 16, N = TILE / 2, REACH = 6;
/** Tiles are pooled over squares of this many steps. One tile proves nothing, because noise alone often reaches five times its mean. */
const POOL = 7;
/** Excess of an area, and the share of the areas with visible grid, from which on a picture counts as faulty. */
export const EXCESS = 2.1, SHARE = 0.01;
/** Mean height of the waves, in steps of 255, below which an area does not count. The grids of Emergence start at 0.23. Areas from 0.10 to 0.15 looked like plain grain even when enlarged. */
export const HEIGHT = 0.2;

export interface Lattice {
  /** Share of the areas, 0 to 1, that show a grid. */
  readonly share: number;
  /** The strongest area: its corner and size in pixels, how many times stronger the finest pitch is, and the height of the waves in steps of 255. */
  readonly worst: { readonly x: number; readonly y: number; readonly size: number; readonly excess: number; readonly height: number };
  readonly areas: number;
  readonly ok: boolean;
}

interface Pitch { readonly peak: readonly [number, number]; readonly groups: readonly (readonly (readonly [number, number])[])[] }
/** Each group of neighbours is averaged on its own and the strongest counts, because an edge is strong in one direction only. */
const PITCHES: readonly Pitch[] = (() => {
  const near = (peak: readonly [number, number], lines: readonly (readonly [number, number])[]): Pitch => {
    const groups: [number, number][][] = [...lines.map(() => []), []];
    for (let v = -REACH; v <= REACH; v++) for (let u = -REACH; u <= REACH; u++) {
      const far = Math.hypot(u, v); if (far < 2.9 || far > REACH) continue;   // the window spreads a peak over two steps
      const line = lines.findIndex(([a, b]) => Math.abs(u * b - v * a) / Math.hypot(a, b) < 1.2);
      groups[line < 0 ? lines.length : line].push([peak[0] + u, peak[1] + v]);
    }
    // Sharp lines at an even distance have overtones, and one of them can fall on the finest pitch. Then the coarser pitches in the same direction are strong too.
    for (const [a, b] of lines.slice(0, 1)) { const far: [number, number][] = []; for (let k = REACH + 1; k <= N - 4; k++) for (const side of [-1, 0, 1]) far.push([peak[0] - a * k + b * side, peak[1] - b * k + a * side]); groups.push(far); }
    return { peak, groups };
  };
  return [near([N, 0], [[1, 0], [0, 1]]), near([0, N], [[0, 1], [1, 0]]), near([N, N], [[1, 1], [1, -1], [1, 0], [0, 1]])];
})();
/** Place in the half of the transform that is worked out. The other half mirrors it, because a picture has no imaginary part. */
const place = ([u, v]: readonly [number, number]): readonly [number, number] => { const a = (u + TILE) % TILE; return a > N ? [TILE - a, (2 * TILE - v) % TILE] : [a, (v + TILE) % TILE]; };
const COS = Float64Array.from({ length: TILE }, (_, i) => Math.cos((2 * Math.PI * i) / TILE)), SIN = Float64Array.from({ length: TILE }, (_, i) => Math.sin((2 * Math.PI * i) / TILE));
const HANN = Float64Array.from({ length: TILE }, (_, i) => 0.5 - 0.5 * COS[i]), HANN_SUM = (TILE / 2) ** 2;
/** Columns of the transform that are needed, and the rows needed in each. */
const NEEDED = (() => { const m = new Map<number, Set<number>>(); for (const p of PITCHES) for (const k of [p.peak, ...p.groups.flat()]) { const [u, v] = place(k); (m.get(u) ?? m.set(u, new Set()).get(u)!).add(v); } return [...m].map(([u, vs]) => [u, [...vs]] as const); })();
const SPOTS = PITCHES.map((p) => { const at = (k: readonly [number, number]): number => { const [u, v] = place(k); return v * TILE + u; }; return { peak: at(p.peak), groups: p.groups.map((g) => g.map(at)) }; });

export function findLattice(p: Picture): Lattice {
  const { width: w, height: h, rgba } = p, columns = Math.floor((w - TILE) / STEP) + 1, rows = Math.floor((h - TILE) / STEP) + 1;
  if (columns < POOL || rows < POOL) throw new Error(`a picture of ${w}×${h} is too small to look for a grid`);
  const grey = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) grey[i] = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
  const tiles = columns * rows, excess = PITCHES.map(() => new Float64Array(tiles)), power = PITCHES.map(() => new Float64Array(tiles));
  const spectrum = new Float64Array(TILE * TILE), wide = NEEDED.length, re = new Float64Array(wide * TILE), im = new Float64Array(wide * TILE);
  // The mean of a tile stays in. The window keeps it away from every pitch that is looked at.
  for (let c = 0; c < columns; c++) for (let r = 0; r < rows; r++) {
    // The lower half of the tile above is the upper half of this one.
    if (r > 0) { re.copyWithin(0, wide * STEP); im.copyWithin(0, wide * STEP); }
    for (let y = r > 0 ? TILE - STEP : 0; y < TILE; y++) {
      const from = (r * STEP + y) * w + c * STEP;
      for (let j = 0; j < wide; j++) { const u = NEEDED[j][0]; let a = 0, b = 0; for (let x = 0; x < TILE; x++) { const q = grey[from + x] * HANN[x], k = (u * x) % TILE; a += q * COS[k]; b -= q * SIN[k]; } re[y * wide + j] = a; im[y * wide + j] = b; }
    }
    for (let j = 0; j < wide; j++) { const [u, vs] = NEEDED[j]; for (const v of vs) {
      let a = 0, b = 0;
      for (let y = 0; y < TILE; y++) { const k = (v * y) % TILE, p = re[y * wide + j] * HANN[y], q = im[y * wide + j] * HANN[y]; a += p * COS[k] + q * SIN[k]; b += q * COS[k] - p * SIN[k]; }
      spectrum[v * TILE + u] = a * a + b * b;
    } }
    SPOTS.forEach(({ peak, groups }, d) => {
      let around = 0; for (const g of groups) { let e = 0; for (const k of g) e += spectrum[k]; around = Math.max(around, e / g.length); }
      const i = r * columns + c; excess[d][i] = Math.min(20, spectrum[peak] / (around + 1e-3)); power[d][i] = spectrum[peak];
    });
  }
  let found = 0, areas = 0, worst = { x: 0, y: 0, size: (POOL - 1) * STEP + TILE, excess: 0, height: 0 };
  for (let r = 0; r + POOL <= rows; r += 2) for (let c = 0; c + POOL <= columns; c += 2) {
    let most = 0, height = 0;
    PITCHES.forEach((_, d) => {
      let e = 0, s = 0; for (let y = 0; y < POOL; y++) for (let x = 0; x < POOL; x++) { const i = (r + y) * columns + c + x; e += excess[d][i]; s += power[d][i]; }
      e /= POOL * POOL; if (e > most) { most = e; height = Math.sqrt(s / (POOL * POOL)) / HANN_SUM; }
    });
    areas++;
    const seen = height > HEIGHT; if (seen && most > EXCESS) found++;
    if (seen && most > worst.excess) worst = { ...worst, x: c * STEP, y: r * STEP, excess: most, height };
  }
  const share = found / areas;
  return { share, worst, areas, ok: share <= SHARE };
}

export const describeLattice = (l: Lattice): string => `a grid at every second pixel in ${(l.share * 100).toFixed(0)}% of the picture, strongest around ${l.worst.x + l.worst.size / 2}, ${l.worst.y + l.worst.size / 2} (${l.worst.excess.toFixed(1)} times the pitches next to it)`;
