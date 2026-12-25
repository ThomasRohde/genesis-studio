/** Three times the pitch, in semitones: an octave and a pure fifth. The halls shrink by the same factor. */
export const THREE = 12 * Math.log2(3);
/** Eight notes that fill this distance. The ninth is the first again, one hall further down. */
const NOTES = [0, 2, 5, 7, 9, 12, 14, 17];
export const note = (n: number): number => NOTES[((n % 8) + 8) % 8] + THREE * Math.floor(n / 8);

/**
 * How loud a note is by its height alone, highest at `middle` and silent `reach` semitones away from it. Notes that rise
 * beyond the reach fade out while their copies fade in below, so a line can climb for ever and still come back to where it began.
 */
export const window = (pitch: number, middle: number, reach: number): number => { const x = (pitch - middle) / reach; return Math.abs(x) >= 1 ? 0 : Math.cos((Math.PI / 2) * x) ** 2; };
