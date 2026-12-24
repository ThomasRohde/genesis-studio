import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { DEFAULT_GRADE, defineScene, ref, resolveParams, type AnyGenerator, type Grade, type ParamDef, type SceneDocument, type SceneNode } from '@genesis/sdk';
import type { Look } from '@genesis/render';
import { listScenes } from '../scenes.ts';
import { Control, Dialog, Picture, useSession } from './parts.tsx';
import { FORMATS, labelOf, type Session } from './session.ts';
import { Dock } from './dock.tsx';
import { ProjectDialogs, saveOr, type Ask } from './projects.tsx';
import { dolly, fly, look, orbit } from './view.ts';

type Props = { session: Session };

export function App({ session }: Props): JSX.Element {
  const s = useSession(session), [exporting, setExporting] = useState(false), [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    const keys = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !e.defaultPrevented) { e.preventDefault(); if (!(e.target as HTMLElement).closest('dialog')) void saveOr(s, setAsk); return; }
      const field = (e.target as HTMLElement).matches('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable], [contenteditable] *');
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
    const left = (): void => { if (!document.fullscreenElement && s.presenting) s.set({ presenting: false }); };
    addEventListener('keydown', keys); addEventListener('keyup', up); addEventListener('blur', blur); document.addEventListener('fullscreenchange', left);
    return () => { removeEventListener('keydown', keys); removeEventListener('keyup', up); removeEventListener('blur', blur); document.removeEventListener('fullscreenchange', left); };
  }, [s]);
  return <div class={`studio${s.presenting ? ' presenting' : ''}`}>
    <Bar session={s} onExport={() => setExporting(true)} ask={setAsk} />
    <Shelf session={s} />
    <Stage session={s} />
    <Inspector session={s} />
    <Dock session={s} />
    {ask && <ProjectDialogs key={ask.what} session={s} ask={ask} setAsk={setAsk} />}
    {exporting && <Export session={s} onClose={() => setExporting(false)} />}
  </div>;
}

async function present(s: Session, on: boolean): Promise<void> {
  s.set({ presenting: on });
  // Full screen can be refused, and hiding the panels still works then.
  try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* stays in the window */ }
}

const LOOK_NAMES: Record<Look, string> = { picture: 'Picture', clay: 'Clay', facets: 'Facets', normal: 'Normals', albedo: 'Base colour', roughness: 'Roughness', depth: 'Depth', parts: 'Parts' };

function Bar({ session: s, onExport, ask }: Props & { onExport: () => void; ask: (a: Ask) => void }): JSX.Element {
  const h = s.engine.timeline;
  return <header class="bar">
    <select class="scene-name" aria-label="Scene" value={s.document.name} onChange={(e) => { const to = e.currentTarget.value, go = (): void => void s.open(to); e.currentTarget.value = s.document.name; if (s.unsaved) ask({ what: 'leave', then: go }); else go(); }}>
      {listScenes().map((x) => <option key={x.name} value={x.name}>{x.title}</option>)}
      {!listScenes().some((x) => x.name === s.document.name) && <option value={s.document.name}>{s.document.title}</option>}
    </select>
    <button onClick={() => ask({ what: 'projects' })}>Projects</button><button disabled={!s.unsaved} onClick={() => void saveOr(s, ask)} title="Ctrl+S">{s.unsaved ? 'Save' : 'Saved'}</button>
    <button disabled={h.cursor === 0} onClick={() => s.engine.undo()} title="Ctrl+Z">Undo</button>
    <button disabled={h.cursor >= h.entries.length - 1} onClick={() => s.engine.redo()} title="Ctrl+Y">Redo</button>
    <span class="gap" />
    {s.free && <><button onClick={() => s.shotFromView()} title="Cuts to this view at the playhead. At the start of a shot it takes the place of that shot.">New shot from here</button>{s.orbit && <button onClick={() => s.placeShotCamera()}>Put the shot camera here</button>}</>}
    <button aria-pressed={s.free !== null} onClick={() => (s.free ? s.set({ free: null }) : s.lookAround())} title="Leaves the shots as they are. Escape goes back.">Look around</button>
    <button aria-pressed={s.guides} onClick={() => s.set({ guides: !s.guides })}>Guides</button>
    <select aria-label="Look" value={s.look} onChange={(e) => s.set({ look: e.currentTarget.value as Look })}>{s.looks.map((x) => <option key={x} value={x}>{LOOK_NAMES[x]}</option>)}</select>
    <label class="inline"><input type="checkbox" class="switch" checked={s.refine} onChange={(e) => s.set({ refine: e.currentTarget.checked })} />Path trace when still</label>
    <select aria-label="Picture format" value={s.format} onChange={(e) => s.set({ format: e.currentTarget.value as keyof typeof FORMATS })}>{Object.keys(FORMATS).map((f) => <option key={f}>{f}</option>)}</select>
    <button onClick={() => void present(s, true)} title="F">Present</button>
    <button class="main" onClick={onExport}>Render</button>
  </header>;
}

