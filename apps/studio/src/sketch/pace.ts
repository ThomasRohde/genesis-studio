/**
 * How much of a sketch the GPU may draw at once. A GPU cannot be interrupted, and Windows resets its driver after about
 * 2 seconds, for every program that uses the card. So a new sketch starts with a few triangles and pixels, and each step
 * is at most eight times the last one. A heavy sketch gets fewer pixels, and one that is too heavy even then is refused.
 */

/** Longest time in ms that a trial may expect for its next step. */
export const STEP_LIMIT = 500;
/** Time in ms that a picture may take while it moves, and when it stands still. */
export const MOVING = 120, STILL = 400;
const GROWTH = 8, LEAST = 1 / 512, READABLE = 1 / 36;

export interface Trial { /** Share of the triangles. */ readonly triangles: number; /** Share of the pixels. */ readonly pixels: number }
/** Measures a new sketch in growing steps. Returns the share of the pixels to start with, or null when it is too heavy. */
export async function pace(measure: (t: Trial) => Promise<number>, triangles: number): Promise<number | null> {
  // The first drawing also waits for the compiler, so a slow one counts only when it is slow twice.
  const cost = async (t: Trial): Promise<number> => { const ms = await measure(t); return ms * GROWTH > STEP_LIMIT ? Math.min(ms, await measure(t)) : ms; };
  let ms = 0;
  for (let part = triangles < 3000 ? 1 : LEAST; ; part = Math.min(1, part * GROWTH)) {
    ms = await cost({ triangles: part, pixels: LEAST });
    if (part === 1) break;
    if (ms * GROWTH > STEP_LIMIT) return null;
  }
  // A long loop takes its time even for one pixel, so from the second step on only the difference grows.
  for (let pixels = LEAST, next = ms * GROWTH; ; pixels *= GROWTH) {
    if (next > STEP_LIMIT) return ms > STEP_LIMIT ? null : pixels;
    if (pixels * GROWTH >= 1) return 1;
    const last = ms;
    ms = await cost({ triangles: 1, pixels: pixels * GROWTH }); next = ms * 1.5 + Math.max(0, ms - last) * GROWTH;
  }
}
/** The share of the pixels for the next picture, from the time of the last one. */
export function nextShare(share: number, ms: number, moving: boolean): number {
  const goal = moving ? MOVING : STILL;
  // Fewer pixels do not help a sketch whose triangles are the heavy part, so the picture stays readable unless it has to be saved.
  if (ms > goal * 1.5) return Math.max(ms > STEP_LIMIT ? LEAST : Math.min(share, READABLE), share * (goal / ms) * 0.9);
  const growth = Math.min(GROWTH, goal / Math.max(ms, 1) / 1.25);
  return share < 1 && growth > 1.1 ? Math.min(1, share * growth) : share;
}
