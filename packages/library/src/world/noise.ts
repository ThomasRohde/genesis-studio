/** Gradient noise for the processor, with integer hashes, so that every machine gets the same land. */
export type Noise2 = (x: number, y: number) => number;

const G = Array.from({ length: 16 }, (_, i) => { const a = ((i + 0.5) / 16) * Math.PI * 2; return [Math.cos(a) * 1.5, Math.sin(a) * 1.5] as const; });
const GX = Float64Array.from(G, (g) => g[0]), GY = Float64Array.from(G, (g) => g[1]);

export const hash2 = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** About −1 … 1. */
export const gradientNoise = (seed: number): Noise2 => (x, y) => {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const a = hash2(ix, iy, seed) & 15, b = hash2(ix + 1, iy, seed) & 15, c = hash2(ix, iy + 1, seed) & 15, d = hash2(ix + 1, iy + 1, seed) & 15;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const na = GX[a] * fx + GY[a] * fy, nb = GX[b] * (fx - 1) + GY[b] * fy, nc = GX[c] * fx + GY[c] * (fy - 1), nd = GX[d] * (fx - 1) + GY[d] * (fy - 1);
  return na + (nb - na) * u + (nc + (nd - nc) * u - na - (nb - na) * u) * v;
};

/** Octaves of noise, turned against each other so that no lattice shows. */
export const fbm = (seed: number, octaves: number, gain = 0.5): Noise2 => {
  const n = Array.from({ length: octaves }, (_, k) => gradientNoise(hash2(k, 77, seed)));
  let sum = 0; for (let k = 0; k < octaves; k++) sum += gain ** k;
  return (x, y) => {
    let s = 0, a = 1 / sum, px = x, py = y;
    for (let k = 0; k < octaves; k++) { s += n[k](px, py) * a; a *= gain; const q = 1.6 * px - 1.2 * py; py = 1.2 * px + 1.6 * py; px = q; }
    return s;
  };
};