// -------------------------------------------------------------------- left
const TABS = ['Scene', 'Library', 'Variations', 'History'] as const;
function Shelf({ session: s }: Props): JSX.Element {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Scene');
  return <aside class="shelf">
    <nav role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}</nav>
    <div class="scroll" role="tabpanel">{tab === 'Scene' ? <Tree session={s} /> : tab === 'Library' ? <Library session={s} /> : tab === 'Variations' ? <Variations session={s} /> : <Steps session={s} />}</div>
  </aside>;
}

const KINDS: Record<string, string> = { mechanism: 'Mechanism', geometry: 'Geometry', implicit: 'Implicit form', simulation: 'Simulation', lighting: 'Light', camera: 'Camera', material: 'Material' };
const kindOf = (c: string): string => KINDS[c] ?? c.replace(/^./, (x) => x.toUpperCase());

function Tree({ session: s }: Props): JSX.Element {
  const d = s.document, report = new Map(s.cooked?.nodes.map((n) => [n.id, n]));
  return <>
    <ul class="tree">
      <li class={s.selected === null ? 'on' : ''}><button onClick={() => s.set({ selected: null })}><b>{d.title}</b><small>{d.duration} s at {d.fps} frames per second</small></button></li>
      {d.nodes.map((n) => {
        const g = s.generatorOf(n), shown = g.category === 'camera' || d.output.some((o) => o.node === n.id) || d.nodes.some((x) => Object.values(x.inputs ?? {}).flat().some((r) => r.node === n.id)), ms = report.get(n.id)?.ms;
        return <li key={n.id} class={`${s.selected === n.id ? 'on' : ''}${n.enabled === false ? ' off' : ''}`}>
          <button onClick={() => s.set({ selected: n.id })}><b>{n.label ?? n.id}</b><small>{kindOf(g.category)}{!shown && ', not in the picture'}{ms !== undefined && ms >= 20 && `, ${Math.round(ms)} ms to build`}</small></button>
          <input type="checkbox" class="switch" aria-label={`Show ${n.label ?? n.id}`} title="Show or hide" checked={n.enabled !== false} onChange={(e) => s.edit([{ op: 'update-node', node: n.id, value: { enabled: e.currentTarget.checked } }], `${e.currentTarget.checked ? 'Show' : 'Hide'} ${n.label ?? n.id}`)} />
        </li>;
      })}
    </ul>
  </>;
}

