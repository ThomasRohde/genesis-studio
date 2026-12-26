import { useEffect, useState } from 'preact/hooks';
import { toDiagnostics } from '@genesis/sdk';
import type { SettingsView } from '@genesis/agent';
import type { Choice, LaunchState, Models } from '@genesis/agent/launch';
import type { WorkView } from '@genesis/agent/work';
import type { Live } from '@genesis/agent/work-live';
import type { Picture } from '@genesis/agent/work';
import type { Session } from './session.ts';
import { workOf } from './work.ts';
import { spent, statusOf, type Status } from './work-words.ts';

/** The line above the task: which agent gets it, and what became of the one that the studio started. */
type ProgramId = LaunchState['programs'][number]['id'];
const KEPT = 'genesis.agent', HOW = 'genesis.agent.how', MYSELF = 'myself';
const NAMES: Readonly<Record<ProgramId, string>> = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };

interface Desk { cancelled?: boolean; settings?: SettingsView; starting?: boolean; state: LaunchState | null; problem: string | null; readonly tell: Set<() => void>; /** Asks again and again whether the person has signed in. */ signing: { readonly id: ProgramId; readonly timer: number } | null; /** The task that went to a run already at work, which can end without seeing it. */ given: { readonly agent: string; readonly text: string } | null }
const desks = new WeakMap<Session, Desk>();
/** One for each window. The view can close and open again while an agent works. */
function deskOf(s: Session): Desk {
  const had = desks.get(s);
  if (had) return had;
  const d: Desk = { state: null, problem: null, tell: new Set(), signing: null, given: null };
  desks.set(s, d);
  let check = 0;
  const settings = (v: SettingsView): void => { check++; d.settings = v; for (const f of d.tell) f(); };
  const refresh = (): void => {
    const n = ++check;
    void s.call<SettingsView>('settings.get', {}).then((v) => { if (n === check) settings(v); }, () => { /* retry on ready */ });
  };
  refresh();
  const take = (state: LaunchState): void => {
    d.state = state; for (const f of d.tell) f(); s.changed();
    const { given } = d, { run } = state;
    if (!given || run?.state === 'running') return;
    // Only once, and only after a good end. After a failure or a stop the task waits for the person.
    d.given = null;
    if (run?.agent === given.agent && run.state === 'ended') void s.call<WorkView>('work.state', {}).then((v) => (!v.round && !v.listening && v.tasks.some((t) => t.text === given.text) ? startChosen(s) : null), () => null);
  };
  const ask = (): void => { void s.call<LaunchState>('agent.list', {}).then(take, () => { /* 'ready' asks again */ }); };
  s.onHost((event, data) => { if (event === 'agents') take(data as LaunchState); else if (event === 'live') { if (d.state) { d.state = { ...d.state, live: data as Live }; for (const f of d.tell) f(); } } else if (event === 'settings') settings(data as SettingsView); else if (event === 'ready') { refresh(); ask(); } });
  ask();
  return d;
}
/** What the host said last about its programs. */
export const stateOf = (s: Session): LaunchState | null => deskOf(s).state;
/** Looks for programs that were installed a moment ago. True when there is one now. */
export async function lookAgain(s: Session): Promise<boolean> {
  const d = deskOf(s);
  d.state = await s.call<LaunchState>('agent.look', {});
  for (const f of d.tell) f();
  s.changed();
  const found = d.state.programs.some((p) => p.installed), v = workOf(s).view;
  // A task that somebody gave before there was an agent goes to it now.
  if (found && v?.tasks.length && !v.round && !takesTasks(s)) void startChosen(s);
  return found;
}
/** The program that did not work because nobody is signed in there. */
export function signsIn(s: Session): LaunchState['programs'][number] | null {
  const { state } = deskOf(s), run = state?.run;
  return run?.state === 'failed' && run.cause === 'signin' && chosenProgram(s)?.id === run.program ? state!.programs.find((p) => p.id === run.program) ?? null : null;
}
const ASK_MS = 4000, ASK_FOR_MS = 15 * 60_000;
/** Whether somebody is signed in now. If not, it goes on asking for a while, and then starts the program for the task that waits. */
export async function untilSignedIn(s: Session, id: ProgramId): Promise<boolean> {
  const d = deskOf(s), end = Date.now() + ASK_FOR_MS;
  const stop = (): void => { if (d.signing) clearTimeout(d.signing.timer); d.signing = null; };
  const ask = async (): Promise<boolean> => {
    if (signsIn(s)?.id !== id) { stop(); return true; }
    if (!(await s.call<{ signed: boolean }>('agent.signed', { program: id })).signed) return false;
    // Two answers can arrive one after the other, and only the first one starts the program.
    if (signsIn(s)?.id !== id) return true;
    stop();
    d.state = { ...d.state!, run: null };
    if (workOf(s).view?.tasks.length || workOf(s).view?.round) await startChosen(s); else { for (const f of d.tell) f(); s.changed(); }
    return true;
  };
  const later = (): void => { stop(); d.signing = { id, timer: window.setTimeout(() => { void ask().then((yes) => { if (!yes && Date.now() < end) later(); }, () => { if (Date.now() < end) later(); }); }, ASK_MS) }; };
  const yes = await ask();
  if (!yes) later();
  return yes;
}
/** The programs that the studio knows, and whether each is on this computer. Null until the host has answered. */
export const agentPrograms = (s: Session): LaunchState['programs'] | null => deskOf(s).state?.programs ?? null;
const choice = (): string | null => localStorage.getItem(KEPT);
/** The model and the effort for each program. Nothing means that the program decides. */
function howAll(): Partial<Record<ProgramId, Choice>> { try { return (JSON.parse(localStorage.getItem(HOW) ?? '{}') ?? {}) as Partial<Record<ProgramId, Choice>>; } catch { return {}; } }
const EFFORT: Readonly<Record<NonNullable<Choice['effort']>, string>> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Maximum' };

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
  if (d.state?.run?.state === 'stopping') return 'The previous agent is still stopping.';
  if (!p || d.state?.run?.state === 'running') return null;
  if (d.starting) return null;
  d.problem = null; d.cancelled = false; d.starting = true;
  for (const f of d.tell) f();
  try { d.state = await s.call<LaunchState>('agent.start', { program: p.id, ...howAll()[p.id] }); }
  catch (e) {
    if (toDiagnostics(e)[0].code === 'agent.cancelled') d.cancelled = true;
    else d.problem = e instanceof Error ? e.message : String(e);
  }
  d.starting = false;
  for (const f of d.tell) f();
  s.changed();
  return d.problem;
}
/**
 * Gives words to the chosen agent as a task, on an empty stage or in the open scene, and shows its work. Null means that it
 * has the task. Otherwise the answer says why not, for a person. The caller asks about unsaved changes first.
 */
