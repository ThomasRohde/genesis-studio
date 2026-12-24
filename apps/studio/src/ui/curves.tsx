import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { easeRange, sampleTrack, type Ease, type EaseName, type Keyframe, type ParamTrack } from '@genesis/sdk';
import { NumberField, useSession } from './parts.tsx';
import { labelOf, type Session } from './session.ts';
import { addKey, handlesOf, idOf, limitsOf, moveHandle, moveKeys, partsOf, ticks, type Limits } from './tracks.ts';

const RULER = 20, LEFT = 58, PAD = 14;
const EASES: Record<EaseName, string> = { smooth: 'Smooth', linear: 'Linear', in: 'Slow start', out: 'Slow end', hold: 'Hold' };
interface View { t0: number; t1: number; v0: number; v1: number }

/** Room for the keys, the overshoot between them and their handles. */
function fit(track: ParamTrack, duration: number, whole: boolean): View {
  const v = track.keys.flatMap((k, i) => { const a = partsOf(k.value), b = partsOf(track.keys[i + 1]?.value ?? k.value), r = easeRange(k.ease ?? 'smooth'); return a.flatMap((x, j) => r.map((y) => x + (b[j] - x) * y)); });
  const lo = v.length ? Math.min(...v) : 0, hi = v.length ? Math.max(...v) : 1, room = (hi - lo) * 0.12 || Math.max(1e-3, Math.abs(hi) * 0.2) || 1;
  const t = track.keys.map((k) => k.t), a = whole ? 0 : t[0], b = whole ? duration : t[t.length - 1], gap = whole ? 0 : Math.max((b - a) * 0.08, 0.25);
  return { t0: Math.max(0, a - gap), t1: Math.min(duration, b + gap), v0: lo - room, v1: hi + room };
}

