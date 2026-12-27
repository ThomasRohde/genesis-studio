import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ownerOf } from '@genesis/agent/film-keys';
import type { ProductionView, TakeInfo } from '@genesis/agent/production';
import { listScenes } from '../scenes.ts';
import { bringing } from './bring-desk.ts';
import { BringButton } from './bring.tsx';
import { Dialog, useSession } from './parts.tsx';
import { direction, type Direction } from './direction.ts';
import { showFilm } from './editing.ts';
import { workOf } from './work.ts';
import type { Session } from './session.ts';
import { cutting } from './cut.ts';
import { FirstCut, filmTime } from './first-cut.tsx';
import { ReviewRoom } from './review.tsx';
import './production.css';

const titles = { start: 'Start a film', add: 'Add a scene', title: 'Rename film', brief: 'Creative direction', take: 'Keep a take', copy: 'Make a copy' };
type Ask = { kind: keyof typeof titles; take?: TakeInfo };
type Choose = (q: Ask | null) => void;

export function Production({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), d = direction(s), { film, busy } = d, [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => { void d.sync(); }, [s.document.name, s.project?.hash, s.unsaved]);
  if (!s.token) return <p class="hint">Open Studio with a host to make a film.</p>;
  return <div class="production" aria-label="Film production">
    <div class="reel-choice"><select aria-label="Open a film" value={film?.id ?? ''} disabled={!!busy} onChange={(e) => void d.choose(e.currentTarget.value)}>
      <option value="">All films</option>
      {d.films.map((f) => <option value={f.id} key={f.id}>{f.title}</option>)}
    </select><button title="Refresh films" aria-label="Refresh films" disabled={!!busy} onClick={() => void d.refresh(film?.id)}>↻</button>
    <button disabled={!!busy} onClick={() => setAsk({ kind: 'start' })}>New film</button></div>
    {d.error && !ask && <p class="error" role="alert">{d.error} <button onClick={() => void d.refresh(film?.id)}>Refresh</button></p>}
    {busy && <p role="status">{busy}</p>}
    {film ? <Inside key={film.id} d={d} f={film} ask={setAsk} /> : <>
      <section><h2>Make a film</h2><p>Begin with a copy of the picture and its sound. Add more scenes and keep the versions you like.</p>
        <button class="main" disabled={!!busy} onClick={() => setAsk({ kind: 'start' })}>Start from {s.document.title}</button><BringButton session={s} /></section>
      {d.films.length > 0 && <section><h3>Continue a film</h3>{d.films.map((f) => <button key={f.id} class="source-row" onClick={() => void d.choose(f.id)}>
        <b>{f.title}</b><small>{f.problem ?? `${filmTime(f)} · ${new Date(f.at).toLocaleDateString()}`}</small></button>)}</section>}
    </>}
    {film && d.reviewing && <ReviewRoom d={d} f={film} start={d.reviewing} key={film.id} close={() => { d.reviewing = null; s.changed(); }} />}
    {ask && <Question d={d} choice={ask} close={() => setAsk(null)} />}
  </div>;
}

