import type { JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Look } from '@genesis/render';
import { listScenes } from '../scenes.ts';
import { Control, Dialog, useSession } from './parts.tsx';
import { formatsFor } from './format.ts';
import type { Session } from './session.ts';
import { ProjectDialogs, saveOr, type Ask } from './projects.tsx';
import { Transport } from './transport.tsx';
import { LAYOUTS, VIEW_NAMES, VIEWS, type LayoutName } from './views.ts';
import { startsHere, Welcome } from './welcome.tsx';
import { Workspace } from './workspace.tsx';

type Props = { session: Session };

export function App({ session }: Props): JSX.Element {
  const s = useSession(session), [exporting, setExporting] = useState(false), [ask, setAsk] = useState<Ask | null>(null), [start, setStart] = useState(startsHere), worked = useRef(!start);
  /** The same keys work in every window of the studio. */
  const listen = useCallback((w: Window): (() => void) => {
    const keys = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.defaultPrevented) { e.preventDefault(); if (!(e.target as HTMLElement).closest('dialog')) void saveOr(s, setAsk); return; }
      const field = (e.target as HTMLElement).matches('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable], [contenteditable] *, .monaco-editor *');
      if (field || (e.target as HTMLElement).closest('dialog')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { if (e.shiftKey) s.engine.redo(); else s.engine.undo(); } else if (mod && k === 'y') s.engine.redo();
      else if (mod || e.altKey) return;
      else if (s.free && 'wasdqe'.includes(k)) s.held.add(k);
      else if (k === ' ') s.set({ playing: !s.playing });
      else if (k === 'arrowright' && !(e.target as HTMLElement).matches('input')) s.step(e.shiftKey ? 10 : 1);
      else if (k === 'arrowleft' && !(e.target as HTMLElement).matches('input')) s.step(e.shiftKey ? -10 : -1);
      else if (k === 'home') s.seek(0);
      else if (k === 'f') void present(s, !s.presenting);
      else if (k === 'escape' && s.presenting) void present(s, false);
      else if (k === 'escape' && s.free) s.set({ free: null });
      else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent): void => { s.held.delete(e.key.toLowerCase()); }, blur = (): void => s.held.clear();
    const left = (): void => { if (!w.document.fullscreenElement && s.presenting) s.set({ presenting: false }); };
    w.addEventListener('keydown', keys); w.addEventListener('keyup', up); w.addEventListener('blur', blur); w.document.addEventListener('fullscreenchange', left);
    return () => { w.removeEventListener('keydown', keys); w.removeEventListener('keyup', up); w.removeEventListener('blur', blur); w.document.removeEventListener('fullscreenchange', left); };
  }, [s]);
  useEffect(() => listen(window), [listen]);
  return <div class="studio">
    <Bar session={s} onExport={() => setExporting(true)} ask={setAsk} onStart={() => setStart(true)} />
    {worked.current ? <Workspace session={s} onWindow={listen} /> : <div class="workspace" />}
    <Transport session={s} />
    {start && <Welcome session={s} leave={(then) => { if (s.unsaved) setAsk({ what: 'leave', then }); else then(); }} onClose={() => { worked.current = true; setStart(false); }} />}
    {ask && <ProjectDialogs key={ask.what} session={s} ask={ask} setAsk={setAsk} />}
    {exporting && <Export session={s} onClose={() => setExporting(false)} />}
  </div>;
}

async function present(s: Session, on: boolean): Promise<void> {
  if (on) s.views.show('picture');
  s.set({ presenting: on });
  // The picture may be in a window of its own. Full screen can be refused, and it still fills its window then.
  const d = s.window.document;
  try { if (on) await d.documentElement.requestFullscreen(); else if (d.fullscreenElement) await d.exitFullscreen(); } catch { /* stays in the window */ }
}

