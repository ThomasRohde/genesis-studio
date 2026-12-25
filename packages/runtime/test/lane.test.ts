import { describe, expect, it } from 'vitest';
import { Lane } from '../src/lane.ts';

const setup = () => { const lane = new Lane(), order: string[] = []; let running = 0; return { order, ask: (name: string, later = false) => lane.run(async () => { expect(++running).toBe(1); await new Promise((r) => setTimeout(r, 2)); running--; order.push(name); return name; }, later), lane }; };

describe('the lane for GPU jobs', () => {
  it('runs one job at a time, in call order', async () => { const { order, ask } = setup(); expect(await Promise.all(['a', 'b', 'c'].map((x) => ask(x)))).toEqual(['a', 'b', 'c']); expect(order).toEqual(['a', 'b', 'c']); });
  it('lets the open scene pass a row of small pictures', async () => {
    const { order, ask } = setup(), row = ['1', '2', '3', '4'].map((x) => ask(x, true));
    await row[0]; await ask('scene'); await Promise.all(row);
    expect(order.indexOf('scene')).toBeLessThanOrEqual(2); expect(order.at(-1)).toBe('4');
  });
  it('goes on after a job that fails, and tells only the one who asked', async () => {
    const { order, ask, lane } = setup(), bad = lane.run(async () => { throw new Error('no'); }), good = ask('good');
    await expect(bad).rejects.toThrow('no'); await good; expect(order).toEqual(['good']); expect(await ask('again')).toBe('again');
  });
});
