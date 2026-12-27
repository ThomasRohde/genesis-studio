import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import type { ProductionView } from '@genesis/agent/production';
import type { Session } from './session.ts';
import { useSession } from './parts.tsx';
import { direction } from './direction.ts';
import { showFilm } from './editing.ts';
import { filmTime } from './first-cut.tsx';
import './film-guide.css';

/** Read the open cut. The guide changes only which view is in front. */
export function FilmGuide({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), d = direction(s), { film: f } = d;
  if (!s.token) return <p class="hint">Open Studio with a host to make a film.</p>;
  return <section class="film-guide">
    {f ? <Chapters key={f.id} session={s} film={f} /> : <>
      <h2>Start with a scene</h2>
      <p>Open <b>Production</b>. Choose <b>New film</b> to work on a copy of a scene, or pick a film to continue.</p>
      <button onClick={() => showFilm(d)}>Open Production</button>
    </>}
  </section>;
}

function Chapters({ session: s, film: f }: { session: Session; film: ProductionView }): JSX.Element {
  const d = direction(s), n = f.timing.clips.length;
  const [chapter, select] = useState(n ? 1 : 0);
  // Opening a later chapter also collapses the one above it. Keep the
  // new heading in view, even when the chapter is taller than its panel.
  const turn = (i: number, heading: HTMLElement) => {
    select(chapter === i ? -1 : i);
    requestAnimationFrame(() => {
      const panel = heading.closest('.film-guide'), page = heading.closest('.guide-chapter');
      if (!panel || !page) return;
      const area = panel.getBoundingClientRect(), item = page.getBoundingClientRect();
      if (item.top < area.top || item.bottom > area.bottom) panel.scrollTop += item.top - area.top;
    });
  };
  const pages = [
    { title: 'Choose the shots', body: <>
      <p>In <b>Production</b>, choose <b>Add scene</b> for another location. The scene opens in <b>Picture</b>. Return to <b>Film</b> to cut.</p>
      <p>In <b>Shots</b>, use <b>Add</b> to put a shot at the end. Use <b>Insert</b> to place it before the selected clip.</p>
      <button onClick={() => { showFilm(d); s.views.show('shots'); }}>Show shots</button>
    </> },
    { title: 'Time the cut', body: <>
      <p>Select a clip in <b>Sequence</b>. <b>In</b> skips frames at the start. <b>Frames</b> sets the length. <b>Hold</b> freezes the last frame.</p>
      <p>Set <b>Hold</b> to <b>{f.fps * 2}</b> for two seconds at this frame rate. A <b>Dissolve</b> overlaps two shots and shortens the film.</p>
      <p><b>Edit camera</b> opens the scene at its own time. Save the scene and choose <b>Film</b> to return to the cut.</p>
      <button onClick={() => showFilm(d)}>Show sequence</button>
    </> },
    { title: 'Score the film', body: <>
      <p>In <b>Sound</b>, select a scene track. <b>Tail</b> lets it play past the cut. Use <b>Fade out</b> to let it fall away. Both count frames.</p>
      <p>Place the playhead, then choose <b>Write music</b>. The gold lines mark cuts. <b>Play bars</b> auditions the notes. <b>Add to film</b> saves them.</p>
      <button onClick={() => showFilm(d, true)}>Show mixer</button>
    </> },
    { title: 'Review a version', body: <>
      <p>Choose <b>Make preview</b> in Sequence to watch the cuts with sound. Pause, then use <b>Comment here</b> to leave a note on a frame.</p>
      <p>Before trying a change, choose <b>Keep a take</b> in Production. <b>Compare takes</b> shows the differences. <b>Open as a copy</b> lets you continue from an earlier version.</p>
      <button onClick={() => s.views.show('production')}>Show takes</button>
    </> },
    { title: 'Finish and share', body: <>
      <p><b>To watch</b> · Choose <b>Export film</b> in Sequence. Pick <b>Screening copy</b>, check the space needed and choose <b>Add to queue</b>. Follow it in <b>Renders</b>.</p>
      <p><b>To edit</b> · The cut saves as you work. Save any scene edits. In Production choose <b>Save film as a file</b> to take the film, code and sound to another computer.</p>
      <button onClick={() => showFilm(d)}>Show sequence</button>
    </> },
  ];
  return <>
    <h2>{f.title}</h2>
    <p class="guide-time">{filmTime({ fps: f.fps, shots: n, frames: f.timing.total })} · {f.fps} fps</p>
    {(d.pending || f.problems.length > 0) && <p class="guide-check" role="status">{d.pending ? 'Save the scene in Production to use your edits.' : 'Check the files in Production before exporting.'}</p>}
    {pages.map(({ title, body }, i) => <div key={title} class="guide-chapter">
      <h3><button aria-expanded={chapter === i} onClick={(e) => turn(i, e.currentTarget)}>
        <span aria-hidden="true">{i + 1}</span>{title}
      </button></h3>
      {chapter === i && <div class="guide-content">{body}</div>}
    </div>)}
    <p class="guide-return">Come back with Help → Film guide.</p>
  </>;
}
