import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import type { FrameStorage, MediaInfo, RenderItem, RenderJob, Verification } from '@genesis/agent';
import { toDiagnostics } from '@genesis/sdk';
import { listScenes } from '../scenes.ts';
import { Dialog, useSession } from './parts.tsx';
import { direction } from './direction.ts';
import { atCut } from './task-films.ts';
import { workOf } from './work.ts';
import { ago, clock, frameAt, left, size, timeOf } from './renders-text.ts';
import { openOrSay } from './open-or-say.ts';
import type { Session } from './session.ts';
import { showingOf } from './showing.ts';
import './renders.css';

type Job = RenderJob & { thumb?: string; local?: boolean };
type Item = RenderItem & { thumb: string; recording?: string };
interface List { running: Job[]; stopped: Job[]; items: Item[]; total: number }
interface Opened extends MediaInfo { manifest?: boolean; original?: string; path: string; address: string; playable: boolean; cuts: { label: string; at: number }[]; scene?: string; made: { scene?: string; time?: number; shot?: string; samples?: number; tiles?: string[] } | null }
const KINDS = { all: 'All', film: 'Films', still: 'Pictures', sheet: 'Contact sheets' } as const;
type Kind = keyof typeof KINDS;
const said = (e: unknown): string => toDiagnostics(e).map((d) => [d.message, d.hint].filter(Boolean).map((t) => `${t![0].toUpperCase()}${t!.slice(1)}`).join('. ')).join(' ');
const PAGE = 60, CHOICE = 'genesis.renders';

interface Playhead { at: number; playing: boolean; speed: number; quiet: boolean; loop: boolean }
interface Versions { paths: readonly string[]; cursor?: Playhead }

