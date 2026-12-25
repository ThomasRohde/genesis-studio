import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => { vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined }); vi.stubGlobal('addEventListener', () => undefined); });
afterEach(() => vi.unstubAllGlobals());

const claude = { id: 'claude', name: 'Claude', installed: true };
/** A window whose host gives the list of agents only when the test says so. */
function cold(programs: readonly object[]) {
  const calls: string[] = [], hosts: ((event: string, data?: unknown) => void)[] = [];
  let answer = (): void => undefined;
  const ready = new Promise<void>((done) => { answer = done; });
  const call = async (name: string): Promise<unknown> => {
    calls.push(name);
    if (name === 'agent.list') { await ready; return { programs, run: null }; }
    if (name === 'agent.start') return { programs, run: { state: 'running', program: 'claude', name: 'Claude' } };
    return { tasks: [], round: null, steps: [], status: 'idle', focus: null, listening: 0 };
  };
  return { calls, answer, s: { call, onHost: (f: (event: string) => void) => { hosts.push(f); }, changed: () => undefined, blank: () => calls.push('blank'), views: { show: () => undefined, shown: new Set() }, document: { name: 'untitled' }, tell: () => undefined } };
}

it('a task that comes before the list of agents still starts one', async () => {
  const { giveTask } = await import('../src/ui/agent-start.tsx'), { calls, answer, s } = cold([claude]);
  const done = giveTask(s as never, 'A quiet room', 'new');
  await new Promise((go) => setTimeout(go, 20));
  expect(calls).not.toContain('work.ask');
  answer();
  expect(await done).toBeNull();
  expect(calls.filter((c) => ['blank', 'work.ask', 'agent.start'].includes(c))).toEqual(['blank', 'work.ask', 'agent.start']);
});

it('without any agent the task waits', async () => {
  const { giveTask } = await import('../src/ui/agent-start.tsx'), { calls, answer, s } = cold([{ ...claude, installed: false }]);
  answer();
  expect(await giveTask(s as never, 'A quiet room', 'new')).toBeNull();
  expect([calls.includes('work.ask'), calls.includes('agent.start')]).toEqual([true, false]);
});
