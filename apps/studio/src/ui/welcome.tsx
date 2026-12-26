import { ownerOf } from '@genesis/agent/film-keys';
import type { ProductionInfo, ProductionView } from '@genesis/agent/production';
import { startPagePref } from './prefs.ts';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { brokenScenes, findScene, isSaved, listScenes, sorted, type SceneListing } from '../scenes.ts';
import { Ask } from './ask.tsx';
import { BringButton } from './bring.tsx';
import { Living } from './living.tsx';
import { useSession } from './parts.tsx';
import { keepPoster, keptPoster, markOf, posterSize, posterTime } from './posters.ts';
import type { Session } from './session.ts';
import { shippedPoster } from './shipped-posters.ts';
import './welcome.css';

const SEEN = 'genesis.start';
/** A new window begins here. A window that only loads again goes back to its work. */
export const startsHere = (): boolean => startPagePref.get() && sessionStorage.getItem(SEEN) !== 'done';
interface Card { readonly id: string; readonly name: string; readonly title: string; readonly note: string; /** Drawn when the app was built. */ readonly drawn?: string | null; readonly load: () => Promise<SceneDocument> }
interface Info { name: string; title: string; savedAt: string }

/** What a person gives to an agent that they started themselves, so that it takes its tasks from this window. */
/** The desktop app starts its host under this name, see apps/desktop. */
export const inApp = (host: string): boolean => host === 'app';
export const agentText = (host: string): string => inApp(host) ? 'I have Genesis Studio open. Work with me in my window through the MCP server genesis-studio. I give you tasks in the Agent view. Wait for them with work_wait, start one with work_begin, say with work_say what you do, look at a render of your result, and then ask me with work_show to look. Only I keep or undo a round.' : `Read AGENTS.md. I have Genesis Studio open. Work with me in my window through pnpm genesis${host === 'dev' ? '' : `, and set GENESIS_HOST=${host} first`}. I give you tasks in the Agent view. Wait for them with work.wait, and work in rounds as AGENTS.md says.`;

/** Longest time that the simulation of one card may run. The picture then shows how far it came. */
const RUN_MS = 20_000;
/** After each piece of work the card rests five times as long. The small pictures are in no hurry, and a row of them made a laptop card hot. */
const cool = async (s: Session, began: number): Promise<void> => {
  await s.engine.gpu.device.queue.onSubmittedWorkDone();
  await new Promise((r) => setTimeout(r, Math.min(10_000, 30 + 5 * (performance.now() - began))));
  while (document.hidden) await new Promise((r) => setTimeout(r, 1000));
};
/** One after the other, and only while the page is open. A simulation has to run first, so those come last. */
async function draw(s: Session, cards: readonly Card[], live: () => boolean, put: (id: string, url: string) => void): Promise<void> {
  const canvas = document.createElement('canvas'), missing: { card: Card; of: string; d: SceneDocument; runs: boolean }[] = [];
  const runs = (d: SceneDocument): boolean => d.nodes.some((n) => { try { return s.engine.registry.resolve(n.generator).temporal === 'stateful'; } catch { return false; } });
  for (const card of cards) {
    if (card.drawn) continue;
    try { const d = await card.load(), of = markOf(d), kept = keptPoster(localStorage, card.id); if (kept) put(card.id, kept.url); if (kept?.of !== of) missing.push({ card, of, d, runs: runs(d) }); } catch { /* the card says what it is without a picture */ }
  }
  for (const { card, of, d, runs } of missing.sort((a, b) => Number(a.runs) - Number(b.runs))) {
    if (!live()) return;
    let began = performance.now();
    try {
      const size = posterSize(d), end = posterTime(d), until = performance.now() + 6 * RUN_MS;
      let time = runs ? 0 : end;
      if (runs) do { time = Math.min(end, time + 0.25); const at = performance.now(); await s.engine.runAside(d, time); await cool(s, at); if (!live()) return; } while (time < end && performance.now() < until);
      began = performance.now();
      const px = await s.engine.thumbnail({ time, ...size }, d);
      Object.assign(canvas, size);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), size.width, size.height), 0, 0);
      const url = canvas.toDataURL('image/webp', 0.85);
      keepPoster(localStorage, card.id, { of, url }); put(card.id, url);
    } catch (e) { console.warn(`no picture of ${card.name}`, e); }
    await cool(s, began);
  }
}

const PARTS: readonly (readonly [string, string])[] = [
  ['Look', 'Space plays the scene. Drag in the picture to turn the camera. Look around does the same and leaves the shots as they are.'],
  ['Change', 'Choose a part under Scene and turn its values under Settings. Ctrl+Z takes a step back.'],
  ['Add', 'The Library has all parts that a scene can be made of. An agent can write new ones.'],
  ['Save', 'Ctrl+S keeps your version as a project. The scene you started from stays as it is.'],
  ['Render', 'Makes a finished picture or a video. The Renders view shows all of them.'],
];

