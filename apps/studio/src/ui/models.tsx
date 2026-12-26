import { picturesIn, showingOf } from './showing.ts';
import type { JSX } from 'preact';
import { useEffect, useReducer, useRef } from 'preact/hooks';
import { bringing } from './bring-desk.ts';
import { isProjectFile } from './bring-text.ts';
import { modelsIn, PICKED, type ModelDesk } from './model-desk.ts';
import { Picture } from './parts.tsx';
import type { Session } from './session.ts';
import './models.css';

type Props = { session: Session };
function useModels(s: Session): ModelDesk { const d = modelsIn(s), [, tick] = useReducer((n: number) => n + 1, 0); useEffect(() => d.subscribe(() => tick(undefined as never)), [d]); return d; }

/** Models that a person brought into the project, on top of the Library. */
export function Models({ session: s, find, portrait }: Props & { find: string; portrait: (id: string) => Promise<Uint8Array<ArrayBuffer>> }): JSX.Element | null {
  const d = useModels(s), pick = useRef<HTMLInputElement>(null), box = useRef<HTMLElement>(null), all = d.list?.models ?? [], shown = all.filter((m) => `${m.title} ${m.source} model`.toLowerCase().includes(find.toLowerCase()));
  useEffect(() => watchDrops(box.current?.ownerDocument, s));
  if (!s.token || (find && shown.length === 0)) return null;
  return <section class="models" ref={box} aria-labelledby="models-title">
    <header><h3 id="models-title">Your models</h3><button disabled={d.reading !== null} onClick={() => pick.current!.click()}>{d.reading ? 'Reading the file' : 'Bring in a model'}</button></header>
    <input ref={pick} type="file" multiple hidden accept={PICKED} aria-label="Model files" onChange={(e) => { const files = [...e.currentTarget.files!]; e.currentTarget.value = ''; if (files.length) void d.bringIn(files, false); }} />
    {d.error && <p class="models-error" role="alert">{d.error}</p>}
    {d.list && all.length === 0 && <p>None yet. Bring in a .glb, .gltf, .obj or .stl file, or drop one on the picture. Choose its image files together with it when they lie beside it.</p>}
    <ul>{shown.map((m) => <li key={m.id}>
      <Picture w={272} h={152} alt={m.title} deps={[m.id]} load={() => portrait(m.id)} />
      <h4>{m.title}</h4>
      <p>{m.triangles.toLocaleString()} triangles, {m.parts.length === 1 ? 'one material' : `${m.parts.length} materials`}, from {m.source}{m.scenes.length > 0 && `. Used in ${m.scenes.join(', ')}`}</p>
      {m.notes.length > 0 && <details><summary>What was left out or changed</summary>{m.notes.map((n, i) => <p key={i}>{n}</p>)}</details>}
      <div class="models-do"><button aria-label={`Add ${m.title} to scene`} onClick={() => d.add(m)}>Add to scene</button><button aria-label={`Remove ${m.title} from the project`} onClick={() => void d.remove(m)}>Remove</button></div>
    </li>)}</ul>
    {d.list?.broken.map((b) => <p key={b.id} class="models-error">The file models/{b.id}.model cannot be read. Bring in the original again.</p>)}
  </section>;
}

/** Lies over the picture while a file is held above it. */
export function ModelDrop({ session: s }: Props): JSX.Element { const box = useRef<HTMLDivElement>(null); useEffect(() => watchDrops(box.current?.ownerDocument, s)); return <div ref={box} class="models-drop" aria-hidden="true"><p>Drop a model to add it to the scene, a project to open it, or a picture to show it to the agent</p></div>; }

/** Pictures alone are for the agent. Beside a model they are its images. */
function showsAgent(s: Session, at: Element, given: readonly File[]): boolean {
  const all = picturesIn(given), d = showingOf(s), forWords = at.matches('.agent-view, dialog.welcome');
  if (!s.token || all.length === 0 || (all.length < given.length && !at.matches('.agent-view'))) return at.matches('.agent-view');
  void d.take(all, 'file'); if (!forWords) d.open();
  return true;
}
const watched = new WeakSet<Document>();
/** A file that is dropped beside the picture must not make the browser leave the studio and open it. */
export function watchDrops(doc: Document | undefined, s: Session): void {
  if (!doc || watched.has(doc)) return;
  watched.add(doc);
  let over: Element | null = null;
  const mark = (at: Element | null): void => { if (at !== over) { over?.classList.remove('models-over'); at?.classList.add('models-over'); over = at; } };
  const placeOf = (e: DragEvent): Element | null => (e.target as Element | null)?.closest?.('.stage, .library, .agent-view, dialog.welcome') ?? null, files = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
  doc.addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); const at = placeOf(e); e.dataTransfer!.dropEffect = at ? 'copy' : 'none'; mark(at); }, true);
  doc.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) mark(null); }, true);
  doc.addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); const at = placeOf(e), given = [...e.dataTransfer!.files]; mark(null); if (at && showsAgent(s, at, given)) return; if (at && given.some((f) => isProjectFile(f.name))) void bringing(s).bringIn(given); else if (at) void modelsIn(s).bringIn(given, at.matches('.stage')); }, true);
}
