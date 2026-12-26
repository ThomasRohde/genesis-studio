import { expect, it } from 'vitest';
import type { SceneDocument } from '@genesis/sdk';
import { savedState } from '../src/ui/continuity.ts';

it('an exact undo is clean, an earlier unsaved change still needs saving', () => {
  const isSaved = savedState(), original = { name: 'test', grade: { exposure: 0 }, shots: [] } as unknown as SceneDocument;
  const manual = { ...original, title: 'Changed by me' };
  expect(isSaved({ ...structuredClone(original), shots: [] }, original)).toBe(true);
  expect(isSaved(manual, original)).toBe(false);
  expect(isSaved(structuredClone(manual), original)).toBe(false);
  expect(isSaved(manual, manual)).toBe(true);
  expect(isSaved(manual, null)).toBe(false);
});