export async function giveTask(s: Session, words: string, scene: 'new' | 'open', pictures: readonly Picture[] = []): Promise<string | null> {
  const w = workOf(s), text = words.trim(), d = deskOf(s);
  if (text.length < 3) return 'Write a few words about what you want.';
  if (text.length > 2000) return `Your text has ${text.length} characters, and an agent takes at most 2000.`;
  // On a cold start a person can be faster than the list of agents. Without the list nobody would start, and the task would wait for ever.
  if (!d.state) { const got = await s.call<LaunchState>('agent.list', {}); d.state ??= got; for (const f of d.tell) f(); }
  const run = d.state.run, p = chosenProgram(s);
  if (run?.state === 'stopping') return 'Wait for the previous agent to stop.';
  // An agent that has no work waits for more, so it takes the words without another start.
  const waits = (w.view?.listening ?? 0) > 0 || run?.state === 'running';
  if (w.round) return 'The last work of an agent waits for you. Keep it or undo it in the Agent view first.';
  if (scene === 'new') s.blank();
  s.views.show('agent');
  if (!await w.act('work.ask', { text, about: { scene: s.document.name }, ...(pictures.length ? { pictures } : {}) })) return w.message ?? 'The studio did not take the task.';
  if (run?.state === 'running' && p) {
    // It can also have ended while the task was on its way.
    if (d.state.run?.state === 'ended') return startChosen(s);
    d.given = { agent: run.agent, text };
  }
  return waits || !p ? null : startChosen(s);
}
/** Whether somebody is there already who takes the tasks that wait. */
export function takesTasks(s: Session): boolean { const state = deskOf(s).state?.run?.state; return (workOf(s).view?.listening ?? 0) > 0 || state === 'running' || state === 'stopping'; }
/** Starts the chosen agent with one of the tasks that wait. An agent takes the newest, so an older one is given once more. */
export async function startTask(s: Session, n: number): Promise<void> {
  const w = workOf(s), tasks = w.view?.tasks ?? [], t = tasks.find((x) => x.n === n);
  if (!t || takesTasks(s)) return;
  if (t !== tasks.at(-1) && !(await w.act('work.ask', { text: t.text, about: t.about, ...(t.pictures ? { pictures: t.pictures } : {}) }) && await w.act('work.drop', { task: n }))) return;
  await startChosen(s);
}
/** When the started agent gave its last sign, or 0. Its signs come far more often than its commands. */
export function signOf(s: Session): number { const { state } = deskOf(s); return state?.run?.state === 'running' ? state.live?.sign ?? 0 : 0; }
/** "Codex" for codex-3f2a1c, and null for a name that the studio did not give. */
export function nameOfAgent(_s: Session, agent: string | null): string | null {
  const id = /^(claude|codex|antigravity)-[a-f0-9]{6}$/.exec(agent ?? '')?.[1];
  return id ? NAMES[id as ProgramId] : null;
}

