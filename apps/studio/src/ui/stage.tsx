import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSession } from './parts.tsx';
import { FORMATS, type Session } from './session.ts';
import { tidy } from '../code/graph.ts';
import { dolly, fly, look, orbit } from './view.ts';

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

/** The picture, and everything that lies on top of it. */
export function Stage({ session }: { session: Session }): JSX.Element {
  const s = useSession(session);
  const area = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), read = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ w: 16, h: 9 });
  const ratio = FORMATS[s.format], valued = s.valueShown !== null;
  // A canvas loses its GPU context when its panel moves to another window, so each window gets a new one.
  const [move, setMove] = useState(0);
  useEffect(() => s.attach(canvas.current!), [s, move]);
  useEffect(() => { let home = canvas.current!.ownerDocument; return s.onTick(() => { const now = canvas.current?.ownerDocument; if (now && now !== home) { home = now; setMove((n) => n + 1); } }); }, [s]);
  useEffect(() => {
    const el = area.current!, fit = (): void => { const r = el.getBoundingClientRect(), pad = s.presenting ? 0 : 24, w = Math.min(r.width - pad, (r.height - pad - (valued && !s.presenting ? 2 * KEY : 0)) * ratio); setBox({ w: Math.max(64, w), h: Math.max(36, w / ratio) }); };
    const o = new ResizeObserver(fit); o.observe(el); fit();
    return () => o.disconnect();
  }, [ratio, s.presenting, valued]);
  // The top layer is above every panel, wherever the picture is docked.
  useEffect(() => { const el = area.current!; if (!s.presenting) return; el.setAttribute('popover', 'manual'); el.showPopover(); return () => { el.hidePopover(); el.removeAttribute('popover'); }; }, [s.presenting]);
  useEffect(() => s.onTick(() => {
    const r = s.readout;
    if (read.current) read.current.textContent = s.playing ? `${r.fps.toFixed(0)} frames per second, ${r.ms.toFixed(1)} ms` : r.samples ? `Path traced, ${r.samples} ${r.samples === 1 ? 'sample' : 'samples'}, ${r.ms.toFixed(0)} ms each` : `${s.reading ? 'Values' : s.look === 'picture' ? 'Preview' : 'Data look'}, ${r.ms.toFixed(1)} ms`;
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
    <Value s={s} />
    <p class="readout"><span ref={read} /><span>{s.free ? 'Drag to orbit, right button to turn, Shift to slide, W A S D to fly' : s.orbit ? 'Drag to orbit, Shift to raise, wheel to move closer' : 'Drag to look around'}</span></p>
    {s.waiting && s.problems.length === 0 && <p class="waiting" role="status">Preparing the picture. A large scene takes a few seconds the first time.</p>}
    {s.notice && <div class="notice" role="status"><p>{s.notice.text}</p>{s.notice.action && <button onClick={() => { const { run } = s.notice!.action!; s.tell(null); run(); }}>{s.notice.action.label}</button>}<button onClick={() => s.tell(null)}>Close</button></div>}
    {s.problems.length > 0 && <div class="problems" role="alert">{s.problems.map((p, i) => <p key={i} class={p.severity}><b>{p.message}</b>{p.path && <code>{p.path}</code>}{p.hint && <span>{p.hint}</span>}</p>)}</div>}
  </main>;
}