/** `first` means that nothing has been worked on in this window yet, so the scene behind the page may move. */
export function Welcome({ session, leave, onClose, first }: { session: Session; leave: (then: () => void) => void; onClose: () => void; first: boolean }): JSX.Element {
  const s = useSession(session), box = useRef<HTMLDialogElement>(null), [projects, setProjects] = useState<readonly Info[] | null>(session.token ? null : []), [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map()), [host, setHost] = useState('dev'), [wrong, setWrong] = useState(''), [copied, setCopied] = useState(false), [known] = useState(() => localStorage.getItem('genesis.scene') !== null);
  const [films, setFilms] = useState<ProductionInfo[]>([]);
  const resume = (id: string): void => leave(() => void (async () => {
    try {
      const film = await s.call<ProductionView>('production.read', { id });
      if (!(await s.open(film.scenes[0].name))) throw new Error('Review the missing scenes in Films.');
      close(); s.views.use('cut'); s.views.show('production');
    } catch (e) { setWrong(toDiagnostics(e)[0].message); }
  })());
  const close = (): void => { sessionStorage.setItem(SEEN, 'done'); onClose(); };
  const { main, more } = sorted(listScenes().filter((x) => !isSaved(x.name))), card = (x: SceneListing): Card => ({ id: `scene.${x.name}`, name: x.name, title: x.title, note: x.description ?? '', drawn: shippedPoster(findScene(x.name)), load: async () => findScene(x.name) });
  const scenes = main.map(card), others = more.map(card);
  const saved: readonly Card[] = (projects ?? []).filter((p) => !films.some((f) => f.id === ownerOf(p.name))).map((p) => ({ id: `project.${p.name}`, name: p.name, title: p.title, note: `Saved ${new Date(p.savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`, load: async () => (await s.call<{ document: SceneDocument }>('project.read', { name: p.name })).document }));
  const have = [...scenes, ...others, ...saved].map((c) => c.id).join();
  useEffect(() => {
    box.current?.showModal();
    if (!s.token) return;
    s.call<ProductionInfo[]>('production.list', {}).then(setFilms, () => undefined);
    s.call<Info[]>('project.list', {}).then(setProjects, (e: unknown) => { setProjects([]); setWrong(toDiagnostics(e)[0].message); });
    s.call<{ name?: string }>('host.status', {}).then((r) => setHost(r.name ?? 'dev'), () => undefined);
  }, []);
  useEffect(() => { if (!projects) return; let live = true; void draw(s, [...saved, ...scenes, ...others], () => live, (id, url) => { if (live) setPictures((m) => new Map(m).set(id, url)); }); return () => { live = false; }; }, [have, projects === null]);
  // An agent that opens or edits a scene shows it to the person at once. So does a new scene for a task.
  useEffect(() => { const name = s.document.name, steps = s.engine.timeline.entries.length; return s.engine.subscribe(() => { if (s.document.name !== name || s.engine.timeline.entries.length > steps) close(); }); }, []);

  const here = (c: Card): boolean => s.document.name === c.name && (c.id.startsWith('project.') ? s.project?.name === c.name : !s.project);
  const open = (c: Card): void => { if (here(c)) { close(); return; } leave(() => void s.open(c.name).then((ok) => { if (ok) close(); else setWrong(`${c.title} does not open. ${s.problems[0]?.message ?? ''}`); })); };
  const list = (cards: readonly Card[]): JSX.Element => <ul class="cards">{cards.map((c) => { const src = c.drawn ?? pictures.get(c.id); return <li key={c.id}><button onClick={() => open(c)}>{src ? <img src={src} alt="" /> : <i />}<b>{c.title}</b><small title={c.note}>{c.note}</small></button></li>; })}</ul>;
  const text = agentText(host);
  return <dialog ref={box} class="welcome" aria-label="Start page" onClose={(e) => { if (e.target === e.currentTarget) close(); }}><div>
    <header>
      <Living session={s} moves={first} />
      <nav><b>Genesis Studio</b>
        <button onClick={close}>{known || !first ? `Continue with ${s.document.title}` : `Look at ${s.document.title}`}</button>
        <button onClick={() => leave(() => { s.blank(); close(); })}>New scene</button>
        {s.token && <button onClick={() => { close(); s.views.use('cut'); s.views.show('production'); }}>Films</button>}
        <BringButton session={s} /></nav>
      {films.length > 0 && <nav aria-label="Recent films"><b>Continue a film</b>{films.slice(0, 4).map((f) => <button key={f.id} onClick={() => resume(f.id)}>{f.title}</button>)}</nav>}
      {wrong && <p class="error" role="alert">{wrong}</p>}
      {s.notice && <p class="notice" role="status">{s.notice.text}{s.notice.action && <button onClick={() => { const { action } = s.notice!; s.tell(null); close(); action!.run(); }}>{s.notice.action.label}</button>}{s.notice.stays && <button onClick={() => s.tell(null)}>Close</button>}</p>}
      <Ask session={s} scene="new" leave={leave} onStart={close} large />
    </header>
    <main>
      {brokenScenes().map((b) => <p key={b.path} class="error">{b.path} cannot be read: {b.reason}</p>)}
      {saved.length > 0 && <section><h2>Your projects</h2>{list(saved)}</section>}
      <section><h2>Made with the studio</h2><p class="hint">Open one, look at how it is made and change it. The original stays as it is.</p>{list(scenes)}</section>
      {others.length > 0 && <details><summary>Other cuts and a test scene</summary>{list(others)}</details>}
      <section class="parts"><h2>Work with your own hands</h2>
        <dl>{PARTS.map(([name, what]) => <div key={name}><dt>{name}</dt><dd>{what}</dd></div>)}</dl></section>
      <details><summary>Use an agent in your own terminal</summary>
        <p class="hint">{inApp(host) ? 'First connect it with a command that you need only once. The menu Agents of the studio has it too. Then give your agent the text below.' : 'Start it in the project folder and give it this text.'} In the Agent view, choose "I start it myself".</p>
        {window.genesisApp && <p class="connect"><button onClick={() => window.genesisApp?.do('agents.claude')}>Command for Claude Code</button> <button onClick={() => window.genesisApp?.do('agents.codex')}>Command for Codex</button></p>}
        <pre>{text}</pre>
        <button onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => setWrong('The text could not be copied. Select it and press Ctrl+C.'))}>{copied ? 'Copied' : 'Copy the text'}</button></details>
    </main>
  </div></dialog>;
}
