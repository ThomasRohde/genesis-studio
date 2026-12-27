import { direction } from './direction.ts';
import { cutting } from './cut.ts';
import { aboutScene, ownerOf } from '@genesis/agent/film-keys';
import { Recording } from './recording.tsx';
import { draftKey } from './continuity.ts';
import { MAY } from './access.ts';
import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { WORDS } from '@genesis/agent/work-live';
import type { About, Aside, EditStep, LookStep, Note, Picture as Shown, SourceStep, Step, WorkView } from '@genesis/agent/work';
import { Agent as SoundAgent, statusOf as soundStatus, useRoom } from '../sound/panels.tsx';
import { GetAgents, noAgent, OwnAgent, SignIn } from './agent-help.tsx';
import { AgentClock, AgentNow } from './agent-now.tsx';
import { AgentStart, chosenProgram, nameOfAgent, signOf, signsIn, startChosen, startTask, statusHere, takesTasks, useDesk } from './agent-start.tsx';
import { PinOf } from './callout.tsx';
import { Says } from './says.tsx';
import { Dialog, useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { showCuts, showRender } from './renders.tsx';
import { progressOf, taskChoices, type TaskFilm } from './task-films.ts';
import { showingOf, wordsFor } from './showing.ts';
import { AddPictures, ShownPictures } from './showing.tsx';
import { workOf, type Work } from './work.ts';
import { fateOf, keptFiles, laterOf, linesOf, madeOf, timeOf } from './work-words.ts';
import './agent.css';

type Props = { session: Session };

/** One view for the agent, whatever it works on. The sound keeps its own list, because its steps are measured. */
export function Agent({ session }: Props): JSX.Element {
  const s = useSession(session), w = workOf(s), r = useRoom(s), sound = r.view?.began != null, [chosen, choose] = useState<'picture' | 'sound' | null>(null);
  const shown = !sound ? 'picture' : chosen ?? (r.view?.status === 'review' || !w.round ? 'sound' : 'picture');
  useEffect(() => choose(null), [s.views.layout, r.view?.status, s.document.name]);
  return <div class="agent-view">
    {sound && <div class="agent-kind" role="group" aria-label="Work on"><button aria-pressed={shown === 'picture'} onClick={() => choose('picture')}>Task</button><button aria-pressed={shown === 'sound'} onClick={() => choose('sound')}>Sound edits<i class={`lamp ${soundStatus(r.view).tone}`} /></button></div>}
    <PermissionRequest session={s} />
    <Recording session={s} />
    {shown === 'sound' ? <><SoundAgent session={s} /><AgentStart session={s} /></> : <Picture s={s} w={w} />}
  </div>;
}

function TaskMovies({ s, round }: { s: Session; round: number }) {
  const [jobs, set] = useState<TaskFilm[]>([]);
  useEffect(() => {
    let closed = false, busy = false, changed = false, timer: ReturnType<typeof setTimeout>;
    const refresh = async (): Promise<void> => {
      if (closed) return;
      if (busy) { changed = true; return; }
      clearTimeout(timer);
      busy = true;
      try {
        const list = await s.call<TaskFilm[]>('work.films', { round });
        if (closed) return;
        set(list);
        if (list.some((x) => x.state === 'running')) timer = setTimeout(refresh, 2000);
      } catch {
        if (!closed) set([]); // The next ready event asks again.
      } finally {
        busy = false;
        if (changed) { changed = false; void refresh(); }
      }
    };
    void refresh();
    const off = s.onHost((what) => { if (what === 'renders' || what === 'ready') void refresh(); });
    return () => { closed = true; clearTimeout(timer); off(); };
  }, [s, round]);
  const choices = taskChoices(jobs);
  if (!choices) return null;
  const { latest, finished } = choices, earlier = finished.at(-1), ready = latest.state === 'done';
  return <section class="agent-film" aria-label="Task film">
    <div><b title={latest.title}>{latest.title}</b><small>{progressOf(latest)}{latest.recording && ` · ${latest.recording}`}</small></div>
    {ready ? <button onClick={() => showCuts(s, finished.map((j) => j.out))}>{finished.length > 1 ? 'Compare cuts' : 'Review cut'}</button> :
      <>{earlier && <button title={earlier.recording} onClick={() => showRender(s, earlier.out)}>Earlier cut</button>}
        <button onClick={() => showRender(s)}>Renders</button></>}
  </section>;
}

function Picture({ s, w }: { s: Session; w: Work }): JSX.Element {
  const v = w.view, log = useRef<HTMLDivElement>(null), [, again] = useReducer((n: number) => n + 1, 0), last = v ? `${v.round?.at} ${v.steps.length} ${v.notes.length} ${v.status} ${v.notes.filter((n) => n.answer).length}` : '';
  // The silence of an agent grows without any event.
  useEffect(() => { const t = setInterval(() => again(undefined as never), 15_000); return () => clearInterval(t); }, []);
  // New lines come into view, unless the person scrolled up to read.
  const low = useRef(true), top = useRef(0), news = useRef(false);
  // Before the first round there is only help to read, and that begins at its top.
  news.current = !!v && (v.round !== null || v.steps.length > 0 || v.notes.length > 0);
  const down = (): void => { const e = log.current; if (e && low.current && news.current) e.scrollTop = e.scrollHeight; };
  useEffect(down, [last]);
  // A person who sends a note wants to see it, and what comes of it.
  useEffect(() => { low.current = true; down(); }, [v?.notes.length]);
  // Pictures arrive later than their line, and the question at the end takes room from the list.
  const there = v !== null;
  useEffect(() => {
    const e = log.current;
    if (!e) return;
    const sizes = new ResizeObserver(down);
    sizes.observe(e); e.addEventListener('load', down, true);
    return () => { sizes.disconnect(); e.removeEventListener('load', down, true); };
  }, [there]);
  const [expanded, setReply] = useState<boolean>();
  const writer = useRef<HTMLDivElement>(null);
  const reply = expanded ?? !!(writer.current?.contains(document.activeElement) ||
    sessionStorage.getItem(draftKey(s.document.name)) || showingOf(s).list.length);
  useEffect(() => {
    if (v?.status !== 'review') setReply(undefined);
    else if (reply) setReply(true);
  }, [v?.status, s.document.name]);
  // The answer can replace the whole busy area. Leave the decision visible
  // without covering a paragraph or moving a person who scrolled back to read.
  useEffect(() => {
    if (v?.status !== 'review' || !low.current) return;
    const frame = requestAnimationFrame(down);
    return () => cancelAnimationFrame(frame);
  }, [v?.status, v?.says]);
  if (!v) return <p class="hint agent-empty">{w.offline ?? 'Asking the host'}</p>;
  const interrupted = v.round && !takesTasks(s) && v.status === 'working' && !!nameOfAgent(s, v.agent);
  const reviewing = v.status === 'review';
  const status = interrupted && v.paused === null ? { text: 'Task interrupted', tone: 'wait' } : statusHere(s), { round } = v, changed = !!round?.mixes?.length || v.steps.some((x) => x.kind !== 'look');
  const film = round && v.steps.findLast((x) => x.kind === 'look' && x.what === 'film' && x.path);
  return <>
    <header class="agent-head"><p role="status"><i class={`lamp ${status.tone}`} />{status.text}</p><AgentClock session={s} />
      {(v.paused !== null || (!reviewing && (round || v.listening > 0))) && <button disabled={w.busy} onClick={() => void w.act('work.pause', { on: v.paused === null })}>{v.paused === null ? 'Pause' : 'Let it continue'}</button>}</header>
    {round && film && <TaskMovies key={`${round.at}/${film.n}`} s={s} round={round.at} />}
    <SignIn session={s} />
    <div class="agent-log" ref={log} onScroll={(e) => { const t = e.currentTarget, end = t.scrollHeight - t.scrollTop - t.clientHeight < 40; if (end) low.current = true; else if (t.scrollTop < top.current) low.current = false; top.current = t.scrollTop; }}>
      {round && round.scene !== s.document.name && <p role="status">This task belongs to {round.scene}. Return there to review it.</p>}
      {round && <section class="agent-task"><h3><PinOf session={s} pictures={round.pictures} />{round.words ?? 'The agent changes the scene. It has not said why.'}</h3><ShownPictures session={s} pictures={round.pictures} />{v.says && v.status !== 'review' && <p>{v.says}</p>}</section>}
      {!round && <Idle s={s} w={w} v={v} />}
      {round && <ol>{lines(v).map((x) => ('kind' in x ? <StepRow key={`s${x.n}`} s={s} w={w} x={x} /> : <NoteRow key={`n${x.n}`} s={s} w={w} n={x} />))}</ol>}
      {round && !changed && v.steps.length === 0 && !v.draft && !works(s) && <p class="hint">Nothing has changed yet.</p>}
      {round && v.draft && <p class="hint" title={v.draft.problem}>{v.draft.tries === 1 ? 'The new code did not work yet, so the studio did not take it. The agent sees what is wrong.' : `The new code did not work yet, after ${v.draft.tries} tries. The scene stays as it is.`}</p>}
      {round?.mixes?.map((mix, i) => <p key={mix.path}><button onClick={() => showRender(s, mix.path)}>Play mix {i + 1}</button> {mix.recording}</p>)}
      {round && <Shared reviews={round.reviews} />}
      {interrupted && <Resume s={s} v={v} />}
      <Yours w={w} v={v} />
      {round && (changed || v.status === 'review' || interrupted) && <Decide key={round.at} s={s} w={w} v={v} changed={changed} />}
    </div>
    <AgentNow session={s} review={v.status === 'review'} />
    {w.message && <p class="agent-message" role="alert">{w.message}</p>}
    <AgentStart session={s} />
    {reviewing && <button class="agent-reply" type="button" aria-expanded={reply} onClick={() => setReply(!reply)}>{reply ? 'Close reply' : 'Reply or redirect'}</button>}
    <div ref={writer} class="agent-write" hidden={reviewing && !reply}><Composer key={s.document.name} s={s} w={w} v={v} /></div>
  </>;
}
/** While the studio follows the agent, the part below the list says what goes on. */
const works = (s: Session): boolean => signOf(s) > 0;
/** Gives words to the agent: a task while nothing is going on, and otherwise a note about the work. */
async function give(s: Session, w: Work, v: WorkView, text: string, about: About, pictures: readonly Shown[] = []): Promise<boolean> {
  const program = programFor(s, v);
  if (!await w.act(v.round ? 'work.note' : 'work.ask', { text, about, ...(pictures.length ? { pictures } : {}) })) return false;
  if (program) await startChosen(s);
  return true;
}
/** The program to start with the next words. A word to an agent that the person started elsewhere must not start another one. */
const programFor = (s: Session, v: WorkView): ReturnType<typeof chosenProgram> => (v.listening === 0 && (!v.round || nameOfAgent(s, v.agent)) ? chosenProgram(s) : null);
/** What the agent thinks the person could ask next. One press gives it as the next words. */
function Ideas({ s, w, v, ideas }: { s: Session; w: Work; v: WorkView; ideas: readonly string[] }): JSX.Element | null {
  useDesk(s);
  // Without an agent to give them to, buttons would promise too much.
  if (!ideas.length || (v.listening === 0 && !programFor(s, v))) return null;
  return <section class="agent-ideas" aria-label="Ideas for what comes next"><h3>What next?</h3>{ideas.map((x) => <button key={x} disabled={w.busy} title="Gives this to the agent" onClick={() => void give(s, w, v, x, { scene: s.document.name })}>{x}</button>)}</section>;
}
const lines = (v: WorkView): (Step | Note)[] => [...v.steps, ...v.notes.filter((n) => n.at >= v.round!.at || n.answer === undefined)].sort((a, b) => a.at - b.at);

function Shared({ reviews }: { reviews: NonNullable<WorkView['round']>['reviews'] }) {
  if (!reviews?.length) return null;
  return <details class="agent-shared">
    <summary>Review material · {reviews.length}</summary>
    {reviews.map((v, i) => <p key={i}>{v.program} · {+v.start.toFixed(2)}–{+(v.start + v.seconds).toFixed(2)} s
      <small>{v.frames ? 'Frames' : 'No frames'} · {v.audio ? 'Audio samples' : v.levels ? 'Sound levels only' : 'No sound'}{v.soundSeconds !== undefined && Math.abs(v.soundSeconds - v.seconds) > 0.01 ? ` (${+v.soundSeconds.toFixed(2)} s)` : ''} · {v.source}</small></p>)}
    <small>Studio returned this material. Check the agent’s answer for what it saw or heard.</small>
  </details>;
}
function Resume({ s, v }: { s: Session; v: WorkView }) {
  const agent = chosenProgram(s), desk = useDesk(s);
  const same = v.round?.scene === s.document.name;
  return <section class="agent-return">
    <p>{same ? 'Your work is still here. Choose an agent to continue from the last step, or finish here.' : 'Return to the scene for this task to continue.'}</p>
    {same && agent && <>
      <small>{agent.name} will get the task, previous steps and comments using your {agent.name} account.</small>
      <button disabled={desk.starting || v.paused !== null} onClick={() => void startChosen(s)}>Resume with {agent.name}</button>
      {v.paused !== null && <small>Release Pause first.</small>}
    </>}
  </section>;
}
function Access({ s }: { s: Session }): JSX.Element {
  const { settings } = useDesk(s);
  if (!settings) return <p class="hint">Checking agent permissions…</p>;
  const off = MAY.filter(([key]) => !settings.agents[key]);
  return <section class="agent-access">
    <h3>Before you start</h3>
    {settings.problem && <p role="alert">{settings.problem}</p>}
    <p>{off.length ? `Off in App settings · ${off.map(([, title]) => title).join(', ')}` : 'All agent actions are on.'}</p>
    {settings.agents.review && <p class="hint">A review can share up to 12 frames and 10 seconds of sound. Check the model below.</p>}
    {settings.agents.record && <p class="hint">Generating a recording sends text to OpenAI and uses your Codex allowance. {settings.ask ? 'You decide on each recording.' : 'The agent can do this without asking.'}</p>}
    <button class="link" onClick={() => s.views.show('app')}>Review permissions</button>
  </section>;
}

function Idle({ s, w, v }: { s: Session; w: Work; v: WorkView }): JSX.Element {
  // A task outlives the studio, and the agent that was to take it does not.
  const program = takesTasks(s) || signsIn(s) ? null : chosenProgram(s);
  const past = v.past.filter((p) => aboutScene(p, s.document.name));
  return <>
    {v.tasks.length === 0 && <Ideas s={s} w={w} v={v} ideas={past.at(-1)?.verdict === 'kept' ? past.at(-1)!.next ?? [] : []} />}
    {v.tasks.length > 0 && <section><h3>Waiting</h3><ul class="agent-tasks">{v.tasks.map((t) => <li key={t.n}><p><PinOf session={s} pictures={t.pictures} />{t.text}</p>{t.about?.node && <small>About {w.labels(t.about.node) ?? t.about.node}</small>}<ShownPictures session={s} pictures={t.pictures} /><button disabled={w.busy} onClick={() => void w.act('work.drop', { task: t.n })}>Remove</button>{program && <button class="main" disabled={w.busy} title={`${program.name} begins with this task in the open scene`} onClick={() => void startTask(s, t.n)}>Start {program.name}</button>}</li>)}</ul></section>}
    {v.listening === 0 && !works(s) && !signsIn(s) && (chosenProgram(s) ? v.tasks.length === 0 && <><section><h3>{s.views.layout === 'sound' ? 'Direct the soundtrack' : 'Give a task'}</h3>
        <p class="hint">{s.views.layout === 'sound' ? 'Describe what you want to hear. Listen and decide on the score in Sound edits. The task and any other changes stay here.' : 'Describe a change below. You can pause, review and take back edits.'} The task uses your {chosenProgram(s)!.name} account.</p></section><Access s={s} /></>
      : noAgent(s) ? <section><h3>Get an agent</h3><p class="hint">You say what you want, and an agent on this computer builds it in front of you. The studio works with these three, through the account that you have there, and found none yet.</p><GetAgents session={s} /></section>
      : <section><h3>Start your own agent</h3><OwnAgent session={s} /></section>)}
    {v.listening > 0 && v.tasks.length === 0 && <p class="hint">Write what you want below. The agent works in the open scene, {s.document.title}. You can watch, stop it and change things yourself at any time.</p>}
    {past.length > 0 && <section><h3>Earlier work · {s.document.title}</h3><ul class="agent-past">{[...past].reverse().slice(0, 12).map((p) => <li key={p.at}><p>{p.recordings?.map((label) => <strong key={label}>{label} · </strong>)}{p.words ?? 'Changes without a task'}</p><small>{p.verdict === 'kept' ? (p.steps ? 'Kept' : 'Finished') : 'Taken back'} at {timeOf(p.at)}, {p.steps} {p.steps === 1 ? 'step' : 'steps'}</small><Shared reviews={p.reviews} />{p.comments?.map((c, i) => <p key={i}>{c.text}{c.answer && <small>{c.answer}</small>}</p>)}{p.aside && <Beside w={w} a={p.aside} />}{p.says && <Says text={p.says} title={p.words ?? 'What the agent said'} closed />}{p.left && <small>{keptFiles(p)}</small>}</li>)}</ul></section>}
  </>;
}

const SHOWN = 4;
/** A scene that made room for another one. Nothing in it is lost, and one press brings it back. */
function Beside({ w, a }: { w: Work; a: Aside }): JSX.Element {
  return <><small>{a.whose === 'person' ? `Your changes to ${a.title} are kept.` : `${a.title} of the agent is kept.`}</small> <button class="back" disabled={w.busy} onClick={() => void w.act('work.swap', { id: a.id })}>{a.whose === 'person' ? 'Bring my changes back' : 'Show it again'}</button></>;
}
function StepRow({ s, w, x }: { s: Session; w: Work; x: Step }): JSX.Element {
  if (x.kind === 'look') return <LookRow s={s} w={w} x={x} />;
  if (x.kind === 'file' && x.score) return <li class="agent-step"><time>{timeOf(x.at)}</time><p>Started the score · {x.why}</p><small>Undo keeps this score if you edit or use it.</small></li>;
  if (x.kind === 'file' && x.film) return <li class="agent-step"><time>{timeOf(x.at)}</time><p>{x.film.why} · {x.name}</p>{x.why && <small>{x.why}</small>}</li>;
  if (x.kind === 'file') return <li class="agent-step"><time>{timeOf(x.at)}</time><p>{x.what === 'film' ? 'Created the film' : x.what === 'take' ? 'Saved a separate take ·' : x.what === 'project' ? 'Saved the project' : x.what === 'model' ? 'Imported the 3D model' : 'Imported the recording'} {x.name}</p><small>{x.what === 'project' && x.before ? 'The version before it is kept. ' : ''}It stays when you undo the round.</small></li>;
  if (x.kind === 'scene') return <li class="agent-step"><time>{timeOf(x.at)}</time><p>Opened {x.title}</p>{x.aside && <Beside w={w} a={x.aside} />}</li>;
  return x.kind === 'edit' ? <EditRow s={s} w={w} x={x} /> : <SourceRow s={s} w={w} x={x} />;
}
function EditRow({ s, w, x }: { s: Session; w: Work; x: EditStep }): JSX.Element {
  const [all, setAll] = useState(false), what = linesOf(x, w.labels, w.usual), fate = fateOf(x), later = laterOf(x, s.document), node = x.changes.map((c) => c.place.split('.')[0]).find((id) => s.document.nodes.some((n) => n.id === id));
  return <li class={`agent-step ${x.state}`}><time>{timeOf(x.at)}</time>
    <p>{node ? <button class="link" title="Show it in Settings" onClick={() => w.go({ node }, 'person')}>{x.why || what[0]}</button> : x.why || what[0]}</p>
    <ul>{(all ? what : what.slice(0, SHOWN)).map((l) => <li key={l}>{l}</li>)}</ul>
    {what.length > SHOWN && !all && <button class="link more" onClick={() => setAll(true)}>{what.length - SHOWN} more</button>}
    {fate ? <small>{fate}</small> : later > 0 ? <small>{later === x.changes.length ? 'Changed again since then.' : 'Partly changed again since then.'}</small> : <button class="back" disabled={w.busy} onClick={() => void w.act('work.revert', { step: x.n })}>Take back</button>}
  </li>;
}
function SourceRow({ s, w, x }: { s: Session; w: Work; x: SourceStep }): JSX.Element {
  const [open, setOpen] = useState(false), fate = fateOf(x), made = madeOf(x);
  return <li class={`agent-step ${x.state}`}><time>{timeOf(x.at)}</time><p>{x.why || made}</p>
    {x.why && <ul><li>{made}</li></ul>}
    <p class="actions"><button class="back" onClick={() => setOpen(true)}>Show the code</button>{!fate && <button class="back" disabled={w.busy} onClick={() => void w.act('work.revert', { step: x.n })}>Take back</button>}</p>
    {fate && <small>{fate}</small>}
    {open && <Dialog title={made} onClose={() => setOpen(false)}>
      {x.why && <p>{x.why}</p>}<Code s={s} x={x} />
      <p class="actions"><button onClick={() => { setOpen(false); s.reveal({ file: x.path, by: 'person', focus: true }); }}>Open it in the editor</button><code>{x.path}</code></p>
    </Dialog>}
  </li>;
}
/** The code editor is large, so it loads when somebody wants to read code. The first time that takes some seconds. */
function Code({ s, x }: { s: Session; x: SourceStep }): JSX.Element {
  const [View, setView] = useState<typeof import('./code-step.tsx').CodeStep | null>(null), [problem, setProblem] = useState('');
  useEffect(() => { let live = true; import('./code-step.tsx').then((m) => { if (live) setView(() => m.CodeStep); }, (e: Error) => { if (live) setProblem(`The code cannot be shown: ${e.message}`); }); return () => { live = false; }; }, []);
  if (problem) return <p role="alert">{problem}</p>;
  return View ? <View s={s} x={x} /> : <div class="agent-code" role="status"><p>The code editor is loading</p></div>;
}
const LOOKED = { frame: 'Looked at a picture', sheet: 'Compared pictures', film: 'Started a film', window: 'Took the picture in the window' } as const;
function LookRow({ s, w, x }: { s: Session; w: Work; x: LookStep }): JSX.Element {
  const [src, setSrc] = useState(''), [large, setLarge] = useState(false);
  useEffect(() => { let live = true; if (x.copy) w.look(x.n).then((u) => { if (live) setSrc(u); }, () => undefined); return () => { live = false; }; }, [w, x.n, x.copy]);
  const words = `${LOOKED[x.what]}${x.time !== undefined ? ` at ${+x.time.toFixed(2)} s` : ''}`;
  return <li class="agent-step look"><time>{timeOf(x.at)}</time><p>{words}</p>
    {src && <button class="picture" title="Show it larger" onClick={() => setLarge(true)}><img src={src} alt={words} style={{ aspectRatio: `${x.width} / ${x.height}` }} /></button>}
    {x.what === 'film' && x.path && <button class="link" title={x.path} onClick={() => showRender(s, x.path!)}>Show it in Renders</button>}
    {large && <Dialog title={words} onClose={() => setLarge(false)}><img class="agent-large" src={src} alt={words} /><p class="actions"><code>{x.path}</code>{x.time !== undefined && <button onClick={() => { setLarge(false); w.go({ time: x.time!, ...(x.shot ? { shot: x.shot } : {}) }, 'person'); }}>Go to this moment</button>}<button onClick={() => { setLarge(false); void fetch(src).then((r) => r.blob()).then((b) => showingOf(s).point(b, { from: 'agent', ...(w.round ? { scene: w.round.scene } : {}), ...(x.time !== undefined ? { time: x.time } : {}), ...(x.shot ? { shot: x.shot } : {}) })); }}>Show it to the agent</button></p></Dialog>}
  </li>;
}
function NoteRow({ s, w, n }: { s: Session; w: Work; n: Note }): JSX.Element {
  return <li class="agent-note"><time>{timeOf(n.at)}</time><p><PinOf session={s} pictures={n.pictures} />{n.text}</p><ShownPictures session={s} pictures={n.pictures} />{n.about?.node && <small>About {w.labels(n.about.node) ?? n.about.node}</small>}
    {n.answer !== undefined ? <blockquote><Says text={n.answer} title={n.text} /></blockquote> : <small>{n.read ? 'The agent has read this.' : 'Not read yet.'}</small>}</li>;
}

/** What the person changed during the round. The agent leaves it alone. */
function Yours({ w, v }: { w: Work; v: WorkView }): JSX.Element | null {
  const held = Object.entries(v.held);
  if (!held.length) return null;
  return <section class="agent-yours"><h3>Yours</h3><p class="hint">You changed these, so the agent leaves them alone.</p>
    <ul>{held.map(([place, h]) => <li key={place}><span>{h.name}<small>{h.now}</small></span><button disabled={w.busy} title="The agent may change it again" onClick={() => void w.act('work.release', { place })}>Release</button></li>)}</ul></section>;
}

function Decide({ s, w, v, changed }: { s: Session; w: Work; v: WorkView; changed: boolean }): JSX.Element {
  const sound = useRoom(s).view?.began != null;
  const [sure, setSure] = useState(false), review = v.status === 'review', before = s.comparing !== null, code = v.steps.some((x) => x.kind === 'source' && x.state === 'done');
  const d = direction(s), takes = v.steps.some((t) => t.kind === 'file' && t.what === 'take');
  const made = new Map<string, string>();
  for (const step of v.steps) if (step.kind === 'file' && step.what === 'film' && step.production) made.set(step.production, step.name);
  const target = made.size === 1 ? [...made.keys()][0] : undefined;
  const away = target && ownerOf(s.document.name) !== target;
  const keepAndOpen = async (id: string): Promise<void> => {
    if (!await w.act('work.decide', { keep: true })) return;
    s.views.use('cut'); s.views.show('production');
    await d.choose(id);
  };
  const proposals = takes && !v.round?.mixes?.length && v.steps.every((t) => t.kind === 'look' || t.kind === 'file' && t.what === 'take');
  return <section class={`agent-decide${review ? ' review' : ''}`}>
    {sound && <p>Decide on the score separately in Sound edits.</p>}
    {review && v.says && <Says text={v.says} title={v.round?.words ?? 'What the agent says'} />}
    {v.round?.comparison && <p class="actions">
      {v.round.comparison.recording && <strong>{v.round.comparison.recording}</strong>}
      <button onClick={() => showRender(s, v.round!.comparison!.original)}>Play original</button>
      <button onClick={() => showRender(s, v.round!.comparison!.path)}>Play new mix</button>
    </p>}
    {review && !sure && away && <p class="agent-takes">The edit is in {made.get(target)}.</p>}
    {takes && !sure && <p class="agent-takes">Takes are separate. Closing the task leaves them available.
      {d.film?.id === ownerOf(v.round?.scene ?? '') && <button onClick={() => { const c = cutting(s); c.pause(); d.review(c.frame); }}>Compare proposals</button>}</p>}
    {review && !sure && <Ideas s={s} w={w} v={v} ideas={v.next} />}
    {sure ? <><p>This takes back the scene, cut and mix edits in this task. Your edits stay.{(made.size > 0 || takes) && ' New films and separate takes stay in Films.'}</p><p class="actions"><button disabled={w.busy} onClick={() => void w.act('work.decide', { keep: false })}>Take everything back</button><button onClick={() => setSure(false)}>Cancel</button></p></>
      : <p class="actions">
        {review && away && <button class="main" disabled={w.busy || !!d.busy} onClick={() => void keepAndOpen(target)}>Keep and open film</button>}
        <button class={review && !away ? 'main' : ''} disabled={w.busy} onClick={() => void w.act('work.decide', { keep: true })}>{!review && !changed ? 'Finish here' : changed && !proposals ? 'Keep' : 'Done'}</button>{changed && !proposals && <button disabled={w.busy} onClick={() => setSure(true)}>Undo all</button>}
        {w.canCompare && w.changed.size > 0 && <button aria-pressed={before} title={code ? 'Shows the settings from before. Changes in code stay visible.' : 'Shows the scene as it was before this round'} onClick={() => w.compare(!before)}>Before</button>}</p>}
  </section>;
}

/** A task while nothing is going on, and otherwise a word to the agent. */
function Composer({ s, w, v }: { s: Session; w: Work; v: WorkView }): JSX.Element {
  const DRAFT = draftKey(s.document.name);
  const [text, write] = useState(() => sessionStorage.getItem(DRAFT) ?? ''), [point, setPoint] = useState(false), field = useRef<HTMLTextAreaElement>(null), working = v.round !== null, program = programFor(s, v), node = s.document.nodes.find((n) => n.id === s.selected), showing = showingOf(s);
  useEffect(() => {
    const fill = (): void => { write(sessionStorage.getItem(DRAFT) ?? ''); field.current?.focus(); };
    window.addEventListener('genesis-audition', fill);
    return () => window.removeEventListener('genesis-audition', fill);
  }, []);
  // The page can load again while somebody writes, for example when an agent changes code.
  const setText = (x: string): void => { write(x); sessionStorage.setItem(DRAFT, x); };
  const send = async (): Promise<void> => {
    const mine = showing.list, words = wordsFor(text, mine), about: About = { scene: s.document.name, ...(s.views.layout === 'sound' ? { sound: true } : {}), ...(point ? { time: +s.snapped.toFixed(4), shot: s.activeShot.id, ...(node ? { node: node.id } : {}) } : {}) };
    if (words.length < (working ? 1 : 3) || w.busy || showing.busy) return;
    if (await give(s, w, v, words, about, mine)) { setText(''); showing.sent(mine); setPoint(false); field.current?.focus(); }
  };
  return <form class="agent-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
    <textarea ref={field} class="text" rows={3} maxLength={2000} aria-label={working ? 'Tell the agent' : 'Task for the agent'} placeholder={working ? 'Tell the agent something' : s.views.layout === 'sound' ? 'What would you like to hear?' : 'What should the agent do?'} value={text} onInput={(e) => setText(e.currentTarget.value)}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } }} />
    <AddPictures session={s} />
    <p><label class="inline" title="Tells the agent what you have selected and which moment you see"><input type="checkbox" class="switch" checked={point} onChange={(e) => setPoint(e.currentTarget.checked)} />About {node ? node.label ?? node.id : 'this moment'}, {+s.snapped.toFixed(1)} s</label>
      <button class="main" type="submit" disabled={wordsFor(text, showing.list).length < (working ? 1 : 3) || w.busy || showing.busy}>{working ? 'Send' : program ? `Give to ${program.name}` : 'Give task'}</button></p>
    <label class="inline follow"><input type="checkbox" class="switch" checked={w.follow} onChange={(e) => w.setFollow(e.currentTarget.checked)} />Follow the agent</label>
  </form>;
}

