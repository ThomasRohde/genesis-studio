import { expect, it } from 'vitest';
import type { SceneDocument } from '@genesis/sdk';
import { recoveryChanged, savedState } from '../src/ui/continuity.ts';

it('an exact undo is clean, an earlier unsaved change still needs saving', () => {
  const isSaved = savedState(), original = { name: 'test', grade: { exposure: 0 }, shots: [] } as unknown as SceneDocument;
  const manual = { ...original, title: 'Changed by me' };
  expect(isSaved({ ...structuredClone(original), shots: [] }, original)).toBe(true);
  expect(isSaved(manual, original)).toBe(false);
  expect(isSaved(structuredClone(manual), original)).toBe(false);
  expect(isSaved(manual, manual)).toBe(true);
  expect(isSaved(manual, null)).toBe(false);
});
it('sends the new recovery base even when a late save changes neither document nor dirty flag', () => {
  const changed = recoveryChanged(), d = { name: 'saved' } as SceneDocument;
  const a = { name: 'saved', hash: 'first' }, b = { ...a, hash: 'second' };
  expect(changed(d, true, null, null)).toBe(true);
  expect(changed(d, true, a, d)).toBe(true);
  expect(changed(d, true, b, d)).toBe(true);
  expect(changed(d, true, { ...b }, d)).toBe(false);
  expect(changed(d, true, b, { ...d })).toBe(true);
});