/** Portrait of a single generator: its default form under the product studio light. */
async function portrait(s: Session, g: AnyGenerator, w: number, h: number): Promise<Uint8Array<ArrayBuffer>> {
  const output = Object.entries(g.outputs).find(([, o]) => o.type === 'scene')![0];
  const alone = (extra: SceneNode[], outputs: SceneDocument['output']): SceneDocument => defineScene({ name: 'portrait', title: g.title, seed: 1, duration: 8, fps: 24, loop: false, metresPerUnit: 0.001, nodes: [{ id: 'it', generator: g.id }, ...extra], output: [ref('it', output), ...outputs], shots: [{ id: 'a', start: 0, end: 8, camera: ref('cam', 'camera') }] });
  const measured = await s.engine.exclusive(() => s.engine.cookAside(alone([{ id: 'cam', generator: 'camera.orbit' }], [])));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const set of measured.scene.instances) {
    const m = new Float32Array(set.count * 12); set.sample(0, m, 0);
    const box = set.shape.kind === 'mesh' ? meshBox(set.shape.positions) : set.shape.kind === 'sphere' ? [[-1, -1, -1], [1, 1, 1]] : [set.shape.min, set.shape.max];
    for (let i = 0; i < set.count; i++) for (let c = 0; c < 8; c++) { const p = [0, 1, 2].map((k) => box[(c >> k) & 1][k]); for (let r = 0; r < 3; r++) { const o = i * 12 + r * 4, v = m[o] * p[0] + m[o + 1] * p[1] + m[o + 2] * p[2] + m[o + 3]; lo[r] = Math.min(lo[r], v); hi[r] = Math.max(hi[r], v); } }
  }
  const size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 || 1, mid = lo.map((x, i) => (x + hi[i]) / 2);
  const fit = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
  return s.engine.thumbnail({ time: 0, width: w, height: h }, alone([
    { id: 'light', generator: 'lighting.product-studio', params: { scale: fit(size / 190, 0.1, 10), floor: false } },
    { id: 'cam', generator: 'camera.orbit', params: { azimuth: -70, elevation: 32, distance: fit(size * 5.2, 5, 20000), focalLength: 85, targetX: fit(mid[0], -2000, 2000), targetY: fit(mid[1], -2000, 2000), targetZ: fit(mid[2], -2000, 2000) } },
  ], [ref('light', 'scene')]));
}
function meshBox(p: Float32Array): number[][] { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; } return [lo, hi]; }
const portraits = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

function Library({ session: s }: Props): JSX.Element {
  const [find, setFind] = useState('');
  const all = s.engine.registry.list().filter((g) => `${g.title} ${g.summary} ${g.id} ${(g.tags ?? []).join(' ')}`.toLowerCase().includes(find.toLowerCase()))
    .sort((a, b) => Number(a.category === 'camera' || a.category === 'lighting') - Number(b.category === 'camera' || b.category === 'lighting'));
  return <div class="library">
    <input type="search" class="text" placeholder="Find a generator" aria-label="Find a generator" value={find} onInput={(e) => setFind(e.currentTarget.value)} />
    {all.length === 0 && <p class="hint">Nothing matches “{find}”.</p>}
    {all.map((g) => {
      const drawable = Object.values(g.outputs).some((o) => o.type === 'scene') && g.category !== 'lighting' && g.temporal !== 'stateful' && !Object.values(g.inputs).some((i) => !i.optional);
      const key = `${g.id}@${g.version}`;
      return <article key={g.id}>
        {drawable && <Picture w={272} h={152} alt={g.title} deps={[key]} load={() => { let x = portraits.get(key); if (!x) { x = portrait(s, g, 272, 152); portraits.set(key, x); } return x; }} />}
        <h3>{g.title}</h3><p>{g.summary}</p>
        <button onClick={() => s.addGenerator(g)}>Add to scene</button>
      </article>;
    })}
  </div>;
}

