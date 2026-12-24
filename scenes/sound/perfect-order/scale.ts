/** Five notes that never clash, counted upwards from the pitch of the body. */
const FIVE = [0, 2, 4, 7, 9];
export const degree = (n: number): number => 12 * Math.floor(n / 5) + FIVE[((n % 5) + 5) % 5];

/** A run of notes that is spread evenly over a movement. The first falls on its start and the last on its end. */
export const run = (count: number, seconds: number, note: (k: number, u: number) => { pitch: number; level: number }): { pitch: number; level: number; after: number }[] =>
  Array.from({ length: count }, (_, k) => { const u = k / (count - 1); return { ...note(k, u), after: u * seconds }; });
