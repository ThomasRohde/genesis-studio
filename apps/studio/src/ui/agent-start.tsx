import { useEffect, useState } from 'preact/hooks';
import type { LaunchState } from '@genesis/agent/launch';
import type { Session } from './session.ts';
import { workOf } from './work.ts';

/** The line above the task: which agent gets it, and what became of the one that the studio started. */
type ProgramId = LaunchState['programs'][number]['id'];
const KEPT = 'genesis.agent', MYSELF = 'myself';
const NAMES: Readonly<Record<ProgramId, string>> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };

interface Desk { state: LaunchState | null; problem: string | null; readonly tell: Set<() => void> }
const desks = new WeakMap<Session, Desk>();
/** One for each window. The view can close and open again while an agent works. */
function deskOf(s: Session): Desk {
  const had = desks.get(s);
  if (had) return had;
  const d: Desk = { state: null, problem: null, tell: new Set() };
  desks.set(s, d);
  const take = (state: LaunchState): void => { d.state = state; for (const f of d.tell) f(); s.changed(); };
  const ask = (): void => { void s.call<LaunchState>('agent.list', {}).then(take, () => { /* 'ready' asks again */ }); };
  s.onHost((event, data) => { if (event === 'agents') take(data as LaunchState); else if (event === 'ready') ask(); });
  ask();
  return d;
}
/** The programs that the studio knows, and whether each is on this computer. Null until the host has answered. */
export const agentPrograms = (s: Session): LaunchState['programs'] | null => deskOf(s).state?.programs ?? null;
const choice = (): string | null => localStorage.getItem(KEPT);

/** The program that gets the next task. Null when the person starts an agent on their own, or when none is installed. */
export function chosenProgram(s: Session): { readonly id: ProgramId; readonly name: string } | null {
  const kept = choice(), there = deskOf(s).state?.programs.filter((p) => p.installed) ?? [];
  if (kept === MYSELF) return null;
  const p = there.find((x) => x.id === kept) ?? there[0];
  return p ? { id: p.id, name: p.name } : null;
}
/** Starts the chosen program, unless one works already, and says why when it cannot. Call it from the press of a button. */
export async function startChosen(s: Session): Promise<string | null> {
  const d = deskOf(s), p = chosenProgram(s);
  if (!p || d.state?.run?.state === 'running') return null;
  d.problem = null;
  try { d.state = await s.call<LaunchState>('agent.start', { program: p.id }); } catch (e) { d.problem = e instanceof Error ? e.message : String(e); }
  for (const f of d.tell) f();
  s.changed();
  return d.problem;
}
/**
 * Gives words to the chosen agent as a task, on an empty stage or in the open scene, and shows its work. Null means that it
 * started. Otherwise the answer says why not, for a person. The caller asks about unsaved changes first.
 */
export async function giveTask(s: Session, words: string, scene: 'new' | 'open'): Promise<string | null> {
  const w = workOf(s), text = words.trim(), run = deskOf(s).state?.run, p = chosenProgram(s);
  if (text.length < 3) return 'Write a few words about what you want.';
  if (text.length > 2000) return `Your text has ${text.length} characters, and an agent takes at most 2000.`;
  if (!p) return 'Choose an agent first.';
  if (run?.state === 'running') return `${run.name} works already. Stop it first.`;
  if (w.round) return 'The last work of an agent waits for you. Keep it or undo it in the Agent view first.';
  if (scene === 'new') s.blank();
  s.views.show('agent');
  if (!await w.act('work.ask', { text, about: { scene: s.document.name } })) return w.message ?? 'The studio did not take the task.';
  return startChosen(s);
}
/** "Codex" for codex-3f2a1c, and null for a name that the studio did not give. */
export function nameOfAgent(_s: Session, agent: string | null): string | null {
  const id = /^(claude|codex|antigravity)-[a-f0-9]{6}$/.exec(agent ?? '')?.[1];
  return id ? NAMES[id as ProgramId] : null;
}

/** Whether the studio started this agent and it is no longer there. */
export function hasEnded(s: Session, agent: string | null): boolean { const run = deskOf(s).state?.run; return !!run && run.agent === agent && run.state !== 'running'; }

function useDesk(s: Session): Desk {
  const d = deskOf(s), [, draw] = useState(0);
  useEffect(() => { const f = (): void => draw((n) => n + 1); d.tell.add(f); return () => { d.tell.delete(f); }; }, [d]);
  return d;
}
/** The choice of the agent that gets the next task. It is remembered. */
export function AgentChoice({ session: s }: { session: Session }) {
  const d = useDesk(s);
  if (!d.state) return null;
  const { programs, run } = d.state, works = run?.state === 'running';
  return <select aria-label="Agent that gets the task" value={works ? run.program : chosenProgram(s)?.id ?? MYSELF} disabled={works} onChange={(e) => { localStorage.setItem(KEPT, e.currentTarget.value); for (const f of d.tell) f(); s.changed(); }}>
    {programs.map((p) => <option key={p.id} value={p.id} disabled={!p.installed} title={p.why}>{p.installed ? p.name : `${p.name} (not installed)`}</option>)}
    <option value={MYSELF}>I start it myself</option>
  </select>;
}

export function AgentStart({ session: s }: { session: Session }) {
  const d = useDesk(s);
  if (!d.state) return null;
  const { run } = d.state, works = run?.state === 'running', chosen = chosenProgram(s), failed = d.problem ?? (run?.state === 'failed' ? run.reason ?? 'It ended without a reason.' : null);
  return <div class="agent-start">
    <div class="row"><span>Agent</span>
      <AgentChoice session={s} />
      {works && <button title={`Ends ${run.name}. What it has changed stays, and you can still keep or undo it.`} onClick={() => { void s.call('agent.stop', {}).catch((e: unknown) => { d.problem = e instanceof Error ? e.message : String(e); for (const f of d.tell) f(); }); }}>Stop</button>}
    </div>
    {works && <p class="hint">{run.name} works for you and uses your {run.name} account.</p>}
    {!works && failed && <p class="hint" role="alert">{failed} {chosen && <button class="link" onClick={() => void startChosen(s)}>Start {chosen.name}{run?.program === chosen.id ? ' again' : ''}</button>}</p>}
    {!works && !failed && run && <p class="hint">{run.state === 'stopped' ? `You stopped ${run.name}.` : `${run.name} has finished.`}</p>}
  </div>;
}