/** Every view with a mark when it is open, and the layouts to start from. */
function ViewMenu({ session: s }: Props): JSX.Element {
  const menu = useRef<HTMLDivElement>(null), close = (): void => menu.current!.hidePopover();
  const move = (e: KeyboardEvent): void => {
    const all = [...menu.current!.querySelectorAll('button')], at = all.indexOf(document.activeElement as HTMLButtonElement), to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation(); all[(to + all.length) % all.length].focus();
  };
  return <>
    <button popovertarget="view-menu" aria-haspopup="menu" class="view-button">View</button>
    <div id="view-menu" class="menu" popover="auto" role="menu" ref={menu} onKeyDown={move} onToggle={(e) => { if ((e as ToggleEvent).newState === 'open') menu.current!.querySelector('button')!.focus(); }}>
      <p>Layouts</p>
      {(Object.keys(LAYOUTS) as LayoutName[]).map((l) => <button key={l} role="menuitemradio" aria-checked={s.views.layout === l} onClick={() => { close(); s.views.use(l); }}>{LAYOUTS[l]}</button>)}
      <button role="menuitem" onClick={() => { close(); s.views.reset(); }}>Reset this layout</button>
      <p>Views</p>
      {VIEW_NAMES.map((v) => {
        const open = s.views.open.has(v), behind = open && !s.views.shown.has(v);
        return <button key={v} role="menuitemcheckbox" aria-checked={open} title={open && !behind ? 'Close this view' : 'Bring this view to the front'} onClick={() => { if (open && !behind) s.views.close(v); else { close(); s.views.show(v); } }}>{VIEWS[v]}{behind && <small>behind another tab</small>}</button>;
      })}
    </div>
  </>;
}

const LOOK_NAMES: Record<Look, string> = { picture: 'Picture', clay: 'Clay', facets: 'Facets', normal: 'Normals', albedo: 'Base colour', roughness: 'Roughness', depth: 'Depth', parts: 'Parts' };

function Bar({ session: s, onExport, onStart, ask }: Props & { onExport: () => void; onStart: () => void; ask: (a: Ask) => void }): JSX.Element {
  const h = s.engine.timeline;
  return <header class="bar">
    <button onClick={onStart} title="All scenes and projects, and how to work with an agent">Start page</button>
    <select class="scene-name" aria-label="Scene" value={s.document.name} onChange={(e) => { const to = e.currentTarget.value, go = (): void => void s.open(to); e.currentTarget.value = s.document.name; if (s.unsaved) ask({ what: 'leave', then: go }); else go(); }}>
      {listScenes().map((x) => <option key={x.name} value={x.name}>{x.title}</option>)}
      {!listScenes().some((x) => x.name === s.document.name) && <option value={s.document.name}>{s.document.title}</option>}
    </select>
    <button onClick={() => ask({ what: 'projects' })}>Projects</button><button disabled={!s.unsaved} onClick={() => void saveOr(s, ask)} title="Ctrl+S">{s.unsaved ? 'Save' : 'Saved'}</button>
    <ViewMenu session={s} />
    <button disabled={h.cursor === 0} onClick={() => s.engine.undo()} title="Ctrl+Z">Undo</button>
    <button disabled={h.cursor >= h.entries.length - 1} onClick={() => s.engine.redo()} title="Ctrl+Y">Redo</button>
    <span class="gap" />
    {s.free && <><button onClick={() => s.shotFromView()} title="Cuts to this view at the playhead. At the start of a shot it takes the place of that shot.">New shot from here</button>{s.orbit && <button onClick={() => s.placeShotCamera()}>Put the shot camera here</button>}</>}
    <button aria-pressed={s.free !== null} onClick={() => (s.free ? s.set({ free: null }) : s.lookAround())} title="Leaves the shots as they are. Escape goes back.">Look around</button>
    <button aria-pressed={s.guides} onClick={() => s.set({ guides: !s.guides })}>Guides</button>
    <select aria-label="Look" value={s.look} onChange={(e) => s.set({ look: e.currentTarget.value as Look })}>{s.looks.map((x) => <option key={x} value={x}>{LOOK_NAMES[x]}</option>)}</select>
    <label class="inline"><input type="checkbox" class="switch" checked={s.refine} onChange={(e) => s.set({ refine: e.currentTarget.checked })} />Path trace when still</label>
    <select aria-label="Picture format" value={s.format} onChange={(e) => s.set({ format: e.currentTarget.value })}>{formatsFor(s.document).map((f) => <option key={f}>{f}</option>)}</select>
    <button onClick={() => void present(s, true)} title="F">Present</button>
    <button class="main" onClick={onExport}>Render</button>
  </header>;
}