/** What the Renders view shows. One for each window, so that the view keeps its place when it is closed or moved. */
class RenderDesk {
  versions: Versions | null = null;
  list: List | null = null;
  kind: Kind = ((k) => (k in KINDS ? (k as Kind) : 'all'))(localStorage.getItem(CHOICE) ?? 'all');
  text = ''; limit = PAGE; path: string | null = null; wrong = '';
  /** Why the last press of a button did nothing. It stays until the next one. */
  trouble = '';
  /** The caller already presents the result, including a deliberate cancellation. */
  readonly followed = new Set<string>();
  private readonly s: Session;
  private readonly listeners = new Set<() => void>();
  private asked = 0;
  constructor(s: Session) { this.s = s; }
  subscribe(f: () => void): () => void { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  set(p: Partial<Pick<RenderDesk, 'kind' | 'text' | 'limit' | 'path' | 'trouble' | 'versions'>>): void {
    if (p.path !== undefined && !p.versions) this.versions = null;
    Object.assign(this, p);
    if (p.kind) localStorage.setItem(CHOICE, p.kind);
    if (p.kind !== undefined || p.text !== undefined) this.limit = PAGE;
    for (const f of this.listeners) f();
    if (p.kind !== undefined || p.text !== undefined || p.limit !== undefined) void this.load();
  }
  /** `whole` also asks for the finished renders. A view behind another tab only needs to know what runs. */
  async load(whole = true): Promise<void> {
    const n = ++this.asked;
    try {
      const l = await this.s.call<List>('renders.list', { kind: this.kind, text: this.text, limit: whole ? this.limit : 0 });
      if (n !== this.asked) return; // a newer question is on its way
      const before = this.list?.running ?? [];
      this.list = whole || !this.list ? l : { ...this.list, running: l.running, stopped: l.stopped };
      this.wrong = '';
      this.s.views.count('renders', l.running.length);
      for (const j of before) if (!l.running.some((x) => x.id === j.id)) this.ended(j, l.stopped.find((x) => x.id === j.id));
    } catch (e) { if (n === this.asked) this.wrong = said(e); }
    for (const f of this.listeners) f();
  }
  /** Says that a film ended, but only when the person cannot see it here. */
  private ended(j: Job, bad: Job | undefined): void {
    if (this.followed.delete(j.id)) return;
    if (j.sequence && bad?.state === 'paused') return;
    if ((j.kind !== 'film' && j.by !== 'person') || this.s.notice || this.s.views.shown.has('renders')) return;
    if (bad) this.s.tell({ text: `${j.title} stopped after ${bad.done} of ${bad.total} frames.`, action: { label: 'See why', run: () => { this.set({ path: null }); this.s.views.show('renders'); } } });
    else if (j.host) this.s.tell({ text: `${j.title} is finished.`, action: { label: j.kind === 'film' ? 'Watch it' : 'Look at it', run: () => showRender(this.s, j.out) } });
  }
}
const desks = new WeakMap<Session, RenderDesk>();
const deskOf = (s: Session): RenderDesk => { let d = desks.get(s); if (!d) desks.set(s, (d = new RenderDesk(s))); return d; };
export function followPreview(s: Session, id: string): void {
  const ids = deskOf(s).followed;
  ids.add(id);
  // A preview can finish before Renders observes it running.
  if (ids.size > 64) ids.delete(ids.values().next().value!);
}
/** Opens the Renders view, at one render when a path is given. */
export function showRender(s: Session, path: string | null = null): void { deskOf(s).set({ path }); s.views.show('renders'); }

export function showCuts(s: Session, paths: readonly string[]): void {
  const path = paths.at(-1);
  if (!path) return;
  deskOf(s).set({ path, versions: paths.length > 1 ? { paths } : null });
  s.views.show('renders');
}

const who = (by: 'person' | 'agent'): string => (by === 'person' ? 'You' : 'An agent');
const format = (codec: string): string => ({ h264: 'H.264', h265: 'H.265', prores: 'ProRes HQ' })[codec] ?? codec.toUpperCase();
const label = (item: RenderItem): string => (item.delivery && item.title) || item.name;
const KIND: Record<RenderItem['kind'], string> = { still: 'Picture', sheet: 'Contact sheet', film: 'Film', reel: 'Reel' };

export function Renders({ session }: { session: Session }): JSX.Element {
  const [storage, manage] = useState(false);
  const s = useSession(session), d = deskOf(s), [, tick] = useReducer((n: number) => n + 1, 0), shown = s.views.shown.has('renders'), busy = (d.list?.running.length ?? 0) > 0;
  useEffect(() => d.subscribe(() => tick(undefined as never)), [d]);
  useEffect(() => s.onHost((event) => { if (event === 'renders' || event === 'ready') void d.load(s.views.shown.has('renders')); }), [s]);
  useEffect(() => {
    void d.load(shown);
    const t = setInterval(() => { if (!document.hidden) void d.load(shown); }, shown ? (busy ? 2000 : 5000) : 20_000);
    return () => clearInterval(t);
  }, [shown, busy]);
  if (d.path !== null) return <Detail key={d.path} session={s} desk={d} path={d.path} />;
  const l = d.list;
  return <div class="renders">
    <div class="renders-bar">
      <span class="renders-kinds" role="group" aria-label="Kind">{(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} aria-pressed={d.kind === k} onClick={() => d.set({ kind: k })}>{KINDS[k]}</button>)}</span>
      <input class="text" type="search" placeholder="Search by name or folder" aria-label="Search renders" value={d.text} onInput={(e) => d.set({ text: e.currentTarget.value })} />
      <button onClick={() => manage(true)}>Storage</button>
      <small role="status">{l ? `${l.total} ${l.total === 1 ? 'render' : 'renders'}` : ''}</small>
    </div>
    {storage && <Storage session={s} close={() => manage(false)} />}
    {(d.wrong || d.trouble) && <p class="error" role="alert">{d.wrong || d.trouble}</p>}
    {l && l.running.length > 0 && <section aria-label="Running"><h3>Render queue</h3><ul class="jobs">{l.running.map((j) => <Running key={j.id} session={s} desk={d} job={j} />)}</ul></section>}
    {l && l.stopped.length > 0 && <Stopped session={s} desk={d} jobs={l.stopped} />}
    {l && (l.items.length > 0 ? <section aria-label="Finished">{(l.running.length > 0 || l.stopped.length > 0) && <h3>Finished</h3>}
      <ul class="shots">{l.items.map((x) => <li key={x.id}><button onClick={() => d.set({ path: x.files[0].path })} title={x.files.map((f) => f.path).join('\n')}>
        <Thumb src={x.thumb} film={x.kind === 'film' || x.kind === 'reel'} /><b>{label(x)}</b>
        {x.delivery && <small>{format(x.delivery.codec ?? 'film')} · {x.delivery.width} × {x.delivery.height}{x.delivery.mode === 'preview' ? ' · preview' : ` · ${x.delivery.samples} samples`}</small>}
        <small>{x.recording && <strong>{x.recording} · </strong>}{KIND[x.kind]}, {ago(x.at)}{x.by ? `, by ${x.by === 'person' ? 'you' : 'an agent'}` : ''}</small></button></li>)}</ul>
      {l.items.length < l.total && <p class="more"><button onClick={() => d.set({ limit: Math.min(600, d.limit + PAGE) })} disabled={d.limit >= 600}>{d.limit >= 600 ? 'Search to find older renders' : 'Show more'}</button></p>}
    </section> : <p class="hint empty">{d.text || d.kind !== 'all' ? 'Nothing fits this search.' : 'No renders yet. Choose Film to export a cut or Picture to render a scene.'}</p>)}
    {!l && !d.wrong && <p class="hint empty">Looking through the renders</p>}
  </div>;
}

/**
 * Small pictures take turns. A browser opens six connections to a host, and a page of new pictures would hold all of them
 * while the host makes them small, so that no button and no film would get an answer.
 */