function Variations({ session: s }: Props): JSX.Element {
  const [round, setRound] = useState(0), [amount, setAmount] = useState(0.12), [only, setOnly] = useState(true);
  const base = useRef<SceneDocument>(s.document);
  if (round === 0) base.current = s.document;
  const nodes = only && s.selected ? [s.selected] : undefined, name = s.document.nodes.find((n) => n.id === s.selected)?.label ?? s.selected;
  const width = 136, height = Math.round(width / FORMATS[s.format]), shot = s.activeShot.id, time = s.snapped;
  const [frozen, setFrozen] = useState<{ seeds: number[]; amount: number; nodes: string[] | undefined; time: number; shot: string } | null>(null);
  return <div class="variations">
    <label class="row"><span>How far</span><Control def={{ type: 'float', default: 0.12, min: 0.01, max: 0.6 }} value={amount} label="How far" onChange={(v) => setAmount(v as number)} /></label>
    <label class="inline"><input type="checkbox" class="switch" checked={only} onChange={(e) => setOnly(e.currentTarget.checked)} />Vary only {name ?? 'the selection'}</label>
    <button class="main" onClick={() => { base.current = s.document; setRound(round + 1); setFrozen({ seeds: Array.from({ length: 8 }, (_, i) => round * 8 + i + 1), amount, nodes, time, shot }); }}>{round === 0 ? 'Show eight variations' : 'Show eight more'}</button>
    {!frozen && <p class="hint">Each variation moves the parameters a little from where they are now. Locked parameters stay put. Click one to use it. Undo brings you back.</p>}
    <div class="grid">{frozen?.seeds.map((seed) => {
      const doc = s.engine.variation(seed, frozen.amount, frozen.nodes, base.current);
      return <button key={seed} title={`Seed ${seed}`} onClick={() => s.edit(doc.nodes.map((n) => ({ op: 'update-node', node: n.id, value: { params: n.params ?? {} } })), `Variation ${seed}`)}>
        <Picture w={width} h={height} alt={`Variation ${seed}`} deps={[seed, frozen]} load={() => s.engine.thumbnail({ time: frozen.time, width, height, shot: frozen.shot }, doc)} />
      </button>;
    })}</div>
  </div>;
}

