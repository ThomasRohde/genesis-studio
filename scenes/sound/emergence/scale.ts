/** Notes above D. While the bodies only follow each other the music is minor, and the coral turns it to major. */
const LOOSE = [0, 3, 5, 7, 10], GROWN = [0, 2, 4, 7, 9];
const from = (notes: readonly number[], n: number): number => notes[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5);
export const loose = (n: number): number => from(LOOSE, n);
export const grown = (n: number): number => from(GROWN, n);