const turns = { free: 3, waiting: [] as (() => void)[] };
const takeTurn = (go: () => void): (() => void) => {
  let state: 'waits' | 'has' | 'over' = 'waits';
  const start = (): void => { state = 'has'; go(); };
  if (turns.free > 0) { turns.free--; start(); } else turns.waiting.push(start);
  return () => {
    if (state === 'waits') turns.waiting.splice(turns.waiting.indexOf(start), 1);
    if (state === 'has') { const next = turns.waiting.shift(); if (next) next(); else turns.free++; }
    state = 'over';
  };
};
function Thumb({ src, film }: { src: string | undefined; film: boolean }): JSX.Element {
  const box = useRef<HTMLSpanElement>(null), img = useRef<HTMLImageElement>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    if (!src) return;
    let done: (() => void) | null = null;
    // The last picture stays until the next one is there, so a running film does not flicker.
    const load = (): void => { done = takeTurn(() => {
      const next = new Image(), over = (ok: boolean): void => { next.onload = next.onerror = null; if (ok && img.current) img.current.src = src; setBad(!ok); done?.(); };
      loading = next; next.onload = () => over(true); next.onerror = () => over(false); next.src = src;
    }); };
    let loading: HTMLImageElement | null = null;
    const near = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { near.disconnect(); load(); } }, { rootMargin: '200px' });
    near.observe(box.current!);
    return () => { near.disconnect(); if (loading) { loading.onload = loading.onerror = null; if (!loading.complete) loading.src = ''; } done?.(); };
  }, [src]);
  return <span class={film ? 'thumb moving' : 'thumb'} ref={box}><img ref={img} alt="" hidden={bad} />{bad && <small>No preview</small>}</span>;
}

function Running({ session: s, desk: d, job: j }: { session: Session; desk: RenderDesk; job: Job }): JSX.Element {
  const [request, ask] = useState(''), whole = j.kind === 'still' || j.kind === 'reel';
  const stop = (pause: boolean) => {
    ask(pause ? 'Pausing' : 'Stopping'); d.set({ trouble: '' });
    void s.call(pause ? 'job.pause' : 'renders.stop', { id: j.id }).then(() => d.load(),
      (e: unknown) => { ask(''); d.set({ trouble: said(e) }); });
  };
  const last = j.phase === 'stopping' || j.phase === 'pausing';
  const text = request || (j.phase === 'queued' ? `Waiting · ${j.ahead} ahead` :
    j.phase === 'checking' ? 'Checking the saved cut' : j.phase === 'mixing' ? 'Mixing the soundtrack' :
    j.phase === 'encoding' ? 'Writing and checking the film' : j.phase === 'pausing' ? 'Pausing' :
    j.phase === 'stopping' ? 'Stopping' : whole ? (j.kind === 'reel' ? 'Joining the clips' : 'Rendering') :
    j.done >= j.total ? 'Writing the file' :
    `${j.done} of ${j.total} ${j.kind === 'sheet' ? 'pictures' : j.sequence ? 'source frames' : 'frames'}${j.secondsLeft !== null ? ` · ${left(j.secondsLeft)}` : ''}`);
  return <li>
    {(!j.sequence || j.thumb) && <Thumb src={j.thumb} film={j.kind === 'film'} />}
    <div class="about">
      <p><b>{j.title}</b> <small>{j.codec ? format(j.codec) : KIND[j.kind]}{j.width ? ` · ${j.width} × ${j.height}` : ''}{j.mode === 'preview' ? ' · preview' : j.samples ? ` · ${j.samples} samples` : ''}</small></p>
      {j.phase !== 'queued' && <progress {...(whole || j.phase === 'encoding' ? {} : { value: j.done, max: j.total })} aria-label={`Progress of ${j.title}`} />}
      <p>{text}</p>
      <small>{j.by ? `${who(j.by)} started it ${ago(j.startedAt)}` : `Started ${ago(j.startedAt)}`}{j.copy ? `, in ${j.copy}` : ''}</small>
    </div>
    {j.kind === 'film' && j.by && <div class="job-controls">
      {j.local && j.sequence && <button disabled={!!request || last} onClick={() => stop(true)} title="Keep this job in the list and let the next film start.">Pause</button>}
      <button disabled={!!request || last} onClick={() => stop(false)} title="End this render. Finished frames are kept.">Stop</button>
    </div>}
  </li>;
}