type Question = { id: string; method: string; input: Record<string, unknown>; permissions: string[] };
function PermissionRequest({ session: s }: { session: Session }) {
  const [request, set] = useState<Question | undefined>(), [busy, wait] = useState(false);
  useEffect(() => {
    let n = 0;
    const read = () => {
      const current = ++n;
      void s.call<Question[]>('settings.pending', {}).then((rows) => { if (current === n) set(rows[0]); }, () => { if (current === n) set(undefined); });
    };
    read();
    const off = s.onHost((event) => { if (event === 'ready' || event === 'permission') read(); });
    return () => { n++; off(); };
  }, [s]);
  if (!request) return null;
  const { id, method, input, permissions } = request;
  const decide = async (allow: boolean) => {
    wait(true);
    try { await s.call('settings.answer', { id, allow }); }
    catch { s.tell({ text: 'This request is no longer available.' }); }
    finally { wait(false); }
  };
  return <section key={id} class="one-command" aria-label="Permission needed">
    <strong>The agent asks for your permission</strong>
    <p>{WORDS[method as keyof typeof WORDS]?.(input)[0] ?? method}. You switched this off: {permissions.map((x) => `“${x}”`).join(' and ')}.</p>
    {method === 'sound.store' && <p>This sends the text to OpenAI and can use your account’s allowance.</p>}
    <details><summary>Review the command</summary><pre>{JSON.stringify(input, null, 2)}</pre></details>
    <p class="actions"><button class="main" disabled={busy} onClick={() => void decide(true)}>Allow once</button>
      <button onClick={() => s.views.show('app')}>Open settings</button>
      <button disabled={busy} onClick={() => void decide(false)}>Continue without</button></p>
  </section>;
}
