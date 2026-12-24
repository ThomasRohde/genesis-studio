import { expect, test } from 'vitest';
import { nextShare, pace, STEP_LIMIT, type Trial } from '../src/sketch/pace.ts';

/** A pretend GPU: cost of all triangles, of all pixels, and of the compiler at the first drawing. */
const gpu = (all: { triangles?: number; pixels?: number; compile?: number }): { seen: number[]; measure: (t: Trial) => Promise<number> } => {
  const seen: number[] = []; let first = all.compile ?? 0;
  return { seen, measure: async (t) => { const ms = 1 + (all.triangles ?? 0) * t.triangles + (all.pixels ?? 0) * t.pixels * t.triangles; seen.push(ms); const now = ms + first; first = 0; return now; } };
};

test('a light sketch gets all its pixels at once, also when its compiler is slow', async () => {
  const g = gpu({ pixels: 12, compile: 900 });
  expect(await pace(g.measure, 100_000)).toBe(1); expect(g.seen.length).toBeLessThan(9);
});
test('a sketch that would take ten seconds per picture starts with few pixels, and no trial comes near a driver reset', async () => {
  const g = gpu({ pixels: 10_000 }), share = (await pace(g.measure, 2))!;
  expect(share * 10_000).toBeLessThan(STEP_LIMIT); expect(share).toBeGreaterThan(0); expect(Math.max(...g.seen)).toBeLessThan(STEP_LIMIT);
});
test('heavy triangles cannot be drawn coarser, so the sketch is refused early', async () => {
  const g = gpu({ triangles: 60_000 });
  expect(await pace(g.measure, 130_000)).toBeNull(); expect(Math.max(...g.seen)).toBeLessThan(STEP_LIMIT);
});
test('pixels follow the measured time and then settle', () => {
  expect(nextShare(1, 16, true)).toBe(1);
  for (const full of [300, 3000, 60_000]) for (const moving of [true, false]) {
    let share = 1 / 64, worst = 0; const seen: number[] = [];
    for (let i = 0; i < 30; i++) { worst = Math.max(worst, share * full); share = nextShare(share, share * full, moving); seen.push(share); }
    expect(worst).toBeLessThan(1000); expect(new Set(seen.slice(-10)).size).toBe(1);
  }
  expect(nextShare(1, 1000, true)).toBeLessThan(0.12);
  let share = 1; for (let i = 0; i < 20; i++) share = nextShare(share, 300, true);
  expect(share).toBe(1 / 36);
});
