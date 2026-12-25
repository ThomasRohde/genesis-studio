import { startPagePref } from './prefs.ts';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { brokenScenes, findScene, isSaved, listScenes } from '../scenes.ts';
import { BringButton } from './bring.tsx';
import { useSession } from './parts.tsx';
import { keepPoster, keptPoster, markOf, posterSize, posterTime } from './posters.ts';
import type { Session } from './session.ts';
import './welcome.css';

const SEEN = 'genesis.start';
/** A new window begins here. A window that only loads again goes back to its work. */
export const startsHere = (): boolean => startPagePref.get() && sessionStorage.getItem(SEEN) !== 'done';
interface Card { readonly id: string; readonly name: string; readonly title: string; readonly note: string; readonly load: () => Promise<SceneDocument> }
interface Info { name: string; title: string; savedAt: string }

/** What a person gives to an agent that they started themselves, so that it takes its tasks from this window. */
/** The desktop app starts its host under this name, see apps/desktop. */
export const inApp = (host: string): boolean => host === 'app';
export const agentText = (host: string): string => inApp(host) ? 'I have Genesis Studio open. Work with me in my window through the MCP server genesis-studio. I give you tasks in the Agent view. Wait for them with work_wait, start one with work_begin, say with work_say what you do, look at a render of your result, and then ask me with work_show to look. Only I keep or undo a round.' : `Read AGENTS.md. I have Genesis Studio open. Work with me in my window through pnpm genesis${host === 'dev' ? '' : `, and set GENESIS_HOST=${host} first`}. I give you tasks in the Agent view. Wait for them with work.wait, and work in rounds as AGENTS.md says.`;

/** Longest time that the simulation of one card may run. The picture then shows how far it came. */
const RUN_MS = 20_000;
/** One after the other, and only while the page is open. A simulation has to run first, so those come last. */
async function draw(s: Session, cards: readonly Card[], live: () => boolean, put: (id: string, url: string) => void): Promise<void> {
  const canvas = document.createElement('canvas'), missing: { card: Card; of: string; d: SceneDocument; runs: boolean }[] = [];
  const runs = (d: SceneDocument): boolean => d.nodes.some((n) => { try { return s.engine.registry.resolve(n.generator).temporal === 'stateful'; } catch { return false; } });
  for (const card of cards) {
    try { const d = await card.load(), of = markOf(d), kept = keptPoster(localStorage, card.id); if (kept) put(card.id, kept.url); if (kept?.of !== of) missing.push({ card, of, d, runs: runs(d) }); } catch { /* the card says what it is without a picture */ }
  }
  for (const { card, of, d, runs } of missing.sort((a, b) => Number(a.runs) - Number(b.runs))) {
    if (!live()) return;
    try {
      const size = posterSize(d), end = posterTime(d), until = performance.now() + RUN_MS;
      let time = runs ? 0 : end;
      if (runs) do { time = Math.min(end, time + 0.25); await s.engine.runAside(d, time); if (!live()) return; } while (time < end && performance.now() < until);
      const px = await s.engine.thumbnail({ time, ...size }, d);
      Object.assign(canvas, size);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), size.width, size.height), 0, 0);
      const url = canvas.toDataURL('image/webp', 0.85);
      keepPoster(localStorage, card.id, { of, url }); put(card.id, url);
    } catch (e) { console.warn(`no picture of ${card.name}`, e); }
    await new Promise((r) => setTimeout(r, 30));
  }
}

