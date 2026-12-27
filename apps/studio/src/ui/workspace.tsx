import { render, type ComponentType, type JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { createDockview, type DockviewApi, type IContentRenderer, type SerializedDockview } from 'dockview';
import 'dockview/dist/styles/dockview.css';
import { AppSettings } from './app-settings.tsx';
import { Curves } from './curves.tsx';
import { Inspector } from './inspector.tsx';
import { Performance } from './performance.tsx';
import { Renders } from './renders.tsx';
import type { Session } from './session.ts';
import { Library, Steps, Tree, Variations } from './shelf.tsx';
import { Stage } from './stage.tsx';
import { Film } from './timeline.tsx';
import { LAYOUTS, VIEWS, type LayoutName, type ViewName } from './views.ts';

type Panel = ComponentType<{ session: Session }>;

/** The editor and its languages are large, and many visits never need them. */
function later(load: () => Promise<Panel>): Panel {
  return function Later({ session }) {
    const [Loaded, setLoaded] = useState<Panel | null>(null), [wrong, setWrong] = useState(false);
    useEffect(() => { load().then((m) => setLoaded(() => m), (e: unknown) => { console.error(e); setWrong(true); }); }, []);
    return Loaded ? <Loaded session={session} /> : <p class="hint opening">{wrong ? 'This view did not load. Reload the window to try again.' : 'Opening'}</p>;
  };
}
const PANELS: Record<ViewName, Panel> = {
  guide: later(async () => (await import('./film-guide.tsx')).FilmGuide),
  mixer: later(async () => (await import('./mixer.tsx')).Mixer),
  shots: later(async () => (await import('./sequence.tsx')).Shots),
  monitor: later(async () => (await import('./sequence.tsx')).Monitor),
  sequence: later(async () => (await import('./sequence.tsx')).Sequence),
  production: later(async () => (await import('./production.tsx')).Production),
  picture: Stage, scene: Tree, library: Library, variations: Variations, history: Steps, settings: Inspector, film: Film, curves: Curves, performance: Performance, renders: Renders, app: AppSettings,
  files: later(async () => (await import('./source.tsx')).Files), code: later(async () => (await import('./source.tsx')).Code), problems: later(async () => (await import('./source.tsx')).Problems), explain: later(async () => (await import('./source.tsx')).Explain),
  sketch: later(async () => (await import('./source.tsx')).Sketch), 'sketch-picture': later(async () => (await import('./source.tsx')).SketchPicture), 'sketch-wgsl': later(async () => (await import('./source.tsx')).SketchWgsl),
  agent: later(async () => (await import('./agent.tsx')).Agent), network: later(async () => (await import('../sound/panels.tsx')).Network), score: later(async () => (await import('../sound/panels.tsx')).Score),
};

/** Where a closed view comes back when nothing is left of the group it was in. */
interface Home { with: readonly ViewName[]; side: 'left' | 'right' | 'above' | 'below'; size: number }
const HOME: Record<ViewName, Home> = {
  guide: { with: ['agent', 'settings'], side: 'right', size: 326 },
  mixer: { with: ['agent', 'settings'], side: 'right', size: 326 },
  shots: { with: ['production', 'scene'], side: 'left', size: 306 },
  monitor: { with: ['picture', 'renders'], side: 'right', size: 640 },
  sequence: { with: ['film', 'curves'], side: 'below', size: 234 },
  production: { with: ['scene', 'library'], side: 'left', size: 306 },
  picture: { with: ['renders'], side: 'right', size: 640 }, renders: { with: ['picture'], side: 'right', size: 640 },
  scene: { with: ['library', 'variations', 'history', 'files'], side: 'right', size: 304 }, library: { with: ['scene', 'variations', 'history', 'files'], side: 'right', size: 304 },
  variations: { with: ['library', 'scene', 'history', 'files'], side: 'right', size: 304 }, history: { with: ['scene', 'library', 'variations', 'files'], side: 'right', size: 304 },
  settings: { with: ['explain'], side: 'right', size: 304 }, app: { with: ['settings', 'explain', 'scene'], side: 'right', size: 340 },
  film: { with: ['curves', 'performance', 'problems'], side: 'below', size: 170 }, curves: { with: ['film', 'performance', 'problems'], side: 'below', size: 300 }, performance: { with: ['film', 'curves', 'problems'], side: 'below', size: 300 },
  files: { with: ['scene', 'library'], side: 'left', size: 220 }, code: { with: ['sketch'], side: 'right', size: 760 }, problems: { with: ['film', 'curves', 'performance'], side: 'below', size: 170 }, explain: { with: ['settings'], side: 'right', size: 340 },
  sketch: { with: ['code'], side: 'left', size: 700 }, 'sketch-picture': { with: [], side: 'right', size: 480 }, 'sketch-wgsl': { with: ['problems'], side: 'below', size: 300 },
  agent: { with: [], side: 'left', size: 300 }, network: { with: ['picture'], side: 'right', size: 900 }, score: { with: ['film', 'curves'], side: 'below', size: 194 },
};

/** A row or column of the starting layouts. The first view of a group is in front. */
interface Place { views: readonly ViewName[]; at?: ViewName; side?: Home['side']; w?: number; h?: number }
function starting(name: LayoutName, w: number, h: number): readonly Place[] {
  // A narrow window has room for one column.
  if (name === 'cut') return w < 900
    ? [{ views: ['picture', 'monitor', 'renders', 'mixer'] }, { views: ['production', 'sequence', 'shots', 'agent', 'scene', 'settings', 'film'], side: 'below', h: Math.round(h * 0.53) }]
    : [{ views: ['picture', 'monitor', 'renders'] }, { views: ['production', 'shots', 'scene', 'library'], side: 'left', w: Math.min(320, Math.round(w * 0.26)) },
      { views: ['agent', 'mixer', 'settings', 'history'], at: 'picture', side: 'right', w: Math.min(332, Math.round(w * 0.26)) },
      { views: ['sequence', 'film', 'curves', 'performance'], side: 'below', h: Math.round(Math.min(310, Math.max(263, h * 0.34))) }];
  if (w < 900) return name === 'picture' ? [{ views: ['picture', 'renders'] }, { views: ['agent', 'settings', 'scene', 'film', 'library'], side: 'below', h: Math.round(h * 0.45) }]
    : name === 'code' ? [{ views: ['code', 'files'] }, { views: ['picture', 'explain', 'problems', 'settings'], side: 'below', h: Math.round(h * 0.4) }]
      : name === 'sound' ? [{ views: ['agent', 'network', 'code'] }, { views: ['score', 'picture'], side: 'below', h: Math.round(h * 0.4) }]
        : [{ views: ['sketch', 'sketch-wgsl'] }, { views: ['sketch-picture', 'explain'], side: 'below', h: Math.round(h * 0.4) }];
  const side = Math.round(Math.min(560, w * 0.3));
  if (name === 'picture') return [
    // The agent works on the left, over the whole height, and the person sets things on the right.
    { views: ['picture', 'renders'] }, { views: ['agent'], side: 'left', w: 316 }, { views: ['film', 'curves', 'performance'], at: 'picture', side: 'below', h: 200 },
    { views: ['scene', 'library', 'variations', 'history'], at: 'picture', side: 'right', w: 304 }, { views: ['settings'], at: 'scene', side: 'below', h: Math.round((h - 200) * 0.6) },
  ];
  if (name === 'code') return [
    { views: ['code'] }, { views: ['film', 'curves', 'problems'], side: 'below', h: 132 },
    { views: ['files', 'scene', 'agent'], at: 'code', side: 'left', w: 260 }, { views: ['picture'], at: 'code', side: 'right', w: side }, { views: ['explain', 'settings'], at: 'picture', side: 'below', h: Math.round(h * 0.42) },
  ];
  if (name === 'sound') {
    // The agent works in the middle. The person reads on the left what it does.
    const left = Math.round(Math.min(330, Math.max(270, w * 0.21)));
    return [{ views: ['network'] }, { views: ['score'], side: 'below', h: 194 }, { views: ['agent'], at: 'network', side: 'left', w: left }, { views: ['code'], at: 'network', side: 'below', h: Math.round((h - 194) * (h < 700 ? 0.55 : 0.45)) }, { views: ['picture'], at: 'code', side: 'right', w: Math.round((w - left) * 0.38) }];
  }
  return [{ views: ['sketch'] }, { views: ['sketch-wgsl'], side: 'below', h: Math.round(h * 0.26) }, { views: ['sketch-picture'], at: 'sketch', side: 'right', w: Math.round(Math.min(900, w * 0.42)) }, { views: ['explain'], at: 'sketch-picture', side: 'below', h: Math.round(h * 0.32) }];
}

interface Kept { now: LayoutName; saved: Partial<Record<LayoutName, SerializedDockview>>; friends: Partial<Record<ViewName, ViewName[]>> }
const KEPT = 'genesis.layouts';
const kept = (): Kept => { try { const k = JSON.parse(localStorage.getItem(KEPT) ?? '') as Kept; return { now: k.now, saved: k.saved, friends: k.friends }; } catch { return { now: 'picture', saved: {}, friends: {} }; } };

/** The panels of the window. A person can move, stack, resize, close and tear them off, and the arrangement stays for the next visit. */
export function Workspace({ session: s, onWindow }: { session: Session; onWindow: (w: Window) => () => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const memory = kept(), mounted = new Map<string, HTMLElement>();
    let api: DockviewApi, busy = true, timer = 0;
    const content = (id: string): IContentRenderer => {
      const element = document.createElement('div'), View = PANELS[id as ViewName];
      element.className = `view view-${id}`;
      return { element, init: () => { mounted.set(id, element); if (View) render(<View session={s} />, element); }, dispose: () => { render(null, element); mounted.delete(id); } };
    };
    api = createDockview(box.current!, {
      createComponent: ({ name }) => content(name), popoutUrl: '/popout.html', floatingGroupBounds: 'boundedWithinViewport', scrollbars: 'native',
      theme: { name: 'genesis', className: 'genesis-dock', colorScheme: 'dark', gap: 1, dndTabIndicator: 'line', dndOverlayMounting: 'absolute' },
      getTabContextMenuItems: ({ panel }) => ['maximize', 'float', ...(panel.id === 'sketch-picture' ? [] : (['popout'] as const)), 'separator', 'close', 'closeOthers'],
      createWatermarkComponent: () => {
        const element = document.createElement('div');
        element.className = 'watermark';
        return { element, init: () => render(<><p>Every view is closed. The View menu at the top brings each of them back.</p><button onClick={() => reset()}>Restore this layout</button></>, element), dispose: () => render(null, element) };
      },
    });
    const has = (v: ViewName): boolean => api.getPanel(v) !== undefined;
    const panel = (v: ViewName, where: Parameters<DockviewApi['addPanel']>[0]['position'], size: { w?: number; h?: number } = {}, inactive = false): void => {
      // A frame starts again when it moves in the page, so its panel keeps its element in place.
      api.addPanel({ id: v, component: v, title: VIEWS[v], inactive, renderer: v === 'sketch-picture' ? 'always' : 'onlyWhenVisible', minimumWidth: 120, minimumHeight: 60, ...(where ? { position: where } : {}), ...(size.w ? { initialWidth: size.w } : {}), ...(size.h ? { initialHeight: size.h } : {}) });
    };
    const build = (name: LayoutName): void => {
      api.clear();
      for (const g of starting(name, box.current!.clientWidth, box.current!.clientHeight)) {
        const [first, ...rest] = g.views;
        panel(first, g.at ? { referencePanel: g.at, direction: g.side! } : g.side ? { direction: g.side } : undefined, g);
        for (const v of rest) panel(v, { referencePanel: first, direction: 'within' }, {}, true);
      }
      api.getPanel(name === 'sound' ? 'network' : name)?.api.setActive();
    };
    /** Counts belong in the tab, where they show even when the view is behind another. */
    const counts = new Map<ViewName, number>(), name = (v: ViewName): void => { const n = counts.get(v) ?? 0, title = n > 0 ? `${VIEWS[v]} (${n})` : VIEWS[v], p = api.getPanel(v); if (p && p.title !== title) p.api.setTitle(title); };
    const report = (): void => {
      for (const v of counts.keys()) name(v);
      const open = new Set<ViewName>(), shown = new Set<ViewName>();
      for (const p of api.panels) { open.add(p.id as ViewName); if (p.api.isVisible) shown.add(p.id as ViewName); }
      s.views.report(memory.now, open, shown, api.activePanel?.id as ViewName | undefined);
    };
    const save = (): void => { clearTimeout(timer); timer = 0; memory.saved[memory.now] = api.toJSON(); localStorage.setItem(KEPT, JSON.stringify(memory)); };
    const changed = (): void => { if (busy) return; report(); clearTimeout(timer); timer = window.setTimeout(save, 400); };
    const open = (name: LayoutName): void => {
      busy = true; memory.now = name;
      const old = memory.saved[name];
      // A layout from an older version of the studio may name views that are gone.
      try { if (old && Object.keys(old.panels).every((id) => id in VIEWS)) api.fromJSON(old, { reuseExistingPanels: true }); else build(name); } catch (e) { console.warn('the saved layout does not fit', e); build(name); }
      busy = false; report(); save();
    };
    const reset = (): void => { delete memory.saved[memory.now]; memory.friends = {}; open(memory.now); };
    const enter = (v: ViewName): void => {
      if (!has(v)) {
        const home = HOME[v], beside = [...(memory.friends[v] ?? []), ...home.with].find(has);
        if (beside) panel(v, { referencePanel: beside, direction: 'within' });
        else panel(v, api.panels.length ? { direction: home.side } : undefined, home.side === 'left' || home.side === 'right' ? { w: home.size } : { h: home.size });
      }
    };
    const bring = (v: ViewName): boolean => { if (api.hasMaximizedGroup()) return false; enter(v); api.getPanel(v)!.api.setActive(); return true; };
    const show = (v: ViewName): void => {
      enter(v);
      const p = api.getPanel(v)!;
      if (api.hasMaximizedGroup() && !p.api.isMaximized()) api.exitMaximizedGroup();
      p.api.setActive(); p.api.getWindow().focus();
    };
    const cover = (v: ViewName): void => {
      const current = api.getPanel(v);
      if (!current?.api.isVisible) return;
      const group = api.groups.find((g) => g.panels.some((p) => p.id === v));
      const other = group?.panels.find((p) => p.id !== v);
      if (other) other.api.setActive();
      else current.api.close();
    };
    const gone = api.onDidRemovePanel(() => changed());
    // The company of a panel is where it comes back to.
    const company = api.onWillMutateLayout(() => { for (const g of api.groups) { const names = g.panels.map((p) => p.id as ViewName); for (const n of names) if (names.length > 1) memory.friends[n] = names.filter((x) => x !== n); } });
    const windows = new Map<object, () => void>();
    const out = api.onDidAddPopoutGroup((g) => { windows.set(g, onWindow(g.window)); }), back = api.onDidRemovePopoutGroup((g) => { windows.get(g)?.(); windows.delete(g); });
    const failed = api.onDidOpenPopoutWindowFail(() => s.tell({ stays: true, text: 'The browser did not open a second window. Allow pop-ups for this page to move a view out.' }));
    const layout = api.onDidLayoutChange(changed), active = api.onDidActivePanelChange(changed);
    open(memory.now in LAYOUTS ? memory.now : 'picture');
    const detach = s.views.attach({ show, bring, cover, close: (v) => { api.getPanel(v)?.api.close(); }, use: (l) => { save(); open(l); }, reset, count: (v, n) => { counts.set(v, n); name(v); } });
    const leave = (): void => { if (timer) save(); };
    addEventListener('pagehide', leave);
    return () => { removeEventListener('pagehide', leave); leave(); detach(); for (const d of [gone, company, out, back, failed, layout, active]) d.dispose(); for (const f of windows.values()) f(); api.dispose(); };
  }, [s]);
  return <div class="workspace" ref={box} />;
}
