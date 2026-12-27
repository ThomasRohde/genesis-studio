import { render, type JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import type { Look } from '@genesis/render';
import { findScene } from '../../scenes.ts';
import { Curves } from '../../ui/curves.tsx';
import { Film } from '../../ui/timeline.tsx';
import { Inspector } from '../../ui/inspector.tsx';
import { Library, Steps, Tree, Variations } from '../../ui/shelf.tsx';
import { Notice, useSession } from '../../ui/parts.tsx';
import { posterTime } from '../../ui/posters.ts';
import { formatsFor } from '../../ui/format.ts';
import { Session } from '../../ui/session.ts';
import { Stage } from '../../ui/stage.tsx';
import { Transport } from '../../ui/transport.tsx';
import { Export, Save, Scenes, Tools } from './dialogs.tsx';
import { recover } from './projects.ts';
import { Score } from './score.ts';
import { pageTools } from './tools.ts';
import { contextOf, initialAccess, rememberAccess, register, type Access } from './webmcp.ts';
import iris from './iris.svg';

type DialogName = 'scenes' | 'save' | 'export' | 'tools';
type Side = 'scene' | 'library' | 'variations' | 'history';
const panels: Record<Side, string> = { scene: 'Scene', library: 'Library', variations: 'Variations', history: 'History' };
const looks: Record<Look, string> = { picture: 'Picture', clay: 'Clay', facets: 'Facets', normal: 'Normals', albedo: 'Base colour', roughness: 'Roughness', depth: 'Depth', parts: 'Parts' };
const paths = {
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-3',
  redo: 'M16 4l5 5-5 5m5-5H10a6 6 0 0 0 0 12h3',
  panel: 'M3 4H21V20H3ZM15 4V20',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  volume: 'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
};
function Icon({ name }: { name: keyof typeof paths }): JSX.Element {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

async function present(s: Session): Promise<void> {
  s.set({ presenting: !s.presenting });
  try {
    if (s.presenting) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch { /* The stage can fill the tab without access to the whole display. */ }
}

function keys(s: Session, open: (name: DialogName) => void): () => void {
  const down = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || document.querySelector('dialog') || (e.target as Element).closest('input,textarea,select,[contenteditable]')) return;
    const k = e.key.toLowerCase(), mod = e.metaKey || e.ctrlKey;
    if (mod && k === 's') { if (!s.presenting) open('save'); }
    else if (mod && k === 'z') e.shiftKey ? s.redo() : s.undo();
    else if (mod && k === 'y') s.redo();
    else if (e.altKey || mod) return;
    else if (k === ' ' && !(e.target as Element).closest('button,a,summary')) s.set({ playing: !s.playing });
    else if (k === 'arrowright') s.step(e.shiftKey ? 10 : 1);
    else if (k === 'arrowleft') s.step(e.shiftKey ? -10 : -1);
    else if (k === 'home') s.seek(0);
    else if ((!e.repeat && k === 'f') || (k === 'escape' && s.presenting)) void present(s);
    else if (k === 'escape' && s.free) s.set({ free: null });
    else if (s.free && 'wasdqe'.includes(k)) s.held.add(k);
    else return;
    e.preventDefault();
  };
  const up = (e: KeyboardEvent): void => { s.held.delete(e.key.toLowerCase()); };
  const clear = (): void => s.held.clear();
  const exit = (): void => { if (!document.fullscreenElement && s.presenting) s.set({ presenting: false }); };
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', clear);
  document.addEventListener('fullscreenchange', exit);
  return () => {
    window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', clear);
    document.removeEventListener('fullscreenchange', exit);
  };
}

function Workbench({ session, score }: { session: Session; score: Score }): JSX.Element {
  const s = useSession(session), [side, panel] = useState<Side>('scene'), [inspect, toggle] = useState(true);
  const [dialog, modal] = useState<DialogName | null>(null), [curve, curves] = useState(false);
  const [access, set] = useState<Access>(initialAccess), [connected, connect] = useState(false), [problem, message] = useState('');
  const allow = (mode: Access): void => { set(mode); rememberAccess(mode); };
  const locked = useRef(false), tools = useRef<ReturnType<typeof pageTools> | null>(null);
  const all = tools.current ??= pageTools(s, () => locked.current || s.presenting);
  const open = (name: DialogName): void => { locked.current = true; s.set({ playing: false }); modal(name); };
  const close = (): void => { modal(null); locked.current = false; };
  useEffect(() => keys(s, open), [s]);
  useLayoutEffect(() => {
    const api = contextOf(document, navigator);
    message(''); connect(false);
    if (!api) return;
    try {
      const stop = register(api, all, access, (name) => {
        if (name === 'scene_open') panel('scene');
        s.tell({ text: 'WebMCP · ' + name.replaceAll('_', ' '), brief: true });
      });
      connect(true);
      return stop;
    } catch { message('The browser could not register these tools. Reload the page in Ternlet.'); }
  }, [access, all, s]);
  useEffect(() => s.views.attach({
    show(name) { if (name === 'settings') { panel('scene'); toggle(true); } },
    use() {}, close() {}, reset() {}, count() {},
  }), [s]);
  useEffect(() => {
    const shown = new Set<typeof side | 'settings' | 'picture' | 'film' | 'curves'>(['picture', curve ? 'curves' : 'film']);
    if (inspect) { shown.add(side); if (side === 'scene') shown.add('settings'); }
    s.views.report('picture', shown, shown, 'picture');
  }, [s, inspect, side, curve]);
  const { entries, cursor } = s.engine.timeline, title = s.document.title;
  const state = access === 'off' ? 'Off' : !connected ? 'Unavailable' : access === 'edit' ? 'Read and edit' : 'Read only';
  const sound = score.loading ? 'Preparing…' : score.slow ? 'Slow playback' : score.on ? 'Sound on' : 'Sound off';
  return <div class={'web-studio' + (inspect ? ' with-panel' : '')}>
    <header class="site-head">
      <div class="brand"><img src={iris} width="30" height="30" alt="" /><span>Genesis Studio</span><small>WEB</small></div>
      <button onClick={() => open('scenes')}><Icon name="grid" />Scenes</button>
      <h1 title={title}>{title}{s.unsaved && <span aria-label="Unsaved changes"> •</span>}</h1>
      <div class="undo-pair">
        <button aria-label="Undo" title="Undo (Ctrl+Z)" disabled={cursor <= 0} onClick={() => s.undo()}><Icon name="undo" /></button>
        <button aria-label="Redo" title="Redo (Ctrl+Y)" disabled={cursor >= entries.length - 1} onClick={() => s.redo()}><Icon name="redo" /></button>
      </div>
      <button class="site-tools" data-active={connected && access !== 'off'} onClick={() => open('tools')} title={'WebMCP · ' + state}><i />WebMCP</button>
      <button onClick={() => open('save')} title="Save a browser copy (Ctrl+S)">Save</button>
      <button class="main" onClick={() => open('export')}><Icon name="export" />Export</button>
    </header>
    <div class="site-desk">
      <div class="site-direct" role="toolbar" aria-label="Picture controls">
        <button aria-pressed={!!s.free} onClick={() => s.free ? s.set({ free: null }) : s.lookAround()}>Look around</button>
        {s.free && <button onClick={() => s.shotFromView()}>New shot from here</button>}
        {s.free && s.orbit && <button onClick={() => s.placeShotCamera()}>Move shot camera</button>}
        <button aria-pressed={s.handles} onClick={() => s.set({ handles: !s.handles })}>Handles</button>
        <button aria-pressed={s.guides} onClick={() => s.set({ guides: !s.guides })}>Guides</button>
        <select aria-label="Look" value={s.look} onChange={(e) => s.set({ look: e.currentTarget.value as Look })}>{s.looks.map((l) => <option key={l} value={l}>{looks[l]}</option>)}</select>
        <label class="inline"><input type="checkbox" class="switch" checked={s.refine} onChange={() => s.set({ refine: !s.refine })} />Path trace</label>
        <select aria-label="Picture format" value={s.format} onChange={(e) => s.set({ format: e.currentTarget.value })}>{formatsFor(s.document).map((f) => <option key={f}>{f}</option>)}</select>
        <button aria-label="Present" title="Present (F)" onClick={() => void present(s)}><Icon name="expand" /></button>
        <button aria-label="Inspector" title="Show or hide the inspector" aria-pressed={inspect} onClick={() => toggle(!inspect)}><Icon name="panel" /></button>
      </div>
      <div class="view view-picture"><Stage session={s} /></div>
      <div class="site-cut">
        <div class="site-tabs">
          <button aria-pressed={!curve} onClick={() => curves(false)}>Animation</button>
          <button aria-pressed={curve} onClick={() => curves(true)}>Curves</button>
          <small>{s.document.duration} s &nbsp;·&nbsp; {s.document.fps} fps</small>
          {score.available && <button class="site-sound" aria-pressed={score.on} title="Play the procedural soundtrack" onClick={() => void score.toggle()}><Icon name="volume" />{sound}</button>}
        </div>
        <div class={'view ' + (curve ? 'view-curves' : 'view-film')}>{curve ? <Curves session={s} /> : <Film session={s} />}</div>
        <Transport session={s} />
      </div>
      {!s.presenting && <Notice session={s} />}
    </div>
    {inspect && <aside class="site-panel" aria-label="Scene editor">
      <nav class="site-tabs" aria-label="Editor panels">{(Object.keys(panels) as Side[]).map((p) => <button key={p} aria-pressed={p === side} onClick={() => panel(p)}>{panels[p]}</button>)}</nav>
      {side === 'scene' ? <div class="site-node">
        <div class="view"><Tree session={s} /></div>
        <div class="view" key={s.document.name + ':' + s.selected}><Inspector session={s} /></div>
      </div> : <div class="view" key={side + ':' + s.document.name}>{side === 'library' ? <Library session={s} /> : side === 'variations' ? <Variations session={s} /> : <Steps session={s} />}</div>}
    </aside>}
    {dialog === 'scenes' && <Scenes s={s} close={close} />}
    {dialog === 'save' && <Save s={s} close={close} />}
    {dialog === 'tools' && <Tools access={access} set={allow} connected={connected} tools={all} problem={problem} close={close} />}
    {dialog === 'export' && <Export s={s} score={score} close={close} />}
  </div>;
}

export async function start(root: HTMLElement, lost: () => void): Promise<void> {
  let stop = (): void => {};
  const engine = await Engine.create(createLibrary(), () => { stop(); render(null, root); lost(); });
  const first = findScene('perpetual-machine');
  engine.open(first);
  const session = new Session(engine, '');
  session.seek(posterTime(first)); session.set({ selected: session.activeShot.camera.node });
  recover(session);
  const score = new Score(session);
  render(<Workbench session={session} score={score} />, root);
  const end = session.run();
  stop = () => { score.off(); end(); };
}
