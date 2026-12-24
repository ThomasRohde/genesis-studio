import type { JSX } from 'preact';
import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Curves } from './curves.tsx';
import { useSession } from './parts.tsx';
import { Performance } from './performance.tsx';
import type { DockName, Session } from './session.ts';
import { clock, Film } from './timeline.tsx';

const DOCKS: readonly (readonly [DockName, string])[] = [['film', 'Film'], ['curves', 'Curves'], ['source', 'Source'], ['performance', 'Performance']];
const saved = Number(localStorage.getItem('genesis.dock')) || 300;

/** The editor is large and many visits never need it. */
function LazySource({ session }: { session: Session }): JSX.Element {
  const [Loaded, setLoaded] = useState<ComponentType<{ session: Session }> | null>(null), [wrong, setWrong] = useState(false);
  useEffect(() => { import('./source.tsx').then((m) => setLoaded(() => m.Source), () => setWrong(true)); }, []);
  return Loaded ? <Loaded session={session} /> : <p class="hint">{wrong ? 'The editor did not load. Reload the window to try again.' : 'Opening the editor'}</p>;
}

/** Transport, and below it one of several views of the same time. */
export function Dock({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), time = useRef<HTMLTimeElement>(null), [height, setHeight] = useState(saved);
  useEffect(() => s.onTick(() => { if (time.current) time.current.textContent = clock(s.playing ? s.time : s.snapped, s.document.fps); }), [s]);
  const resize = (e: PointerEvent): void => {
    const el = e.currentTarget as HTMLElement, y0 = e.clientY, body = el.parentElement!.querySelector('.dock-body:not(.away)');
    // The film is only as high as its tracks, so the drag starts from what is on the screen.
    const h0 = Math.min(height, body?.clientHeight || height); let h = h0;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => { h = Math.round(Math.min(innerHeight * 0.7, Math.max(150, h0 + y0 - m.clientY))); setHeight(h); }, up = (): void => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); localStorage.setItem('genesis.dock', String(h)); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
  };
  const film = s.dock === 'film';
  return <footer class="dock" style={{ '--dock': `${height}px` }}>
    <div class="sash" onPointerDown={resize} title="Drag to change the height" />
    <div class="transport">
      <button class="play" aria-label={s.playing ? 'Pause' : 'Play'} title="Space" onClick={() => s.set({ playing: !s.playing })}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{s.playing ? <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" /> : <path d="M3.5 1.5v13l10.5-6.5z" />}</svg></button>
      <button onClick={() => s.step(-1)} title="Left arrow">Back</button><button onClick={() => s.step(1)} title="Right arrow">Next</button>
      <time ref={time}>00:00:00</time>
      <nav role="tablist" aria-label="Lower panel">{DOCKS.map(([k, n]) => <button key={k} role="tab" aria-selected={s.dock === k} onClick={() => s.set({ dock: k })}>{n}</button>)}</nav>
      <span class="shots">
        <button aria-pressed={s.shot === null && !s.free} onClick={() => s.set({ shot: null, free: null })}>Follow the cut</button>
        {s.document.shots.map((x) => <button key={x.id} aria-pressed={s.shot === x.id && !s.free} onClick={() => s.set({ shot: x.id, free: null })}>{x.label ?? x.id}</button>)}
      </span>
    </div>
    {/* The film strip stays alive while hidden, because its frames cost a render each. */}
    <div class={`dock-body film-body${film ? '' : ' away'}`}><Film session={s} /></div>
    {!film && <div class="dock-body fixed">{s.dock === 'curves' ? <Curves session={s} /> : s.dock === 'source' ? <LazySource session={s} /> : s.dock === 'performance' ? <Performance session={s} /> : null}</div>}
  </footer>;
}
