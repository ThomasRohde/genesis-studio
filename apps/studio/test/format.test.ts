import { expect, test } from 'vitest';
import { formatOf, formatsFor, nextFormat, ratioOf } from '../src/ui/format.ts';

const wide: { name: string; aspect?: readonly [number, number] } = { name: 'wide' }, tall = { name: 'tall', aspect: [9, 16] as const };

test('a scene without an aspect is 16:9, and pixel sizes find the common shape', () => {
  expect([formatOf(wide), formatOf(tall), formatOf({ aspect: [1080, 1350] }), formatOf({ aspect: [2390, 1000] })]).toEqual(['16:9', '9:16', '4:5', '2.39:1']);
});
test('an unusual shape is offered beside the common ones, with its true ratio', () => {
  const odd = { aspect: [3, 2] as const };
  expect(formatOf(odd)).toBe('3:2'); expect(ratioOf('3:2')).toBe(1.5); expect(formatsFor(odd)).toContain('3:2'); expect(formatsFor(tall)).toHaveLength(5);
  expect(ratioOf('nonsense')).toBeCloseTo(16 / 9);
});
test('opening a scene takes its shape, and otherwise the choice of the person stays', () => {
  expect(nextFormat('16:9', wide, tall)).toBe('9:16');
  expect(nextFormat('9:16', tall, wide)).toBe('16:9');
  expect(nextFormat('1:1', wide, { name: 'other' })).toBe('1:1');
  expect(nextFormat('1:1', tall, { ...tall })).toBe('1:1');
  expect(nextFormat('1:1', tall, { ...tall, name: 'tall two' })).toBe('9:16');
});
