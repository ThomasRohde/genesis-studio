import { expect, it } from 'vitest';
import { numberFrom } from '../src/ui/parts.tsx';

it('reads a typed number inside its limits, and leaves the value alone when it is none', () => {
  expect([numberFrom('41', 0, 100), numberFrom(' 1e1 ', 0, 100), numberFrom('-5', 0, 100), numberFrom('900', 0, 100), numberFrom('2.6', 0, 9, true)]).toEqual([41, 10, 0, 100, 3]);
  expect(['', '  ', 'x', '1,5', 'Infinity'].map((t) => numberFrom(t, 0, 100))).toEqual([null, null, null, null, null]);
});
