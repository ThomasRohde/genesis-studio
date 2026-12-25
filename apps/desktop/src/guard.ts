import { dialog, shell, type Session, type WebContents } from 'electron';
import { Presses } from './orders.ts';
import { REPOSITORY } from './place.ts';
import { SIGNINS } from './signin.ts';

/** What a page in a window of this app may do. The page is the studio's own, but it runs code that agents wrote. */
export const PAGE = { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false } as const;
/** Web pages may open in the normal browser. */
const isWeb = (url: string): boolean => { try { return ['https:', 'http:'].includes(new URL(url).protocol); } catch { return false; } };

/** Pages that the studio itself links to. A question before them would only frighten. The whole address has to fit, so it carries nothing away. */
export const OWN_LINKS: ReadonlySet<string> = new Set([REPOSITORY, `${REPOSITORY}/releases`, `${REPOSITORY}/releases/latest`, `${REPOSITORY}/issues`, ...Object.values(SIGNINS).map((s) => s.page)]);
const pressed = new WeakMap<WebContents, Presses>();
/** One order or one page of ours for each real press in this window. */
export const takePress = (c: WebContents): boolean => pressed.get(c)?.take(Date.now()) ?? false;

let asking = false;
/** An address can carry data away, and the code in the page may come from an agent. So the person sees the whole address first. */
async function visit(url: string, c: WebContents): Promise<void> {
  if (OWN_LINKS.has(url) && takePress(c)) { await shell.openExternal(url); return; }
  if (asking) return;
  asking = true;
  try { if ((await dialog.showMessageBox({ type: 'question', message: 'Open this page in your browser?', detail: url.length > 600 ? `${url.slice(0, 600)}…\n\nThe address has ${url.length} characters.` : url, buttons: ['Open', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })).response === 0) await shell.openExternal(url); } finally { asking = false; }
}

export interface Rules { /** The studio itself, such as http://127.0.0.1:51234. */ readonly origin: () => string }
/** Sketches run on names of their own at the same port. See docs/adr/0003-sketch-origin.md. */
export function belongs(url: string, origin: string, sketches = true): boolean {
  try {
    const u = new URL(url), o = new URL(origin);
    if (['blob:', 'data:'].includes(u.protocol)) return true;
    return ['http:', 'ws:'].includes(u.protocol) && u.port === o.port && (u.hostname === o.hostname || (sketches && /^s[a-z0-9]{1,12}\.localhost$/.test(u.hostname)));
  } catch { return false; }
}
/**
 * A page reaches only the studio, and gets no camera, microphone, files or devices. WebRTC passes `onBeforeRequest` by. So the page has a
 * proxy that does not exist for every other address, and `guardPage` forbids WebRTC to go around a proxy. Measured: either one alone
 * leaves a way out, UDP or TCP. The update check has a session of its own, because this one would stop it too.
 */
export async function guardSession(s: Session, { origin }: Rules): Promise<void> {
  s.webRequest.onBeforeRequest((d, answer) => answer({ cancel: !(d.url.startsWith('devtools:') || belongs(d.url, origin())) }));
  const may = (permission: string, from: string): boolean => ['clipboard-sanitized-write', 'fullscreen', 'pointerLock'].includes(permission) && belongs(from, origin(), false);
  s.setPermissionRequestHandler((_c, permission, answer, d) => answer(may(permission, d.requestingUrl)));
  s.setPermissionCheckHandler((_c, permission, from) => may(permission, from));
  s.setDevicePermissionHandler(() => false);
  s.on('will-download', (e, item) => { if (!belongs(item.getURL(), origin(), false)) e.preventDefault(); });
  await s.setProxy({ mode: 'fixed_servers', proxyRules: '127.0.0.1:9', proxyBypassRules: '127.0.0.1,*.localhost' });
}
export function guardPage(c: WebContents, { origin }: Rules): void {
  const presses = new Presses();
  pressed.set(c, presses);
  c.on('input-event', (_e, i) => presses.see(i, Date.now()));
  c.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  c.on('will-attach-webview', (e) => e.preventDefault());
  c.on('will-frame-navigate', (e) => { if (!(e.isMainFrame ? belongs(e.url, origin(), false) && e.url.startsWith(`${origin()}/`) : belongs(e.url, origin()) || e.url === 'about:srcdoc' || e.url === 'about:blank')) { e.preventDefault(); if (e.isMainFrame && isWeb(e.url) && !belongs(e.url, origin())) void visit(e.url, c); } });
  c.setWindowOpenHandler(({ url }) => {
    // A view that moves into a window of its own.
    if (url.split(/[?#]/)[0] === `${origin()}/popout.html`) return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#0b0b0b', webPreferences: { ...PAGE } } };
    if (isWeb(url) && !belongs(url, origin())) void visit(url, c);
    return { action: 'deny' };
  });
}
