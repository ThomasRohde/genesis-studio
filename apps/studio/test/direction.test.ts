import { expect, test, vi } from 'vitest';
import { Direction } from '../src/ui/direction.ts';
import type { Session } from '../src/ui/session.ts';

test('a film made a moment ago is in the list after it is opened', async () => {
  let tell: (what: string, value: unknown) => void = () => undefined;
  const films = [{ id: 'f-1', title: 'Film' }], s = {
    token: 'x', unsaved: false, document: { name: 'scene' }, onHost: (f: typeof tell) => { tell = f; }, subscribe: () => () => undefined, changed: () => undefined, tell: () => undefined,
    views: { show: () => undefined }, open: async () => true,
    call: async (m: string, p: { id: string }) => m === 'production.list' ? [...films] : { id: p.id, scenes: [] },
  }, d = new Direction(s as unknown as Session);
  await d.refresh('f-1');
  films.push({ id: 'f-2', title: 'Film · Export copy' });
  tell('production', 'f-2'); // the refresh it starts is overtaken by opening the copy
  await d.choose('f-2');
  await vi.waitFor(() => expect(d.films.map((f) => f.id)).toEqual(['f-1', 'f-2']));
  await vi.waitFor(() => expect([d.film?.id, d.busy, d.error]).toEqual(['f-2', '', '']));
});
