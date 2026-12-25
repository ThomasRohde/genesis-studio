import { useEffect, useState } from 'preact/hooks';
import type { LaunchState } from '@genesis/agent/launch';
import type { Session } from './session.ts';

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
const choice = (): string | null => localStorage.getItem(KEPT);

/** The program that gets the next task. Null when the person starts an agent on their own, or when none is installed. */
export function chosenProgram(s: Session): { readonly id: ProgramId; readonly name: string } | null {
  const kept = choice(), there = deskOf(s).state?.programs.filter((p) => p.installed) ?? [];
  if (kept === MYSELF) return null;
  const p = there.find((x) => x.id === kept) ?? there[0];
  return p ? { id: p.id, name: p.name } : null;
}
/** Starts the chosen program, unless one works already. Call it from the press of a button. */
export async function startChosen(s: Session): Promise<void> {
  const d = deskOf(s), p = chosenProgram(s);
  if (!p || d.state?.run?.state === 'running') return;
  d.problem = null;
  try { d.state = await s.call<LaunchState>('agent.start', { program: p.id }); } catch (e) { d.problem = e instanceof Error ? e.message : String(e); }
  for (const f of d.tell) f();
  s.changed();
}
/** "Codex" for codex-3f2a1c, and null for a name that the studio did not give. */
export function nameOfAgent(_s: Session, agent: string | null): string | null {
  const id = /^(claude|codex|antigravity)-[a-f0-9]{6}$/.exec(agent ?? '')?.[1];
  return id ? NAMES[id as ProgramId] : null;
}

/** Whether the studio started this agent and it is no longer there. */
export function hasEnded(s: Session, agent: string | null): boolean { const run = deskOf(s).state?.run; return !!run && run.agent === agent && run.state !== 'running'; }

export function AgentStart({ session: s }: { session: Session }) {
  const d = deskOf(s), [, draw] = useState(0);
  useEffect(() => { const f = (): void => draw((n) => n + 1); d.tell.add(f); return () => { d.tell.delete(f); }; }, [d]);
  if (!d.state) return null;
  const { programs, run } = d.state, works = run?.state === 'running', chosen = chosenProgram(s), failed = d.problem ?? (run?.state === 'failed' ? run.reason ?? 'It ended without a reason.' : null);
  return <div class="agent-start">
    <div class="row"><span>Agent</span>
      <select aria-label="Agent that gets the task" value={works ? run.program : chosen?.id ?? MYSELF} disabled={works} onChange={(e) => { localStorage.setItem(KEPT, e.currentTarget.value); draw((n) => n + 1); s.changed(); }}>
        {programs.map((p) => <option key={p.id} value={p.id} disabled={!p.installed} title={p.why}>{p.installed ? p.name : `${p.name} (not installed)`}</option>)}
        <option value={MYSELF}>I start it myself</option>
      </select>
      {works && <button title={`Ends ${run.name}. What it has changed stays, and you can still keep or undo it.`} onClick={() => { void s.call('agent.stop', {}).catch((e: unknown) => { d.problem = e instanceof Error ? e.message : String(e); draw((n) => n + 1); }); }}>Stop</button>}
    </div>
    {works && <p class="hint">{run.name} works for you and uses your {run.name} account.</p>}
    {!works && failed && <p class="hint" role="alert">{failed} {chosen && <button class="link" onClick={() => void startChosen(s)}>Start {chosen.name}{run?.program === chosen.id ? ' again' : ''}</button>}</p>}
    {!works && !failed && run && <p class="hint">{run.state === 'stopped' ? `You stopped ${run.name}.` : `${run.name} has finished.`}</p>}
  </div>;
}
