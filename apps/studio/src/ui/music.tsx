import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { musicSeconds, type Track, type Music } from '@genesis/agent/mix';
import { timecode } from '@genesis/agent/sequence';
import type { Cutting } from './cut.ts';
import { NumberField } from './parts.tsx';
import { useAudition } from './music-audition.ts';
import { bottom, beatFrame, clamp, frameBeat, initial, instruments, nextBeat, noteAt, pageOf, pageSize, pitchName, rows, scoreConflict, scoreEdit, type Draft, type Note } from './notes.ts';
import './music.css';

const left = 43, step = 49, top = 33, height = 13, width = pageSize * step, depth = rows * height;
const across = (n: number) => Array.from({ length: n }, (_, i) => i);

export function MusicEditor({ c, track, close }: { c: Cutting; track?: Track; close: () => void }): JSX.Element {
  const box = useRef<HTMLDialogElement>(null);
  const { film } = c, { fps, timing } = film, from = track?.from ?? 0;
  const [first] = useState<Draft>(() => ({
    title: track?.title ?? 'First phrase', at: track?.at ?? c.frame,
    frames: track?.frames ?? Math.min(musicSeconds * fps, timing.total - c.frame),
    music: track && 'music' in track.source ? track.source.music : initial(),
  }));
  const [draft, update] = useState(c.d.drafts.get(c.id)?.draft ?? first), [past, back] = useState<Draft[]>([]), [future, ahead] = useState<Draft[]>([]);
  const { music: m, at, frames, title } = draft, { notes, tempo } = m;
  const [index, select] = useState(0), [page, turn] = useState(pageOf(notes[0].beat)), [low, lower] = useState(bottom(notes[0].pitch));
  const [snap, grid] = useState(.5), [confirm, ask] = useState(false), [saving, wait] = useState(false);
  const [drag, moving] = useState<{ index: number; pointer: number; note: Note; dx: number; dy: number; moved: boolean }>();
  const sound = useAudition(m, page);
  const selected = Math.min(index, notes.length - 1), note = notes[selected], dirty = first !== draft;
  const frame = (b: number) => beatFrame(b, fps, tempo, at - from), beat = (f: number) => frameBeat(f, fps, tempo, at - from);
  const end = Math.min(timing.total, at + frames), last = beat(end), start = beat(at);
  const limit = Math.max(last, ...notes.map((n) => n.beat + .01));
  const outside = notes.filter((n) => n.beat >= last || n.beat + n.beats <= start).length;
  const conflict = scoreConflict(track, film.mix.tracks);
  const next = nextBeat(note, page);
  const problem = c.d.pending ? 'The open scene has unsaved changes. Save it before adding music.' :
    !timing.total ? 'This sequence is now empty. Restore a shot to save your notes.' :
    at >= timing.total ? 'Move the start frame inside the film.' :
    from + frames > musicSeconds * fps ? 'Shorten the cue to five minutes including the source offset.' :
    !title.trim() ? 'Give the track a name.' : '';
  useEffect(() => { c.pause(); c.ears.pause(); c.s.set({ playing: false }); box.current?.showModal(); }, []);
  const leave = () => { c.d.drafts.delete(c.id); close(); };
  const park = () => { sound.stop(); c.d.drafts.set(c.id, { draft, track }); close(); };
  const cancel = () => { if (!saving) { sound.stop(); if (dirty) ask(true); else leave(); } };
  const change = (patch: Partial<Draft>) => {
    back([...past.slice(-47), draft]); ahead([]); update({ ...draft, ...patch }); ask(false);
  };
  const edit = (values: Partial<Music>) => change({ music: { ...m, ...values } });
  const locate = (i: number, n: Note) => {
    select(i);
    if (n.beat < page || n.beat >= page + pageSize) turn(pageOf(n.beat));
    if (n.pitch < low || n.pitch >= low + rows) lower(bottom(n.pitch));
  };
  const stepBack = (undo: boolean) => {
    const picked = (undo ? past : future).at(-1);
    if (!picked) return;
    if (undo) { ahead([...future, draft]); back(past.slice(0, -1)); }
    else { back([...past, draft]); ahead(future.slice(0, -1)); }
    const i = Math.min(selected, picked.music.notes.length - 1);
    update(picked); locate(i, picked.music.notes[i]); ask(false);
  };
  const put = (n: Note, i = notes.length) => {
    if (i >= 8192) return;
    const next = [...notes]; next[i] = n;
    edit({ notes: next }); locate(i, n);
  };
  const revise = (values: Partial<Note>) => put({ ...note, ...values }, selected);
  const add = () => { if (next !== undefined) put({ ...note, beat: next }); };
  const remove = () => {
    if (notes.length === 1) return;
    const next = notes.filter((_, i) => i !== selected), i = Math.min(selected, next.length - 1);
    edit({ notes: next }); locate(i, next[i]);
  };
  const save = async () => {
    if (problem || saving || c.blocked || drag || film.base !== c.film.base) return;
    sound.stop(); wait(true);
    try {
      if (await c.ears.change(scoreEdit(draft, conflict, track))) leave();
    } finally { wait(false); }
  };
  const x = (n: number) => left + (n - page) * step, y = (n: number) => top + (rows - 1 - (Math.round(n) - low)) * height;
  const position = (e: PointerEvent) => {
    const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const u = ((e.clientX - box.left) * (width + left) / box.width - left) / width;
    const v = ((e.clientY - box.top) * (depth + top) / box.height - top) / depth;
    return { point: noteAt(u, v, page, low, snap), inside: u >= 0 && v >= 0 && u < 1 && v < 1 };
  };
  const press = (e: PointerEvent) => {
    if (e.button !== 0 || drag || !e.isPrimary) return;
    const { inside, point } = position(e);
    if (!inside) return;
    const target = (e.target as SVGElement).getAttribute('data-note');
    const i = target === null ? notes.length : Number(target);
    if (i === 8192) return;
    const n = notes[i] ?? { ...point, beats: note.beats, level: note.level, pan: note.pan };
    if (notes[i]) select(i);
    (e.currentTarget as SVGSVGElement).parentElement?.focus({ preventScroll: true });
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    moving({ index: i, pointer: e.pointerId, note: n, dx: n.beat - point.beat, dy: n.pitch - point.pitch, moved: !notes[i] });
  };
  const move = (e: PointerEvent) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { point } = position(e);
    const beat = clamp(point.beat + drag.dx, 0, 100000), pitch = clamp(point.pitch + drag.dy, 0, 127);
    if (beat !== drag.note.beat || pitch !== drag.note.pitch) moving({ ...drag, note: { ...drag.note, beat, pitch }, moved: true });
  };
  const release = (e: PointerEvent) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.moved) put(drag.note, drag.index);
    moving(undefined);
  };
  const key = (e: KeyboardEvent) => {
    if (drag) { e.preventDefault(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') revise({ pitch: clamp(note.pitch + (e.key === 'ArrowUp' ? 1 : -1), 0, 127) });
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') revise({ beat: clamp(note.beat + (e.key === 'ArrowRight' ? snap : -snap), 0, 100000) });
    else if (e.key === 'Delete') remove();
    else if (e.key === 'Insert') add();
    else return;
    e.preventDefault();
  };
  const mark = (n: Note, i: number) => {
    const row = y(n.pitch);
    if (n.beat >= page + pageSize || n.beat + n.beats <= page || row < top || row >= top + depth) return null;
    const a = Math.max(left, x(n.beat));
    return <rect key={i} data-note={i} class={i === (drag?.index ?? selected) ? 'chosen' : ''} x={a + 1} y={row + 1}
      width={Math.max(3, Math.min(left + width, x(n.beat + n.beats)) - a - 2)} height={height - 2} rx={2} fillOpacity={.38 + .62 * (n.level ?? 1)}>
      <title>{pitchName(n.pitch)} · beat {n.beat + 1} · {n.beats} beats</title></rect>;
  };
  const value = (label: string, value: number, min: number, max: number, commit: (v: number) => void, int = false) =>
    <label>{label}<NumberField label={label} value={value} min={min} max={max} int={int} onChange={commit} /></label>;
  const positionAt = frame(note.beat);
  const noteTime = positionAt < 0 ? 'Before film' : positionAt >= timing.total ? 'After film' : timecode(positionAt, fps);
  const edge = (n: number) => clamp(x(n), left, width + left);
  return <dialog class="music-editor" ref={box} aria-labelledby="instrument-heading" onKeyDown={(e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); moving(undefined); cancel(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
    }} onClose={() => {
      const dialog = box.current;
      if (dialog?.isConnected && !dialog.open) { dialog.showModal(); cancel(); }
    }}
    onCancel={(e) => { e.preventDefault(); cancel(); }}>
    <header>
      <h2 id="instrument-heading">{track ? 'Edit music' : 'Write music'}</h2>
      <button disabled={!past.length || saving} onClick={() => stepBack(true)}>Undo note edit</button>
      <button disabled={!future.length || saving} onClick={() => stepBack(false)}>Redo</button>
      {dirty && <button disabled={saving} title="Keep these notes in this window until you close it" onClick={park}>Set aside</button>}
      <button disabled={saving} onClick={cancel}>Cancel</button>
    </header>
    <fieldset disabled={saving}>
      <div class="score-fields">
        <label class="score-name">Name<input aria-label="Track name" value={title} maxLength={120} onInput={(e) => change({ title: e.currentTarget.value })} /></label>
        <label>Instrument<select aria-label="Instrument" value={m.instrument} onChange={(e) => edit({ instrument: e.currentTarget.value as Music['instrument'] })}>
          {Object.entries(instruments).map(([v, name]) => <option value={v}>{name}</option>)}
        </select></label>
        {value('Tempo (bpm)', tempo, 20, 300, (tempo) => edit({ tempo }))}
        {value('Start frame', at, 0, timing.total - 1, (at) => change({ at }), true)}
        {value('Length (frames)', frames, 1, musicSeconds * fps - from, (frames) => change({ frames }), true)}
      </div>
      <div class="score-bar">
        {sound.busy ? <button class="main" onClick={sound.stop}>Stop</button> : <>
          <button class="main" onClick={() => sound.start()}>Play bars</button>
          <button onClick={() => sound.start(selected)}>Hear note</button>
        </>}
        <button aria-label="Previous bars" disabled={page === 0} onClick={() => turn(page - pageSize)}>‹</button>
        <strong>Bars {page / 4 + 1}–{page / 4 + 4}</strong>
        <button aria-label="Next bars" disabled={page + pageSize >= limit} onClick={() => turn(page + pageSize)}>›</button>
        <button onClick={() => turn(pageOf(clamp(beat(c.frame), 0, limit)))}>At playhead</button>
        <span class="space" />
        <label>Snap<select aria-label="Snap" value={snap} onChange={(e) => grid(+e.currentTarget.value)}>
          <option value="1">Beat</option><option value="0.5">½ beat</option><option value="0.25">¼ beat</option>
        </select></label>
        <button aria-label="Lower octave" disabled={!low} onClick={() => lower(Math.max(low - 12, 0))}>− Octave</button>
        <button aria-label="Higher octave" disabled={low === 128 - rows} onClick={() => lower(Math.min(low + 12, 128 - rows))}>+ Octave</button>
      </div>
      <div class="roll-grid" role="group" tabIndex={0}
        aria-label="Note grid. Use arrow keys to move the chosen note, Insert to add and Delete to remove."
        onKeyDown={key}>
      <svg class="roll" viewBox={`0 0 ${left + width} ${depth + top}`} onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={() => moving(undefined)} onLostPointerCapture={() => moving(undefined)}>
        {across(rows).map((i) => {
          const n = low + i;
          return <g key={i}><rect class={pitchName(n).includes('♯') ? 'black-key' : 'white-key'} x={0} y={y(n)} width={width + left} height={height - .7}/>
            {!pitchName(n).includes('♯') && <text x={9} y={y(n) + 10}>{pitchName(n)}</text>}</g>;
        })}
        {across(pageSize / snap + 1).map((i) => {
          const b = i * snap, pos = x(page + b);
          return <g key={i}><line class={b % 4 === 0 ? 'bar' : b % 1 === 0 ? 'beat' : 'division'} x1={pos} x2={pos} y1={top} y2={depth + top} />
            {b < pageSize && Number.isInteger(b) && <text x={pos + 5} y={25}>{page + b + 1}</text>}</g>;
        })}
        {timing.clips.map((clip, i) => {
          const pos = x(beat(clip.at));
          return pos >= left && pos < width + left && <g key={clip.id}><line class="shot" x1={pos} x2={pos} y1="0" y2={depth + top} />
            <text class="shot-label" x={Math.min(pos + 4, width + left - 36)} y={11}>Shot {i + 1}</text></g>;
        })}
        <rect class="outside" x={left} y={top} width={edge(start) - left} height={depth} />
        <rect class="outside" x={edge(last)} y={top} width={left + width - edge(last)} height={depth} />
        {notes.map((n, i) => i === drag?.index ? null : mark(n, i))}
        {drag && mark(drag.note, drag.index)}
        {sound.beat !== undefined && sound.beat >= page && sound.beat < page + pageSize &&
          <line class="playing" x1={x(sound.beat)} x2={x(sound.beat)} y1={top} y2={depth + top} />}
      </svg></div>
      <div class="score-bar explanation">
        <small>Click to add. Drag or use arrow keys to move. The gold lines mark cuts. Dark areas fall outside the cue.</small>
        <strong>{noteTime}</strong>
      </div>
      <div class="score-fields">
        <label>Note<select aria-label="Note" value={selected} onChange={(e) => { const i = +e.currentTarget.value; locate(i, notes[i]); }}>
          {notes.map((n, i) => <option value={i} key={i}>{pitchName(n.pitch)} · {+(n.beat + 1).toFixed(3)}</option>)}
        </select></label>
        {value('Beat', note.beat + 1, 1, 100001, (n) => revise({ beat: n - 1 }))}
        {value('Beats long', note.beats, .001, 1024, (beats) => revise({ beats }))}
        {value('Pitch', note.pitch, 0, 127, (pitch) => revise({ pitch }))}
        {value('Strength', note.level ?? 1, 0, 1, (level) => revise({ level }))}
        {value('Pan', note.pan ?? 0, -1, 1, (pan) => revise({ pan }))}
        <button onClick={add} disabled={notes.length === 8192 || next === undefined}>Add note</button>
        <button disabled={notes.length < 2} onClick={remove}>Remove</button>
      </div>
      <details><summary>Instrument and room</summary>
        <div class="score-fields">
          {value('Attack (s)', m.attack, .001, 4, (attack) => edit({ attack }))}
          {value('Release (s)', m.release, .01, 10, (release) => edit({ release }))}
          {value('Brightness', m.colour, 0, 1, (colour) => edit({ colour }))}
          {value('Reverb (s)', m.decay, .1, 8, (decay) => edit({ decay }))}
          {value('Room level', m.amount, 0, 1, (amount) => edit({ amount }))}
        </div>
      </details>
      <div class="score-bar">
        <small>{notes.length} {notes.length === 1 ? 'note' : 'notes'}{outside > 0 ? ` · ${outside} outside the cue` : ''}. Play bars previews the notes starting here, before track gain.</small>
        <span class="space" />
        {confirm ? <><button onClick={() => ask(false)}>Continue editing</button><button onClick={leave}>Discard changes</button></> :
          <button class="main" disabled={!!problem || c.blocked || !!drag} onClick={() => void save()}>{conflict ? 'Save as muted track' : track ? 'Save changes' : 'Add to film'}</button>}
      </div>
      {conflict && <div role="status">This track was changed or removed elsewhere. Save your draft as a separate muted track to keep both versions.</div>}
      {(problem || sound.error || c.d.error) && <div role="alert">{problem || sound.error || c.d.error}</div>}
    </fieldset>
  </dialog>;
}
