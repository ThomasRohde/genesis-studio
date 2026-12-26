import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { bringing, type BringDesk, type Gift, type Offer } from './bring-desk.ts';
import { inSight, listed, PROJECT_ENDING, shortName, sizeOf } from './bring-text.ts';
import { Dialog } from './parts.tsx';
import type { Session } from './session.ts';
import './bring.css';

function useBringing(s: Session): BringDesk { const d = bringing(s), [, tick] = useReducer((n: number) => n + 1, 0); useEffect(() => d.subscribe(() => tick(undefined as never)), [d]); return d; }

export function BringButton({ session: s, done }: { session: Session; done?: () => void }): JSX.Element | null {
  const d = useBringing(s), pick = useRef<HTMLInputElement>(null);
  if (!s.token) return null;
  return <><button disabled={d.busy !== null} title="A .genesis file. You can also drop it on the picture." onClick={() => pick.current!.click()}>{d.busy === 'reading' ? 'Reading the file' : 'Bring in a project'}</button>
    <input ref={pick} type="file" hidden accept={PROJECT_ENDING} aria-label="File of a project" onChange={(e) => { const files = [...e.currentTarget.files!]; e.currentTarget.value = ''; if (files.length) { done?.(); void d.bringIn(files); } }} /></>;
}

/** Stands in the app once, over everything else. */
export function Bringing({ session: s, leave }: { session: Session; leave: BringDesk['leave'] }): JSX.Element | null {
  const d = useBringing(s);
  d.leave = leave;
  return d.gift ? <Contents key={d.gift.name} d={d} gift={d.gift} /> : d.offer?.production && !d.offer.code.length ? <FilmOnly d={d} offer={d.offer} /> : d.offer && d.offer.code.length > 0 ? <Question key={d.offer.id} d={d} offer={d.offer} /> : null;
}

/** A person who gives a project away should know what goes with it. The names of files can say more than one wants. */
function Contents({ d, gift }: { d: BringDesk; gift: Gift }): JSX.Element {
  return <Dialog title={gift.page ? 'Save as a web page' : 'Save as a file'} onClose={() => d.keepHere()}><div class="bring">
    {gift.page && <p>One file that draws the scene live in a browser. Nobody needs the studio for it, and it loads nothing from the net.</p>}
    <p>Whoever gets this file can read all of it:</p>
    <ul class="bring-contents">
      {gift.production ? <li>The film <b>{shortName(gift.title)}</b>, its direction, {gift.production.scenes} scenes, sound code and {gift.production.takes} named takes.</li> : <li>The scene <b>{shortName(gift.title)}</b>, with its title, description, all settings and names{gift.behind && '. It is the last saved version, without your latest changes'}.</li>}
      {gift.production && <li>{gift.production.notes ? 'Includes review comments and decisions for the selected material.' : 'Comments and decisions stay here.'}</li>}
      {!!gift.recordings && <li>{gift.recordings} original WAV {gift.recordings === 1 ? 'recording' : 'recordings'}, including sounds used in the selected takes.</li>}
      {gift.models.map((m, i) => <li key={i}>The model <b>{shortName(m.title)}</b>, with the name of the file it came from: {shortName(m.source, 120)}.</li>)}
      {gift.code.map((c) => <li key={c}>The code <b>{shortName(c)}</b>, with everything that is written in it.</li>)}
    </ul>
    <p>{gift.page ? `${gift.page.sound ? 'The sound of the scene goes along. ' : ''}The browser needs WebGPU, as recent versions of Chrome and Edge have it. Others show a picture.` : gift.production ? 'Render files and private agent conversations stay here.' : 'The sound of the scene and earlier versions do not go along.'} The file has {sizeOf(gift.file.size)}.</p>
    <p class="actions"><button class="main" autofocus onClick={() => d.download()}>Save the file</button><button onClick={() => d.keepHere()}>Cancel</button></p>
  </div></Dialog>;
}

