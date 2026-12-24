import { reasonOf } from './reason.ts';

/**
 * Starts the studio window or the render page. It imports only `reason.ts` up front, so that broken source cannot stop it.
 * When the start fails it says why, and the page starts again as soon as a source file changes.
 */
const app = document.getElementById('app'), began = performance.now();

try { await (app ? import('./studio.tsx') : import('./headless.ts')); } catch (e) {
  import.meta.hot?.on('genesis:source', () => location.reload());
  const f = await reasonOf(e, began);
  console.error('the page did not start', f.where, f.message);
  if (app) {
    const box = document.createElement('div'), line = (tag: string, text: string): void => { const p = document.createElement(tag); p.textContent = text; box.append(p); };
    box.className = 'fatal';
    line('h1', 'The code does not run'); line('p', [f.where, f.message].filter(Boolean).join(': ')); line('p', 'Repair the file and save it. This window then starts again on its own, and your scene is kept.');
    app.replaceChildren(box);
  } else {
    // The open socket tells the host that this page waits. It closes with the page, and the host forgets the fault.
    const ws = new WebSocket(`ws://${location.host}/genesis/bridge?role=render&token=${location.hash.slice(1)}`);
    ws.onopen = () => ws.send(JSON.stringify({ failed: { message: f.message.slice(0, 600), where: f.where.slice(0, 200) } }));
  }
}
