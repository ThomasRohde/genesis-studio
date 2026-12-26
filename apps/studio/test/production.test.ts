import { expect, test } from 'vitest';
import { ModelDesk } from '../src/ui/model-desk.ts';
import type { Session } from '../src/ui/session.ts';

test('a model that the person picks travels on the window channel even with agent imports off', async () => {
  const sent: string[] = [];
  const s = {
    token: 'test', onHost: () => undefined, tell: () => undefined, call: async () => ({ models: [] }),
    bytes: async (path: string, pack: Blob) => {
      sent.push(path); expect(pack.size).toBeGreaterThan(10);
      return Response.json({ ok: true, result: { id: 'my-pin', title: 'The pin', notes: [] } });
    },
  } as unknown as Session;
  const shelf = new ModelDesk(s);
  await shelf.bringIn([new File(['o pin\nv 1 1 1'], 'pin.obj')], false);
  expect(sent).toEqual(['/genesis/models']);
  expect(shelf.error).toBe('');
});
