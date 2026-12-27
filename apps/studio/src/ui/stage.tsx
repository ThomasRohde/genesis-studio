import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ModelDrop } from './models.tsx';
import { Notice, useSession } from './parts.tsx';
import { add, sub, type CameraPose, type Vec3 } from '@genesis/sdk';
import { notInPreview, standsIn } from '@genesis/render';
import type { Session } from './session.ts';
import { tidy } from '../code/graph.ts';
import { FirstStep } from './ask.tsx';
import { problemSays } from '../cannot.ts';
import { watchPaste } from './showing.tsx';
import { Callouts } from './callout.tsx';
import { onPictureBack } from './living.tsx';
import { besides, carry, grainOf, handlesOf, labelFor, markOf, moveTo, spotOf, startOf, type Handle, type Way } from './handles.ts';
import { dolly, fly, look, orbit, poseOf } from './view.ts';

/** Height of the strip above the picture that explains the colours of a value. */
const KEY = 64;
/** Says what the colours mean while the picture shows a value of a shader. */
function Value({ s }: { s: Session }): JSX.Element | null {
  const [r, setR] = useState(s.reading), parts = s.valueParts;
  useEffect(() => s.onTick(() => setR(s.reading)), [s]);
  if (!r || !s.valueShown) return null;
  const { name, type, stop } = s.valueShown, bool = type === 'bool', both = r.lo < 0, most = Math.max(Math.abs(r.lo), Math.abs(r.hi)), flat = !r.empty && r.lo === r.hi;
  return <div class="value-key" style={{ height: `${KEY}px` }} role="status">
    <p><code>{name.length > 48 ? `${name.slice(0, 46)}…` : name}</code>{r.under ? <output>{bool ? (r.under[0] ? 'true' : 'false') : r.under.map(tidy).join(', ')}</output> : <span>Point at the picture to read it</span>}</p>
    {r.empty ? <p>No surface in sight computes this value.</p> : bool ? <p>White is true, black is false.</p> : flat ? <p>It is {tidy(r.lo)} everywhere in sight.</p>
      : parts > 1 ? <p>Red is x, green is y{parts > 2 ? ', blue is z' : ''}. {both ? `Half bright is 0, full is ${tidy(most)}.` : `Black is 0, full is ${tidy(r.hi)}.`}</p>
      : <p class="scale"><span>{tidy(both ? -most : r.lo)}</span><i class={both ? 'both' : ''} /><span>{tidy(both ? most : r.hi)}</span></p>}
    <button onClick={stop}>Back to the picture</button>
  </div>;
}