function Inside({ d, f, ask }: { d: Direction; f: ProductionView; ask: Choose }): JSX.Element {
  const { s, busy } = d, pending = d.pending, blocked = pending || !!busy || !!f.problems.length;
  const history = workOf(s).view?.past.filter((p) => p.productions?.includes(f.id) ?? (p.scene && ownerOf(p.scene) === f.id)) ?? [];
  const packing = d.packing === f.id;
  const old = ownerOf(s.document.name) === f.id && !d.here;
  const replacement = old && f.scenes.find((x) => s.document.name.startsWith(f.id + '-' + x.id));
  return <>
    <section>
      <h2>{f.title}</h2><small>{f.fps} fps · {f.scenes.length} {f.scenes.length === 1 ? 'scene' : 'scenes'}</small>
      {!(s.views.shown.has('sequence') && s.views.shown.has('monitor')) && <div class="reel-actions">
        <button class="main" onClick={() => showFilm(d)}>{f.timing.total ? `Sequence · ${+(f.timing.total / f.fps).toFixed(2)} s` : 'Cut the film'}</button>
        <button onClick={() => s.views.show('shots')}>Browse shots</button>
      </div>}
      {f.brief && f.directionBy !== 'person' && <small>{f.directionBy === 'agent' ? 'Agent suggestion' : 'Imported direction'} · Review before using with an agent</small>}
      {f.brief && <p class="direction">{f.brief}</p>}
      <div class="reel-actions">
        <button disabled={!!busy} onClick={() => ask({ kind: 'brief' })}>{!f.brief ? 'Set direction' : f.directionBy === 'person' ? 'Edit direction' : 'Review direction'}</button>
        <button disabled={!!busy} onClick={() => ask({ kind: 'title' })}>Rename</button>
      </div>
      {!s.views.shown.has('sequence') && <div class="reel-actions">{(['undo', 'redo'] as const).map((op) => <button key={op} title={f[op]} disabled={!!busy || pending || !f[op]} onClick={() => void d.modify('production.history', { op })}>{op === 'undo' ? 'Undo film edit' : 'Redo'}</button>)}</div>}
    </section>
    {old && <section class="film-dirty" role="status"><p>The film has moved on. This picture is an earlier version. Use File → Save a copy to keep separate changes.</p>
      {replacement && <button class="main" disabled={!!busy} onClick={() => d.open(replacement.name)}>Open current version</button>}</section>}
    {d.omitted?.id === f.id && <p role="status" class="film-dirty">Left unreadable takes out of this copy · {d.omitted.titles.join(', ')}
      <button onClick={() => { d.omitted = undefined; s.changed(); }}>Dismiss</button></p>}
    {f.problems.map((p, i) => <p role="alert" key={i} class="error">{p}</p>)}
    {pending && <section class="film-dirty"><p>This scene has unsaved edits.</p><button class="main" disabled={!!busy} onClick={() => void d.saveScene()}>Save scene</button></section>}
    <section><div class="reel-actions"><h3>Scenes</h3><button disabled={!!busy || pending} onClick={() => ask({ kind: 'add' })}>Add scene</button></div>
      {f.scenes.map((c, i) => <button key={c.id} class="source-row" disabled={!!busy || !c.picture} aria-current={c.name === s.document.name} onClick={() => d.open(c.name)}>
        <span class="reel-index">{String(i + 1).padStart(2, '0')}</span><span><b>{c.title}</b>
          <small>{c.picture ? `${+c.duration.toFixed(2)} s · ${c.shots.length} ${c.shots.length === 1 ? 'shot' : 'shots'} · ${c.score.length ? 'Score' : 'Silent'}` : 'Missing'}</small>
        </span></button>)}
      {!d.here && <p class="hint">The open scene is outside this film. Choose a scene above to return.</p>}
    </section>
    <section><div class="reel-actions"><h3>Takes</h3><button class="main" disabled={blocked} onClick={() => ask({ kind: 'take' })}>Keep a take</button></div>
      {(f.takes.length > 0 || f.timing.total > 0) && <div class="reel-actions">
        {f.takes.length > 0 && <button disabled={blocked} onClick={() => { const c = cutting(s); c.pause(); d.review(c.frame); }}>Compare takes</button>}
        {f.timing.total > 0 && <button disabled={blocked} onClick={() => { const c = cutting(s); c.pause(); d.review(c.frame, undefined, true); }}>Comments · {f.comments.length}</button>}
      </div>}
      {f.review.decisions.length > 0 && <details class="review-history"><summary>Creative decisions · {f.review.decisions.length}</summary>
        {[...f.review.decisions].reverse().map((d) => <div key={d.id}><p>{d.why}</p>
          <small>{d.by === 'imported' ? 'Imported' : d.id === f.chosen ? 'In this cut' : 'Earlier decision'} · {new Date(d.at).toLocaleString()}</small>
          {d.choices.map((p) => <small key={p.key}>{p.title} · {p.label}</small>)}</div>)}</details>}
      {!f.takes.length && <p class="hint">Save today’s cut and sound before trying a new direction.</p>}
       {f.takes.map((t) => <div key={t.id} class="film-take"><b>{t.title}</b>
        <small>{f.review.declined.includes(t.id) ? 'Set aside' : t.by === 'agent' ? 'Agent take' : t.by === 'imported' ? 'Imported' : t.automatic ? 'Recovery take' : 'Saved take'}{t.from && ' · From ' + (f.takes.find((v) => v.id === t.from)?.title ?? 'earlier take')}</small><small>{new Date(t.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</small>
        {t.note && <p>{t.note}</p>}<div class="reel-actions"><button disabled={blocked} onClick={() => { const c = cutting(s); c.pause(); d.review(c.frame, t.id); }}>Compare</button><button disabled={!!busy || pending} onClick={() => ask({ kind: 'copy', take: t })}>Open as a copy</button></div></div>)}
    </section>
    <section><div class="reel-actions"><button disabled={blocked} onClick={() => ask({ kind: 'copy' })}>Duplicate</button>
      <button disabled={blocked} onClick={() => d.pack(true)}>Save film as a file</button></div>
      {packing && <Selection d={d} f={f} close={() => d.pack(false)} />}
      <details><summary>Files and dependencies</summary>
        {f.scenes.map((c) => <div key={c.id}><b>{c.title}</b><small>Scene · {c.name}</small>
          {c.score.map((n) => <small key={n}>Sound · {n}</small>)}
          {c.models.map((n) => <small key={n}>Model · {n}</small>)}
          {c.code.map((n) => <small key={n}>Code · {n}</small>)}
          {c.generators.map((id) => {
            try { const g = s.engine.registry.resolve(id); return <small key={id}>{g.temporal === 'stateful' ? 'Simulation' : 'Generator'} · {g.title} {g.version}</small>; }
            catch { return <small class="error" key={id}>Missing generator · {id}</small>; }
          })}</div>)}
      </details>
      <details><summary>Agent decisions · {history.length}</summary>{[...history].reverse().map((p) => <p key={p.at}>{p.words ?? 'Scene changes'}<small>{p.verdict === 'kept' ? 'Kept' : 'Taken back'} · {f.scenes.find((c) => c.name === p.scene)?.title ?? 'Film'}</small></p>)}</details>
    </section>
  </>;
}

function Selection({ d, f, close }: { d: Direction; f: ProductionView; close: () => void }): JSX.Element {
  const [base] = useState(f.base), all = f.takes.map((t) => t.id);
  const [notes, include] = useState(false);
  const [selected, set] = useState(all), stale = f.base !== base || d.pending;
  const save = async (): Promise<void> => {
    if (stale) return;
    if (await d.run('Packing the film…', () => bringing(d.s).giveFilm(f, selected, notes))) close();
  };
  return <Dialog title="What goes with the film?" onClose={close}><div class="film-selection">
    <p>The current cut always goes along. Leave out any takes you want to keep here.</p>
    {all.length > 0 && <><div class="reel-actions">
      <button onClick={() => set(all)}>All takes</button><button onClick={() => set([])}>Current cut only</button>
    </div><div class="film-choices">{f.takes.map((t) => <label key={t.id}>
      <input type="checkbox" checked={selected.includes(t.id)} onChange={(e) => set(e.currentTarget.checked ? [...selected, t.id] : selected.filter((id) => id !== t.id))} />
      {t.title}</label>)}</div></>}
    {(f.comments.length > 0 || f.review.decisions.length > 0 || f.review.declined.length > 0) && <>
      <label><input type="checkbox" checked={notes} onChange={(e) => include(e.currentTarget.checked)} /> Include comments and decisions</label>
      <p class="hint">Includes replies, resolved threads and reasons for choices. Threads on omitted takes and decisions using them stay here. Check your notes for private information.</p>
    </>}
    {stale && <p class="error">The film changed. Check the latest version first.</p>}
    {d.error && <p role="alert" class="error">{d.error}</p>}
    <p class="actions"><button class="main" disabled={!!d.busy || stale} onClick={() => void save()}>{d.busy || 'Review contents'}</button>
      <button onClick={close}>Cancel</button></p>
  </div></Dialog>;
}

function Question({ d, choice: { kind, take }, close }: { d: Direction; choice: Ask; close: () => void }): JSX.Element {
  const { s, film, busy } = d, [title, setTitle] = useState(kind === 'title' ? film!.title : kind === 'copy' ? `${take?.title ?? film!.title} · copy` : '');
  const [note, setNote] = useState(kind === 'brief' ? film!.brief : ''), [source, setSource] = useState('');
  const [firstCut, setFirstCut] = useState(true);
  const [base] = useState(film?.base), stale = kind !== 'start' && base !== film?.base;
  const named = kind !== 'brief' && kind !== 'add';
  const go = async (e: Event): Promise<void> => {
    e.preventDefault();
    if (stale) return;
    let ok: boolean;
    if (kind === 'start') ok = await d.modify('production.create', { title, brief: note, firstCut, ...(source ? { scenes: [source] } : {}) }, 'first');
    else if (kind === 'add') ok = await d.modify('production.add', source ? { scene: source } : {}, 'last');
    else if (kind === 'copy') ok = await d.modify('production.copy', { title, take: take?.id }, 'first');
    else if (kind === 'take') ok = await d.modify('production.checkpoint', { title, note });
    else ok = await d.modify('production.edit', { change: kind === 'title' ? { op: 'title', title } : { op: 'brief', brief: note } });
    if (ok) {
      close();
      if ((kind === 'start' || kind === 'copy') && d.here) showFilm(d);
    }
  };
  return <Dialog title={titles[kind]} onClose={close}><form class="film-question" onSubmit={(e) => void go(e)}>
    {take && <p>Start from “{take.title}”. The current film stays as it is.</p>}
    {named && <label>{kind === 'take' ? 'Take name' : 'Film title'}<input type="text" autofocus required maxLength={160} value={title} onInput={(e) => setTitle(e.currentTarget.value)} /></label>}
    {(kind === 'start' || kind === 'add') && <label>Copy a scene<select aria-label="Copy a scene" value={source} onChange={(e) => setSource(e.currentTarget.value)}>
      <option value="">Open picture · {s.document.title}</option>{listScenes().filter((x) => !ownerOf(x.name)).map((c) => <option key={c.name} value={c.name}>{c.title}</option>)}
    </select><small>The copy has its own picture and procedural sound.</small></label>}
    {kind === 'start' && <FirstCut checked={firstCut} set={setFirstCut} />}
    {kind === 'brief' && film?.directionBy !== 'person' && <p>Save only the direction you want the agent to follow on future tasks.</p>}
    {(kind === 'brief' || kind === 'start' || kind === 'take') && <label>{kind === 'take' ? 'What to preserve' : 'Direction'}<textarea rows={5} value={note} autofocus={kind === 'brief'} maxLength={8000} onInput={(e) => setNote(e.currentTarget.value)} /></label>}
    {stale && !busy && <p role="alert" class="error">This film changed while the question was open. Close it and check the new version first.</p>}
    {d.error && <p role="alert" class="error">{d.error}</p>}
    <p class="actions"><button type="submit" class="main" disabled={!!busy || stale || named && !title.trim()}>{busy || (kind === 'brief' ? 'Save direction' : titles[kind])}</button></p>
  </form></Dialog>;
}
