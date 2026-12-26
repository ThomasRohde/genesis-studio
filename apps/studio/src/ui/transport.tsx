import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { clock } from './timeline.tsx';

/** Time belongs to every view, so its controls are always there. */
export function Transport({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), time = useRef<HTMLTimeElement>(null);
  useEffect(() => s.onTick(() => { if (time.current) time.current.textContent = clock(s.playing ? s.time : s.snapped, s.document.fps); }), [s]);
  return <footer class="transport">
    {s.views.layout === 'cut' && <small>Scene</small>}
    <button class="play" aria-label={s.playing ? 'Pause' : 'Play'} title="Space" onClick={() => s.set({ playing: !s.playing })}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">{s.playing ? <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" /> : <path d="M3.5 1.5v13l10.5-6.5z" />}</svg></button>
    <button onClick={() => s.step(-1)} title="Left arrow">Back</button><button onClick={() => s.step(1)} title="Right arrow">Next</button>
    <time ref={time}>00:00:00</time>
    <span class="shots">
      <button aria-pressed={s.shot === null && !s.free} onClick={() => s.set({ shot: null, free: null })}>Follow the cut</button>
      {s.document.shots.map((x) => <button key={x.id} aria-pressed={s.shot === x.id && !s.free} onClick={() => s.set({ shot: x.id, free: null })}>{x.label ?? x.id}</button>)}
    </span>
  </footer>;
}
