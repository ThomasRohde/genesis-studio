/** D major without its fourth and seventh, counted from the pitch of the body. */
const DAY = [0, 2, 4, 7, 9];
export const degree = (n: number): number => DAY[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5);
/** The same root in minor, for the storm. */
const NIGHT = [0, 3, 5, 7, 10];
export const dark = (n: number): number => NIGHT[((n % 5) + 5) % 5] + 12 * Math.floor(n / 5);
/** A number from 0 to 1 that looks like chance and is always the same for the same n. */
export const chance = (n: number): number => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
