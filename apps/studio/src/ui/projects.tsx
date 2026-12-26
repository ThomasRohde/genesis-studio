import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { toDiagnostics } from '@genesis/sdk';
import { listScenes } from '../scenes.ts';
import { bringing } from './bring-desk.ts';
import { slug } from './bring-text.ts';
import { BringButton } from './bring.tsx';
import { Dialog, useSession } from './parts.tsx';
import { openOrSay } from './open-or-say.ts';
import type { Session } from './session.ts';

export type Ask = { what: 'save-as' } | { what: 'projects' } | { what: 'leave'; then: () => void };
interface Info { name: string; title: string; savedAt: string; versions: number }
interface Version { version: string; title: string; savedAt: string }
const said = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message}${d.hint ? `. ${d.hint}` : ''}`).join(' ');
const when = (iso: string): string => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Saves a project in place. A scene without one gets the dialog that asks for a name. */
export async function saveOr(s: Session, ask: (a: Ask) => void): Promise<void> {
  if (!s.project) { ask({ what: 'save-as' }); return; }
  try { await s.save(); s.tell({ text: `Saved ${s.document.title}.` }); } catch (e) { s.tell({ text: said(e), action: { label: 'Save under another name', run: () => ask({ what: 'save-as' }) } }); }
}
export function ProjectDialogs({ session, ask, setAsk }: { session: Session; ask: Ask; setAsk: (a: Ask | null) => void }): JSX.Element {
  if (ask.what === 'save-as') return <SaveAs session={session} onClose={() => setAsk(null)} />;
  if (ask.what === 'leave') return <Leave session={session} then={ask.then} setAsk={setAsk} />;
  return <Shelf session={session} setAsk={setAsk} />;
}

function SaveAs({ session, onClose, then }: { session: Session; onClose: () => void; then?: () => void }): JSX.Element {
  const s = useSession(session), inSource = listScenes().some((x) => x.name === s.document.name) && !s.project;
  const [title, setTitle] = useState(inSource || s.project ? `${s.document.title}, copy` : s.document.title), [wrong, setWrong] = useState(''), name = slug(title);
  const go = async (e: Event): Promise<void> => { e.preventDefault(); try { await s.save(name, title.trim()); s.tell({ text: `Saved ${title.trim()}.` }); onClose(); then?.(); } catch (x) { setWrong(said(x)); } };
  return <Dialog title="Save as a project" onClose={onClose}><form onSubmit={(e) => void go(e)}>
    <div class="row"><span>Title</span><input class="text" aria-label="Title" autofocus value={title} onInput={(e) => { setTitle(e.currentTarget.value); setWrong(''); }} /></div>
    <p class="hint">{name ? `The file is scenes/saved/${name}.scene.json.` : 'The title needs at least one letter or digit.'}</p>
    <p class="actions"><button class="main" type="submit" disabled={!name}>Save</button></p>
    {wrong && <p class="error" role="alert">{wrong}</p>}
  </form></Dialog>;
}

function Leave({ session: s, then, setAsk }: { session: Session; then: () => void; setAsk: (a: Ask | null) => void }): JSX.Element {
  const [naming, setNaming] = useState(false), [wrong, setWrong] = useState('');
  if (naming) return <SaveAs session={s} onClose={() => setAsk(null)} then={then} />;
  const keep = async (): Promise<void> => { if (!s.project) { setNaming(true); return; } try { await s.save(); setAsk(null); then(); } catch (e) { setWrong(said(e)); } };
  return <Dialog title="Save your changes?" onClose={() => setAsk(null)}>
    <p>{s.document.title} has changes that are not saved. Opening another scene drops them and their undo steps.</p>
    <p class="actions"><button class="main" onClick={() => void keep()}>Save</button><button onClick={() => { setAsk(null); then(); }}>Drop the changes</button></p>
    {wrong && <p class="error" role="alert">{wrong}</p>}
  </Dialog>;
}

function Shelf({ session, setAsk }: { session: Session; setAsk: (a: Ask | null) => void }): JSX.Element {
  const s = useSession(session), [list, setList] = useState<readonly Info[] | null>(null), [wrong, setWrong] = useState(''), [open, setOpen] = useState<string | null>(null), [versions, setVersions] = useState<readonly Version[]>([]), [removing, setRemoving] = useState<string | null>(null);
  const [recoveries, setRecoveries] = useState<{ id: string; title: string; at: string; from: string }[]>([]);
  useEffect(() => { void s.call<typeof recoveries>('scene.kept', {}).then((a) => setRecoveries(a.filter((r) => r.from === 'window')), (e: unknown) => setWrong(said(e))); }, [s]);
  const [renaming, rename] = useState<string | null>(null);
  const load = (): void => { s.call<Info[]>('project.list', {}).then(setList, (e: unknown) => setWrong(said(e))); };
  useEffect(load, []);
  const leave = (then: () => void): void => { if (s.unsaved) setAsk({ what: 'leave', then }); else { setAsk(null); then(); } };
  const show = (name: string): void => { if (open === name) { setOpen(null); return; } setVersions([]); setOpen(name); s.call<Version[]>('project.versions', { name }).then(setVersions, (e: unknown) => setWrong(said(e))); };
  const remove = (name: string): void => { s.call<{ movedTo: string }>('project.remove', { name }).then((r) => { if (s.project?.name === name) { s.project = null; s.clean = null; s.changed(); } setRemoving(null); s.tell({ text: `Moved to ${r.movedTo}.` }); load(); }, (e: unknown) => setWrong(said(e))); };
  return <Dialog title="Projects" onClose={() => setAsk(null)}><div class="projects">
    <p class="actions"><button onClick={() => leave(() => s.blank())}>New project</button><button onClick={() => setAsk({ what: 'save-as' })}>{s.project ? 'Save a copy' : 'Save this scene as a project'}</button><BringButton session={s} done={() => setAsk(null)} /></p>
    {s.project && (renaming === null ? <button onClick={() => rename(s.document.title)}>Rename this project</button> :
      <form class="row" onSubmit={(e) => {
        e.preventDefault();
        if (!renaming.trim()) return;
        void s.save(undefined, renaming.trim()).then(() => { rename(null); load(); }, (e: unknown) => setWrong(said(e)));
      }}>
        <input aria-label="Project title" class="text" autofocus value={renaming} maxLength={140} onInput={(e) => rename(e.currentTarget.value)} />
        <button class="main" type="submit" disabled={!renaming.trim()}>Save and rename</button>
        <button type="button" onClick={() => rename(null)}>Cancel</button>
      </form>)}
    {recoveries.length > 0 && <section><h3>Unsaved work</h3><ul>{recoveries.map((r) => <li key={r.id}>
      <div><b>{r.title}</b><small>{when(r.at)}</small></div>
      <button disabled={s.unsaved} onClick={() => { void s.call('scene.recover', { id: r.id }).then(() => setAsk(null), (e: unknown) => setWrong(said(e))); }}>Recover</button>
    </li>)}</ul>{s.unsaved && <p>Save the open scene before recovering another one.</p>}</section>}
    {list?.length === 0 && <p class="hint">No projects yet. Save a scene to keep your own version of it. The scenes in source stay as they are.</p>}
    <ul>{list?.map((p) => <li key={p.name} class={s.project?.name === p.name ? 'on' : ''}>
      <div><b>{p.title}</b><small>Saved {when(p.savedAt)}</small></div>
      <button onClick={() => leave(() => void openOrSay(s, p.name, p.title))}>Open</button>
      <button disabled={p.versions === 0} aria-expanded={open === p.name} onClick={() => show(p.name)}>{p.versions === 1 ? '1 earlier version' : `${p.versions} earlier versions`}</button>
      <button title="To give the project to somebody. Its models and the code it needs go with it." onClick={() => { setAsk(null); void bringing(s).give(p.name, p.title); }}>Save as a file</button>
      {removing === p.name ? <button onClick={() => remove(p.name)}>Yes, remove it</button> : <button onClick={() => setRemoving(p.name)}>Remove</button>}
      {open === p.name && <ol>{versions.map((v) => <li key={v.version}><span>{when(v.savedAt)}, {v.title}</span><button onClick={() => leave(() => void openOrSay(s, p.name, v.title, v.version))}>Open this version</button></li>)}</ol>}
    </li>)}</ul>
    {wrong && <p class="error" role="alert">{wrong}</p>}
  </div></Dialog>;
}
