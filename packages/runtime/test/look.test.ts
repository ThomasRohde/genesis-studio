import { describe, expect, it } from 'vitest';
import { sizeWithin } from '../src/look.ts';

describe('the size of a picture that has little time', () => {
  const asked = { width: 1280, height: 720, samples: 48 };
  it('stays when enough samples fit', () => expect(sizeWithin(asked, 500, 8000)).toEqual({ width: 1280, height: 720 }));
  it('stays when all of the few samples that were asked for fit', () => expect(sizeWithin({ ...asked, samples: 4 }, 2000, 8000)).toEqual({ width: 1280, height: 720 }));
  it('shrinks until enough samples fit, and keeps the shape', () => {
    const s = sizeWithin(asked, 1000, 8000), share = (s.width * s.height) / (1280 * 720);
    expect(16 * 1000 * share).toBeLessThan(8000 * 1.01);
    expect(share).toBeGreaterThan(0.49);
    expect(s.width / s.height).toBeCloseTo(16 / 9, 1);
  });
  it('does not become too small to see anything', () => expect(sizeWithin(asked, 1e6, 8000)).toEqual({ width: 480, height: 270 }));
  it('never becomes larger than asked', () => {
    expect(sizeWithin({ width: 320, height: 180, samples: 48 }, 1e6, 8000)).toEqual({ width: 320, height: 180 });
    expect(sizeWithin({ width: 2000, height: 11, samples: 48 }, 1e6, 8000)).toEqual({ width: 480, height: 11 });
  });
});
