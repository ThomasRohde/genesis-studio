import type { JSX, RefObject } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { curve, heldBy, tidy } from '../code/graph.ts';
import type { Plot } from '../code/words.ts';
import type { Session } from './session.ts';
import type { Turner } from './turn.ts';

/** An editor belongs to the window it was made in. This number changes when the view moves to another one. */
export function useWindow(session: Session, box: RefObject<HTMLElement | null>): number {
  const [move, setMove] = useState(0);
  useEffect(() => { let home = box.current!.ownerDocument; return session.onTick(() => { const now = box.current?.ownerDocument; if (now && now !== home) { home = now; setMove((n) => n + 1); } }); }, [session]);
  return move;
}
/** Turns a number of the code. The text changes with it, and the picture follows. */
export function Dial({ d, at }: { d: Turner; at: number }): JSX.Element | null {
  const n = useMemo(() => d.numberAt(at), [d, at]), [v, setV] = useState(n?.value ?? 0), held = useRef(false), now = d.turned ?? v;
  if (!n) return null;
  const most = n.value > 0 ? n.value * 2 : 1, step = n.whole ? 1 : most / 400, done = (): void => { if (held.current) { held.current = false; d.release(); } };
  return <div class="dial">
    <label><span>Turn it</span><input type="range" min="0" max={n.whole ? Math.max(4, most) : most} step={step} value={now} style={{ '--at': `${Math.min(1, now / (n.whole ? Math.max(4, most) : most)) * 100}%` }} onInput={(e) => { const x = Number(e.currentTarget.value); held.current ||= d.grab({ ...n, to: d.numberAt(at)?.to ?? n.to }); if (held.current) { d.drag(x); setV(x); } }} onChange={done} onBlur={done} /><output>{tidy(now)}</output></label>
    <p class="hint">Or hold Alt and drag the number in the code.</p>
  </div>;
}
const W = 300, H = 130;
/** The function as a curve. The other arguments start with the numbers from the code and can be moved to see what they do. */
export function Graph({ s }: { s: { readonly name: string; readonly plot: Plot; readonly args: readonly { readonly value: number | null }[]; readonly forms: readonly string[] } }): JSX.Element {
  const { plot } = s, at = plot.at ?? 0, start = useMemo(() => heldBy(plot, s.args.map((a) => a.value)), [s]), [k, setK] = useState(start), [x, setX] = useState<number | null>(null);
  useEffect(() => setK(start), [start]);
  const c = curve(plot, k, W, H), names = (/\((.*?)\)(?: ->|$)/.exec(s.forms[0])?.[1] ?? '').split(/,\s*/).map((p) => p.split(':')[0]), held = names.filter((_, i) => i !== at), here = x ?? (c.range.x[0] + c.range.x[1]) / 2, y = plot.f(here, k), zero = c.y(0), left = c.x(0);
  const reach = (i: number): [number, number] => { const [a, b] = plot.same ? plot.x ?? [0, 1] : [0, Math.max(2, 2 * Math.abs(start[i]))]; return [Math.min(a, start[i]), Math.max(b, start[i])]; };
  return <figure class="graph">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Graph of ${s.name}`} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setX(c.back(((e.clientX - r.left) / r.width) * W)); }}>
      {zero > 0 && zero < H && <path class="axis" d={`M0 ${zero}H${W}`} />}{left > 0 && left < W && <path class="axis" d={`M${left} 0V${H}`} />}
      <path class="curve" d={c.path} />{Number.isFinite(y) && <><path class="probe" d={`M${c.x(here)} ${H}V${c.y(y)}H0`} /><circle cx={c.x(here)} cy={c.y(y)} r="3.5" /></>}
    </svg>
    <figcaption><code>{plot.of ? plot.of.replace(/\bx\b/, tidy(here)) : `${s.name}(${names.map((_, i) => tidy(i === at ? here : k[i < at ? i : i - 1] ?? 0)).join(', ')})`} = {Number.isFinite(y) ? tidy(y) : 'nothing'}</code></figcaption>
    {held.slice(0, k.length).map((name, i) => { const [a, b] = reach(i), v = k[i]; return <label key={name}><span>{name}</span><input type="range" min={a} max={b} step={(b - a) / 200} value={v} style={{ '--at': `${((v - a) / (b - a)) * 100}%` }} onInput={(e) => setK(k.map((o, j) => (j === i ? Number(e.currentTarget.value) : o)))} /><output>{tidy(v)}</output></label>; })}
  </figure>;
}