/** Whether the studio started this agent and it is no longer there. */
export function hasEnded(s: Session, agent: string | null): boolean { const run = deskOf(s).state?.run; return !!run && run.agent === agent && run.state !== 'running' && run.state !== 'stopping'; }

/** Draws again with each sign of the agent. */
export function useDesk(s: Session): Desk {
  const d = deskOf(s), [, draw] = useState(0);
  useEffect(() => { const f = (): void => draw((n) => n + 1); d.tell.add(f); return () => { d.tell.delete(f); }; }, [d]);
  return d;
}
/** The choice of the agent that gets the next task, with its model and its effort. It is remembered. */
export function AgentChoice({ session: s }: { session: Session }) {
  const d = useDesk(s), [open, setOpen] = useState(false);
  const id = chosenProgram(s)?.id, programs = d.state?.programs, run = d.state?.run;
  const works = run?.state === 'running' || run?.state === 'stopping';
  const [offer, show] = useState<Models | string>();
  const discover = id === 'codex' || open;
  // Refresh on reopening, switching provider, rescanning or signing in. Ignore late replies.
  useEffect(() => {
    show(undefined);
    if (!id || works || !discover) return;
    let active = true;
    void s.call<Models>('agent.models', { program: id }).then(
      (m) => { if (active) show(m); },
      (e: unknown) => { if (active) show(e instanceof Error ? e.message : String(e)); },
    );
    return () => { active = false; };
  }, [s, discover, id, works, programs, run?.cause]);
  if (!programs) return null;
  const how = id ? howAll()[id] ?? {} : {};
  const again = (): void => { for (const f of d.tell) f(); s.changed(); };
  const set = (next: Choice): void => { const all = { ...howAll(), [id!]: JSON.parse(JSON.stringify({ ...how, ...next })) as Choice }; localStorage.setItem(HOW, JSON.stringify(all)); again(); };
  const model = typeof offer === 'object' ? offer.models.find((m) => m.id === how.model) : undefined;
  const audio = typeof offer === 'object' ? offer.models.find((m) => m.audio) : undefined;
  const kept = model?.name, said = [kept ?? how.model, how.effort && EFFORT[how.effort]].filter(Boolean).join(', ');
  return <div class="agent-choice">
    <select aria-label="Agent that gets the task" value={works ? run.program : id ?? MYSELF} disabled={works || d.starting} onChange={(e) => { localStorage.setItem(KEPT, e.currentTarget.value); again(); }}>
      {programs.map((p) => <option key={p.id} value={p.id} disabled={!p.installed} title={p.why}>{p.installed ? p.name : `${p.name} (not installed)`}</option>)}
      <option value={MYSELF}>I start it myself</option>
    </select>
    {id && !works && <button type="button" disabled={d.starting} aria-expanded={open} title="Choose the model and how long it thinks" onClick={() => { setOpen(!open); }}>{said || 'Model'}</button>}

    {id && !works && !d.starting && open && <div class="how">
      {offer === undefined ? <p class="hint" role="status">Asking {NAMES[id]} which models it has</p> : typeof offer === 'string' ? <p class="hint" role="alert">{offer}</p> : <>
        <label>Model<select aria-label="Model" value={how.model ?? ''} onChange={(e) => set({ model: e.currentTarget.value || undefined })}><option value="">Its usual one</option>{how.model && !kept && <option disabled value={how.model}>{how.model} (unavailable)</option>}{offer.models.map((m) => <option key={m.id} value={m.id}>{m.name}{m.audio ? ' · Audio input' : m.images === false ? ' · Text only' : ''}</option>)}</select></label>
        {offer.efforts.length > 0 && <label>Effort<select aria-label="Effort" title="More effort takes longer and uses more of your allowance" value={how.effort ?? ''} onChange={(e) => set({ effort: (e.currentTarget.value || undefined) as Choice['effort'] })}><option value="">Its usual one</option>{offer.efforts.map((x) => <option key={x} value={x}>{EFFORT[x]}</option>)}</select></label>}
      </>}
    </div>}
    {d.starting ? <p role="status" class="input-summary">Checking the model and starting…</p> :
      id && !works && d.settings?.agents.review === false ? <p class="input-summary">Film review is off in App settings.</p> :
      id && !works && <p class="input-summary">
        {how.model && typeof offer === 'object' && !model ? 'Model unavailable. Choose another.' :
          model?.audio ? (model.images === false ? 'Audio samples and timing' : 'Film frames and audio samples') :
          model?.images === false ? 'Text and measured sound levels only' :
          id === 'codex' && how.model && !offer ? 'Checking review inputs…' :
          id === 'codex' ? 'Film frames and sound levels only' : 'Studio can send frames and measured sound levels. Audio input is unconfirmed.'}
        {audio && !model?.audio && <button type="button" class="link" title="Use a model that accepts audio" onClick={() => set({ model: audio.id })}>Listen with {audio.name}</button>}
      </p>}
  </div>;
}