// -------------------------------------------------------------------- render dialog
interface JobView { id: string; state: string; done: number; total: number; out: string; secondsLeft: number }
const SIZES = { '720': 720, '1080': 1080, '1440': 1440, '2160 (4K)': 2160 } as const;
function Export({ session: s, onClose }: Props & { onClose: () => void }): JSX.Element {
  const [what, setWhat] = useState<'still' | 'video'>('still'), [size, setSize] = useState<keyof typeof SIZES>('1080'), [samples, setSamples] = useState(256), [codec, setCodec] = useState('h264');
  const [state, setState] = useState<{ busy?: boolean; text?: string; bad?: boolean }>({}), [job, setJob] = useState<JobView | null>(null);
  const ratio = s.ratio, short = SIZES[size], even = (x: number): number => Math.round(x / 2) * 2;
  const width = ratio >= 1 ? even(short * ratio) : short, height = ratio >= 1 ? short : even(short / ratio);
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const t = setTimeout(() => void s.call<JobView>('job.status', { id: job.id }).then(setJob, (e: Error) => setState({ text: e.message, bad: true })), 1500);
    return () => clearTimeout(t);
  }, [job]);
  const go = async (): Promise<void> => {
    setState({ busy: true, text: what === 'still' ? 'Rendering' : 'Starting' });
    try {
      if (what === 'still') { const r = await s.call<{ path: string; seconds: number }>('render.frame', { time: s.snapped, shot: s.activeShot.id, width, height, samples }); setState({ text: `Saved ${r.path} in ${Math.round(r.seconds)} s` }); }
      else { setJob(await s.call<JobView>('render.video', { width, height, samples, codec, ...(s.shot ? { shot: s.shot } : {}) })); setState({}); }
    } catch (e) { setState({ text: (e as Error).message, bad: true }); }
  };
  return <Dialog title="Render" onClose={onClose}>
    <div class="row"><span>Make</span><select value={what} onChange={(e) => setWhat(e.currentTarget.value as 'still')}><option value="still">A still of this moment</option><option value="video">A video of the whole scene</option></select></div>
    <div class="row"><span>Size</span><select value={size} onChange={(e) => setSize(e.currentTarget.value as '1080')}>{Object.keys(SIZES).map((k) => <option key={k}>{k}</option>)}</select><small>{width} × {height}</small></div>
    <div class="row"><span>Samples</span><Control def={{ type: 'int', default: 256, min: 8, max: 4096, scale: 'log' }} value={samples} label="Samples" onChange={(v) => setSamples(v as number)} /></div>
    {what === 'video' && <div class="row"><span>Format</span><select value={codec} onChange={(e) => setCodec(e.currentTarget.value)}><option value="h264">H.264, plays everywhere</option><option value="h265">H.265, 10 bit</option><option value="prores">ProRes 422 HQ, for editing</option><option value="ffv1">FFV1, lossless</option></select></div>}
    <p class="actions"><button class="main" disabled={state.busy || job?.state === 'running'} onClick={() => void go()}>{what === 'still' ? 'Render still' : 'Render video'}</button>
      {job?.state === 'running' && <button onClick={() => void s.call<JobView>('job.cancel', { id: job.id }).then(setJob)}>Stop</button>}</p>
    {state.text && <p class={state.bad ? 'error' : 'hint'} role="status">{state.text}</p>}
    {job && <p class="hint" role="status"><progress value={job.done} max={job.total} />{job.state === 'running' ? `${job.done} of ${job.total} frames${job.done > 1 ? `, about ${Math.ceil(job.secondsLeft / 60)} min left` : ''}` : job.state === 'done' ? `Saved ${job.out}` : job.state === 'cancelled' ? `Stopped. The first ${job.done} frames are in ${job.out}` : 'The video failed. The host log says why.'}</p>}
  </Dialog>;
}
