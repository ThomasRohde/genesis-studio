import { expect, it } from 'vitest';
import { DeliveryQueue, allowance } from '../src/queue.ts';

it('uses one slot, removes withdrawn jobs immediately and releases on failure', async () => {
  const q = new DeliveryQueue(), hold = Promise.withResolvers<void>();
  const a = new AbortController(), b = new AbortController(), c = new AbortController();
  const active: string[] = [], behind: number[] = [];
  const first = q.run(a.signal, () => {}, async () => { active.push('a'); await hold.promise; throw Error('failed'); });
  const second = q.run(b.signal, () => {}, async () => { active.push('b'); });
  const third = q.run(c.signal, (n) => behind.push(n), async () => { active.push('c'); });
  await Promise.resolve();
  expect(active).toEqual(['a']);
  expect(behind.at(-1)).toBe(2);
  b.abort(Error('paused'));
  await expect(second).rejects.toThrow('paused');
  expect(behind.at(-1)).toBe(1);
  hold.resolve();
  await expect(first).rejects.toThrow('failed'); await third;
  expect(active).toEqual(['a', 'c']);
  expect(behind.at(-1)).toBe(0);
  await expect(q.run(b.signal, () => {}, async () => { throw Error('should not run'); })).rejects.toThrow('paused');
});

it('accounts for the master even with every frame complete and reserves room for the system', () => {
  const planned = { width: 1920, height: 1080, total: 240, ready: 240, outputFrames: 360, fps: 24 };
  const full = { depth: 16 as const, sound: true, codec: 'ffv1' as const };
  const a = allowance(planned, full, 32 * 2 ** 30);
  expect(a.fits).toBe(true);
  expect(a.cache).toBe(0); expect(a.output).toBeGreaterThan(1920 * 1080 * 360 * 5);
  expect(allowance(planned, full, 2 * 2 ** 30 + a.output - 1).fits).toBe(false);
  const b = allowance({ ...planned, ready: 0 }, full, 32 * 2 ** 30);
  expect(b.cache).toBeGreaterThanOrEqual(1920 * 1080 * 240 * 6);
  expect(allowance(planned, { ...full, sound: false }, 0).output).toBeLessThan(a.output);
});
