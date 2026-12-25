import { expect, test } from 'vitest';
import { isOrder, ORDERS, Presses } from '../src/orders.ts';

test('one press allows one order', () => {
  const p = new Presses();
  expect(p.take(0)).toBe(false);
  p.see({ type: 'mouseDown' }, 100); p.see({ type: 'mouseUp' }, 200);
  expect(p.take(210)).toBe(true); expect(p.take(211)).toBe(false);
  p.see({ type: 'mouseUp' }, 220); expect(p.take(221)).toBe(false);
});
test('a press is old after a second, counted from letting go', () => {
  const p = new Presses();
  p.see({ type: 'mouseDown' }, 0); expect(p.take(1001)).toBe(false);
  p.see({ type: 'mouseUp' }, 5000); expect(p.take(5900)).toBe(true);
});
test('moving, scrolling and a key that is held down allow nothing', () => {
  const p = new Presses();
  p.see({ type: 'mouseMove' }, 0); p.see({ type: 'mouseWheel' }, 0); expect(p.take(1)).toBe(false);
  p.see({ type: 'rawKeyDown' }, 10); expect(p.take(11)).toBe(true);
  p.see({ type: 'rawKeyDown', modifiers: ['isAutoRepeat'] }, 40); expect(p.take(41)).toBe(false);
});
test('only names of the list are orders', () => {
  expect(ORDERS.every(isOrder)).toBe(true);
  for (const x of ['', 'updates.off', 'folder.open C:/', 'constructor', null, 1, ['quit']]) expect(isOrder(x)).toBe(false);
});
