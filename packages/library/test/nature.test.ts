import { createRandom } from '@genesis/sdk';
import { expect, it } from 'vitest';
import { crowd, individuals } from '../src/nature.ts';

const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

it('individuals fill the row in order, each with its own width, and neighbours differ', () => {
  const row = individuals(createRandom(3), 24);
  expect(row).toEqual(individuals(createRandom(3), 24));
  expect(mean(row.map((o) => o.width))).toBeCloseTo(1, 9);
  let end = 0;
  for (const [i, o] of row.entries()) {
    expect(o.at - o.width / 48).toBeCloseTo(end, 9); end = o.at + o.width / 48;
    if (i) expect(o.build).not.toBe(row[i - 1].build);
    for (const x of [o.turn, o.phase, o.age]) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); }
    expect(Math.abs(o.tilt)).toBeLessThanOrEqual(1);
  }
  const widths = row.map((o) => o.width);
  expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(1.6);
  // A machine is even, and one more thing changes nothing in the looks of the others.
  expect(individuals(createRandom(3), 24, { uneven: 0 }).every((o) => Math.abs(o.width - 1) < 1e-9 && o.size === 1)).toBe(true);
  expect(individuals(createRandom(3), 25)[7].size).toBe(row[7].size);
});

it('a crowd keeps its distance, stays in its box, leaves the subject free and stands in groups', () => {
  const near = 1, all = crowd(createRandom(5), 90, { box: [40, 0, 40], near, keep: (x, _y, z) => (Math.hypot(x, z) < 5 ? 0 : 1) });
  expect(all.length).toBeGreaterThan(70);
  const nearest = all.map((a) => Math.min(...all.filter((b) => b !== a).map((b) => { const d = Math.hypot(a.x - b.x, a.z - b.z); expect(d).toBeGreaterThanOrEqual((near * (a.size + b.size)) / 2); return d; })));
  for (const a of all) { expect(a.y).toBe(0); expect(Math.max(Math.abs(a.x), Math.abs(a.z))).toBeLessThanOrEqual(20); expect(Math.hypot(a.x, a.z)).toBeGreaterThanOrEqual(5); }
  // Chance alone gives about half the mean distance of an even grid. Groups are nearer still.
  expect(mean(nearest)).toBeLessThan(0.5 * Math.sqrt(1600 / all.length));
});