function Stopped({ session: s, desk: d, jobs }: { session: Session; desk: RenderDesk; jobs: Job[] }): JSX.Element {
  const [all, setAll] = useState(false), [waiting, setWaiting] = useState<string | null>(null);
  const act = (command: string, id: string): void => { setWaiting(id); d.set({ trouble: '' }); s.call(command, { id }).then(() => d.load(), (e: unknown) => d.set({ trouble: said(e) })).finally(() => setWaiting(null)); };
  const why = (j: Job): string => (j.state === 'paused' ? 'Paused' : j.state === 'cancelled' ? 'Stopped' : j.state === 'failed' ? 'Failed' : 'Its render host ended');
  return <section aria-label="Stopped"><h3>Paused and unfinished</h3><ul class="jobs">{(all ? jobs : jobs.slice(0, 3)).map((j) => <li key={j.id}>
    <div class="about">
      <p><b>{j.title}</b> <small>{j.sequence ? `${format(j.codec ?? 'film')} · ${j.width} × ${j.height} · ${j.mode === 'preview' ? 'Preview' : 'Path traced'}` : j.out}</small></p>
      <p>{why(j)} {ago(j.endedAt ?? j.startedAt)}{j.kind === 'film' ? ` after ${j.done} of ${j.total} frames` : ''}{j.by ? `. ${who(j.by)} started it` : ''}.</p>
      {j.error && <p class="error">{j.error}</p>}
    </div>
    {j.kind === 'film' && !j.copy && <button class="main" disabled={waiting === j.id} onClick={() => act('renders.continue', j.id)} title="Renders the missing frames of the same film, even when the scene has changed since.">{j.state === 'paused' ? 'Resume' : 'Continue'}</button>}
    <button disabled={waiting === j.id} onClick={() => act('renders.dismiss', j.id)} title="The files stay where they are.">Take off the list</button>
  </li>)}</ul>{jobs.length > 3 && <p class="more"><button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${jobs.length}`}</button></p>}</section>;
}

// -------------------------------------------------------------------- one render
function Storage({ session: s, close }: { session: Session; close: () => void }): JSX.Element {
  const [plan, show] = useState<FrameStorage>(), [removed, report] = useState<number>(), [error, fail] = useState('');
  const [final, include] = useState(false), [confirm, ask] = useState(false), [busy, set] = useState('');
  const pending = useRef<AbortController | null>(null);
  const measure = async (stamp?: string) => {
    const controller = new AbortController(), { signal } = controller;
    pending.current = controller; ask(false); fail(''); show(undefined); report(undefined);
    try {
      if (stamp) {
        set('Clearing cached pictures…');
        const result = await s.call<FrameStorage>('renders.clear', { stamp, final }, signal);
        if (!signal.aborted) report(result.removed);
        include(false);
      }
      set('Counting cached pictures…');
      const result = await s.call<FrameStorage>('renders.storage', {}, signal);
      if (!signal.aborted) show(result);
    } catch (e) {
      fail(signal.aborted ? 'Stopped. Check the remaining pictures before continuing.' : said(e));
    } finally { pending.current = null; set(''); }
  };
  useEffect(() => { void measure(); return () => pending.current?.abort(); }, []);
  const amount = plan ? plan.preview + (final ? plan.final : 0) : 0;
  return <Dialog title="Picture storage" onClose={close}>
    <div class="frame-storage">
      <p>These are working pictures Studio can draw again. Films, scores, recordings and unfinished jobs stay.</p>
      <div role="status">{busy}{removed !== undefined && <p>Removed {size(removed)} of cached pictures.</p>}</div>
      {busy && <button onClick={() => pending.current?.abort()}>Stop</button>}
      {error && <><p class="error" role="alert">{error}</p><button onClick={() => void measure()}>Check again</button></>}
      {plan && <>
        <dl><dt>Free on drive</dt><dd>{size(plan.free)}</dd>
          <dt>Preview pictures</dt><dd>{size(plan.preview)}</dd>
          <dt>Final pictures</dt><dd>{size(plan.final)}</dd>
          {plan.held > 0 && <><dt>In use or set aside</dt><dd>{size(plan.held)}</dd></>}
        </dl>
        {plan.blocked ? <><p>{plan.blocked}</p><button onClick={() => void measure()}>Check again</button></> : <>
        {plan.final > 0 && <label><input type="checkbox" checked={final} disabled={confirm} onChange={(e) => include(e.currentTarget.checked)} /> Also clear final pictures</label>}
        {confirm ? <>
          <p>Clearing {size(amount)} may make your next export {final ? 'much ' : ''}slower.</p>
          <p class="actions"><button onClick={() => ask(false)}>Keep pictures</button>
            <button onClick={() => void measure(plan.stamp)}>Clear {size(amount)}</button></p>
        </> : amount > 0 ? <button onClick={() => ask(true)}>Clear cached pictures…</button> : <p>No preview pictures to clear.</p>}
        </>}
      </>}
    </div>
  </Dialog>;
}

function Verify({ session: s, path }: { session: Session; path: string }): JSX.Element {
  const [proof, set] = useState<Verification>(), [error, fail] = useState(''), [busy, wait] = useState(false);
  const pending = useRef<AbortController | null>(null), box = useRef<HTMLElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (proof) box.current?.scrollIntoView({ block: 'nearest' }); }, [proof]);
  useEffect(() => s.onHost((what) => { if (what === 'production') set(undefined); }), [s]);
  const verify = async () => {
    const controller = new AbortController();
    pending.current = controller; set(undefined); fail(''); wait(true);
    try {
      const result = await s.call<Verification>('renders.verify', { path }, controller.signal);
      if (!controller.signal.aborted) set(result);
    } catch (e) { if (!controller.signal.aborted) fail(said(e)); }
    finally { pending.current = null; wait(false); }
  };
  const recover = async (input: string) => {
    fail(''); wait(true);
    try {
      const copy = await s.call<{ id: string }>('renders.recover', { path, input });
      s.views.show('production'); s.views.show('sequence');
      await direction(s).choose(copy.id);
      s.tell({ text: 'Saved this cut as a separate film in Production.', brief: true });
    } catch (e) { fail(said(e)); }
    finally { wait(false); }
  };
  return <section class="verification" ref={box}>
    <h3>Delivery manifest</h3>
    <p class="actions">{busy && pending.current ? <button onClick={() => pending.current?.abort()}>Stop checking</button> :
      <button disabled={busy} onClick={() => void verify()}>{proof ? 'Check again' : 'Verify film'}</button>}</p>
    <div role="status">
      {busy && (pending.current ? 'Checking the file and its sources…' : 'Opening an editable copy…')}
      {proof?.status === 'legacy' && 'This earlier export has no checksums. It can still play.'}
      {proof?.status === 'verified' && <>
        <p><b>File matches manifest</b> · Studio {proof.version}</p>
        <details><summary>Format and checksum</summary>
          <p>{proof.picture} · {proof.space ?? 'SDR'} · {proof.audio ?? 'silent'}</p>
          <code>SHA-256 {proof.sha256}</code>
        </details>
        {proof.buildChanged && <p>Studio’s rendering or sound engine has changed. A new export may look or sound different.</p>}
        <p>{proof.saved === 'same' ? 'The saved production matches this cut.' :
          proof.saved === 'different' ? 'The saved production differs from this cut.' : 'The original production could not be compared here.'}</p>
        {proof.canCopy ? <button title="Reopen the original picture, timing and soundtrack in a separate production." disabled={busy} onClick={() => void recover(proof.input)}>Open cut as a copy</button> :
          <p>Open the original .genesis file for an editable copy.</p>}
      </>}
    </div>
    {(error || proof?.status === 'changed' || proof?.status === 'invalid') && <p class="error" role="alert">
      {error || (proof?.status === 'changed' ? 'The file differs from its manifest. Check the original before sharing.' : 'The manifest is damaged. Check the original export.')}
    </p>}
  </section>;
}

function Detail({ session: s, desk: d, path }: { session: Session; desk: RenderDesk; path: string }): JSX.Element {
  const [open, setOpen] = useState<Opened | null>(null), [wrong, setWrong] = useState(''), [note, setNote] = useState<{ text: string; go?: () => void } | null>(null), box = useRef<HTMLDivElement>(null), time = useRef(0);
  const items = d.list?.items ?? [], at = items.findIndex((x) => x.files.some((f) => f.path === path)), item = at < 0 ? undefined : items[at], film = open !== null && open.seconds !== null;
  useEffect(() => { let live = true; s.call<Opened>('renders.open', { path }).then((o) => { if (live) setOpen(o); }, (e: unknown) => { if (live) setWrong(said(e)); }); box.current?.focus({ preventScroll: true }); return () => { live = false; }; }, []);
  const review = (): void => {
    const key = `genesis.agent.words.${s.document.name}`;
    if (workOf(s).round || sessionStorage.getItem(key)?.trim()) {
      setNote({ text: 'Finish the current task or draft in Agent first.' }); return;
    }
    const task = 'Watch and listen to ' + JSON.stringify(path) + '. Improve the soundtrack to suit the motion. Compare the full result with the original and tell me what changed.';
    sessionStorage.setItem(key, task);
    s.views.show('agent');
    window.dispatchEvent(new Event('genesis-audition'));
  };
  const paths = d.versions?.paths;
  // Open a fresh detail so the picture, comments, recording mark and manifest
  // always describe the same file. Only transport settings cross the cut.
  const compare = (next: string): void => {
    if (!paths?.includes(next) || next === path) return;
    const v = box.current?.querySelector('video');
    const cursor = v && v.readyState > 0 ? {
      at: v.currentTime, playing: !v.paused && !v.ended, speed: v.playbackRate, quiet: v.muted, loop: v.loop,
    } : undefined;
    v?.pause();
    d.set({ path: next, versions: { paths, ...(cursor ? { cursor } : {}) } });
  };
  const go = (n: number): void => { const next = items[at + n]; if (at >= 0 && next) d.set({ path: next.files[0].path }); };
  /** Keys belong to this render while it has the focus, and not to the scene in the picture. */
  const keys = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (!box.current!.ownerDocument.fullscreenElement) { d.set({ path: null }); e.preventDefault(); } } else if (!film && e.key === 'ArrowRight') { go(1); e.preventDefault(); } else if (!film && e.key === 'ArrowLeft') { go(-1); e.preventDefault(); }
    e.stopPropagation();
  };
  const scene = item?.scene ?? open?.made?.scene ?? open?.scene, known = listScenes().find((x) => x.name === scene), start = film ? item?.time ?? 0 : open?.made?.time ?? item?.time;
  const visit = (): void => {
    const when = (start ?? 0) + (film ? time.current : 0), run = (): void => { void openOrSay(s, scene!, known?.title ?? scene!).then((ok) => { if (ok) { s.seek(when); s.views.show('picture'); } }); };
    if (s.document.name === scene) { s.set({ playing: false }); s.seek(when); s.views.show('picture'); } else if (s.unsaved) setNote({ text: `${s.document.title} has changes that are not saved. Opening another scene drops them.`, go: run }); else run();
  };
  const point = (): void => {
    const now = box.current!.querySelector<HTMLVideoElement | HTMLImageElement>(film ? 'video' : '.still img');
    if (!now || (film && (now as HTMLVideoElement).readyState < 2)) { setNote({ text: 'The picture is not there yet. Try it again in a moment.' }); return; }
    const shot = open?.made?.shot;
    void showingOf(s).point(now, { from: 'render', name: path.slice(-300), ...(scene ? { scene } : {}), ...(start !== undefined ? { time: Math.max(0, +(start + (film ? time.current : 0)).toFixed(4)) } : {}), ...(shot ? { shot } : {}) });
  };
  const copy = (): void => { void navigator.clipboard.writeText(path).then(() => setNote({ text: 'The path is in the clipboard.' }), () => setNote({ text: 'The browser did not allow a copy.' })); };
  return <div class="render-detail" ref={box} tabIndex={-1} onKeyDown={keys}>
    <div class="renders-bar"><button onClick={() => d.set({ path: null })} title="Escape">All renders</button><b class="render-name" title={path}>{item ? label(item) : path.slice(path.lastIndexOf('/') + 1)}</b>
      {paths ? <div class="compare-cuts" role="group" aria-label="Compare cuts">
        {paths.length === 2 ? paths.map((file, i) => <button key={file} aria-pressed={file === path} onClick={() => compare(file)}>{i ? 'Latest cut' : 'Earlier cut'}</button>) :
          <select aria-label="Watch cut" value={path} onChange={(e) => compare(e.currentTarget.value)}>
            {paths.map((file, i) => <option value={file} key={file}>Cut {i + 1}{i === paths.length - 1 ? ' · Latest' : ''}</option>)}
          </select>}
      </div> : <><button disabled={at <= 0} onClick={() => go(-1)}>Newer</button><button disabled={at < 0 || at >= items.length - 1} onClick={() => go(1)}>Older</button></>}
    </div>
    <div class="render-body">
      {wrong ? <p class="error" role="alert">{wrong}</p> : !open ? <p class="hint empty">Opening</p> : film ? <Player session={s} open={open} time={time} /> : <Still open={open} />}
      <aside>
        {paths && <p class="hint">Switching cuts here leaves the working film unchanged.</p>}
        <p class="actions">{known && start !== undefined && <button onClick={visit}>{film ? 'Go to this moment in the scene' : 'Go to this moment'}</button>}<button onClick={() => void s.call('renders.reveal', { path }).catch((e: unknown) => setNote({ text: said(e) }))}>Show in folder</button><button onClick={copy}>Copy path</button>{film && <button title="Prepare an editable task for an agent with audio input" onClick={review}>Improve soundtrack</button>}{open && s.token && <button title={film ? 'The agent gets the picture that the film shows now. You can draw on it' : 'The agent gets this picture. You can draw on it'} onClick={point}>Show it to the agent</button>}</p>
        {note && <p class="render-note" role="status">{note.text}{note.go && <button onClick={() => { setNote(null); note.go!(); }}>Drop the changes and go there</button>}</p>}
        {open && <dl>
          {open.recording && <><dt>Recording</dt><dd>{open.recording}</dd></>}
          {scene && <><dt>{item?.delivery ? 'Film' : 'Scene'}</dt><dd>{known?.title ?? item?.title ?? scene}</dd></>}
          {!film && start !== undefined && !open.made?.tiles && <><dt>Moment</dt><dd>{timeOf(start)}</dd></>}
          {open.made?.shot && <><dt>Shot</dt><dd>{open.made.shot}</dd></>}
          <dt>Size</dt><dd>{open.width} × {open.height}</dd>
          {film && <><dt>Length</dt><dd>{timeOf(open.seconds!)}{open.fps ? `, ${+open.fps.toFixed(2)} frames per second` : ''}</dd><dt>Format</dt><dd>{open.codec}, {/1[026]/.test(open.pixels.replace(/yuv\d+p?|gbra?p/, '')) ? 'more than 8 bit' : '8 bit'}{open.sound ? ', with sound' : ', no sound'}</dd></>}
          {open.made?.samples !== undefined && <><dt>Samples</dt><dd>{open.made.samples}</dd></>}
          {item && <><dt>Made</dt><dd>{new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</dd></>}
          {item?.by && <><dt>Started by</dt><dd>{who(item.by)}</dd></>}
        </dl>}
        {film && open?.manifest && <Verify session={s} path={path} />}
        {item && <><h3>{item.files.length > 1 ? 'Files' : 'File'}</h3><ul class="files-of">{item.files.map((f) => <li key={f.path}><span>{f.path}</span><small>{size(f.bytes)}</small></li>)}</ul></>}
        {open?.made?.tiles && <><h3>Pictures, left to right</h3><ol class="tiles">{open.made.tiles.map((t, i) => <li key={i}>{t}</li>)}</ol></>}
      </aside>
    </div>
  </div>;
}

/** Fits the view, and shows every pixel as it is after a click. */
function Still({ open }: { open: Opened }): JSX.Element {
  const [whole, setWhole] = useState(true), box = useRef<HTMLDivElement>(null), aim = useRef<[number, number]>([0.5, 0.5]);
  useEffect(() => { const b = box.current; if (!whole && b) { b.scrollLeft = aim.current[0] * b.scrollWidth - b.clientWidth / 2; b.scrollTop = aim.current[1] * b.scrollHeight - b.clientHeight / 2; } }, [whole]);
  const click = (e: MouseEvent): void => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); aim.current = e.detail ? [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] : [0.5, 0.5]; setWhole(!whole); };
  return <div class={whole ? 'still whole' : 'still'} ref={box}><button onClick={click} title={whole ? 'Click to see every pixel' : 'Click to see the whole picture'}><img src={open.address} width={open.width} height={open.height} alt="The render" style={whole ? undefined : { width: `${open.width / devicePixelRatio}px` }} /></button></div>;
}

const SPEEDS = [0.25, 0.5, 1, 2] as const;
function Player({ session: s, open, time }: { session: Session; open: Opened; time: { current: number } }): JSX.Element {
  const video = useRef<HTMLVideoElement>(null), box = useRef<HTMLDivElement>(null), slider = useRef<HTMLInputElement>(null), readout = useRef<HTMLOutputElement>(null);
  const versions = deskOf(s).versions, cursor = versions?.cursor;
  const [src, setSrc] = useState(open.playable ? open.address : ''), [state, setState] = useState(open.playable ? '' : 'copy'), [playing, setPlaying] = useState(false), [loop, setLoop] = useState(cursor?.loop ?? true), [quiet, setQuiet] = useState(cursor?.quiet ?? false), [speed, setSpeed] = useState(cursor?.speed ?? 1);
  const fps = open.fps ?? 24, seconds = open.seconds!, frames = Math.max(1, Math.round(seconds * fps));
  const [pair, setPair] = useState(workOf(s).round?.comparison);
  const removed = useRef(new Set<string>());
  const other = pair?.original === open.path ? pair.path : open.original ?? (pair?.path === open.path ? pair.original : undefined);
  const [selected, select] = useState(open), [loading, load] = useState(false);
  const resume = useRef<{ at: number; playing: boolean } | null>(cursor ?? null);
  useEffect(() => { if (versions) delete versions.cursor; }, [versions]);
  const switchTo = async (path: string) => {
    if (path === selected.path || loading) return;
    load(true);
    try {
      const next = path === open.path ? open : await s.call<Opened>('renders.open', { path });
      const v = video.current;
      if (gone.current || removed.current.has(path)) return;
      if (v && v.readyState > 0) resume.current = { at: v.currentTime, playing: !v.paused };
      else resume.current ??= { at: time.current, playing: false };
      v?.pause();
      copied.current = false; turn.current++;
      select(next);
      setDone(0);
      setSrc(next.playable ? next.address : '');
      setState(next.playable ? '' : 'copy');
    } catch { s.tell({ text: 'Could not open the other film.' }); }
    finally { load(false); }
  };
  useEffect(() => s.onHost((event, data) => {
    if (event !== 'mixRemoved') return;
    const mix = data as { path: string; original: string };
    removed.current.add(mix.path);
    if (mix.path === open.path) {
      deskOf(s).set({ path: mix.original });
    } else if (mix.path === pair?.path) {
      setPair(undefined);
      if (selected.path === mix.path) void switchTo(open.path);
    }
  }), [selected, pair, loading]);
  const restore = () => {
    const v = video.current, target = resume.current;
    if (!v || !target) return;
    resume.current = null;
    v.currentTime = atCut(target.at, v.duration, fps);
    v.playbackRate = speed;
    v.muted = quiet;
    if (target.playing && s.views.shown.has('renders')) void v.play().catch(() => undefined);
  };
  const copied = useRef(false), turn = useRef(0), gone = useRef(false), [done, setDone] = useState(0);
  const prepare = (): void => {
    if (copied.current) { setState('This film cannot be played here.'); return; }
    copied.current = true; setSrc(''); setState('copy');
    // Another film may take its place while the copy is made.
    const here = turn.current, away = (): boolean => gone.current || here !== turn.current;
    const ask = (): void => { s.call<{ address?: string; done: number }>('renders.play', { path: selected.path }).then((r) => { if (away()) return; setDone(r.done); if (r.address) { setSrc(r.address); setState(''); } else ask(); }, (e: unknown) => { if (!away()) setState(said(e)); }); };
    ask();
  };
  useEffect(() => { if (!selected.playable) prepare(); }, [selected]);
  useEffect(() => () => { gone.current = true; }, []);
  /** Direct writes, because this runs for every frame. */
  const show = (): void => {
    const t = video.current?.currentTime ?? 0, f = frameAt(t, fps, frames);
    time.current = f / fps;
    if (slider.current) { slider.current.value = String(f); slider.current.style.setProperty('--at', `${(f / Math.max(1, frames - 1)) * 100}%`); slider.current.setAttribute('aria-valuetext', timeOf(f / fps)); }
    if (readout.current) readout.current.textContent = `${clock(f / fps)} of ${clock(seconds)}, frame ${f}`;
  };
  useEffect(() => {
    show();
    if (!playing) return;
    const w = box.current!.ownerDocument.defaultView!;
    let id = w.requestAnimationFrame(function next() { show(); id = w.requestAnimationFrame(next); });
    return () => w.cancelAnimationFrame(id);
  }, [playing, src]);
  useEffect(() => { const v = video.current; if (v) { v.playbackRate = speed; v.muted = quiet; } }, [speed, quiet, src]);
  /** The middle of a frame, so that rounding never shows its neighbour. */
  const seek = (f: number): void => { const v = video.current; if (!v || !src) return; const n = Math.min(frames - 1, Math.max(0, f)); v.currentTime = (n + 0.5) / fps; };
  const step = (n: number): void => { const v = video.current; if (!v) return; v.pause(); seek(frameAt(v.currentTime, fps, frames) + n); };
  const toggle = (): void => { const v = video.current; if (!v || !src) return; if (v.paused) { s.set({ playing: false }); void v.play().catch(() => undefined); } else v.pause(); };
  const full = (): void => { const doc = box.current!.ownerDocument; void (doc.fullscreenElement ? doc.exitFullscreen() : box.current!.requestFullscreen()).catch(() => undefined); };
  const keys = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const button = (e.target as HTMLElement).matches('button, select');
    if (e.key === ' ' && !button) toggle(); else if (e.key === 'ArrowRight') step(e.shiftKey ? 10 : 1); else if (e.key === 'ArrowLeft') step(e.shiftKey ? -10 : -1); else if (e.key === 'Home') seek(0); else if (e.key.toLowerCase() === 'f') full(); else return;
    e.preventDefault(); e.stopPropagation();
  };
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  return <div class="player" ref={box} tabIndex={-1} onKeyDown={keys}>
    <div class="screen">
      {other && <div class="compare-tracks" role="group" aria-label="Compare soundtracks">
        {[pair?.original === open.path ? open.path : other, pair?.original === open.path ? other : open.path].map((path, i) =>
          <button key={path} disabled={loading || state === 'copy'} aria-pressed={selected.path === path} onClick={() => void switchTo(path)}>{i ? 'New mix' : 'Original'}</button>)}
      </div>}
      {src && <video ref={video} src={src} onLoadedMetadata={restore} loop={loop} playsInline preload="auto" onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onSeeked={show} onLoadedData={show} onError={prepare} />}
      {state && <div class="wait">{state === 'copy' ? <><p class="hint">The browser cannot play this format, so the studio makes a copy, which can take a few minutes. It is kept for the next time, and the film itself stays as it is.</p><progress value={done} max={1} aria-label="Progress of the copy" /></> : <p class="error" role="alert">{state}</p>}</div>}
    </div>
    <div class="player-bar">
      <button class="main" disabled={!src} onClick={toggle} title="Space">{playing ? 'Pause' : 'Play'}</button>
      <button disabled={!src} onClick={() => step(-1)} aria-label="One frame back" title="Left arrow">−1</button><button disabled={!src} onClick={() => step(1)} aria-label="One frame on" title="Right arrow">+1</button>
      <span class="player-time"><input ref={slider} type="range" aria-label="Time" min={0} max={frames - 1} step={1} disabled={!src} onInput={(e) => seek(Number(e.currentTarget.value))} />
        {open.cuts.filter((c) => c.at > 0 && c.at < seconds).map((c) => <i key={c.at} style={{ left: `${(c.at / seconds) * 100}%` }} title={c.label} />)}</span>
      <output ref={readout} />
      <button aria-pressed={loop} onClick={() => setLoop(!loop)}>Loop</button>
      {open.sound && <button aria-pressed={!quiet} onClick={() => setQuiet(!quiet)}>Sound</button>}
      <select aria-label="Speed" value={String(speed)} onChange={(e) => setSpeed(Number(e.currentTarget.value))}>{SPEEDS.map((x) => <option key={x} value={String(x)}>{x} ×</option>)}</select>
      <button onClick={full} title="F">Full screen</button>
    </div>
  </div>;
}
