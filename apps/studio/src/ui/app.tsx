import { ownerOf } from '@genesis/agent/film-keys';
import { cutting } from './cut.ts';
import { editing, filmKeys, noHistory, onFilm, showFilm } from './editing.ts';
import { direction } from './direction.ts';
import { AgentLamp } from './agent-lamp.tsx';
import { Bringing } from './bring.tsx';
import { watchDrops } from './models.tsx';
import type { JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Look } from '@genesis/render';
import { toDiagnostics } from '@genesis/sdk';
import { Control, Dialog, Notice, useSession } from './parts.tsx';
import { formatsFor } from './format.ts';
import { MenuBar } from './menu-bar.tsx';
import { showRender } from './renders.tsx';
import type { Session } from './session.ts';
import { showingOf } from './showing.ts';
import { watchPaste } from './showing.tsx';
import { ProjectDialogs, saveOr, type Ask } from './projects.tsx';
import { Transport } from './transport.tsx';
import { startsHere, Welcome } from './welcome.tsx';
import { Workspace } from './workspace.tsx';

type Props = { session: Session };

export function App({ session }: Props): JSX.Element {
  const s = useSession(session), [exporting, setExporting] = useState(false), [ask, setAsk] = useState<Ask | null>(null), [start, setStart] = useState(startsHere), worked = useRef(!start);
  /** The same keys work in every window of the studio. */
  const listen = useCallback((w: Window): (() => void) => {
    const keys = (e: KeyboardEvent): void => {
      if (w.document.querySelector('dialog:modal')) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
        return;
      }
      if (e.defaultPrevented || e.isComposing) return;
      const d = direction(s), film = !s.presenting && onFilm(s.views) && d.film;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (film && !d.pending) s.tell({ text: d.error || (d.busy ? 'Saving the film…' : 'Studio saves the cut and soundtrack as you edit.'), brief: true });
        else if (!(e.target as HTMLElement).closest('dialog')) void saveOr(s, setAsk);
        return;
      }
      if ((e.target as HTMLElement).closest('.cut-editor, .cut-screen, [role=menu], [role=menubar]')) return;
      if (film) { filmKeys(cutting(s), e); return; }
      if (!s.presenting && noHistory(s.views, !!d.film)) return;
      if (e.key === ' ' && (e.target as HTMLElement).closest('button,summary,a,input:not([type=range])')) return;
      const field = (e.target as HTMLElement).matches('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable], [contenteditable] *, .monaco-editor *');
      if (field || (e.target as HTMLElement).closest('dialog')) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'z') { if (e.shiftKey) s.redo(); else s.undo(); } else if (mod && k === 'y') s.redo();
      else if (mod || e.altKey) return;
      else if (s.free && 'wasdqe'.includes(k)) s.held.add(k);
      else if (k === ' ') s.set({ playing: !s.playing });
      else if (k === 'arrowright' && !(e.target as HTMLElement).matches('input')) s.step(e.shiftKey ? 10 : 1);
      else if (k === 'arrowleft' && !(e.target as HTMLElement).matches('input')) s.step(e.shiftKey ? -10 : -1);
      else if (k === 'home') s.seek(0);
      else if (k === 'f') void present(s, !s.presenting);
      else if (k === 'c' && s.token && !s.presenting && !e.repeat) showingOf(s).aim(!showingOf(s).aiming);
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
  useEffect(() => listen(window), [listen]); useEffect(() => watchDrops(document, s), [s]); useEffect(() => watchPaste(document, s), [s]);
  const leave = (then: () => void): void => { if (s.unsaved) setAsk({ what: 'leave', then }); else then(); };
  return <div class="studio">
    <Bar session={s} onExport={() => setExporting(true)} ask={setAsk} leave={leave} onStart={() => setStart(true)} />
    {worked.current ? <Workspace session={s} onWindow={listen} /> : <div class="workspace" />}
    {!onFilm(s.views) && editing(s.views) !== 'renders' && <Transport session={s} />}
    {!start && !s.presenting && <Notice session={s} />}
    {start && <Welcome session={s} leave={leave} first={!worked.current} onClose={() => { worked.current = true; setStart(false); }} />}
    <Bringing session={s} leave={leave} />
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

const LOOK_NAMES: Record<Look, string> = { picture: 'Picture', clay: 'Clay', facets: 'Facets', normal: 'Normals', albedo: 'Base colour', roughness: 'Roughness', depth: 'Depth', parts: 'Parts' };

function Bar({ session: s, onExport, onStart, ask, leave }: Props & { onExport: () => void; onStart: () => void; ask: (a: Ask) => void; leave: (then: () => void) => void }): JSX.Element {
  const d = direction(s), f = d.film, v = s.views, here = editing(v), cuttingFilm = onFilm(v);
  useEffect(() => { if (ownerOf(s.document.name)) void d.sync(); }, [s.document.name]);
  const scene = !cuttingFilm && here !== 'renders';
  const sound = here === 'score' || here === 'mix', mix = !!f && (!!d.here || v.layout === 'cut');
  const inCut = cuttingFilm || (here === 'renders' && v.layout === 'cut');
  const label = f && inCut ? f.title : s.document.title;
  const detail = f && inCut
    ? d.error ? 'Check the film' : d.busy || (d.pending ? 'Scene not saved' : f.problems.length ? 'Missing sources' :
      `${f.timing.clips.length} ${f.timing.clips.length === 1 ? 'shot' : 'shots'} · ${+(f.timing.total / f.fps).toFixed(2)} s · ${f.fps} fps`)
    : s.unsaved ? 'Scene not saved' : d.here ? f?.title : s.project ? 'Saved project' : 'Scene';
  const go = (to: 'picture' | 'sound' | 'renders'): void => {
    if (f) cutting(s).pause();
    s.set({ playing: false });
    if (to === 'renders') { v.show('renders'); return; }
    if (to !== v.layout) v.use(to);
    if (to === 'sound' && v.shown.has('renders')) v.show('picture');
    v.show(to === 'picture' ? 'picture' : 'network');
  };
  return <header class="bar">
    <div class="work-row">
      <MenuBar session={s} ask={ask} start={onStart} leave={leave} save={() => void saveOr(s, ask)} {...(f && cuttingFilm ? { production: d } : {})} />
      <p class="scene-name" title={label}><b>{label}</b><small>{detail}</small></p>
      <nav class="work-modes" aria-label="Workspace">
        <button aria-pressed={here === 'picture'} title={`Edit the open scene · ${s.document.title}`} onClick={() => go('picture')}>Picture</button>
        {s.token && <button aria-pressed={here === 'film'} title={f ? `Return to ${f.title}` : 'Start or open a film'} onClick={() => showFilm(d)}>Film</button>}
        <button aria-pressed={sound} title={mix ? `Mix the soundtrack of ${f.title}` : 'Open the scene score'} onClick={() => mix ? showFilm(d, true) : go('sound')}>Sound</button>
        {s.token && <button aria-pressed={here === 'renders'} title="Watch a film or manage the render queue" onClick={() => go('renders')}>Renders</button>}
      </nav>
      <AgentLamp session={s} />
      {here === 'mix' && <button class="scene-score" title={`Sound for the open scene · ${s.document.title}`} onClick={() => go('sound')}>Scene score</button>}
    </div>
    {scene && v.shown.has('picture') && <div class="picture-tools" role="group" aria-label="Picture controls">
    {s.free && <><button onClick={() => s.shotFromView()} title="Cuts to this view at the playhead. At the start of a shot it takes the place of that shot.">New shot from here</button>{s.orbit && <button onClick={() => s.placeShotCamera()}>Put the shot camera here</button>}</>}
    <button aria-pressed={s.free !== null} onClick={() => (s.free ? s.set({ free: null }) : s.lookAround())} title="Leaves the shots as they are. Escape goes back.">Look around</button>
    <button aria-pressed={s.handles} title="Move lights, objects and the point the camera looks at in the picture" onClick={() => s.set({ handles: !s.handles })}>Handles</button>
    <button aria-pressed={s.guides} onClick={() => s.set({ guides: !s.guides })}>Guides</button>
    <select aria-label="Look" value={s.look} onChange={(e) => s.set({ look: e.currentTarget.value as Look })}>{s.looks.map((x) => <option key={x} value={x}>{LOOK_NAMES[x]}</option>)}</select>
    <label class="inline" title="Traces the paths of light while nothing moves, for a picture without shortcuts"><input type="checkbox" class="switch" checked={s.refine} onChange={(e) => s.set({ refine: e.currentTarget.checked })} />Path trace</label>
    <select aria-label="Picture format" value={s.format} onChange={(e) => s.set({ format: e.currentTarget.value })}>{formatsFor(s.document).map((f) => <option key={f}>{f}</option>)}</select>
    <button onClick={() => void present(s, true)} title="F">Present</button>
    <button class="main" onClick={onExport}>{d.here || s.views.layout === 'cut' ? 'Render scene' : 'Render'}</button>
    </div>}
  </header>;
}

// -------------------------------------------------------------------- render dialog
const SIZES = { '720': 720, '1080': 1080, '1440': 1440, '2160 (4K)': 2160 } as const;
function Export({ session: s, onClose }: Props & { onClose: () => void }): JSX.Element {
  const [what, setWhat] = useState<'still' | 'video'>('still'), [size, setSize] = useState<keyof typeof SIZES>('1080'), [samples, setSamples] = useState(256), [codec, setCodec] = useState('h264');
  const [state, setState] = useState<{ busy?: boolean; text?: string }>({});
  const ratio = s.ratio, short = SIZES[size], even = (x: number): number => Math.round(x / 2) * 2;
  const width = ratio >= 1 ? even(short * ratio) : short, height = ratio >= 1 ? short : even(short / ratio);
  /** The Renders view follows the work from here on, so the dialog can go. */
  const go = async (): Promise<void> => {
    if (what === 'still') {
      s.call('render.frame', { time: s.snapped, shot: s.activeShot.id, width, height, samples }).catch((e: unknown) => s.tell({ stays: true, text: `The picture failed. ${toDiagnostics(e)[0].message}` }));
      onClose(); showRender(s); return;
    }
    setState({ busy: true, text: 'Starting' });
    try { await s.call('render.video', { width, height, samples, codec, ...(s.shot ? { shot: s.shot } : {}) }); onClose(); showRender(s); } catch (e) { setState({ text: toDiagnostics(e).map((d) => `${d.message}${d.hint ? `. ${d.hint}` : ''}`).join(' ') }); }
  };
  return <Dialog title="Render" onClose={onClose}>
    <div class="row"><span>Make</span><select value={what} onChange={(e) => setWhat(e.currentTarget.value as 'still')}><option value="still">A still of this moment</option><option value="video">A video of the whole scene</option></select></div>
    <div class="row"><span>Size</span><select value={size} onChange={(e) => setSize(e.currentTarget.value as '1080')}>{Object.keys(SIZES).map((k) => <option key={k}>{k}</option>)}</select><small>{width} × {height}</small></div>
    <div class="row"><span>Samples</span><Control def={{ type: 'int', default: 256, min: 8, max: 4096, scale: 'log' }} value={samples} label="Samples" onChange={(v) => setSamples(v as number)} /></div>
    {what === 'video' && <div class="row"><span>Format</span><select value={codec} onChange={(e) => setCodec(e.currentTarget.value)}><option value="h264">H.264, plays everywhere</option><option value="h265">H.265, 10 bit</option><option value="prores">ProRes 422 HQ, for editing</option><option value="ffv1">FFV1, lossless</option></select></div>}
    <p class="actions"><button class="main" disabled={state.busy} onClick={() => void go()}>{what === 'still' ? 'Render still' : 'Render video'}</button></p>
    {state.text && <p class={state.busy ? 'hint' : 'error'} role="status">{state.text}</p>}
  </Dialog>;
}