export function Curves({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), d = s.document, tracks = s.tracks;
  const [wanted, setWanted] = useState<string | null>(null), [part, setPart] = useState(0), [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const track = tracks.find((t) => idOf(t) === wanted) ?? tracks.find((t) => t.node === s.selected) ?? tracks[0];
  if (!track) return <div class="curves empty"><p>Nothing moves on keys yet. Choose a parameter in the inspector and press the diamond beside it to set the first key.</p></div>;
  const id = idOf(track);
  // The open curve stays open, whatever else changes.
  if (wanted !== id) setWanted(id);
  const nodes = d.nodes.filter((n) => tracks.some((t) => t.node === n.id));
  const choose = (t: ParamTrack, p = 0): void => { setWanted(idOf(t)); setPart(p); setPicked(new Set()); s.set({ selected: t.node }); };
  return <div class="curves">
    <ul class="curve-list">{nodes.map((n) => <li key={n.id}><b>{n.label ?? n.id}</b><ul>{tracks.filter((t) => t.node === n.id).map((t) => {
      const def = s.generatorOf(n).params[t.param], names = def.type === 'vec3' ? ['x', 'y', 'z'] : def.type === 'color' ? ['red', 'green', 'blue'] : null;
      return <li key={t.param} class={idOf(t) === id ? 'on' : ''}><button onClick={() => choose(t)}>{labelOf(t.param, def)}</button>{names && idOf(t) === id && <span>{names.map((x, i) => <button key={x} aria-pressed={i === part} onClick={() => setPart(i)}>{x}</button>)}</span>}</li>;
    })}</ul></li>)}</ul>
    <Plot key={id} session={s} track={track} part={part} picked={picked} pick={setPicked} />
  </div>;
}

function Plot({ session: s, track, part, picked, pick }: { session: Session; track: ParamTrack; part: number; picked: ReadonlySet<number>; pick: (p: ReadonlySet<number>) => void }): JSX.Element {
  const d = s.document, node = s.document.nodes.find((n) => n.id === track.node)!, def = s.generatorOf(node).params[track.param], limits: Limits = limitsOf(def), unit = 'unit' in def && def.unit ? ` ${def.unit}` : '';
  const box = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), read = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }), [view, setView] = useState<View>(() => fit(track, d.duration, true)), [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const numeric = partsOf(track.keys[0].value).length > 0, shown = Math.min(part, Math.max(0, partsOf(track.keys[0].value).length - 1));
  const { w, h } = size, X = (t: number): number => LEFT + ((t - view.t0) / (view.t1 - view.t0)) * (w - LEFT - PAD), Y = (v: number): number => RULER + ((view.v1 - v) / (view.v1 - view.v0)) * (h - RULER);
  const T = (x: number): number => view.t0 + ((x - LEFT) / (w - LEFT - PAD)) * (view.t1 - view.t0), V = (y: number): number => view.v1 - ((y - RULER) / (h - RULER)) * (view.v1 - view.v0);
  const valueAt = (k: Keyframe, p = shown): number => partsOf(k.value)[p] ?? 0.5;
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(box.current!); return () => o.disconnect(); }, []);
  const now = useRef(X); now.current = X;
  const place = (): void => { const x = now.current(s.playing ? s.time : s.snapped); if (head.current) { head.current.style.transform = `translateX(${x}px)`; head.current.hidden = x < LEFT - 1; } };
  useLayoutEffect(place);
  useEffect(() => s.onTick(place), [s]);
  // The number of keys can change from outside, by undo or by an agent.
  const chosen = [...picked].filter((i) => i < track.keys.length).sort((a, b) => a - b), one = chosen.length === 1 ? track.keys[chosen[0]] : null;

  const apply = (keys: readonly Keyframe[], label = `Shape ${node.label ?? node.id}: ${labelOf(track.param, def).toLowerCase()}`): void => {
    if (keys.length === 0) { s.edit([{ op: 'remove-track', node: track.node, param: track.param }, { op: 'set-param', node: track.node, param: track.param, value: s.valueOf(node, track.param) }], label); return; }
    s.edit([{ op: 'set-track', value: { ...track, keys } }], label);
  };
  const local = (e: MouseEvent): [number, number] => { const r = box.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  /** Follows the pointer until it is released. `move` gets the distance from the start. */
  const follow = (e: PointerEvent, move: (dx: number, dy: number, m: PointerEvent) => void, done?: (moved: boolean) => void): void => {
    e.stopPropagation(); e.preventDefault(); box.current!.focus();
    const el = box.current!, x0 = e.clientX, y0 = e.clientY; let moved = false;
    el.setPointerCapture(e.pointerId);
    const go = (m: PointerEvent): void => { if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 3) return; moved = true; move(m.clientX - x0, m.clientY - y0, m); };
    const up = (): void => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); done?.(moved); };
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const perT = (view.t1 - view.t0) / Math.max(1, w - LEFT - PAD), perV = (view.v1 - view.v0) / Math.max(1, h - RULER);

  const dragKey = (i: number) => (e: PointerEvent): void => {
    const more = e.shiftKey || e.ctrlKey || e.metaKey;
    let set = new Set(picked);
    if (more) { if (set.has(i)) set.delete(i); else set.add(i); } else if (!set.has(i)) set = new Set([i]);
    pick(set);
    if (!set.has(i)) { e.stopPropagation(); return; }
    const from = track.keys;
    follow(e, (dx, dy, m) => {
      const lock = m.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? 'time' : 'value') : null;
      apply(moveKeys(from, set, { dt: lock === 'value' ? 0 : dx * perT, dv: lock === 'time' || !numeric ? 0 : -dy * perV, part: shown }, d, limits));
    }, (moved) => { if (!moved && !more) { pick(new Set([i])); s.seek(track.keys[i].t); } });
  };
  const dragHandle = (i: number, end: 0 | 1) => (e: PointerEvent): void => {
    const from = track.keys, a = from[i], b = from[i + 1], c = handlesOf(a.ease)!, dt = b.t - a.t, dv = valueAt(b) - valueAt(a);
    follow(e, (dx, dy) => apply(moveHandle(from, i, end, c[end * 2] + (dx * perT) / dt, dv === 0 ? c[end * 2 + 1] : c[end * 2 + 1] - (dy * perV) / dv, limits)));
  };
  const dragPaper = (e: PointerEvent): void => {
    const [x, y] = local(e);
    if (y < RULER) { const to = (at: number): void => s.seek(Math.min(d.duration - 1e-6, Math.max(0, T(at)))); to(x); follow(e, (dx) => to(x + dx)); return; }
    if (e.button === 1 || e.altKey) { const v = view; follow(e, (dx, dy) => setView(slide(v, -dx * perT, dy * perV, d.duration))); return; }
    if (e.button !== 0) return;
    const before = e.shiftKey ? picked : new Set<number>();
    follow(e, (dx, dy) => {
      const r = { x: Math.min(x, x + dx), y: Math.min(y, y + dy), w: Math.abs(dx), h: Math.abs(dy) };
      setBand(r);
      pick(new Set([...before, ...track.keys.flatMap((k, i) => { const a = X(k.t), b = Y(valueAt(k)); return a >= r.x && a <= r.x + r.w && b >= r.y && b <= r.y + r.h ? [i] : []; })]));
    }, (moved) => { setBand(null); if (!moved && !e.shiftKey) pick(new Set()); });
  };
  const insert = (e: MouseEvent): void => {
    const [x, y] = local(e);
    if (y < RULER || x < LEFT) return;
    const t = Math.min(d.duration, Math.max(0, T(x))), r = addKey(track.keys, t, sampleTrack(track, Math.round(t * d.fps) / d.fps), d.fps);
    if (r.keys.length > track.keys.length) apply(r.keys, 'Add a key');
    pick(new Set([r.index]));
  };
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const [x, y] = local(e), k = Math.exp(e.deltaY * 0.0012);
    if (e.shiftKey) { setView(slide(view, (e.deltaY || e.deltaX) * perT * 0.6, 0, d.duration)); return; }
    if (e.ctrlKey || e.metaKey) { const v = V(y); setView({ ...view, v0: v - (v - view.v0) * k, v1: v + (view.v1 - v) * k }); return; }
    const t = Math.min(view.t1, Math.max(view.t0, T(x))), t0 = Math.max(0, t - (t - view.t0) * k), t1 = Math.min(d.duration, t + (view.t1 - t) * k);
    if (t1 - t0 > 3 / d.fps) setView({ ...view, t0, t1 });
  };
  const remove = (): void => { if (chosen.length) { apply(track.keys.filter((_, i) => !picked.has(i)), chosen.length === 1 ? 'Remove a key' : `Remove ${chosen.length} keys`); pick(new Set()); } };
  const keys = (e: KeyboardEvent): void => {
    const nudge = (dt: number, dv: number): void => apply(moveKeys(track.keys, new Set(chosen), { dt: dt / d.fps, dv: numeric ? dv * (limits.whole ? 1 : (view.v1 - view.v0) / 200) : 0, part: shown }, d, limits));
    if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') pick(new Set(track.keys.keys()));
    else if (e.altKey && chosen.length && e.key.startsWith('Arrow')) nudge(e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0);
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const hover = (e: PointerEvent): void => {
    if (!read.current) return;
    const t = T(local(e)[0]);
    if (t < 0 || t > d.duration || !numeric) { read.current.textContent = ''; return; }
    const at = Math.round(t * d.fps) / d.fps, v = (q: number): number => partsOf(sampleTrack(track, q))[shown], step = 0.25 / d.fps, speed = (v(at + step) - v(at - step)) / (2 * step);
    read.current.textContent = `${at.toFixed(2)} s: ${neat(v(at))}${unit}, ${neat(Math.abs(speed) < (view.v1 - view.v0) * 1e-4 ? 0 : speed)}${unit} per second`;
  };

  const path = useMemo(() => {
    if (!w || !numeric) return [];
    const at: number[] = [];
    for (let x = LEFT; x <= w - PAD; x += 2) at.push(T(x));
    // Corners and steps need their exact moments.
    for (const k of track.keys) if (k.t >= view.t0 && k.t <= view.t1) at.push(k.t - 1e-7, k.t);
    at.sort((a, b) => a - b);
    const values = at.map((t) => partsOf(sampleTrack(track, t)));
    return values[0].map((_, p) => `M${values.map((v, i) => `${X(at[i]).toFixed(1)} ${Y(v[p]).toFixed(1)}`).join('L')}`);
  }, [track, view, w, h, numeric]);
  const ease = chosen.length ? track.keys[chosen[0]].ease ?? 'smooth' : null, mixed = chosen.some((i) => JSON.stringify(track.keys[i].ease ?? 'smooth') !== JSON.stringify(ease));
  const setEase = (e: Ease): void => apply(track.keys.map((k, i) => (picked.has(i) ? { ...k, ease: e } : k)), 'Change the ease');
  const near = new Set(chosen.flatMap((i) => [i - 1, i]));
  return <div class="plot-side">
    <div class="plot-tools">
      {chosen.length === 0 ? <span class="hint">Click a key to shape it. Double-click to add one. Drag over several to choose them.</span> : <>
        <label>Ease <select value={mixed ? 'mixed' : typeof ease === 'string' ? ease : 'curve'} onChange={(e) => { const v = e.currentTarget.value; if (v in EASES) setEase(v as EaseName); else if (v === 'curve') setEase(handlesOf(ease ?? 'smooth') ?? handlesOf('linear')!); }}>
          {Object.entries(EASES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}<option value="curve">Own curve</option>{mixed && <option value="mixed">Several</option>}</select></label>
        {one && <label>Time <NumberField label="Time of the key" value={+one.t.toFixed(4)} min={0} max={d.duration} onChange={(t) => apply(moveKeys(track.keys, new Set(chosen), { dt: t - one.t, dv: 0, part: shown }, d, limits))} /></label>}
        {one && numeric && <label>Value <NumberField label="Value of the key" value={valueAt(one)} min={limits.min} max={limits.max} int={limits.whole} onChange={(v) => apply(moveKeys(track.keys, new Set(chosen), { dt: 0, dv: v - valueAt(one), part: shown }, d, limits))} /></label>}
        <button onClick={remove}>{chosen.length === 1 ? 'Remove key' : `Remove ${chosen.length} keys`}</button></>}
      <span class="gap" /><span class="hint" ref={read} />
      <button onClick={() => setView(fit(track, d.duration, false))}>Fit keys</button><button onClick={() => setView(fit(track, d.duration, true))}>Whole scene</button>
    </div>
    <div class="plot" ref={box} tabIndex={0} role="application" aria-label={`Curve of ${labelOf(track.param, def)}`} onPointerDown={dragPaper} onDblClick={insert} onWheel={wheel} onKeyDown={keys} onPointerMove={hover} onPointerLeave={() => { if (read.current) read.current.textContent = ''; }}>
      <svg width={w} height={h}>
        <clipPath id="plot-clip"><rect x={LEFT - 6} y={RULER} width={Math.max(0, w - LEFT + 6)} height={Math.max(0, h - RULER)} /></clipPath>
        {ticks(view.t0, view.t1, w / 90).map((t) => <g key={t}><line class="grid" x1={X(t)} x2={X(t)} y1={RULER} y2={h} />{X(t) < w - 34 && <text x={X(t) + 4} y={13}>{t} s</text>}</g>)}
        {numeric && ticks(view.v0, view.v1, h / 44).map((v) => <g key={v}><line class="grid" x1={LEFT} x2={w} y1={Y(v)} y2={Y(v)} />{Y(v) > RULER + 8 && <text class="value" x={LEFT - 8} y={Y(v) + 4}>{neat(v)}</text>}</g>)}
        {d.shots.slice(1).map((x) => (x.start > view.t0 && x.start < view.t1 ? <line key={x.id} class="cutline" x1={X(x.start)} x2={X(x.start)} y1={RULER} y2={h} /> : null))}
        <g clip-path="url(#plot-clip)">
          {[limits.min, limits.max].map((v, i) => (Number.isFinite(v) && v > view.v0 && v < view.v1 ? <line key={i} class="limit" x1={LEFT} x2={w} y1={Y(v)} y2={Y(v)} /> : null))}
          {path.map((p, i) => (i !== shown ? <path key={i} class="ghost" d={p} /> : null))}
          {path[shown] && <path class="curve" d={path[shown]} />}
          {numeric && track.keys.slice(0, -1).map((a, i) => {
            const c = near.has(i) ? handlesOf(a.ease) : null, b = track.keys[i + 1];
            if (!c) return null;
            const va = valueAt(a), vb = valueAt(b);
            return ([0, 1] as const).map((end) => {
              const from = end === 0 ? a : b, x = X(a.t + (b.t - a.t) * c[end * 2]), y = Y(va + (vb - va) * c[end * 2 + 1]);
              return <g key={`${i}.${end}`} class="handle"><line x1={X(from.t)} y1={Y(valueAt(from))} x2={x} y2={y} /><circle cx={x} cy={y} r={4} /><circle class="grip" cx={x} cy={y} r={10} onPointerDown={dragHandle(i, end)} /></g>;
            });
          })}
          {track.keys.map((k, i) => { const x = X(k.t), y = Y(valueAt(k)); return <g key={i} class={`point${picked.has(i) ? ' on' : ''}`} transform={`translate(${x} ${y})`} onPointerDown={dragKey(i)} onDblClick={(e) => e.stopPropagation()}><rect class="grip" x={-10} y={-10} width={20} height={20} /><rect x={-4.5} y={-4.5} width={9} height={9} transform="rotate(45)" /></g>; })}
        </g>
        {band && <rect class="band" {...{ x: band.x, y: band.y, width: band.w, height: band.h }} />}
      </svg>
      <div class="head" ref={head} />
    </div>
  </div>;
}

const slide = (v: View, dt: number, dv: number, duration: number): View => { const t = Math.min(duration - v.t1, Math.max(-v.t0, dt)); return { t0: v.t0 + t, t1: v.t1 + t, v0: v.v0 + dv, v1: v.v1 + dv }; };
const neat = (v: number): string => { const a = Math.abs(v); return String(a >= 1000 ? Math.round(v) : a < 1e-9 ? 0 : +v.toPrecision(4)).replace('-', '−'); };
