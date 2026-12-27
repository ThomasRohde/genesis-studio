import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { findScene, listScenes, sorted } from '../../scenes.ts';
import { blankScene } from '../../ui/blank.ts';
import { Dialog, Picture } from '../../ui/parts.tsx';
import { posterSize, posterTime } from '../../ui/posters.ts';
import type { Session } from '../../ui/session.ts';
import { copies, copyStorage, fromFile, LIMIT, readCopy, saveCopy, show, type Copy } from './projects.ts';
import { Previews } from './previews.ts';
import { clip, download, frameSize, picture, project, wav, webm } from './export.ts';
import type { Score } from './score.ts';
import type { Access, Tool } from './webmcp.ts';

type Props = { s: Session; close(): void };
const reason = (e: unknown): string => toDiagnostics(e)[0].message;

export function Save({ s, close }: Props): JSX.Element {
  const [name, rename] = useState(s.document.title), [error, fail] = useState('');
  const store = copyStorage();
  return <Dialog title={store ? 'Save a browser copy' : 'Save as a file'} onClose={close}>
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!store) return;
      try {
        saveCopy(store, name, s.document);
        s.clean = s.document; s.tell({ text: 'Saved in Scenes on this browser.' }); close();
      } catch (e) { fail(reason(e)); }
    }}>
      {store ? <>
        <label class="row"><span>Copy name</span><input class="text" maxLength={100} value={name} onFocus={(e) => e.currentTarget.select()} onInput={(e) => rename(e.currentTarget.value)} autoFocus /></label>
        <p>Each save keeps a new copy in this browser. Download the project as well to keep it if you clear site data.</p>
      </> : <p>This browser blocks storage. Download your scene now and open it again from Scenes.</p>}
      {error && <p class="error" role="alert">{error}</p>}
      <p class="actions">{store && <button type="submit" class="main" disabled={!name.trim()}>Save copy</button>}
        <button type="button" class={store ? '' : 'main'} onClick={() => { try { project(s); } catch (e) { fail(reason(e)); } }}>Download .genesis</button></p>
    </form>
  </Dialog>;
}

const thumbnails = new Previews<Uint8Array<ArrayBuffer>>();
function Card({ s, d, open }: { s: Session; d: SceneDocument; open(): void }): JSX.Element {
  const card = useRef<HTMLButtonElement>(null), { width, height } = posterSize(d);
  return <button ref={card} class="site-card" aria-label={d.title} title={d.description} onClick={open}>
    <span><Picture w={width} h={height} alt={d.title} deps={[d]} load={() => thumbnails.request(
      d.name, () => !!card.current?.isConnected, () => s.engine.thumbnail({ width, height, time: posterTime(d) }, d),
    )} /></span>
    <b>{d.title}</b><small>{d.duration} s</small>
  </button>;
}

export function Scenes({ s, close }: Props): JSX.Element {
  const file = useRef<HTMLInputElement>(null), [error, fail] = useState(''), [busy, wait] = useState(false);
  const [saved, list] = useState<Copy[]>([]);
  useEffect(() => { try { list(copies(localStorage)); } catch { fail('This browser blocks storage. Use a .genesis file to keep your work.'); } }, []);
  const { main, more } = sorted(listScenes());
  const open = (d: SceneDocument, example = false): void => {
    if (s.unsaved && !confirm('Discard the changes in “' + s.document.title + '” and open “' + d.title + '”?')) return;
    show(s, d, example ? posterTime(d) : 0); close();
  };
  const read = async (item: File): Promise<void> => {
    const current = s.document;
    try {
      if (item.size > LIMIT) throw new Error('Open projects larger than 2 MB in the desktop app.');
      wait(true);
      const d = fromFile(new Uint8Array(await item.arrayBuffer()), s.engine.registry);
      if (file.current && s.document === current) open(d);
    } catch (e) { fail(reason(e)); } finally { wait(false); }
  };
  return <Dialog title="Scenes" onClose={close}>
    <div class="site-shelf">
      <p class="actions"><button class="main" onClick={() => open(blankScene())}>New scene</button>
        <button disabled={busy} onClick={() => file.current?.click()}>Open .genesis</button>
        <input ref={file} type="file" accept=".genesis" aria-label="Open a scene file" hidden onChange={(e) => {
          const chosen = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (chosen) void read(chosen);
        }} /></p>
      {error && <p class="error" role="alert">{error}</p>}
      {saved.length > 0 && <><h3>In this browser</h3><ul>{saved.map((row) => <li key={row.key}>
        <button onClick={() => { try { open(readCopy(localStorage, row.key, s.engine.registry)); } catch (e) { fail(reason(e)); } }}>
          <b>{row.label}</b><small>{new Date(row.at).toLocaleString()}</small>
        </button>
        <button aria-label={'Remove ' + row.label} onClick={() => {
          if (!confirm('Remove the browser copy “' + row.label + '”? This cannot be undone.')) return;
          try { localStorage.removeItem(row.key); list(copies(localStorage)); } catch (e) { fail(reason(e)); }
        }}>Remove</button>
      </li>)}</ul></>}
      <h3>Scene library</h3>
      <div class="site-cards">{[...main, ...more].map(({ name }) => {
        const d = findScene(name);
        return <Card key={name} s={s} d={d} open={() => open(d, true)} />;
      })}</div>
    </div>
  </Dialog>;
}

