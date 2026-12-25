import { describe, expect, it } from 'vitest';
import { momentsOf, stopsTo, Strips } from '../src/ui/strip.ts';

const pictures = (n: number): ImageData[] => Array.from({ length: n }, () => ({}) as ImageData);

describe('the film strip', () => {
  it('shows the middle of each picture and never a moment after the last frame', () => {
    expect(momentsOf(4, 100, 400, { duration: 8, fps: 24 })).toEqual([1, 3, 5, 7]);
    const cut = momentsOf(4, 100, 310, { duration: 8, fps: 24 }); // the last picture is cut off at the edge
    expect(cut.at(-1)).toBeCloseTo(8 - 1 / 24); expect([...cut].sort((a, b) => a - b)).toEqual(cut);
  });
  it('lets a simulation stop often on its way, and end exactly where the picture is', () => {
    expect([...stopsTo(0, 0.6)]).toEqual([0.25, 0.5, 0.6]); expect([...stopsTo(2, 2.1)]).toEqual([2.1]); expect([...stopsTo(0, 0.5)]).toEqual([0.25, 0.5]);
  });
  it('keeps finished pictures until other code makes them, and only a few strips', () => {
    const a = {}, b = {}, s = new Strips(2), one = pictures(3);
    s.put('one', [a], one);
    expect(s.get('one', [a])).toBe(one); expect(s.get('one', [b])).toBeNull(); expect(s.get('one', [a, b])).toBeNull(); expect(s.get('two', [a])).toBeNull();
    s.put('two', [a], pictures(1)); s.put('three', [a], pictures(1));
    expect(s.get('one', [a])).toBeNull(); expect(s.get('three', [a])).not.toBeNull();
  });
});
