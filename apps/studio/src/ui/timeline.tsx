import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ParamTrack } from '@genesis/sdk';
import { QUICK_SAMPLES, labelOf, type Session } from './session.ts';
import { useSession } from './parts.tsx';
import type { ViewName } from './views.ts';

export const clock = (t: number, fps: number): string => { const f = Math.round(t * fps), s = Math.floor(f / fps); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}:${String(f % fps).padStart(2, '0')}`; };

/** Real frames of the cut as a ruler, with one lane of keys per animated parameter. */
export function Film({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), d = s.document, rail = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  useEffect(() => s.onTick(() => {
    const t = s.playing ? s.time : s.snapped;
    if (head.current) head.current.style.left = `${(t / s.document.duration) * 100}%`;
  }), [s]);
  const scrub = (e: PointerEvent): void => {
    const r = rail.current!.getBoundingClientRect(), to = (x: number): void => s.seek(Math.min(0.99999, Math.max(0, (x - r.left) / r.width)) * s.document.duration);
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId); to(e.clientX);
    const move = (m: PointerEvent): void => to(m.clientX), up = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  return (
    <div class="rail" ref={rail}>
      <div class="film-hit" onPointerDown={scrub}><Strip session={s} />{d.shots.slice(1).map((x) => <i key={x.id} class="cut" style={{ left: `${(x.start / d.duration) * 100}%` }} />)}</div>
      {s.tracks.map((t) => <Track key={`${t.node}.${t.param}`} session={s} track={t} rail={rail} />)}
      <div class="head" ref={head} />
    </div>
  );
}

/** The scene itself is the ruler: real frames of the cut, redrawn when the scene rests. */
export function Strip({ session: s, view = 'film' }: { session: Session; view?: ViewName }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [width, setWidth] = useState(0);
  const h = 54, w = Math.round(h * s.ratio), n = Math.max(1, Math.ceil(width / w)), doc = s.document;
  useEffect(() => { const o = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setWidth(Math.round(e.contentRect.width)); }); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => {
    if (!width) return;
    let live = true;
    const run = async (): Promise<void> => {
      const stateful = doc.nodes.some((x) => s.generatorOf(x).temporal === 'stateful');
      for (let i = 0; i < n && live; i++) {
        // One tracer serves both pictures. The large one comes first, and it keeps still while the strip fills.
        while (live && (s.playing || !s.views.shown.has(view) || (s.onlyTraced && s.readout.samples < QUICK_SAMPLES))) { s.stripping = false; await new Promise((r) => setTimeout(r, 400)); }
        s.stripping = live && s.onlyTraced;
        const time = Math.min(doc.duration - 1 / doc.fps, ((i + 0.5) * w * doc.duration) / width);
        if (!live || stateful) return; // stepping a simulation back and forth for a ruler costs too much
        const shot = s.shot ? { shot: s.shot } : {};
        try { const px = await s.engine.thumbnail({ time, width: w * 2, height: h * 2, ...shot }); if (live) canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w * 2, h * 2), i * w * 2, 0); } catch { return; }
        await new Promise((r) => setTimeout(r, 8));
      }
    };
    const t = setTimeout(() => void run().finally(() => { if (live) s.stripping = false; }), 700);
    return () => { live = false; s.stripping = false; clearTimeout(t); };
  }, [doc, width, s.format, s.shot]);
  return <div class="film" ref={box}><canvas ref={canvas} width={n * w * 2} height={h * 2} style={{ width: `${n * w}px`, height: `${h}px` }} /></div>;
}

function Track({ session: s, track: t, rail }: { session: Session; track: ParamTrack; rail: { current: HTMLDivElement | null } }): JSX.Element {
  const node = s.document.nodes.find((n) => n.id === t.node)!, d = s.document.duration, fps = s.document.fps;
  const move = (index: number) => (e: PointerEvent): void => {
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement, r = rail.current!.getBoundingClientRect(), x0 = e.clientX; let moved = false;
    el.setPointerCapture(e.pointerId);
    const lo = index > 0 ? t.keys[index - 1].t + 1 / fps : 0, hi = index < t.keys.length - 1 ? t.keys[index + 1].t - 1 / fps : d;
    const go = (m: PointerEvent): void => {
      if (!moved && Math.abs(m.clientX - x0) < 3) return;
      moved = true;
      const at = Math.min(hi, Math.max(lo, Math.round(((m.clientX - r.left) / r.width) * d * fps) / fps));
      s.edit([{ op: 'set-track', value: { ...t, keys: t.keys.map((k, i) => (i === index ? { ...k, t: at } : k)) } }]);
    };
    const up = (): void => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', up); if (!moved) { s.set({ selected: t.node }); s.seek(t.keys[index].t); } };
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', up);
  };
  return <div class="track"><span>{node.label ?? node.id}: {labelOf(t.param, s.generatorOf(node).params[t.param])}</span>{t.keys.map((k, i) => <button key={i} class="key here" aria-label={`Key at ${k.t.toFixed(2)} s`} style={{ left: `${(k.t / d) * 100}%` }} onPointerDown={move(i)} />)}</div>;
}
