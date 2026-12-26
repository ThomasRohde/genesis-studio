import { render } from 'preact';
import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { readReason } from './reason.ts';
import { connectBridge } from './bridge.ts';
import { modelsOf } from './models.ts';
import { findScene, listScenes } from './scenes.ts';
import { recordShaders } from './code/compiler.ts';
import { Session } from './ui/session.ts';
import { App } from './ui/app.tsx';
import { tellAfter } from './ui/made-desk.ts';
import { watchCard } from './card.ts';
import { cardSays, KEEPS_STOPPING, showCannot, stops, whyNot } from './cannot.ts';

const root = document.getElementById('app')!;
const token = location.hash.slice(1);
let session: Session | null = null, stop = (): void => {};
/** Times at which the card stopped, and the wish to begin with the test scene after that. */
const STOPS = 'genesis.stops', SMALL = 'genesis.small';
const again = (small: boolean): void => { sessionStorage.removeItem(STOPS); if (small) sessionStorage.setItem(SMALL, '1'); location.reload(); };
try {
  if (typeof GPUDevice !== 'undefined') recordShaders();
  const engine = await Engine.create(createLibrary(), (_reason, message) => {
    // The document survives a lost device, because it is plain data and the session keeps it.
    console.error('GPU device lost', message);
    Session.lost();
    const { kept, enough } = stops(sessionStorage.getItem(STOPS), Date.now());
    sessionStorage.setItem(STOPS, kept);
    if (!enough) { location.reload(); return; }
    stop(); render(null, root);
    showCannot(root, KEEPS_STOPPING, [{ label: 'Start with the test scene', run: () => again(true) }, { label: 'Try my scene again', run: () => again(false) }]);
  }, modelsOf(token));
  // The host still has the edits of the scene that is left out here, and offers them to a new window. Under its old name this window would say that nothing is unsaved, and the host would drop them.
  if (sessionStorage.getItem(SMALL)) { for (const k of [SMALL, 'genesis.session', 'genesis.window']) sessionStorage.removeItem(k); localStorage.setItem('genesis.scene', 'calibration'); }
  const last = localStorage.getItem('genesis.scene');
  engine.open(findScene(listScenes().find((s) => s.name === last)?.name ?? 'perpetual-machine'));
  session = new Session(engine, token);
  await session.resume();
  tellAfter(session);
  if (token) connectBridge(engine, token, session);
  render(<App session={session} />, root);
  stop = session.run();
  // What the card refuses while it draws throws nothing, so without this the picture would only stay black.
  const { errors } = engine.gpu; let told = '';
  session.onTick(() => { const text = errors.length ? cardSays(errors.at(-1)!.message) : ''; if (text !== told) { told = text; if (text) session!.tell({ text, stays: true }); } });
  watchCard(session);
  if (engine.gpu.info.fallback) session.tell({ text: 'No graphics card was found, so the processor draws. That is very slow. The newest driver for your graphics card may help.', stays: true });
  if (import.meta.env.DEV) Object.assign(window, { genesis: session });
} catch (e) {
  console.error(e);
  showCannot(root, whyNot(e, { desktop: / Electron\//.test(navigator.userAgent), secure: isSecureContext }));
}
// New generator code takes the place of the old in the running window. Everything else about the window stays.
if (import.meta.hot) import.meta.hot.on('vite:error', (p) => { const r = readReason(p.err.message, p.err.loc?.file ?? p.err.id, p.err.loc?.line); session?.tell({ text: `The code does not run. ${r.where ? `${r.where}: ` : ''}${r.message}`, action: { label: 'Open the editor', run: () => session?.views.show('code') } }); });
if (import.meta.hot) import.meta.hot.accept('@genesis/library', (next) => { if (next && session) void session.reloadLibrary((next as unknown as typeof import('@genesis/library')).createLibrary().list()); });