export function Welcome({ session, leave, onClose }: { session: Session; leave: (then: () => void) => void; onClose: () => void }): JSX.Element {
  const s = useSession(session), box = useRef<HTMLDialogElement>(null), [projects, setProjects] = useState<readonly Info[] | null>(session.token ? null : []), [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map()), [host, setHost] = useState('dev'), [wrong, setWrong] = useState(''), [copied, setCopied] = useState(false);
  const close = (): void => { sessionStorage.setItem(SEEN, 'done'); onClose(); };
  const scenes: readonly Card[] = listScenes().filter((x) => !isSaved(x.name)).sort((a, b) => Number(a.name === 'calibration') - Number(b.name === 'calibration')).map((x) => ({ id: `scene.${x.name}`, name: x.name, title: x.title, note: x.description ?? '', load: async () => findScene(x.name) }));
  const saved: readonly Card[] = (projects ?? []).map((p) => ({ id: `project.${p.name}`, name: p.name, title: p.title, note: `Saved ${new Date(p.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`, load: async () => (await s.call<{ document: SceneDocument }>('project.read', { name: p.name })).document }));
  const have = [...scenes, ...saved].map((c) => c.id).join();
  useEffect(() => {
    box.current?.showModal();
    if (!s.token) return;
    s.call<Info[]>('project.list', {}).then(setProjects, (e: unknown) => { setProjects([]); setWrong(toDiagnostics(e)[0].message); });
    s.call<{ name?: string }>('host.status', {}).then((r) => setHost(r.name ?? 'dev'), () => undefined);
  }, []);
  useEffect(() => { if (!projects) return; let live = true; void draw(s, [...saved, ...scenes], () => live, (id, url) => { if (live) setPictures((m) => new Map(m).set(id, url)); }); return () => { live = false; }; }, [have, projects === null]);
  // An agent that opens or edits a scene shows it to the person at once.
  useEffect(() => { const name = s.document.name, steps = s.engine.timeline.entries.length; return s.engine.subscribe(() => { if (s.document.name !== name || s.engine.timeline.entries.length > steps) close(); }); }, []);

  const here = (c: Card): boolean => s.document.name === c.name && (c.id.startsWith('project.') ? s.project?.name === c.name : !s.project);
  const open = (c: Card): void => { if (here(c)) { close(); return; } leave(() => void s.open(c.name).then((ok) => { if (ok) close(); else setWrong(`${c.title} does not open. ${s.problems[0]?.message ?? ''}`); })); };
  const list = (title: string, cards: readonly Card[]): JSX.Element | false => cards.length > 0 && <>
    <h2>{title}</h2>
    <ul>{cards.map((c) => <li key={c.id}><button onClick={() => open(c)}>{pictures.has(c.id) ? <img src={pictures.get(c.id)} alt="" /> : <i />}<b>{c.title}</b><small title={c.note}>{c.note}</small></button></li>)}</ul>
  </>;
  const text = agentText(host);
  return <dialog ref={box} class="welcome" aria-label="Start page" onClose={(e) => { if (e.target === e.currentTarget) close(); }}><div>
    <aside>
      <h1>Genesis Studio</h1>
      <button class="main" autofocus onClick={close}>Continue with {s.document.title}</button>
      <button onClick={() => leave(() => { s.blank(); s.views.show('library'); close(); })}>New scene</button>
      <BringButton session={s} />
      <h2>In this window</h2>
      <ul>
        <li><b>Look.</b> Space plays the scene. Drag in the picture to turn the camera. Look around does the same and leaves the shots as they are.</li>
        <li><b>Change.</b> Choose a part under Scene and turn its values under Settings. Ctrl+Z takes a step back.</li>
        <li><b>Add.</b> The Library has all parts that a scene can be made of.</li>
        <li><b>Save.</b> Ctrl+S keeps your version as a project. The scene you started from stays as it is.</li>
        <li><b>Render.</b> Makes a finished picture or a video. The Renders view shows all of them.</li>
      </ul>
      <h2>With an agent</h2>
      <p class="hint">Write what you want in the Agent view, watch each step the agent takes, and keep or undo the result.</p>
      <button onClick={() => { s.views.show('agent'); close(); }}>Give an agent a task</button>
      <details><summary>Use an agent in your own terminal</summary>
      <p class="hint">{inApp(host) ? 'First connect it with a command that you need only once. The menu Agents of the studio has it too. Then give your agent the text below.' : 'Start it in the project folder and give it this text.'} In the Agent view, choose "I start it myself".</p>
      {window.genesisApp && <p class="connect"><button onClick={() => window.genesisApp?.do('agents.claude')}>Command for Claude Code</button> <button onClick={() => window.genesisApp?.do('agents.codex')}>Command for Codex</button></p>}
      <pre>{text}</pre>
      <button onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => setWrong('The text could not be copied. Select it and press Ctrl+C.'))}>{copied ? 'Copied' : 'Copy the text'}</button></details>
    </aside>
    <main>
      {wrong && <p class="error" role="alert">{wrong}</p>}
      {s.notice && <p class="notice" role="status">{s.notice.text}{s.notice.action && <button onClick={() => { const { action } = s.notice!; s.tell(null); close(); action!.run(); }}>{s.notice.action.label}</button>}{s.notice.stays && <button onClick={() => s.tell(null)}>Close</button>}</p>}
      {brokenScenes().map((b) => <p key={b.path} class="error">{b.path} cannot be read: {b.reason}</p>)}
      {list('Your projects', saved)}
      {list('Scenes', scenes)}
    </main>
  </div></dialog>;
}
