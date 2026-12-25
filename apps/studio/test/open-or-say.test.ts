import { expect, it } from 'vitest';
import { asSentences, openOrSay } from '../src/ui/open-or-say.ts';
import type { ViewName } from '../src/ui/views.ts';

const studio = (ok: boolean, ...shown: ViewName[]): { told: string[]; s: Parameters<typeof openOrSay>[0] } => {
  const told: string[] = [];
  return { told, s: { open: async () => ok, problems: [{ severity: 'error', code: 'x', message: 'no generator "geometry.x"', hint: 'list generators to see what exists' }], views: { shown: new Set(shown) } as never, tell: (n) => { if (n) told.push(`${n.stays ? 'stays' : 'goes'}: ${n.text}`); } } };
};
it('says why a project does not open while the picture is out of sight', async () => {
  const away = studio(false, 'renders'); expect(await openOrSay(away.s, 'a', 'A gift')).toBe(false);
  expect(away.told).toEqual(['stays: A gift does not open. No generator "geometry.x". List generators to see what exists.']);
  for (const x of [studio(false, 'picture'), studio(true, 'renders')]) { await openOrSay(x.s, 'a', 'A gift'); expect(x.told).toEqual([]); }
});
it('ends each sentence once', () => { expect(asSentences({ message: 'it is gone.', hint: 'bring it back' })).toBe('It is gone. Bring it back.'); expect(asSentences(undefined)).toBe(''); });
