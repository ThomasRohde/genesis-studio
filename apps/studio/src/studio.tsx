import { render } from 'preact';
import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { connectBridge } from './bridge.ts';
import { findScene, listScenes } from './scenes.ts';
import { Session } from './ui/session.ts';
import { App } from './ui/app.tsx';

const root = document.getElementById('app')!;
const token = location.hash.slice(1);
try {
  const engine = await Engine.create(createLibrary(), (_reason, message) => {
    // The document survives a lost device, because it is plain data.
    sessionStorage.setItem('genesis.recover', JSON.stringify(engine.document));
    console.error('GPU device lost', message);
    location.reload();
  });
  const recovered = sessionStorage.getItem('genesis.recover');
  sessionStorage.removeItem('genesis.recover');
  const last = localStorage.getItem('genesis.scene');
  const first = listScenes().find((s) => s.name === last)?.name ?? 'perpetual-machine';
  engine.open(recovered ? JSON.parse(recovered) : findScene(first));
  const session = new Session(engine, token);
  if (token) connectBridge(engine, token, 'studio');
  render(<App session={session} />, root);
  if (import.meta.env.DEV) Object.assign(window, { genesis: session });
} catch (e) {
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'fatal';
  box.innerHTML = '<h1>Genesis Studio needs WebGPU</h1><p></p><p>Use a current Chrome or Edge with hardware acceleration on. Genesis never falls back to WebGL.</p>';
  box.querySelector('p')!.textContent = e instanceof Error ? e.message : String(e);
  root.append(box);
}