function Steps({ session: s }: Props): JSX.Element {
  const h = s.engine.timeline;
  const go = (i: number): void => { for (let k = s.engine.timeline.cursor; k > i; k--) s.engine.undo(); for (let k = s.engine.timeline.cursor; k < i; k++) s.engine.redo(); };
  return <ol class="tree">{h.entries.map((e, i) => <li key={i} class={`${i === h.cursor ? 'on' : ''}${i > h.cursor ? ' off' : ''}`}><button onClick={() => go(i)}><b>{e.label}</b><small>{e.author === 'you' ? 'You' : e.author === 'agent' ? 'Agent' : 'Start'}, {new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></button></li>)}</ol>;
}

// -------------------------------------------------------------------- centre
function Stage({ session: s }: Props): JSX.Element {
  const area = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), read = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 16, h: 9 });
  const ratio = FORMATS[s.format];
  useEffect(() => s.attach(canvas.current!), [s]);
  useEffect(() => {
    const fit = (): void => { const r = area.current!.getBoundingClientRect(), pad = s.presenting ? 0 : 24, w = Math.min(r.width - pad, (r.height - pad) * ratio); setBox({ w: Math.max(64, w), h: Math.max(36, w / ratio) }); };
    const o = new ResizeObserver(fit); o.observe(area.current!); fit();
    return () => o.disconnect();
  }, [ratio, s.presenting]);
  useEffect(() => s.onTick(() => {
    const r = s.readout;
    if (read.current) read.current.textContent = s.playing ? `${r.fps.toFixed(0)} frames per second, ${r.ms.toFixed(1)} ms` : r.samples ? `Path traced, ${r.samples} ${r.samples === 1 ? 'sample' : 'samples'}, ${r.ms.toFixed(0)} ms each` : `${s.look === 'picture' ? 'Preview' : 'Data look'}, ${r.ms.toFixed(1)} ms`;
  }), [s]);
  const looking = (e: PointerEvent): void => {
    const el = e.currentTarget as HTMLElement, way = e.button === 2 ? 'turn' : e.button === 1 || e.shiftKey ? 'pan' : 'orbit'; let x = e.clientX, y = e.clientY;
    e.preventDefault(); el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => {
      const dx = m.clientX - x, dy = m.clientY - y; x = m.clientX; y = m.clientY;
      s.steer((c) => { const k = 36 / c.focalLength / el.clientWidth; return way === 'pan' ? fly(c, -dx * k, dy * k, 0) : way === 'turn' ? look(c, -dx * 0.12, -dy * 0.12) : orbit(c, -dx * 0.25, dy * 0.25); });
    };
    const up = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const drag = (e: PointerEvent): void => {
    const n = s.orbit;
    if (s.free || !n) { looking(e); return; }
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement, x0 = e.clientX, y0 = e.clientY, az = s.valueOf(n, 'azimuth') as number, elev = s.valueOf(n, 'elevation') as number, ty = s.valueOf(n, 'targetY') as number, dist = s.valueOf(n, 'distance') as number;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => {
      const dx = m.clientX - x0, dy = m.clientY - y0, node = s.orbit!;
      if (m.shiftKey) s.setParam(node, 'targetY', +(ty + (dy * dist) / 2400).toFixed(2));
      else {
        let a = az - dx * 0.25; while (a > 360) a -= 360; while (a < -360) a += 360;
        s.setParams(node, { azimuth: +a.toFixed(2), elevation: +Math.min(89, Math.max(-20, elev + dy * 0.25)).toFixed(2) }, `Orbit ${node.label ?? node.id}`);
      }
    };
    const up = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const wheel = (e: WheelEvent): void => { const n = s.orbit; e.preventDefault(); if (s.free || !n) { s.steer((c) => dolly(c, Math.exp(e.deltaY * 0.0008))); return; } s.setParam(n, 'distance', +Math.min(20000, Math.max(5, (s.valueOf(n, 'distance') as number) * Math.exp(e.deltaY * 0.0008))).toFixed(1)); };
  return <main class="stage" ref={area}>
    <canvas ref={canvas} style={{ visibility: s.waiting ? 'hidden' : 'visible', width: `${box.w}px`, height: `${box.h}px` }} class="orbit" onPointerDown={drag} onWheel={wheel} onContextMenu={(e) => e.preventDefault()} aria-label="Picture" />
    {s.guides && <svg class="guides" viewBox="0 0 300 300" preserveAspectRatio="none" style={{ width: `${box.w}px`, height: `${box.h}px` }} aria-hidden="true"><path d="M100 0V300M200 0V300M0 100H300M0 200H300" /><rect x="15" y="15" width="270" height="270" /><path d="M147 150H153M150 145V155" /></svg>}
    <p class="readout"><span ref={read} /><span>{s.free ? 'Drag to orbit, right button to turn, Shift to slide, W A S D to fly' : s.orbit ? 'Drag to orbit, Shift to raise, wheel to move closer' : 'Drag to look around'}</span></p>
    {s.waiting && s.problems.length === 0 && <p class="waiting" role="status">Preparing the picture. A large scene takes a few seconds the first time.</p>}
    {s.notice && <div class="notice" role="status"><p>{s.notice.text}</p>{s.notice.action && <button onClick={() => { const { run } = s.notice!.action!; s.tell(null); run(); }}>{s.notice.action.label}</button>}<button onClick={() => s.tell(null)}>Close</button></div>}
    {s.problems.length > 0 && <div class="problems" role="alert">{s.problems.map((p, i) => <p key={i} class={p.severity}><b>{p.message}</b>{p.path && <code>{p.path}</code>}{p.hint && <span>{p.hint}</span>}</p>)}</div>}
  </main>;
}

// -------------------------------------------------------------------- right
const GRADE: Record<keyof Grade, { label: string; min: number; max: number }> = {
  exposure: { label: 'Exposure', min: -4, max: 4 }, contrast: { label: 'Contrast', min: 0.6, max: 1.8 }, saturation: { label: 'Saturation', min: 0, max: 2 }, temperature: { label: 'Warmth', min: -1, max: 1 },
  bloom: { label: 'Bloom', min: 0, max: 0.4 }, vignette: { label: 'Vignette', min: 0, max: 1.5 }, grain: { label: 'Grain', min: 0, max: 0.08 },
};
function Inspector({ session: s }: Props): JSX.Element {
  const n = s.document.nodes.find((x) => x.id === s.selected);
  if (!n) return <aside class="inspector"><div class="scroll"><section><h2>{s.document.title}</h2>{s.document.description && <p class="summary">{s.document.description}</p>}</section>
    <section><h3>Picture grade</h3>{(Object.keys(GRADE) as (keyof Grade)[]).map((k) => { const g = GRADE[k]; return <div class={`row${s.document.grade[k] !== DEFAULT_GRADE[k] ? ' changed' : ''}`} key={k}><span onDblClick={() => s.edit([{ op: 'set-grade', value: { [k]: DEFAULT_GRADE[k] } }])}>{g.label}</span><Control def={{ type: 'float', default: DEFAULT_GRADE[k], min: g.min, max: g.max }} value={s.document.grade[k]} label={g.label} onChange={(v) => s.edit([{ op: 'set-grade', value: { [k]: v as number } }])} /></div>; })}</section>
    <section><h3>Time</h3>
      <div class="row"><span>Shutter</span><Control def={{ type: 'float', default: 0.5, min: 0, max: 1 }} value={s.document.shutter} label="Shutter" onChange={(v) => s.edit([{ op: 'set-scene', value: { shutter: v as number } }])} /></div>
      <div class="row"><span>Scene seed</span><Control def={{ type: 'int', default: 1, min: 0, max: 9999 }} value={s.document.seed} label="Scene seed" onChange={(v) => s.edit([{ op: 'set-scene', value: { seed: v as number } }])} /></div></section></div></aside>;
  const g = s.generatorOf(n), values = resolveParams(g.params, n.params ?? {}).values as Record<string, unknown>;
  const groups = new Map<string, [string, ParamDef][]>();
  for (const [k, d] of Object.entries(g.params) as [string, ParamDef][]) { const name = d.group ?? 'Settings'; groups.set(name, [...(groups.get(name) ?? []), [k, d]]); }
  return <aside class="inspector"><div class="scroll">
    <section><h2>{n.label ?? g.title}</h2><p class="summary">{g.summary}</p>{g.notes && <details><summary>How it works</summary><p>{g.notes}</p></details>}<p class="summary"><code>{g.id} {g.version}</code> <button class="link" onClick={() => { s.sourceFor = n.id; s.set({ dock: 'source' }); }}>Source</button></p></section>
    {[...groups].map(([name, list]) => <section key={name}><h3>{name}</h3>{list.map(([k, d]) => {
      const changed = JSON.stringify(values[k]) !== JSON.stringify(d.default), label = labelOf(k, d), key = s.keyAt(n.id, k);
      return <div class={`row${changed ? ' changed' : ''}`} key={k} title={d.description}>
        <span onDblClick={() => changed && s.edit([{ op: 'reset-param', node: n.id, param: k }])}>{label}{'unit' in d && d.unit ? <small> {d.unit}</small> : null}</span>
        <Control def={d} value={s.valueOf(n, k)} label={label} onChange={(v) => s.setParam(n, k, v)} />
        {d.live && d.type !== 'text' && <button class={`key ${key}`} aria-label={key === 'here' ? `Remove the key for ${label}` : `Set a key for ${label}`} title={key === 'here' ? 'Remove this key' : 'Set a key here'} onClick={() => s.toggleKey(n, k)} />}
      </div>;
    })}</section>)}
    <section class="actions"><button disabled={!Object.keys(n.params ?? {}).length} onClick={() => s.edit([{ op: 'update-node', node: n.id, value: { params: {} } }], `Reset ${n.label ?? n.id}`)}>Reset all</button>
      <button onClick={() => s.edit([...(s.document.output.some((o) => o.node === n.id) ? [{ op: 'set-output' as const, value: s.document.output.filter((o) => o.node !== n.id) }] : []), { op: 'remove-node', node: n.id }], `Remove ${n.label ?? n.id}`)}>Remove</button></section>
  </div></aside>;
}

// -------------------------------------------------------------------- render dialog
interface JobView { id: string; state: string; done: number; total: number; out: string; secondsLeft: number }
const SIZES = { '720': 720, '1080': 1080, '1440': 1440, '2160 (4K)': 2160 } as const;
function Export({ session: s, onClose }: Props & { onClose: () => void }): JSX.Element {
  const [what, setWhat] = useState<'still' | 'video'>('still'), [size, setSize] = useState<keyof typeof SIZES>('1080'), [samples, setSamples] = useState(256), [codec, setCodec] = useState('h264');
  const [state, setState] = useState<{ busy?: boolean; text?: string; bad?: boolean }>({}), [job, setJob] = useState<JobView | null>(null);
  const ratio = FORMATS[s.format], short = SIZES[size], even = (x: number): number => Math.round(x / 2) * 2;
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
