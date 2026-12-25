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

const root = document.getElementById('app')!;
const token = location.hash.slice(1);
let session: Session | null = null;
try {
  if (typeof GPUDevice !== 'undefined') recordShaders();
  const engine = await Engine.create(createLibrary(), (_reason, message) => {
    // The document survives a lost device, because it is plain data and the session keeps it.
    console.error('GPU device lost', message);
    Session.lost();
    location.reload();
  }, modelsOf(token));
  const last = localStorage.getItem('genesis.scene');
  engine.open(findScene(listScenes().find((s) => s.name === last)?.name ?? 'perpetual-machine'));
  session = new Session(engine, token);
  await session.resume();
  tellAfter(session);
  if (token) connectBridge(engine, token, session);
  render(<App session={session} />, root);
  session.run();
  if (import.meta.env.DEV) Object.assign(window, { genesis: session });
} catch (e) {
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'fatal';
  const message = e instanceof Error ? e.message : String(e), gpu = !('gpu' in navigator) || /webgpu|adapter/i.test(message);
  box.innerHTML = gpu ? '<h1>Genesis Studio needs WebGPU</h1><p></p><p>Use a current Chrome or Edge with hardware acceleration on. Genesis never falls back to WebGL.</p>' : '<h1>The studio did not start</h1><p></p><p>The console of this window says more. Load the window again after a repair.</p>';
  box.querySelector('p')!.textContent = message;
  root.append(box);
}
// New generator code takes the place of the old in the running window. Everything else about the window stays.
if (import.meta.hot) import.meta.hot.on('vite:error', (p) => { const r = readReason(p.err.message, p.err.loc?.file ?? p.err.id, p.err.loc?.line); session?.tell({ text: `The code does not run. ${r.where ? `${r.where}: ` : ''}${r.message}`, action: { label: 'Open the editor', run: () => session?.views.show('code') } }); });
if (import.meta.hot) import.meta.hot.accept('@genesis/library', (next) => { if (next && session) void session.reloadLibrary((next as unknown as typeof import('@genesis/library')).createLibrary().list()); });
