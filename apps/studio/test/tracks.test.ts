import { describe, expect, it } from 'vitest';
import { ease, easeRange, type EaseCurve, type Keyframe } from '@genesis/sdk';
import { addKey, fitEase, handlesOf, HANDLES, moveHandle, moveKeys, shiftKeys, ticks } from '../src/ui/tracks.ts';

const keys: Keyframe[] = [{ t: 0, value: 0 }, { t: 1, value: 5 }, { t: 2, value: 8 }, { t: 4, value: 2 }];
const time = { fps: 24, duration: 4 }, limits = { min: 0, max: 10, whole: false };

describe('moving keys', () => {
  it('keeps keys on the grid, in order and in range', () => {
    const one = moveKeys(keys, new Set([1]), { dt: 5, dv: 100, part: 0 }, time, limits);
    expect(one[1].t).toBeCloseTo(2 - 1 / 24, 9); expect(one[1].value).toBe(10);
    const back = moveKeys(keys, new Set([1]), { dt: -5, dv: -100, part: 0 }, time, limits);
    expect(back[1].t).toBeCloseTo(1 / 24, 9); expect(back[1].value).toBe(0);
    expect(moveKeys(keys, new Set([1]), { dt: 0.03, dv: 0, part: 0 }, time, limits)[1].t * 24).toBeCloseTo(25, 9);
  });
  it('moves a group without changing its shape', () => {
    const g = moveKeys(keys, new Set([1, 2]), { dt: 9, dv: 9, part: 0 }, time, limits);
    expect(g[2].t).toBeCloseTo(4 - 1 / 24, 9); expect(g[2].t - g[1].t).toBeCloseTo(1, 9);
    expect(g[2].value).toBe(10); expect(g[1].value).toBe(7);
    expect(g[0]).toBe(keys[0]); expect(g[3]).toBe(keys[3]);
  });
  it('moves one part of a vector and rounds whole numbers', () => {
    const v: Keyframe[] = [{ t: 0, value: [1, 2, 3] }, { t: 1, value: [1, 2, 3] }];
    expect(moveKeys(v, new Set([0]), { dt: 0, dv: 2, part: 1 }, time, limits)[0].value).toEqual([1, 4, 3]);
    expect(moveKeys(keys, new Set([1]), { dt: 0, dv: 1.4, part: 0 }, time, { ...limits, whole: true })[1].value).toBe(6);
  });
});

describe('handles', () => {
  it('match the named eases', () => {
    for (const name of ['linear', 'in', 'out', 'smooth'] as const) for (let x = 0; x <= 1; x += 0.05) expect(Math.abs(ease(HANDLES[name], x) - ease(name, x))).toBeLessThan(name === 'smooth' ? 0.01 : 1e-9);
    expect(handlesOf('hold')).toBeNull();
  });
  it('are pulled in before the curve leaves the range', () => {
    const wild: EaseCurve = [0.3, -4, 0.7, 5], e = fitEase(wild, 1, 9, limits) as EaseCurve, r = easeRange(e);
    expect(1 + 8 * r[0]).toBeGreaterThanOrEqual(0); expect(1 + 8 * r[1]).toBeLessThanOrEqual(10);
    expect(1 + 8 * r[1]).toBeGreaterThan(9.5);
    expect(fitEase([0.3, 0, 0.7, 1], 0, 10, limits)).toEqual([0.3, 0, 0.7, 1]);
    const moved = moveKeys([{ t: 0, value: 4, ease: [0.3, -0.5, 0.7, 1.5] }, { t: 1, value: 6 }], new Set([1]), { dt: 0, dv: 4, part: 0 }, time, limits);
    expect(4 + 6 * easeRange(moved[0].ease!)[1]).toBeLessThanOrEqual(10);
  });
  it('turn a named ease into a curve when dragged', () => {
    expect(moveHandle(keys, 0, 0, 2, 0.25, limits)[0].ease).toEqual([1, 0.25, 0.505, 1]);
    expect(moveHandle([{ t: 0, value: 0, ease: 'hold' }, { t: 1, value: 1 }], 0, 0, 0.5, 0.5, limits)[0].ease).toBe('hold');
  });
});

it('adds a key once per frame', () => {
  const a = addKey(keys, 1.51, 6, 24);
  expect(a.index).toBe(2); expect(a.keys).toHaveLength(5);
  expect(addKey(a.keys, 1.5, 1, 24)).toMatchObject({ index: 2, keys: a.keys });
});
it('labels axes with round numbers', () => {
  expect(ticks(0, 24, 6)).toEqual([0, 5, 10, 15, 20]);
  expect(ticks(-0.31, 0.29, 4)).toEqual([-0.2, 0, 0.2]);
  expect(ticks(3, 3, 5)).toEqual([]);
});

describe('moving a whole animation', () => {
  it('goes by the change at this moment, keeps its shape and stops at the limits', () => {
    expect(shiftKeys(keys, 5, 6, time, limits).map((k) => k.value)).toEqual([1, 6, 9, 3]);
    expect(shiftKeys(keys, 5, 10, time, limits).map((k) => k.value)).toEqual([2, 7, 10, 4]);
    expect(shiftKeys(keys, 5, 6, time, limits).map((k) => k.t)).toEqual([0, 1, 2, 4]);
  });
  it('moves each part of a vector', () => {
    const v: Keyframe[] = [{ t: 0, value: [0, 1, 2] }, { t: 1, value: [3, 4, 5] }];
    expect(shiftKeys(v, [0, 1, 2], [1, 1, 0], time, { min: -10, max: 10, whole: false }).map((k) => k.value)).toEqual([[1, 1, 0], [4, 4, 3]]);
  });
});
