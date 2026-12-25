import { BrowserWindow } from 'electron';
import { PAGE } from './guard.ts';

/** The small window that a person sees until the studio is there. It only says what really happens: a bar with a count where there is one, else a strip that moves. */
export interface Step { readonly at: number; readonly of: number; readonly text: string; /** From 0 to 1, when it is known. */ readonly part?: number }
export interface Waiting { readonly show: (s: Step) => void; readonly close: () => void }
const HTML = `<!doctype html><meta charset="utf-8"><title>Genesis Studio</title><style>
body{margin:0;height:100vh;box-sizing:border-box;padding:0 36px;display:flex;flex-direction:column;justify-content:center;background:#0b0b0b;color:#ddd;font:15px system-ui;user-select:none;cursor:default}
b{font-weight:600}p{margin:6px 0 16px;color:#999;font-size:13px;display:flex;justify-content:space-between;font-variant-numeric:tabular-nums}
div{height:3px;border-radius:2px;background:#262626;overflow:hidden}i{display:block;height:100%;width:0;border-radius:2px;background:#d9d4c7}
.open i{width:28%;animation:go 1.6s ease-in-out infinite alternate}@keyframes go{to{margin-left:72%}}@media(prefers-reduced-motion:reduce){.open i{animation:none;width:100%;opacity:.4}}
</style><b>Genesis Studio</b><p><span id="text" role="status"></span><span id="part"></span></p><div id="bar"><i id="fill"></i></div>`;
export async function waiting(first: Step): Promise<Waiting> {
  const w = new BrowserWindow({ width: 440, height: 170, frame: false, resizable: false, show: false, backgroundColor: '#0b0b0b', title: 'Genesis Studio', webPreferences: PAGE });
  w.once('ready-to-show', () => w.show());
  const show = (s: Step): void => {
    if (w.isDestroyed()) return;
    const text = s.of > 1 ? `${s.at} of ${s.of}: ${s.text}` : s.text, known = s.part !== undefined, percent = Math.floor((s.part ?? 0) * 100);
    void w.webContents.executeJavaScript(`document.getElementById('text').textContent=${JSON.stringify(text)};document.getElementById('part').textContent=${JSON.stringify(known ? `${percent} %` : '')};document.getElementById('bar').className=${known ? "''" : "'open'"};document.getElementById('fill').style.width=${known ? `'${percent}%'` : "''"};0`).catch(() => undefined);
    w.setProgressBar(s.part ?? 2);
  };
  await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HTML)}`);
  show(first);
  return { show, close: () => { if (!w.isDestroyed()) w.destroy(); } };
}
