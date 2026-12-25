import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { shortName } from './bring-text.ts';
import type { FileInfo } from './desk.ts';
import { MADE, madeIn, takeOut } from './made-desk.ts';
import type { Session } from './session.ts';

/** Code that did not come with the studio. It runs for every scene, so here the person sees all of it and can take it out. */
export function MadeCode({ session: s, find }: { session: Session; find: string }): JSX.Element | null {
  const [files, setFiles] = useState<readonly FileInfo[]>([]), [asked, setAsked] = useState<string | null>(null), [said, setSaid] = useState<{ text: string; needed: boolean } | null>(null), [busy, setBusy] = useState(false);
  const known = new Map(s.engine.registry.list().map((g) => [g.id, g])), now = [...known.values()].filter((g) => g.id.startsWith('made.')).map((g) => `${g.id}@${g.version}`).join();
  useEffect(() => { if (s.token) s.call<FileInfo[]>('source.list', {}).then((all) => setFiles(madeIn(all)), () => undefined); }, [now]);
  const nameOf = (f: FileInfo): string => f.generators.map((id) => shortName(known.get(id)?.title ?? id, 60)).join(', ') || f.path.slice(MADE.length), shown = files.filter((f) => `${nameOf(f)} ${f.path} code`.toLowerCase().includes(find.toLowerCase()));
  if (shown.length === 0) return null;
  const go = (f: FileInfo, anyway: boolean): void => { setBusy(true); void takeOut(s, f, nameOf(f), anyway).then((r) => { if (r !== 'gone') { setSaid(r); setBusy(false); } }); };
  return <section class="models made" aria-labelledby="made-title">
    <h3 id="made-title">Code from agents and other people</h3>
    <p>This code runs in your studio for every scene until you take it out.</p>
    <ul>{shown.map((f) => { const name = nameOf(f), open = asked === f.path; return <li key={f.path}>
      <h4>{name}</h4><p>{f.path.slice(MADE.length)}</p>
      <div class="models-do"><button aria-label={`Read the code of ${name}`} onClick={() => s.reveal({ file: f.path, by: 'person', focus: true })}>Read the code</button>{!open && <button aria-label={`Take out the code of ${name}`} onClick={() => { setAsked(f.path); setSaid(null); }}>Take it out</button>}</div>
      {open && <div role="group" aria-label={`Take out the code of ${name}`}>
        <p>{said?.text ?? 'The code then stops, and its text is kept. The window loads again. Your edits stay, the undo steps do not.'}</p>
        {said?.needed && <p>Without the code those cannot be opened.</p>}
        <div class="models-do">{(!said || said.needed) && <button disabled={busy} onClick={() => go(f, said !== null)}>{said ? 'Take it out all the same' : 'Yes, take it out'}</button>}<button disabled={busy} onClick={() => setAsked(null)}>Cancel</button></div>
      </div>}
    </li>; })}</ul>
  </section>;
}
