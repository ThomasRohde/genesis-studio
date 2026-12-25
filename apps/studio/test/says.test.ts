import { expect, it } from 'vitest';
import { blocksOf, isLong } from '../src/ui/says-text.ts';

const words = (b: ReturnType<typeof blocksOf>[number]): unknown => (b.kind === 'code' ? b.text : b.kind === 'list' ? [b.from, ...b.items.map((x) => x.map((p) => p.text).join('|'))] : b.parts.map((p) => p.text).join('|'));
it('reads a report with headings, lists, code and lines of its own', () => {
  const b = blocksOf('For the developer:\n1. The **orb** is missing.\n2. Setting `y` does nothing,\n   with no warning.\nGood: clear errors.\n\n## Next\n- a * b\n- <b>no</b>\n\n```ts\nconst a = 1;\n\n# not a heading\n```');
  expect(b.map((x) => x.kind)).toEqual(['text', 'list', 'text', 'heading', 'list', 'code']);
  expect(b.map(words)).toEqual(['For the developer:', [1, 'The |orb| is missing.', 'Setting |y| does nothing, with no warning.'], 'Good: clear errors.', 'Next', [null, 'a * b', '<b>no</b>'], 'const a = 1;\n\n# not a heading']);
});
it('keeps the number that a list begins with, and code without an end', () => {
  expect(blocksOf('3) three\n4) four').map(words)).toEqual([[3, 'three', 'four']]); expect(blocksOf('```\nopen').map(words)).toEqual(['open']); expect(blocksOf('')).toEqual([]);
});
it('knows when a text needs more room', () => expect([isLong('short'), isLong('x'.repeat(500)), isLong('a\n'.repeat(12))]).toEqual([false, true, true]));