export function Tools({ access, set, connected, tools, close, problem }: {
  access: Access; set(a: Access): void; connected: boolean; tools: Tool[]; close(): void; problem: string;
}): JSX.Element {
  return <Dialog title="WebMCP" onClose={close}>
    {problem && <p class="error" role="alert">{problem}</p>}
    <p>{connected ? 'The browser can use tools in this tab. Choose what an agent can do.' : 'This browser has no WebMCP connection. Open this page in Ternlet to let an agent work beside you.'}</p>
    <label class="row"><span>Page tools</span>
      <select value={access} onChange={(e) => set(e.currentTarget.value as Access)}>
        <option value="edit">Read and edit</option><option value="read">Read only</option><option value="off">Off</option>
      </select>
    </label>
    <p>When enabled, page tools can read the open scene, including its text. They cannot list private copies, save, open local files or download. Your choice applies here. New tabs remember it if the browser allows storage.</p>
    <p>In Ternlet, press <kbd>Ctrl+Shift+I</kbd> for Page tools. Try asking the agent to open Quiet figure, change the lens to 68 mm and show the result.</p>
    <details class="tool-list"><summary>Available tools ({tools.length})</summary>
      {tools.map((t) => <p key={t.name}><code>{t.name}</code> · {t.annotations.readOnlyHint ? 'Read' : 'Change'}<br />{t.description}</p>)}
    </details>
    <p class="site-links"><a href="https://github.com/ThomasRohde/ternlet" target="_blank" rel="noopener noreferrer">Ternlet</a>
      <a href="https://github.com/ThomasRohde/genesis-studio/blob/main/docs/web.md" target="_blank" rel="noopener noreferrer">Web guide</a>
      <a href="./licences.txt" target="_blank" rel="noopener noreferrer">Licences</a></p>
  </Dialog>;
}

type Format = 'genesis' | 'png' | 'webm' | 'wav';
export function Export({ s, score, close }: Props & { score: Score }): JSX.Element {
  const [format, choose] = useState<Format>('png'), [size, resize] = useState(0), [samples, trace] = useState(32);
  const [seconds, duration] = useState(Math.min(5, s.document.duration)), [audio, sound] = useState(score.available);
  const [progress, update] = useState<number | null>(null), [error, fail] = useState('');
  const current = useRef<AbortController | null>(null), busy = progress !== null;
  useEffect(() => () => current.current?.abort(), []);
  const start = async (): Promise<void> => {
    if (current.current) return;
    const job = new AbortController();
    current.current = job;
    const { signal } = job, report = (n: number): void => { if (!signal.aborted) update(n); };
    fail(''); report(0);
    try {
      if (format === 'genesis') project(s);
      else {
        const blob = format === 'png' ? await picture(s, size, samples, signal, report)
          : format === 'wav' ? await wav(score) : await clip(s, score, audio, seconds, signal, report);
        if (!signal.aborted) download(s.document.title, format, blob);
      }
      if (!signal.aborted) close();
    } catch (e) { if (!signal.aborted) fail(reason(e)); }
    finally { current.current = null; update(null); }
  };
  return <Dialog title="Export" onClose={close}>
    <fieldset disabled={busy} class="site-export">
      <label class="row"><span>Format</span><select value={format} onChange={(e) => { choose(e.currentTarget.value as Format); fail(''); }}>
        <option value="png">Still picture · PNG</option>
        <option value="genesis">Editable scene · .genesis</option>
        {webm() && <option value="webm">Live preview · WebM</option>}
        {score.available && <option value="wav">Soundtrack · WAV</option>}
      </select></label>
      {format === 'png' && <>
        <label class="row"><span>Size</span><select value={size} onChange={(e) => resize(Number(e.currentTarget.value))}><option value="0">Current view</option>
          {!s.free && [960, 1920, 3840].map((n) => { const { width, height } = frameSize(s.ratio, n); return <option key={n} value={n}>{width} × {height}</option>; })}
        </select></label>
        {size > 0 && <label class="row"><span>Samples</span><select value={samples} onChange={(e) => trace(Number(e.currentTarget.value))}>{[8, 32, 128, 256].map((n) => <option key={n}>{n}</option>)}</select></label>}
        <p>{size ? 'Path trace the shot at the playhead with the scene’s colour grade.' : 'Save the picture as it looks now, without the controls or guides.'}</p>
      </>}
      {format === 'webm' && <>
        <label class="row"><span>Length</span><select value={seconds} onChange={(e) => duration(Number(e.currentTarget.value))}>
          {Array.from(new Set([3, 5, 10, 30, 60, s.document.duration].filter((n) => n <= Math.min(60, s.document.duration)))).map((n) => <option key={n} value={n}>{n} seconds</option>)}
        </select></label>
        {score.available && <label class="row"><span>Soundtrack</span><input type="checkbox" class="switch" checked={audio} onChange={(e) => sound(e.currentTarget.checked)} /></label>}
        <p>Record the live picture from the playhead. It loops at the end. Keep this tab visible. Slow scenes can skip frames.</p>
      </>}
      {format === 'wav' && <p>Save the full procedural score as a 48 kHz stereo WAV.</p>}
      {format === 'genesis' && <p>Open this scene and its camera animation in Genesis Studio on the web or desktop. The built-in score stays with the scene library.</p>}
    </fieldset>
    {error && <p role="alert" class="error">{error}</p>}
    {busy ? <p role="status"><progress value={progress || undefined} max={1} />{progress ? Math.round(progress * 100) + '%' : 'Preparing…'} <button onClick={() => current.current?.abort()}>Stop</button></p>
      : <p class="actions"><button class="main" onClick={() => void start()}>{format === 'webm' ? 'Record preview' : 'Download ' + (format === 'genesis' ? '.genesis' : format.toUpperCase())}</button></p>}
  </Dialog>;
}