/** What the agent of this window is doing, for the view and for the bar. */
export function statusHere(s: Session): Status {
  const out = signsIn(s);
  if (out && !workOf(s).round) return { text: `${out.name} needs you to sign in`, short: 'Sign in', tone: 'wait' };
  const v = workOf(s).view, run = deskOf(s).state?.run;
  if (run?.state === 'stopping') return { text: run.name + ' is stopping', short: 'Stopping', tone: 'wait' };
  return statusOf(v && { ...v, seen: Math.max(v.seen ?? 0, signOf(s)) || null }, run?.state === 'running' ? run.name : nameOfAgent(s, v?.agent ?? null), undefined, hasEnded(s, v?.agent ?? null));
}

export function AgentStart({ session: s }: { session: Session }) {
  const d = useDesk(s);
  if (!d.state) return null;
  const { run } = d.state, works = run?.state === 'running' || run?.state === 'stopping', chosen = chosenProgram(s), failed = d.cancelled || signsIn(s) ? null : d.problem ?? (run?.state === 'failed' ? run.reason ?? 'It ended without a reason.' : null);
  return <div class="agent-start">
    <div class="row"><span>Agent</span>
      <AgentChoice session={s} />
      {d.starting && !works && <button onClick={() => void s.call('agent.stop', {}).catch(() => undefined)}>Cancel start</button>}
      {run?.state === 'stopping' && <span role="status">Stopping {run.name}…</span>}
      {run?.state === 'running' && <button title={`Ends ${run.name}. What it has changed stays, and you can still keep or undo it.`} onClick={() => { void s.call('agent.stop', {}).catch((e: unknown) => { d.problem = e instanceof Error ? e.message : String(e); for (const f of d.tell) f(); }); }}>Stop</button>}
    </div>
    {run?.state === 'running' && <p class="hint">{run.name}{run.model && ' · ' + run.model} · Uses your {run.name} account. {d.settings?.agents.review === false ? 'Film review is off.' : run.inputs?.audio ? 'Audio input available.' : 'Reviews use measured sound levels.'}</p>}
    {!works && failed && <p class="hint" role="alert">{failed} {chosen && !workOf(s).round && !d.starting && <button class="link" onClick={() => void startChosen(s)}>Start {chosen.name}{run?.program === chosen.id ? ' again' : ''}</button>}</p>}
    {d.cancelled && !works && <p class="hint" role="status">Start cancelled. Check the task before starting again.</p>}
    {!works && !d.cancelled && !failed && !signsIn(s) && run && <p class="hint">{run.state === 'stopped' ? `You stopped ${run.name}.` : `${run.name} has finished${run.until ? ` after ${spent(run.until - run.since)}` : ''}.`}</p>}
  </div>;
}
