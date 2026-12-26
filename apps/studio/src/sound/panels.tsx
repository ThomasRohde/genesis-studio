import type { JSX, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import type { Note, SoundView, Step } from '@genesis/agent/sound';
import { RATE, type AnyPart, type NetworkBox, type NetworkValue } from '@genesis/sound';
import { useSession } from '../ui/parts.tsx';
import type { Session } from '../ui/session.ts';
import { Strip } from '../ui/timeline.tsx';
import { area, graphOfPart, graphOfStream, graphOfSwell, GRAPH, fit, onPath, since, wave, type Fitted } from './draw.ts';
import { roomOf, type Room } from './room.ts';
import { amount, difference, digits, dragged, goalText, minutes, named, outcome, QUIET_MS, stepped, timeOf, title } from './words.ts';
import './sound.css';

type Props = { session: Session };
export function useRoom(session: Session): Room {
  const s = useSession(session), r = roomOf(s), [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { s.below = (file) => (r.open && file.startsWith(`scenes/sound/${s.document.name}/`) ? <Meaning session={s} /> : null); return r.listen(() => redraw(undefined as never)); }, [s, r]);
  return r;
}
/** The size of a view with its scroll bars, so that a bar that comes or goes does not change it, and how thick a thin bar is. */
function useSize(box: RefObject<HTMLElement | null>): { w: number; h: number; bar: number } {
  const [size, set] = useState({ w: 0, h: 0, bar: 0 });
  useLayoutEffect(() => {
    const e = box.current!, o = new ResizeObserver(() => { const r = e.getBoundingClientRect(), w = Math.floor(r.width), h = Math.floor(r.height); if (w) { const bar = barOf(e.ownerDocument); set((old) => (old.w === w && old.h === h && old.bar === bar ? old : { w, h, bar })); } });
    o.observe(e, { box: 'border-box' }); return () => o.disconnect();
  }, []);
  return size;
}
function barOf(page: Document): number {
  const e = page.createElement('div'); e.style.cssText = 'position:absolute;visibility:hidden;width:60px;height:60px;overflow:scroll;scrollbar-width:thin';
  page.body.append(e); const bar = 60 - e.clientWidth; e.remove(); return bar;
}

// -------------------------------------------------------------------- a number
/** A number that a drag changes. It is written to the code once, when the mouse lets go. */
function Turn({ room, v, part }: { room: Room; v: NetworkValue; part: string }): JSX.Element {
  const value = room.now(v), was = room.was(v.id), on = room.drag?.id === v.id, can = room.view !== null;
  const down = (e: PointerEvent): void => {
    if (e.button !== 0 || !can || room.busy) return;
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, from = value;
    e.stopPropagation(); el.setPointerCapture(e.pointerId);
    let moved = false;
    const move = (m: PointerEvent): void => { if (!moved && Math.abs(m.clientX - x0) < 3) return; if (!moved) { moved = true; room.pick(v.id, 'person'); } room.turn(v, dragged(from, v, m.clientX - x0, m.shiftKey)); };
    const end = (keep: boolean) => (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', off); if (!moved) { if (keep) room.pick(v.id, 'person'); } else if (keep) void room.commit(); else room.cancel(); };
    const up = end(true), off = end(false);
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', off);
  };
  const key = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (by && can) room.turn(v, stepped(value, v, by * (e.shiftKey ? 10 : 1))); else if (e.key === 'Enter' && on) void room.commit(); else if (e.key === 'Escape' && on) room.cancel(); else return;
    e.preventDefault(); e.stopPropagation();
  };
  return <span class="turn">{was !== null && <s>{digits(was, v)}</s>}
    <button role="slider" aria-label={`${v.label} of ${part}`} aria-valuemin={v.min} aria-valuemax={v.max} aria-valuenow={value} aria-valuetext={amount(value, v)} aria-disabled={!can} data-on={on} data-changed={was !== null} title={can ? `${v.label}. Drag to change it, with Shift for small steps. With the arrow keys, Enter saves.` : `${v.label}. It cannot be changed without the host.`} onPointerDown={down} onKeyDown={key} onBlur={() => { if (on && !room.busy) void room.commit(); }}>{amount(value, v)}</button></span>;
}

// -------------------------------------------------------------------- network
const MAIN: Partial<Record<string, string>> = { strike: 'hardness', roll: 'grain', melody: 'stride', phrase: 'tempo', bar: 'ring', room: 'amount', mix: 'level' };
/** The value that a box shows: the selected one, then one that changed, then the usual one. */
function mainOf(r: Room, b: NetworkBox): NetworkValue | null {
  return b.values.find((v) => v.id === r.picked) ?? b.values.find((v) => v.id === r.view?.part) ?? b.values.find((v) => r.was(v.id) !== null) ?? b.values.find((v) => v.name === MAIN[b.family]) ?? null;
}
const valuesOf = (b: NetworkBox, of: (v: NetworkValue) => number): Record<string, number> => Object.fromEntries(b.values.map((v) => [v.name, of(v)]));

export function Network({ session }: Props): JSX.Element {
  const r = useRoom(session), s = r.s, box = useRef<HTMLDivElement>(null), { w, h, bar } = useSize(box), net = r.network, v = r.view;
  const plan = useMemo<Fitted | null>(() => (net && w ? fit(net, w, h, bar) : null), [net, w, h, bar]);
  const streams = useMemo(() => new Map((net?.boxes ?? []).filter((b) => b.column === 'event').map((b) => { const st = r.stage?.stream(b.id), sw = st ? undefined : r.stage?.value?.(b.id); return [b.id, sw ? { d: graphOfSwell(sw, r.stage!.duration), events: null } : st ? { d: graphOfStream(st, r.stage!.duration), events: st.kind === 'contacts' ? st.events() : null } : null]; })), [net, r.stage]);
  const lamps = useRef(new Map<string, HTMLElement>()), meter = useRef<HTMLElement>(null);
  useEffect(() => s.onTick(() => {
    for (const [id, el] of lamps.current) { const e = streams.get(id)?.events, ago = s.playing && e ? since(e, s.time, s.document.duration) : Infinity; el.style.opacity = String(Math.max(0, 1 - ago / 0.12)); }
    const p = r.playing?.peaks;
    if (meter.current) meter.current.style.transform = `scaleX(${s.playing && r.heard && p ? Math.min(1, p[Math.min(p.length - 1, Math.floor((s.time / s.document.duration) * p.length))]) : 0})`;
  }), [s, r, streams]);
  const chosen = r.boxOf(r.picked)?.id;
  useEffect(() => { box.current?.querySelector('.picked')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [chosen, plan]);
  const status = statusOf(v), at = v?.part && r.boxOf(v.part), working = v?.status === 'working' && at;
  return <div class="sound-net">
    <div class="sound-head"><p class="says" role="status">{r.problem ? <span class="bad">{r.problem}</span> : working && v.says ? <span class="brass">{title(named(r.boxes, v.part!))}: {v.says}</span> : <span class="quiet">{status.text}</span>}</p>
      {v?.began != null && !r.follow && v.part && <button onClick={() => r.setFollow(true)}>Go to the agent</button>}
      {v?.began != null && <label class="inline"><input type="checkbox" class="switch" checked={r.follow} onChange={(e) => r.setFollow(e.currentTarget.checked)} />Follow the agent</label>}</div>
    <div class="net" ref={box} style={plan ? { overflowX: plan.across ? 'scroll' : 'hidden', overflowY: plan.down ? 'scroll' : 'hidden' } : {}}>
      {!r.track && <Empty key={s.document.name} s={s} />}
      {plan && net && <div class="net-area" style={{ width: `${plan.w}px`, height: `${plan.h}px` }}>
        <svg aria-hidden="true" width={plan.w} height={plan.h}>{plan.lines.map((l) => ({ l, on: r.sound !== null && onPath(net, l.from, l.to, r.sound) })).sort((a, b) => Number(a.on) - Number(b.on)).map(({ l, on }) => <path key={`${l.from} ${l.to}`} class={on ? 'on' : ''} d={l.d} />)}</svg>
        {plan.boxes.map(({ box: b, x, y }) => {
          const main = mainOf(r, b), part = r.partOf(b.id), agent = working && at === b, now = r.measured('now', null)?.measured ?? null, st = streams.get(b.id);
          const held = b.values.some((q) => v?.held[q.id]), changed = b.values.some((q) => r.was(q.id) !== null) || (b.column === 'mix' && v?.began != null && v.was.length > 0);
          const d = part ? graphOfPart(part, valuesOf(b, (q) => r.now(q)), now) : st?.d ?? '', d0 = part && changed ? graphOfPart(part, valuesOf(b, (q) => r.was(q.id) ?? r.now(q)), r.measured('before', null)?.measured ?? null) : '';
          return <div key={b.id} class={`box${r.sound && b.sounds.includes(r.sound) ? ' path' : ''}${r.boxOf(r.picked) === b ? ' picked' : ''}${agent ? ' agent' : ''}`} style={{ left: `${x}px`, top: `${y}px`, width: `${plan.bw}px`, height: `${plan.bh}px` }}>
            <button class="pick" aria-pressed={r.boxOf(r.picked) === b} onClick={() => r.pick(b.id, 'person')} title={b.says}><b>{b.title}</b><small>{main ? main.label : b.says}{held ? ', yours' : ''}</small>
              <svg aria-hidden="true" viewBox={`0 0 ${GRAPH.w} ${GRAPH.h}`} preserveAspectRatio="none">{d0 && d0 !== d && <path class="old" d={d0} />}<path d={d} /></svg></button>
            {main && <Turn room={r} v={main} part={b.title} />}
            {st?.events && <i class="lamp" ref={(e) => { if (e) lamps.current.set(b.id, e); else lamps.current.delete(b.id); }} />}
            {b.column === 'mix' && <i class="meter"><i ref={meter} /></i>}
            {agent && <span class="tag">Agent</span>}
          </div>;
        })}
      </div>}
    </div>
  </div>;
}
function Empty({ s }: { s: Session }): JSX.Element {
  const [instrument, choose] = useState('felt');
  const [scores, set] = useState<string[]>([]), [from, pick] = useState(''), [busy, wait] = useState(false), [error, say] = useState('');
  const project = s.project;
  useEffect(() => {
    let live = true;
    if (project) void s.call<{ scene: string }[]>('sound.list', {}).then((rows) => { if (live) set(rows.map((r) => r.scene).filter((name) => name !== project.name)); }, () => undefined);
    return () => { live = false; };
  }, [s, project]);
  const copy = async (): Promise<void> => {
    if (!project || !from) return;
    wait(true); say('');
    try { await s.call('project.score', { name: project.name, from, base: project.hash }); }
    catch (e) { say(e instanceof Error ? e.message : 'The score could not be copied.'); }
    finally { wait(false); }
  };
  const compose = async (): Promise<void> => {
    if (!project) return;
    wait(true); say('');
    try {
      await s.call('sound.compose', { scene: project.name, instrument, why: 'Start a score' });
      if (s.project?.name === project.name) s.reveal({ file: `scenes/sound/${project.name}/index.ts`, line: 3, by: 'person' });
    }
    catch (e) { say(e instanceof Error ? e.message : 'The score could not be started.'); }
    finally { wait(false); }
  };
  return <div class="sound-empty"><h3>{s.document.title} has no sound yet</h3>
    {project ? <>
      <p>Start with a short theme. You can shape its tone and tempo here and change the notes in the score.</p>
      <select aria-label="Instrument" value={instrument} onChange={(e) => choose(e.currentTarget.value)}>
        <option value="felt">Felt piano</option><option value="glass">Glass bells</option><option value="organ">Organ</option><option value="bowed">Bowed strings</option>
      </select> <button disabled={busy || s.unsaved} onClick={() => void compose()}>Start score</button>
    </> : <p>Save this scene or add it to a film to start its score.</p>}
    {project && s.unsaved && <p>Save your changes first.</p>}{error && <p role="alert">{error}</p>}
    {project && scores.length > 0 && <>
      <p>For a copy made in an earlier version, choose the original score. Studio checks the saved scene and gives it an independent copy.</p>
      <select aria-label="Original score" value={from} disabled={busy} onChange={(e) => pick(e.currentTarget.value)}>
        <option value="">Choose a score</option>{scores.map((name) => <option key={name}>{name}</option>)}
      </select> <button disabled={!from || busy || s.unsaved} onClick={() => void copy()}>{busy ? 'Checking…' : 'Copy score'}</button>

    </>}
    <p>A procedural score follows events in the scene, such as a gear turning or a ball hitting a surface.</p>
    <p>Sound code belongs in <code>scenes/sound/{s.document.name}/index.ts</code>.</p>
  </div>;
}

// -------------------------------------------------------------------- agent
interface Status { readonly text: string; readonly tone: 'off' | 'on' | 'wait' }
export function statusOf(v: SoundView | null, now = Date.now()): Status {
  if (!v || v.began === null) return { text: 'No agent works on the sound', tone: 'off' };
  if (v.paused !== null) return { text: `Paused by you at ${timeOf(v.paused)}`, tone: 'wait' };
  if (v.status === 'review') return { text: 'The agent asks you to listen', tone: 'wait' };
  const quiet = now - (v.seen ?? v.began);
  return quiet > QUIET_MS ? { text: `No sign of the agent for ${minutes(quiet)}`, tone: 'wait' } : { text: 'The agent works', tone: 'on' };
}

export function Agent({ session }: Props): JSX.Element {
  const r = useRoom(session), v = r.view, log = useRef<HTMLDivElement>(null), [, again] = useReducer((n: number) => n + 1, 0), count = `${v?.steps.length} ${v?.steps.at(-1)?.state} ${v?.notes.length}`;
  // The silence of an agent grows without any event.
  useEffect(() => { const t = setInterval(() => again(undefined as never), 20_000); return () => clearInterval(t); }, []);
  useEffect(() => { const e = log.current; if (e) e.scrollTop = e.scrollHeight; }, [count, v?.status]);
  if (r.offline) return <div class="sound-agent"><p class="sound-empty">{r.offline}</p></div>;
  const status = statusOf(v), open = v?.began != null;
  return <div class="sound-agent">
    <div class="sound-head"><p class="says" role="status"><i class={`dot ${status.tone}`} />{status.text}</p>{v && (open || v.paused !== null) && <button disabled={r.busy} onClick={() => void r.act('sound.pause', { on: v.paused === null })}>{v.paused === null ? 'Pause the agent' : 'Let it continue'}</button>}</div>
    {open && <div class="task"><small>Your task</small><p>{v.task}</p>{v.goal && <small>{goalText(v.goal, v.goal.sound ? named(r.boxes, v.goal.sound).part : 'everything together', v.goalMet)}</small>}</div>}
    <div class="log" ref={log}>
      {!open && <HowTo r={r} v={v} />}
      {open && v.steps.length === 0 && <p class="hint">The agent has changed nothing yet.</p>}
      {open && <ol>{v.steps.map((x) => <StepRow key={x.n} r={r} x={x} />)}</ol>}
      {v && v.outside.length > 0 && <p class="hint">Changed outside this round: {v.outside.map((p) => p.split('/').pop()).join(', ')}. "Undo all" is not possible then, but you can take single steps back.</p>}
      {v && v.conflicts.length > 0 && <p class="bad">{v.conflicts.map((c) => `You set ${title(named(r.boxes, c.id)).toLowerCase()} to ${c.held}, but the code says ${c.now ?? 'nothing'}.`).join(' ')} Something wrote the file without asking the host.</p>}
      {v && <Holding r={r} v={v} />}
      {v && v.notes.length > 0 && <ul class="notes">{v.notes.map((n) => <NoteRow key={n.n} r={r} n={n} />)}</ul>}
    </div>
    {r.message && <p class={r.message.bad ? 'said bad' : 'said'} role="status">{r.message.text}</p>}
    {v?.status === 'review' && <Review r={r} v={v} />}
    {v && <NoteBox r={r} />}
    <label class="each"><input type="checkbox" class="switch" checked={r.each} onChange={(e) => r.setEach(e.currentTarget.checked)} />Play each change that the agent makes</label>
  </div>;
}
function HowTo({ r, v }: { r: Room; v: SoundView | null }): JSX.Element {
  if (!r.track) return <p class="hint">Choose a score in Network or give a task in Agent.</p>;
  return <div class="how">{v?.verdict && <p>{v.verdict === 'kept' ? 'You kept the last changes.' : 'You took the last changes back.'}</p>}
    <p>Give the agent a task in the Agent view. Ask for the change you want to hear in {r.s.document.title}.</p>
    <p>Its steps then appear here. You can pause it, take a step back, send it a note, and set any number yourself. Only you can keep the result.</p></div>;
}
const MARK: Record<Step['state'], string> = { measuring: 'M3 6.5h.1M6.5 6.5h.1M10 6.5h.1', done: 'M2 7l3 3 6-7', failed: 'M3 3l7 7M10 3l-7 7', rejected: 'M5 2L2 5l3 3M2 5h6a3 3 0 0 1 0 6H5', undone: 'M5 2L2 5l3 3M2 5h6a3 3 0 0 1 0 6H5' };
function StepRow({ r, x }: { r: Room; x: Step }): JSX.Element {
  const id = x.change?.id ?? x.part, n = named(r.boxes, id), gone = x.state === 'rejected' || x.state === 'undone' || x.state === 'failed';
  return <li class={`${x.state}${gone ? ' gone' : ''}`}><svg aria-hidden="true" width="13" height="13" viewBox="0 0 13 13"><path d={MARK[x.state]} /></svg><div>
    <div class="line"><button class="name" onClick={() => r.pick(id, 'person')}>{title(n)}</button>{x.state === 'done' && <button class="small" disabled={r.busy} aria-label={`Undo step ${x.n}`} onClick={() => void r.act('sound.revert', { step: x.n })}>Undo</button>}</div>
    {x.change ? <code><s>{n.spec ? digits(x.change.from, n.spec) : x.change.from}</s> <b>{n.spec ? amount(x.change.to, n.spec) : x.change.to}</b></code> : <code>{x.file?.before === null ? 'New file' : 'Rewrote'} {x.path.split('/').pop()}</code>}
    <p class="quiet">{x.why}</p><p>{outcome(x)}</p></div></li>;
}
function Holding({ r, v }: { r: Room; v: SoundView }): JSX.Element | null {
  const all = Object.entries(v.held);
  if (!all.length) return null;
  return <div class="holding"><h3>Your values</h3><p class="quiet">An agent may not change these numbers.</p><ul>{all.map(([id, h]) => { const n = named(r.boxes, id), say = (x: number): string => (n.spec ? amount(x, n.spec) : String(x)); return <li key={id}><button class="name" onClick={() => r.pick(id, 'person')}>{title(n)}: {say(h.value)}</button>
    <span><button class="small" disabled={r.busy} onClick={() => void r.act('sound.release', { id, back: false })} title="Keeps the number and lets agents change it again">Release</button>{h.from !== h.value && <button class="small" disabled={r.busy} onClick={() => void r.act('sound.release', { id, back: true })} title="Puts the old number back into the code">Back to {say(h.from)}</button>}</span></li>; })}</ul></div>;
}
function NoteRow({ r, n }: { r: Room; n: Note }): JSX.Element {
  return <li><p><b>You{n.part ? `, about ${title(named(r.boxes, n.part)).toLowerCase()}` : ''}:</b> {n.text}</p><p class={n.answer ? '' : 'quiet'}>{n.answer ? <><b>Agent:</b> {n.answer}</> : n.read ? 'The agent has read it and not answered yet.' : 'The agent has not read it yet.'}</p></li>;
}
function Review({ r, v }: { r: Room; v: SoundView }): JSX.Element {
  const hears = (side: 'before' | 'now'): boolean => r.s.playing && r.heard && r.side === side;
  return <div class="review"><h3>Please listen</h3><p>{v.says}</p>{v.goalMet && !v.goalMet.met && <p>The goal that can be measured is not reached.</p>}<p class="quiet">Compare both versions at the same moment before choosing.</p>
    <div class="pair"><button aria-pressed={hears('before')} disabled={!r.plans.before} onClick={() => r.hear({ side: 'before', play: true })}>Play before</button><button aria-pressed={hears('now')} onClick={() => r.hear({ side: 'now', play: true })}>Play now</button></div>
    <div class="pair"><button class="main" disabled={r.busy} onClick={() => void r.act('sound.decide', { keep: true })}>Keep it</button><button disabled={r.busy} onClick={() => void r.act('sound.decide', { keep: false })}>Undo all</button></div></div>;
}
function NoteBox({ r }: { r: Room }): JSX.Element {
  const [text, set] = useState(''), box = r.boxOf(r.picked), about = box ? title(named(r.boxes, r.picked!)).toLowerCase() : 'the sound';
  const send = async (e: Event): Promise<void> => { e.preventDefault(); const t = text.trim(); if (t && (await r.act('sound.note', { part: box ? r.picked : null, text: t }))) set(''); };
  return <form class="note" onSubmit={(e) => void send(e)}><label for="sound-note">Tell the agent about <b>{about}</b></label><div><input id="sound-note" class="text" autocomplete="off" maxLength={600} value={text} onInput={(e) => set(e.currentTarget.value)} onKeyDown={(e) => e.stopPropagation()} /><button disabled={r.busy || !text.trim()}>Send</button></div></form>;
}

// -------------------------------------------------------------------- below the code
const WAVE = { w: 200, h: 46, seconds: 0.05 } as const;
/** What the selected number means, and how the sound of one contact looks before and now. */
function Meaning({ session }: Props): JSX.Element | null {
  const r = useRoom(session), box = r.boxOf(r.picked), sound = r.sound, now = r.measured('now', sound), before = r.measured('before', sound);
  const picture = useMemo(() => {
    if (!now) return null;
    let k = 0;
    for (let i = 1; i < now.peaks.length; i++) if (now.peaks[i] > now.peaks[k]) k = i;
    const n = now.left.length, start = Math.floor((k * n) / now.peaks.length), end = Math.ceil(((k + 1) * n) / now.peaks.length);
    let at = start;
    for (let i = start; i < end; i++) if (Math.abs(now.left[i]) > Math.abs(now.left[at])) at = i;
    const from = (at - Math.round(0.004 * RATE) + n) % n, count = Math.round(WAVE.seconds * RATE), top = Math.max(now.peaks[k], before?.peaks[k] ?? 0);
    return { at: from / RATE, now: wave(now.left, from, count, WAVE.w, WAVE.h, top), before: before && before.left.length === n ? wave(before.left, from, count, WAVE.w, WAVE.h, top) : '' };
  }, [now, before]);
  if (!box) return null;
  const v = box.values.find((x) => x.id === r.picked) ?? mainOf(r, box), part = r.partOf(box.id) as AnyPart | null, name = r.track?.sounds.find((x) => x.id === sound)?.title ?? '';
  return <div class="meaning"><div class="text"><div class="numbers"><h3>{box.title}</h3>{part && <>{box.values.map((x) => <label key={x.id} class={x === v ? 'on' : ''}><span>{x.label}</span><Turn room={r} v={x} part={box.title} /></label>)}</>}</div>
    <p>{v ? v.says : box.says}</p>
    {r.drag && r.boxOf(r.drag.id) === box ? <p class="quiet">Let go to save it. The sound follows.</p> : r.saved && r.boxOf(r.saved.id) === box ? <p class="saved" role="status">{r.saved.text} <button class="small" disabled={r.busy} onClick={() => void r.act('sound.release', { id: r.saved!.id, back: true })}>Undo</button></p> : r.message?.bad && <p class="bad" role="status">{r.message.text}</p>}</div>
    <figure><svg role="img" aria-label={`Wave of ${name}${picture?.before ? ', before and now' : ''}`} viewBox={`0 0 ${WAVE.w} ${WAVE.h}`} preserveAspectRatio="none">{picture?.before && <path class="old" d={picture.before} />}{picture && <path d={picture.now} />}</svg>
      <figcaption>{!now ? 'The sound is being made.' : now && before && r.view?.was.length ? difference(before.measured, now.measured) : `${name}: its loudest moment, 50 ms long.`}</figcaption></figure></div>;
}

// -------------------------------------------------------------------- score
/** The film as a ruler, and what is heard under it. */
export function Score({ session }: Props): JSX.Element {
  const r = useRoom(session), s = r.s, d = s.document, rail = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), { w } = useSize(rail);
  useEffect(() => s.onTick(() => { if (head.current) head.current.style.left = `${((s.playing ? s.time : s.snapped) / s.document.duration) * 100}%`; }), [s]);
  const scrub = (e: PointerEvent): void => {
    const el = e.currentTarget as HTMLElement, to = (x: number): void => { const b = rail.current!.getBoundingClientRect(); s.seek(Math.min(0.99999, Math.max(0, (x - b.left) / b.width)) * d.duration); };
    el.setPointerCapture(e.pointerId); to(e.clientX);
    const move = (m: PointerEvent): void => to(m.clientX), up = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const lanes = [...(r.sound ? [r.sound] : []), null], sounds = r.track?.sounds ?? [];
  return <div class="score">
    <div class="score-body"><div class="lane-names"><div class="hears">{r.track && <><span class="quiet" role="status">{r.heard && r.s.playing && r.silent ? 'Silent, because the scene plays slower than real time' : r.heard && r.making ? 'Making the sound' : 'You hear'}</span>
        <label class="inline"><input type="checkbox" class="switch" checked={r.heard} onChange={(e) => r.setHeard(e.currentTarget.checked)} />Sound</label><span class="two"><button aria-pressed={r.side === 'before'} disabled={!r.plans.before} title={r.plans.before ? '' : 'There is a "before" while an agent works'} onClick={() => r.hear({ side: 'before' })}>Before</button><button aria-pressed={r.side === 'now'} onClick={() => r.hear({ side: 'now' })}>Now</button></span></>}</div>{r.track && lanes.map((id) => <div key={id ?? ''} class="lane-name">{id === null ? <b>All together</b> : <><select aria-label="Selected sound" value={id} onChange={(e) => r.pick(e.currentTarget.value, 'person')}>{sounds.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select><button class="small" aria-pressed={r.solo} title="Hear this sound alone" onClick={() => r.hear({ solo: !r.solo })}>Solo</button></>}</div>)}</div>
      <div class="rail" ref={rail} onPointerDown={scrub}><div class="film-hit"><Strip session={s} view="score" />{d.shots.slice(1).map((x) => <i key={x.id} class="cut" style={{ left: `${(x.start / d.duration) * 100}%` }} />)}</div>
        <div class="shots-row">{d.shots.map((x) => <span key={x.id} style={{ left: `${(x.start / d.duration) * 100}%`, width: `${((x.end - x.start) / d.duration) * 100}%` }}>{x.label ?? x.id}</span>)}</div>
        {r.track && lanes.map((id) => <Lane key={id ?? ''} r={r} id={id} width={w} />)}
        <div class="head" ref={head} /></div></div>
  </div>;
}
const LANE = 34;
function Lane({ r, id, width }: { r: Room; id: string | null; width: number }): JSX.Element {
  const now = r.measured('now', id)?.peaks, before = r.measured('before', id)?.peaks, changed = (r.view?.was.length ?? 0) > 0 || (r.view?.changed.length ?? 0) > 0;
  const d = useMemo(() => { if (!width) return null; let top = 0; for (const p of [now, changed ? before : undefined]) if (p) for (const x of p) top = Math.max(top, x); return { now: now ? area(now, width, LANE, top) : '', before: before && changed ? area(before, width, LANE, top) : '' }; }, [now, before, changed, width]);
  const heard = r.solo ? id === r.sound : true, side = r.side;
  return <div class={`lane${heard ? '' : ' silent'}`}>{d && <svg aria-hidden="true" width={width} height={LANE}>{d.before && <path class={side === 'before' ? 'old front' : 'old'} d={d.before} />}<path class={side === 'before' && d.before ? 'back' : ''} d={d.now} /></svg>}</div>;
}
