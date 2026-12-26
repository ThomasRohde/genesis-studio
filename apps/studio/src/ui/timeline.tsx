import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toDiagnostics, type ParamTrack, type SceneDocument } from '@genesis/sdk';
import { LIVE_QUALITIES } from '@genesis/runtime';
import { QUICK_SAMPLES, labelOf, type Session } from './session.ts';
import { useSession } from './parts.tsx';
import type { ViewName } from './views.ts';
import { markOf } from './posters.ts';
import { momentsOf, MOST_WORK, stopsTo, Strips } from './strip.ts';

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
  // The names have a column of their own, so that no key ever covers them. Without keys the film takes the whole width.
  return <div class={s.tracks.length ? 'lanes' : undefined}>
    {s.tracks.length > 0 && <div class="lane-names">{s.tracks.map((t) => { const name = nameOf(s, t); return <button key={`${t.node}.${t.param}`} class={t.node === s.selected ? 'on' : ''} title={`${name}. Shows its settings.`} onClick={() => s.set({ selected: t.node })}>{name}</button>; })}</div>}
    <div class="rail" ref={rail}>
      <div class="film-hit" onPointerDown={scrub}><Strip session={s} />{d.shots.slice(1).map((x) => <i key={x.id} class="cut" style={{ left: `${(x.start / d.duration) * 100}%` }} />)}</div>
      {s.tracks.map((t) => <Track key={`${t.node}.${t.param}`} session={s} track={t} rail={rail} />)}
      <div class="head" ref={head} />
    </div>
  </div>;
}
const nameOf = (s: Session, t: ParamTrack): string => { const n = s.document.nodes.find((x) => x.id === t.node)!; return `${n.label ?? n.id}: ${labelOf(t.param, s.generatorOf(n).params[t.param])}`; };

const strips = new Strips(), wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** One strip at a time runs a simulation. A second view of the same strip then finds the pictures. */
let running: Promise<void> = Promise.resolve();

/** The scene itself is the ruler: real frames of the cut, redrawn when the scene rests. A simulation runs through once for them, in a copy of its own. */
export function Strip({ session: s, view = 'film' }: { session: Session; view?: ViewName }): JSX.Element {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), drawn = useRef<SceneDocument | null>(null), [width, setWidth] = useState(0), [says, setSays] = useState<{ text: string; from: number } | null>(null);
  const h = 54, w = Math.round(h * s.ratio), n = Math.max(1, Math.ceil(width / w)), doc = s.document, traced = s.refine && LIVE_QUALITIES[s.quality].traced;
  useEffect(() => { const o = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setWidth(Math.round(e.contentRect.width)); }); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => {
    if (!width) return;
    let live = true;
    const paint = canvas.current!.getContext('2d')!, put = (px: ImageData, i: number): void => paint.putImageData(px, i * w * 2, 0);
    // The pictures of another scene would be wrong here, so they go at once. After an edit the old ones stay until the new ones come.
    if (drawn.current?.name !== doc.name || s.waiting) paint.clearRect(0, 0, n * w * 2, h * 2);
    drawn.current = doc; setSays(null);
    const made = doc.nodes.map((x) => { try { return s.generatorOf(x); } catch { return null; } }), stateful = made.some((g) => g?.temporal === 'stateful'), key = [markOf(doc), w, width, s.shot ?? '', traced].join(), shot = s.shot ? { shot: s.shot } : {};
    const known = (): boolean => { const k = strips.get(key, made); if (k) { k.forEach(put); setSays(null); } return k !== null; };
    // The large picture comes first. Then it keeps still while the strip fills: it would take every turn on the card, and one tracer serves both.
    const turn = async (): Promise<boolean> => {
      while (live && (s.playing || s.waiting || s.calm || !s.views.shown.has(view) || ((traced ? s.look === 'picture' : s.onlyTraced) && s.readout.samples < Math.min(QUICK_SAMPLES, s.mostSamples)))) { s.stripping = false; await wait(400); }
      s.stripping = live;
      return live;
    };
    const fill = async (): Promise<void> => {
      if (!live || known()) return;
      const own = stateful ? s.engine.newCooker() : null, pictures: ImageData[] = [];
      let at = 0, work = 0;
      try {
        if (own && await turn()) { paint.fillStyle = '#111b'; paint.fillRect(0, 0, n * w * 2, h * 2); setSays({ text: 'The simulation runs through once for these pictures, while the scene rests', from: 0 }); }
        for (const [i, time] of momentsOf(n, w, width, doc).entries()) {
          if (own) for (const t of stopsTo(at, time)) {
            if (!(await turn())) return;
            const began = performance.now();
            await s.engine.exclusive(async () => { await own.cook(doc, t); await own.advance(t, undefined, true); }, true);
            const ms = performance.now() - began; work += ms; at = t;
            if (work > MOST_WORK) { setSays({ text: 'The other pictures would take too long on this graphics card', from: i }); return; }
            await wait(Math.min(400, ms)); // half of the time belongs to the rest of the window, and to the fan
          }
          if (!(await turn())) return;
          const px = await s.engine.thumbnail({ time, width: w * 2, height: h * 2, traced, ...shot }, own ? doc : undefined, own ?? undefined);
          if (!live) return;
          pictures.push(new ImageData(new Uint8ClampedArray(px.buffer), w * 2, h * 2)); put(pictures[i], i);
          if (own) setSays((x) => x && { ...x, from: i + 1 });
          await wait(8);
        }
        strips.put(key, made, pictures); setSays(null);
      } catch (e) { if (live) setSays({ text: `No more pictures: ${toDiagnostics(e)[0].message.split('\n')[0]}`, from: pictures.length }); } finally { own?.dispose(); }
    };
    const start = async (): Promise<void> => {
      if (!stateful) return fill();
      const before = running; let done = (): void => {}; running = new Promise((r) => { done = r; });
      try { await before; await fill(); } finally { done(); }
    };
    // An edit makes the simulation start over, so it waits until the hand rests.
    const t = known() ? 0 : setTimeout(() => void start().finally(() => { if (live) s.stripping = false; }), stateful && !s.waiting ? 2500 : 700);
    return () => { live = false; s.stripping = false; clearTimeout(t); };
  }, [doc, width, s.format, s.shot, traced]);
  return <div class="film" ref={box}><canvas ref={canvas} width={n * w * 2} height={h * 2} style={{ width: `${n * w}px`, height: `${h}px` }} />{says && says.from < n && <p style={{ left: `${says.from * w}px` }}>{says.text}</p>}</div>;
}

function Track({ session: s, track: t, rail }: { session: Session; track: ParamTrack; rail: { current: HTMLDivElement | null } }): JSX.Element {
  const name = nameOf(s, t), d = s.document.duration, fps = s.document.fps;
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
  return <div class="track">{t.keys.map((k, i) => <button key={i} class="key here" aria-label={`${name}, key at ${k.t.toFixed(2)} s`} style={{ left: `${(k.t / d) * 100}%` }} onPointerDown={move(i)} />)}</div>;
}
