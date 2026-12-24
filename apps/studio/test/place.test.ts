import { expect, test } from 'vitest';
import { linesOf } from '../src/ui/place.ts';

const text = 'one\ntwo\nthree\ntwo again\nfive';

test('a place is found by its text, also after lines moved', () => {
  expect(linesOf({ by: 'agent', find: 'three\ntwo' }, text)).toEqual({ from: 3, to: 4 });
  expect(linesOf({ by: 'agent', find: 'three', line: 1, to: 2 }, text)).toEqual({ from: 3, to: 4 });
  expect(linesOf({ by: 'agent', find: 'three', line: 1, to: 9 }, text)).toEqual({ from: 3, to: 5 });
});
test('without its text a place falls back to the line, and to nothing when there is none', () => {
  expect(linesOf({ by: 'person', find: 'gone', line: 2 }, text)).toEqual({ from: 2, to: 2 });
  expect(linesOf({ by: 'person', line: 4, to: 99 }, text)).toEqual({ from: 4, to: 5 });
  expect(linesOf({ by: 'person', line: 6 }, text)).toBeNull();
  expect(linesOf({ by: 'person', find: 'gone' }, text)).toBeNull();
  expect(linesOf({ by: 'person' }, text)).toBeNull();
});
