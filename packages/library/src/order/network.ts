import type { Random } from '@genesis/sdk';

/**
 * A sorting network on a square of 2^bits × 2^bits cells. Every stage compares each cell with the one 2^b cells away along
 * one axis, for all pairs at once, and exchanges those that are the wrong way round. The disorder is made by the same
 * exchanges in the opposite order, decided by coin flips, so 2 × bits stages always bring every piece home.
 *
 * Exchanged pieces travel half a circle about the middle of their pair, one over the plane and one under it. All pairs of
 * a line turn together, so two pieces are never closer than one cell while they move:
 *   two that travel the same way keep their distance, a whole number of cells ≥ 1;
 *   two that travel opposite ways are |k + 2r·e^iθ| ≥ 2r − |k| ≥ 1 apart, because partners are 2r cells apart and |k| < 2r;
 *   one that travels stays on a circle of radius r whose middle is a whole or half number of cells from every resting piece,
 *   and the nearest point of that circle is again at least one cell away.
 */
export interface Stage { readonly axis: 0 | 1; readonly distance: number }
export interface Network {
  readonly side: number;
  /** 4 × bits stages: the first half sorts, the second half disturbs again. */
  readonly stages: readonly Stage[];
  /** cells[k][piece] is the cell before stage k. A piece carries the number of its home cell. The last entry equals the first. */
  readonly cells: readonly Uint16Array[];
}

/**
 * Who trades places when the order dissolves. `coins` lets chance decide for every pair. `tiles` lets it decide for whole
 * tiles, as large as the way that they travel. `weave` leaves nothing to chance: whole lines move, and the number of a line
 * says in which stages. The longest way is taken by every second line, the next by every second pair of lines and so on. The
 * short ways are again taken by every second line, so that neighbours interlock and the colours blend instead of forming
 * blocks. Half of all pieces rest in every stage.
 */
export type Disorder = 'coins' | 'tiles' | 'weave';

/** Moves the whole population one stage on. `swap` answers for the lower cell of a pair. */
function exchange(at: Uint16Array, axis: 0 | 1, bit: number, bits: number, swap: (cell: number, pieceLow: number, pieceHigh: number) => boolean): Uint16Array {
  const mask = 1 << (bit + axis * bits), piece = new Uint16Array(at.length), out = at.slice();
  at.forEach((c, q) => { piece[c] = q; });
  for (let c = 0; c < at.length; c++) {
    if (c & mask) continue;
    const low = piece[c], high = piece[c | mask];
    if (swap(c, low, high)) { out[low] = c | mask; out[high] = c; }
  }
  return out;
}

export function sortingNetwork(bits: number, random: Random, disorder: Disorder = 'coins'): Network {
  const side = 1 << bits, count = side * side, home = Uint16Array.from({ length: count }, (_, i) => i);
  const disturb: Uint16Array[] = [home], down: Stage[] = [];
  for (let bit = 0; bit < bits; bit++) for (const axis of [0, 1] as const) {
    // A pair and its neighbour pair along the other axis flip the same coin. That lets the two axes of a scale trade places.
    const r = random.stream(`coins ${axis} ${bit}`), coins = Uint8Array.from({ length: count }, () => (r.next() < 0.5 ? 1 : 0)), other = 1 << (bit + (1 - axis) * bits);
    // The largest tiles are the whole sheet, and there the coin must fall for a trade. A line may not ask the digit that its
    // neighbour pair differs in, so the shortest way asks the second digit.
    const tile = ~(((1 << bit) - 1) * (1 + side)) & ~other, mirrored = bits - 1 - bit, digit = mirrored < bit ? mirrored : bit === 0 ? 1 : 0, line = 1 << (digit + (1 - axis) * bits);
    const trades = disorder === 'coins' ? (c: number) => coins[c & ~other] === 1 : disorder === 'tiles' ? (c: number) => bit === bits - 1 || coins[c & tile] === 1 : (c: number) => (c & line) !== 0;
    disturb.push(exchange(disturb[disturb.length - 1], axis, bit, bits, trades));
    down.push({ axis, distance: 1 << bit });
  }
  const sort: Uint16Array[] = [disturb[disturb.length - 1]], up: Stage[] = [];
  for (let bit = bits - 1; bit >= 0; bit--) for (const axis of [0, 1] as const) {
    const mask = 1 << (bit + axis * bits);
    // The only question that a comparator asks: does the piece in the lower cell belong further on?
    sort.push(exchange(sort[sort.length - 1], axis, bit, bits, (_c, low, high) => (low & mask) > (high & mask)));
    up.push({ axis, distance: 1 << bit });
  }
  if (sort[sort.length - 1].some((c, i) => c !== i)) throw new Error('the network does not sort its own disorder');
  return { side, stages: [...up, ...down], cells: [...sort, ...disturb.slice(1)] };
}