function FilmText({ offer }: { offer: Offer }): JSX.Element | null {
  const film = offer.production;
  if (!film) return null;
  return <section class="film-text" aria-label="Imported direction and notes" tabIndex={0}>
    <strong>Imported direction</strong><p>{film.brief || 'No direction yet.'}</p>
    {(film.threads > 0 || film.decisions > 0) && <p>Contains {film.threads} review {film.threads === 1 ? 'thread' : 'threads'} and {film.decisions} {film.decisions === 1 ? 'decision' : 'decisions'}. Studio marks them as imported.</p>}
    {film.notes.map((t) => <div key={t.id}><b>{t.title}</b>{t.note && <p>{t.note}</p>}</div>)}
  </section>;
}
function useRecordings(offer: Offer) {
  const [yes, approve] = useState<string[]>([]), list = offer.recordings ?? [];
  const checks = !list.length ? null : <fieldset class="recording-offer"><legend>Choose each recording to bring in</legend>
    {list.map((r) => <div key={r.id}>
      <label><input type="checkbox" checked={yes.includes(r.id)} onChange={(e) => approve(e.currentTarget.checked ? [...yes, r.id] : yes.filter((v) => v !== r.id))} />
        {r.title} · {r.kind} · {sizeOf(r.bytes)}</label>
      {r.url && <audio preload="none" controls src={r.url} aria-label={`Listen to ${r.title}`} />}
    </div>)}
  </fieldset>;
  return { checks, yes, ready: list.every((r) => yes.includes(r.id)) };
}
function FilmOnly({ d, offer }: { d: BringDesk; offer: Offer }): JSX.Element {
  const { checks, yes, ready } = useRecordings(offer);
  return <Dialog title="Bring in a film" onClose={() => d.refuse()}><div class="bring">
    <p><b>{shortName(offer.title)}</b> includes {offer.production!.scenes} scenes and {offer.production!.takes} named takes.</p>
    <FilmText offer={offer} />{checks}
    <p class="actions"><button autofocus disabled={!!d.busy} onClick={() => d.refuse()}>Cancel</button>
      <button class="main" disabled={!!d.busy || !ready} onClick={() => void d.accept(false, yes)}>Open a copy</button></p>
    {d.error && <p class="error" role="alert">{d.error}</p>}
  </div></Dialog>;
}

/** Foreign code runs only after this question. The safe answer is the one that Enter gives, and closing the window is a no. */
function Question({ d, offer }: { d: BringDesk; offer: Offer }): JSX.Element {
  const { checks, yes, ready } = useRecordings(offer);
  const [open, setOpen] = useState(0), file = offer.code[Math.min(open, offer.code.length - 1)], seen = inSight(file.text), busy = d.busy !== null, never = offer.code.filter((c) => c.notes.length > 0), hidden = offer.code.reduce((n, c) => n + inSight(c.text).hidden + inSight(c.path).hidden, 0);
  return <Dialog title="This project brings its own code" onClose={() => d.refuse()}><div class="bring">
    {offer.production ? <p><b>{shortName(offer.title)}</b> includes {offer.production.scenes} scenes and {offer.production.takes} named takes. Review all the code, including earlier sound versions. Scores run in the sound worker. New generators run in every scene and can change projects and start agents.</p> : <p><b>{shortName(offer.title)}</b> was written by somebody else, and the studio cannot tell whether its code is safe. If you run it, it runs in your studio from now on, with every scene, until you take it out in the Library. It can do there what you can do: read and change your projects, and start agents.</p>}
    <FilmText offer={offer} />{checks}
    <p>Run it only if you trust the person it comes from.</p>
    {!offer.production && <p>{offer.opens ? 'Without the code the project still opens.' : 'Without the code nothing of this project can be shown.'}{offer.opens && offer.without.length > 0 && ` ${offer.without.length === 1 ? 'This part is' : 'These parts are'} then missing: ${listed(offer.without)}.`}</p>}
    <p class="actions">{offer.opens ? <button class="main" autofocus disabled={busy} onClick={() => void d.accept(false)}>Open without the code</button> : <button class="main" autofocus disabled={busy} onClick={() => d.refuse()}>Do not open it</button>}<button disabled={busy || !ready || never.length > 0} onClick={() => void d.accept(true, yes)}>{offer.production ? 'Trust the code and open a copy' : 'Run the code and open'}</button></p>
    {never.length > 0 && <p class="error">The studio cannot run this code. Ask for a corrected copy. {never.slice(0, 3).map((c) => `${shortName(c.path.split('/').at(-1)!, 40)}, ${shortName(c.notes[0], 120)}.`).join(' ')}</p>}
    {busy && <p role="status">{d.busy === 'trying' ? 'The studio tries each file first. This can take half a minute.' : 'The project opens.'}</p>}
    {d.error && <p class="error" role="alert">{d.error}</p>}
    <h3>{offer.code.length === 1 ? 'The file with code' : `The ${offer.code.length} files with code`}</h3>
    {hidden > 0 && <p class="error">The code has {hidden === 1 ? 'one character that an editor would not show. Here it stands' : `${hidden} characters that an editor would not show. Here they stand`} as [U+...]. Honest code rarely needs them.</p>}
    <div class="bring-code"><ul aria-label="Files">{offer.code.map((c, i) => <li key={c.path}><button aria-pressed={i === open} onClick={() => setOpen(i)}>{shortName(c.path, 120)}<small>{sizeOf(new Blob([c.text]).size)}{c.generators.length > 0 && `, makes ${listed(c.generators.map((g) => `${g.title} (${g.id})`), 3)}`}</small></button></li>)}</ul>
      <pre key={file.path} tabIndex={0} aria-label={`Text of ${shortName(file.path, 120)}`}>{seen.text}</pre></div>
  </div></Dialog>;
}
