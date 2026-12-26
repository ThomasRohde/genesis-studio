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

/** A window in which Claude is at work already when the task comes. */
async function atWork(end: { state: string; reason?: string }, left: { tasks?: object[]; round?: object | null } = {}) {
  const { giveTask } = await import('../src/ui/agent-start.tsx'), calls: string[] = [], hosts: ((event: string, data?: unknown) => void)[] = [], run = { state: 'running', program: 'claude', name: 'Claude', agent: 'claude-000001' };
  let asked: string[] = [];
  const call = async (name: string, p: { text?: string }): Promise<unknown> => {
    calls.push(name);
    if (name === 'agent.list') return { programs: [claude], run };
    if (name === 'agent.start') return { programs: [claude], run: { ...run, agent: 'claude-000002' } };
    if (name === 'work.ask') asked = [p.text!];
    return { tasks: asked.map((text, i) => ({ n: i + 1, text })), round: null, steps: [], status: 'idle', focus: null, listening: 0, ...(calls.includes('over') ? left : {}) };
  };
  const s = { call, onHost: (f: (event: string) => void) => { hosts.push(f); }, changed: () => undefined, blank: () => undefined, views: { show: () => undefined, shown: new Set() }, document: { name: 'untitled' }, tell: () => undefined };
  expect(await giveTask(s as never, 'A quiet room', 'new')).toBeNull();
  expect(calls).not.toContain('agent.start');
  const over = async (run2: object): Promise<number> => { calls.push('over'); for (const f of hosts) f('agents', { programs: [claude], run: { ...run, ...run2 } }); await new Promise((go) => setTimeout(go, 20)); return calls.filter((c) => c === 'agent.start').length; };
  return { first: await over(end), second: await over({ agent: 'claude-000002', state: 'ended' }) };
}
it('a task that comes while an agent is just ending starts one agent, and never a second', async () => expect(await atWork({ state: 'ended' })).toEqual({ first: 1, second: 1 }));
it('after a failure or a stop it waits for the person', async () => { for (const state of ['failed', 'stopped']) expect(await atWork({ state })).toEqual({ first: 0, second: 0 }); });
it('nobody starts for a task that the agent took', async () => { expect(await atWork({ state: 'ended' }, { tasks: [] })).toEqual({ first: 0, second: 0 }); expect(await atWork({ state: 'ended' }, { round: { at: 1 } })).toEqual({ first: 0, second: 0 }); });