const NUDGE: Record<string, readonly [number, number]> = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] };
/** Marks on lights, objects and the point the camera looks at. A drag is an ordinary edit, and each drag is one step in the history. */
function Handles({ s, w, h, wheel }: { s: Session; w: number; h: number; wheel: (e: WheelEvent) => void }): JSX.Element {
  const [list, setList] = useState<readonly Handle[]>([]), marks = useRef(new Map<string, HTMLButtonElement>()), all = useRef<readonly Handle[]>([]);
  /** The handle in the hand and where the hand has it. The picture can take seconds to follow. */
  const held = useRef<{ id: string; at: Vec3 } | null>(null);
  const view = (): CameraPose | null => (s.free ? poseOf(s.free) : s.cooked?.pose(s.activeShot, s.time) ?? null);
  useEffect(() => {
    let seen: readonly unknown[] = [];
    const place = (): void => {
      const now = [s.document, s.cooked, s.time, s.activeShot];
      if (now.some((x, i) => x !== seen[i])) {
        seen = now;
        try { all.current = handlesOf(s); } catch { return; }
        setList((old) => (old.length === all.current.length && old.every((o, i) => o.id === all.current[i].id && o.label === all.current[i].label) ? old : all.current));
      }
      const pose = view(), hand = held.current, put: { x: number; y: number }[] = [];
      if (!pose) return;
      // The one in the hand keeps its place, then the few that are no light. Marks that would cover each other stand side by side.
      const rank = (o: Handle): number => (o.id === hand?.id ? 0 : o.kind === 'light' ? 2 : 1);
      for (const one of [...all.current].sort((a, b) => rank(a) - rank(b))) {
        const el = marks.current.get(one.id), at = hand?.id === one.id ? hand.at : one.at;
        if (!el) continue;
        const m = markOf(spotOf(pose, w / h, at), { x: 16 / w, y: 16 / h });
        if (m.away && one.many && hand?.id !== one.id) { el.style.visibility = 'hidden'; continue; }
        const q = besides({ x: m.x * w, y: m.y * h }, put, w, h);
        put.push(q);
        el.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`; el.style.visibility = 'visible';
        el.classList.toggle('away', m.away); el.classList.toggle('left', q.x > w * 0.7);
        const says = el.lastElementChild!, text = hand?.id === one.id ? `${one.label}: ${at.map((x) => tidy(x)).join(', ')}` : one.label;
        if (says.textContent !== text) says.textContent = text;
      }
    };
    // Not with the frames of the picture: a traced one takes seconds, and the marks must follow the hand.
    const home = s.window; let frame = 0;
    const run = (): void => { place(); frame = home.requestAnimationFrame(run); };
    run();
    return () => home.cancelAnimationFrame(frame);
  }, [s, w, h, list]);
  const apply = (one: Handle, start: Vec3, by: Vec3, grain: number): void => { const m = moveTo(s, one, start, by, grain); if (m) { if ('node' in m) s.setParams(m.node, m.values, labelFor(one)); else s.edit([...m.edits], labelFor(one)); } };
  const wayOf = (e: MouseEvent | KeyboardEvent): Way => (e.shiftKey ? 'raise' : 'ground');
  const grab = (id: string, e: PointerEvent): void => {
    const one = all.current.find((x) => x.id === id), pose = view(), el = e.currentTarget as HTMLElement;
    if (e.button !== 0 || !one || !pose) return;
    e.stopPropagation(); el.setPointerCapture(e.pointerId);
    // Seen through the camera that it aims, the point would run away under the pointer. So the picture follows when the hand lets go.
    const later = one.kind === 'target' && !s.free, start = startOf(s, one), grain = grainOf(Math.hypot(...sub(one.at, pose.position)));
    let x = e.clientX, y = e.clientY, way = wayOf(e), before: Vec3 = [0, 0, 0], by: Vec3 = [0, 0, 0], moved = false;
    const move = (m: PointerEvent): void => {
      if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return;
      if (!moved) { moved = true; held.current = { id, at: one.at }; el.classList.add('held'); if (s.playing) s.set({ playing: false }); }
      if (wayOf(m) !== way) { way = wayOf(m); before = by; x = m.clientX; y = m.clientY; }
      const step = carry(pose, w / h, add(one.at, before), (m.clientX - x) / w, (m.clientY - y) / h, way);
      if (!step) return;
      by = add(before, step);
      held.current = { id, at: add(one.at, by) };
      if (!later) apply(one, start, by, grain);
    };
    const up = (u: PointerEvent): void => {
      el.removeEventListener('pointermove', move); for (const end of ['pointerup', 'pointercancel'] as const) el.removeEventListener(end, up);
      if (moved && later && u.type === 'pointerup') apply(one, start, by, grain);
      held.current = null; el.classList.remove('held');
      if (s.selected !== one.node) s.set({ selected: one.node });
    };
    el.addEventListener('pointermove', move); for (const end of ['pointerup', 'pointercancel'] as const) el.addEventListener(end, up);
  };
  const nudge = (id: string, e: KeyboardEvent): void => {
    const one = all.current.find((x) => x.id === id), pose = view(), to = NUDGE[e.key];
    if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
    if (!to || !one || !pose || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    const by = carry(pose, w / h, one.at, to[0], to[1], wayOf(e));
    if (by) apply(one, startOf(s, one), by, grainOf(Math.hypot(...sub(one.at, pose.position))));
  };
  return <div class="handles" style={{ width: `${w}px`, height: `${h}px` }} onWheel={wheel}>
    {list.map((one) => <button key={one.id} class={`handle ${one.kind}${one.node === s.selected ? ' chosen' : ''}`} aria-label={one.label} aria-description="Arrow keys move it along the ground, with Shift up and down"
      ref={(el) => { if (el) marks.current.set(one.id, el); else marks.current.delete(one.id); }} onPointerDown={(e) => grab(one.id, e)} onKeyDown={(e) => nudge(one.id, e)} onClick={() => { if (s.selected !== one.node) s.set({ selected: one.node }); }}><i /><span /></button>)}
  </div>;
}

/** The picture, and everything that lies on top of it. */
export function Stage({ session }: { session: Session }): JSX.Element {
  const s = useSession(session);
  const area = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), read = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 16, h: 9 });
  const ratio = s.ratio, valued = s.valueShown !== null, { handles } = s;
  // A canvas loses its GPU context when its panel moves to another window, so each window gets a new one.
  const [move, setMove] = useState(0);
  useEffect(() => s.attach(canvas.current!), [s, move]);
  useEffect(() => s.token ? watchPaste(canvas.current!.ownerDocument, s) : undefined);
  useEffect(() => onPictureBack(() => setMove((n) => n + 1)), []);
  useEffect(() => { let home = canvas.current!.ownerDocument; return s.onTick(() => { const now = canvas.current?.ownerDocument; if (now && now !== home) { home = now; setMove((n) => n + 1); } }); }, [s]);
  useEffect(() => {
    const el = area.current!, fit = (): void => { const r = el.getBoundingClientRect(), pad = s.presenting ? 0 : 24, w = Math.min(r.width - pad, (r.height - pad - (valued && !s.presenting ? 2 * KEY : 0)) * ratio); setBox({ w: Math.max(64, w), h: Math.max(36, w / ratio) }); };
    const o = new ResizeObserver(fit); o.observe(el); fit();
    return () => o.disconnect();
  }, [ratio, s.presenting, valued]);
  // The top layer is above every panel, wherever the picture is docked.
  useEffect(() => { const el = area.current!; if (!s.presenting) return; el.setAttribute('popover', 'manual'); el.showPopover(); return () => { el.hidePopover(); el.removeAttribute('popover'); }; }, [s.presenting]);
  useEffect(() => s.onTick(() => {
    const r = s.readout, out = s.look === 'picture' && !s.reading && r.samples === 0 && s.cooked ? notInPreview(s.cooked.scene) : '', without = out && `, without ${out}`;
    if (read.current) read.current.textContent = r.preparing ? r.samples === 0 && s.look === 'picture' && s.cooked && standsIn(s.cooked.scene) ? `The water is flat for a moment${standsIn(s.cooked.scene) === 'parts' ? ' and some things are missing. They follow' : '. Its waves follow'}. You can go on working.` : 'Preparing the new picture. You can go on working.' : s.playing ? `${r.fps.toFixed(0)} frames per second, ${r.ms.toFixed(1)} ms${s.behind ? ', slower than real time' : ''}${without}` : r.samples ? `Path traced, ${r.samples} ${r.samples === 1 ? 'sample' : 'samples'}, ${r.ms.toFixed(0)} ms each` : `${s.reading ? 'Values' : s.look === 'picture' ? 'Preview' : 'Data look'}, ${r.ms.toFixed(1)} ms${without}`;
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
  return <main class={`stage${s.presenting ? ' presenting' : ''}`} ref={area}>
    <canvas key={move} ref={canvas} style={{ visibility: s.waiting ? 'hidden' : 'visible', width: `${box.w}px`, height: `${box.h}px` }} class="orbit" onPointerDown={drag} onWheel={wheel} onPointerMove={(e) => { if (s.reading) { const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; s.pointAt(x >= 0 && x < 1 && y >= 0 && y < 1 ? { x, y } : null); } }} onPointerLeave={() => s.pointAt(null)} onContextMenu={(e) => e.preventDefault()} aria-label="Picture" />
    {s.guides && <svg class="guides" viewBox="0 0 300 300" preserveAspectRatio="none" style={{ width: `${box.w}px`, height: `${box.h}px` }} aria-hidden="true"><path d="M100 0V300M200 0V300M0 100H300M0 200H300" /><rect x="15" y="15" width="270" height="270" /><path d="M147 150H153M150 145V155" /></svg>}
    {handles && !s.playing && !s.presenting && !s.waiting && <Handles s={s} w={box.w} h={box.h} wheel={wheel} />}
    <Value s={s} />
    {s.token && <><Callouts session={s} w={box.w} h={box.h} /><ModelDrop session={s} /><FirstStep session={s} /></>}
    {s.comparing && <div class="notice before" role="status"><p>The scene as it was before this round of work</p><button onClick={() => s.compare(null)}>Show it as it is now</button></div>}
    <p class="readout"><span ref={read} /><span>{handles && !s.playing ? 'Drag a handle along the ground, Shift to raise it' : s.free ? 'Drag to orbit, right button to turn, Shift to slide, W A S D to fly' : s.orbit ? 'Drag to orbit, Shift to raise, wheel to move closer' : 'Drag to look around'}</span></p>
    {s.waiting && s.problems.length === 0 && <p class="waiting" role="status">Preparing the picture. A large scene takes a few seconds the first time.</p>}
    {s.presenting && <Notice session={s} />}
    {s.problems.length > 0 && <div class="problems" role="alert">{s.problems.map((p, i) => <div key={i} class={p.severity}><b>{problemSays(p)}</b>{p.path && <code>{p.path}</code>}{p.hint && <span>{p.hint}</span>}{p.details && <details><summary>Details</summary><pre>{p.details}</pre></details>}</div>)}</div>}
  </main>;
}
