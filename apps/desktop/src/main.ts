import { app, BrowserWindow, clipboard, dialog, Menu, nativeTheme, session, shell, type MenuItemConstructorOptions, type WebContents } from 'electron';
import { existsSync, mkdirSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { belongs, guardPage, guardSession, PAGE, takePress } from './guard.ts';
import { lastSaved, takeDownloads } from './downloads.ts';
import { Host } from './host.ts';
import { clashes, settle, WATCHED } from './keep.ts';
import { build, cleanOf, finish, isCurrent, keepUp, leave, recordOf, shippedIn, tools } from './layout.ts';
import { isOrder, type Order } from './orders.ts';
import { downloadsOf, launcherOf, nodeOf, placesOf, studioOf } from './place.ts';
import { signIn, SIGNINS, type Agent } from './signin.ts';
import { Updater } from './updater.ts';
import { waiting, type Step } from './waiting.ts';
import { carry } from './wish.ts';

/**
 * Genesis Studio as a program. The same file has two lives:
 * - the app that a person opens. It starts the host, shows the studio and stops the host at the end.
 * - the page without a window in which the host draws. The host starts it like a Chrome, with `--headless=new` and an address.
 */
const argument = (args: readonly string[], name: string): string | undefined => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
/** Only an address of a host on this computer. */
const local = (url: string | undefined): URL | null => { try { const u = new URL(url ?? ''); return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port ? u : null; } catch { return null; } };
let origin = 'http://127.0.0.1:1';
const rules = { origin: () => origin };
app.on('web-contents-created', (_e, c) => guardPage(c, rules));
app.commandLine.appendSwitch('force-high-performance-gpu');

if (argument(process.argv, 'headless') !== undefined) renderPage(); else studio();

function renderPage(): void {
  const url = local(process.argv.at(-1));
  if (!url) { app.exit(2); return; }
  origin = url.origin;
  void app.whenReady().then(async () => {
    await guardSession(session.defaultSession, rules);
    const w = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { ...PAGE, backgroundThrottling: false } });
    w.webContents.on('render-process-gone', () => app.exit(3));
    void w.loadURL(url.href).catch(() => app.exit(4));
    // Without its host nobody would end this program.
    let missed = 0;
    setInterval(() => { fetch(url.origin, { method: 'HEAD', signal: AbortSignal.timeout(20_000) }).then(() => { missed = 0; }, () => { if (++missed === 3) app.exit(0); }); }, 10_000);
  });
}

function studio(): void {
  app.on('web-contents-created', (_e, c) => { if (c.getType() === 'window') textMenu(c); });
  app.on('browser-window-created', (_e, w) => w.setMenuBarVisibility(false));
  const places = placesOf(process.resourcesPath), host = new Host(places, process.execPath);
  app.setPath('userData', join(places.data, 'window'));
  nativeTheme.themeSource = 'dark';
  if (!app.requestSingleInstanceLock()) { app.exit(0); return; }
  let main: BrowserWindow | null = null, address = '', leaving = false, timer: NodeJS.Timeout | undefined;
  const front = (): BrowserWindow | null => BrowserWindow.getFocusedWindow() ?? main;
  /** Files that are unpacked behind the open window. The program folder is in use until that ends, so nothing may outlive the app. */
  const stop = new AbortController();
  let rest: Promise<void> = Promise.resolve();
  /** Copies what the person made to their folder a moment after it changed. */
  const keep = (): void => {
    clearTimeout(timer);
    try { const r = keepUp(places); if (r?.conflicts.length) void dialog.showMessageBox({ type: 'info', message: 'A file changed in two places.', detail: `The studio goes on with its own version. Yours from the folder is now here:\n${r.conflicts.map((c) => join(places.person, c)).join('\n')}` }); } catch (e) { console.error('keeping the files did not work', e); timer = setTimeout(keep, 5000); }
  };
  const soon = (): void => { clearTimeout(timer); timer = setTimeout(keep, 400); };

  function open(): BrowserWindow {
    const w = new BrowserWindow({ width: 1600, height: 1000, show: false, backgroundColor: '#0b0b0b', title: 'Genesis Studio', webPreferences: { ...PAGE, preload: join(import.meta.dirname, 'preload.cjs') } });
    w.webContents.ipc.on('order', (e, name: unknown) => { if (e.senderFrame === w.webContents.mainFrame && belongs(e.senderFrame.url, origin, false) && isOrder(name) && takePress(w.webContents)) carryOut(name, w); });
    w.once('ready-to-show', () => { w.maximize(); w.show(); });
    w.on('focus', soon);
    w.on('close', (e) => { if (sure.has(w)) return; e.preventDefault(); void mayLose([w]).then((yes) => { if (yes && !w.isDestroyed()) { sure.add(w); w.close(); } }); });
    w.on('closed', () => { if (main === w) main = BrowserWindow.getAllWindows()[0] ?? null; });
    w.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') void dialog.showMessageBox(w, { type: 'warning', message: 'The studio window stopped.', detail: 'Unsaved edits are kept and offered again.', buttons: ['Load it again', 'Close'] }).then((a) => { if (a.response === 0) w.reload(); else w.close(); }); });
    void w.loadURL(address);
    return w;
  }
  /** Windows that may close now. */
  const sure = new WeakSet<BrowserWindow>();
  let losing = false;
  /** Scenes are kept when a window closes, but changes in the code editor are not. False when the person wants to stay because of them. */
  async function mayLose(all: readonly BrowserWindow[]): Promise<boolean> {
    if (losing) return false;
    losing = true;
    try {
      for (const w of all) {
        if (w.isDestroyed() || sure.has(w) || w.webContents.isCrashed()) continue;
        // A page that is busy or hangs gives no answer. Then nobody knows, so the person decides.
        const n = await Promise.race([w.webContents.executeJavaScript('Number(window.genesis?.unsavedFiles ?? 0)').catch(() => null) as Promise<unknown>, new Promise<null>((y) => setTimeout(y, 3000, null))]);
        if (w.isDestroyed() || (n !== null && !(typeof n === 'number' && n > 0))) continue;
        const a = await dialog.showMessageBox(w, { type: 'question', message: n === null ? 'The studio window does not answer.' : n === 1 ? 'A file in the code editor is not saved.' : `${n} files in the code editor are not saved.`, detail: n === null ? 'It may only be busy. Changes in the code editor that are not saved are lost when it closes.' : 'These changes to the code are lost when the window closes.', buttons: ['Go back', n === null ? 'Close it' : 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true });
        if (a.response !== 1) return false;
      }
      return true;
    } finally { losing = false; }
  }
  /** False when the person wants to stay because of a film. */
  async function mayQuit(): Promise<boolean> {
    const running = (await host.running())?.jobs.filter((j) => j.state === 'running') ?? [];
    if (!running.length) return true;
    const j = running[0], a = await dialog.showMessageBox({
      type: 'question', message: running.length > 1 ? `${running.length} films are in the render queue.` : 'A film is still rendering.',
      detail: `${j.done} of ${j.total} frames are ready for ${j.out.split('/').pop()}. Finished frames stay. Continue each film later in Renders.`,
      buttons: ['Keep rendering', 'Stop and quit'], defaultId: 0, cancelId: 0, noLink: true,
    });
    return a.response === 1;
  }
  /** A page writes down what it has when its window closes, so it gets a moment for that. */
  async function closeAll(): Promise<void> {
    for (const w of BrowserWindow.getAllWindows()) { sure.add(w); w.close(); }
    for (let i = 0; i < 30 && BrowserWindow.getAllWindows().length; i++) await new Promise((r) => setTimeout(r, 100));
    for (const w of BrowserWindow.getAllWindows()) w.destroy();
  }
  const updater = new Updater(places, front, mayQuit);

  async function prepare(said: (s: Step) => void): Promise<void> {
    mkdirSync(places.data, { recursive: true });
    if (!isCurrent(places) || !existsSync(nodeOf(places))) {
      await host.stop();
      leave(places);
      const shipped = shippedIn(places.program), both = clashes(recordOf(places), shipped);
      if (both.length) {
        const a = await dialog.showMessageBox({ type: 'question', message: both.length === 1 ? 'You changed a file of the studio that this version changes too.' : `You changed ${both.length} files of the studio that this version changes too.`, detail: `${both.slice(0, 12).join('\n')}${both.length > 12 ? `\nand ${both.length - 12} more` : ''}\n\nYour versions were made for the older studio and may not fit. If you take the new ones, yours are moved to the folder ".removed" in ${places.person}.`, buttons: ['Take the new files', 'Keep mine'], defaultId: 0, cancelId: 0, noLink: true });
        settle({ person: places.person, record: recordOf(places), shipped }, both, a.response === 1);
      }
      await build(places, (done, all) => said({ at: 1, of: 2, text: 'The studio is set up, only this once', part: done / all }));
      writeFileSync(join(places.person, 'READ ME.txt'), ABOUT_FOLDER);
    }
    tools(places);
    carry(places.data);
    keep();
  }

  app.on('second-instance', (_e, args) => {
    // The host opens a studio window with `--app=<address>`. Any other second start brings the window to the front.
    const asked = local(argument(args, 'app'));
    if (asked && asked.origin === origin) { main = open(); return; }
    if (main) { if (main.isMinimized()) main.restore(); main.focus(); } else if (address) main = open();
  });
  app.on('before-quit', (e) => {
    if (leaving || !address) return;
    e.preventDefault();
    void (async () => { if (!(await mayLose(BrowserWindow.getAllWindows()))) return; if (!(await mayQuit())) { main ??= open(); return; } leaving = true; stop.abort(); await rest; await closeAll(); await host.stop().catch((x: unknown) => console.error(x)); keep(); app.quit(); })();
  });
  app.on('window-all-closed', () => { if (!leaving) app.quit(); });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Keys', submenu: KEYS }]));
    const first = !isCurrent(places), starts: Step = { at: 2, of: first ? 2 : 1, text: 'The studio starts' };
    const wait = await waiting(first ? { at: 1, of: 2, text: 'The studio is set up, only this once' } : starts);
    try {
      await prepare(wait.show);
      wait.show(starts);
      const s = await host.status(), at = local(s.studio);
      if (!at) throw new Error('the host gave no address');
      address = s.studio; origin = at.origin;
      await guardSession(session.defaultSession, rules);
      takeDownloads(session.defaultSession, downloadsOf(app.getPath('downloads')), rules.origin, takePress, (c, x) => c.send('saved', x));
      main = open();
      main.once('show', () => { wait.close(); rest = finish(places, stop.signal).catch((e: unknown) => { if (!stop.signal.aborted) console.error('the rest was not unpacked', e); }); });
      for (const f of WATCHED) watch(join(studioOf(places), f), { recursive: true }, soon).on('error', (e) => console.error('watching stopped', f, e));
      updater.start();
    } catch (e) {
      wait.close();
      dialog.showErrorBox('Genesis Studio did not start', `${e instanceof Error ? e.message : String(e)}\n\nThe log is here:\n${host.log}`);
      leaving = true; await host.stop().catch(() => undefined); app.quit();
    }
  });

  function enter(agent: Agent, w: BrowserWindow): void {
    if (signIn(agent, cleanOf(process.env))) return;
    const { name, page } = SIGNINS[agent];
    void dialog.showMessageBox(w, { type: 'info', message: `${name} is not on this computer yet.`, detail: 'Install it first. Its page says how. You do not need to restart Genesis Studio after that.', buttons: ['How to install it', 'Not now'], defaultId: 0, cancelId: 1, noLink: true }).then((a) => { if (a.response === 0) void shell.openExternal(page); });
  }
  /** The person asked for this in window `w`. Each one is harmless when a scene asks instead, see src/orders.ts. */
  function carryOut(order: Order, w: BrowserWindow): void {
    const server = { command: nodeOf(places), args: [launcherOf(places)] }, c = w.webContents;
    const say = (message: string, detail: string): void => void dialog.showMessageBox(w, { type: 'info', message, detail });
    const copy = (text: string): void => { clipboard.writeText(text); say('It is in the clipboard.', text); };
    const zoom = (level: number): void => { c.zoomLevel = Math.max(-4, Math.min(4, level)); };
    switch (order) {
      case 'window.new': main = open(); break;
      case 'download.show': { const at = lastSaved(c); if (at) shell.showItemInFolder(at); break; }
      case 'folder.open': void shell.openPath(places.person); break;
      case 'quit': app.quit(); break;
      case 'zoom.in': zoom(c.zoomLevel + 0.5); break;
      case 'zoom.out': zoom(c.zoomLevel - 0.5); break;
      case 'zoom.reset': zoom(0); break;
      case 'fullscreen': w.setFullScreen(!w.isFullScreen()); break;
      case 'devtools': c.toggleDevTools(); break;
      case 'agents.claude': copy(`claude mcp add --scope user genesis-studio -- "${server.command}" "${server.args[0]}"`); break;
      case 'agents.codex': copy(`codex mcp add genesis-studio -- "${server.command}" "${server.args[0]}"`); break;
      case 'agents.json': copy(JSON.stringify({ mcpServers: { 'genesis-studio': server } }, null, 2)); break;
      case 'agents.signin.claude': case 'agents.signin.codex': case 'agents.signin.antigravity': enter(order.slice('agents.signin.'.length) as Agent, w); break;
      case 'updates.search': void updater.check(true); break;
      case 'licences.open': void shell.openPath(join(places.program, 'licences')); break;
      case 'about': say(`Genesis Studio ${app.getVersion()}`, `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}\n\nThis program is not signed with a Windows certificate.`); break;
    }
  }
}
/** The keys of the window itself. Nobody sees this menu, because the page draws the only one. */
const KEYS: MenuItemConstructorOptions[] = [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }];
/** Cut, copy and paste with the mouse. The code editor has a menu of its own. */
function textMenu(c: WebContents): void {
  c.on('context-menu', (_e, p) => {
    if (!p.isEditable && !p.selectionText.trim()) return;
    const can = p.editFlags;
    Menu.buildFromTemplate([...(p.isEditable ? [{ role: 'cut', enabled: can.canCut }] as const : []), { role: 'copy', enabled: can.canCopy }, ...(p.isEditable ? [{ role: 'paste', enabled: can.canPaste }, { role: 'selectAll' }] as const : [])]).popup();
  });
}

const ABOUT_FOLDER = `This folder holds what you made in Genesis Studio.

Projects    your saved scenes, with their earlier versions
Generators  generators that you or an agent wrote for you
Changed     files of the studio that you or an agent changed
Models      3D models that you brought in
Renders     pictures, films and sounds
.removed    what was removed or replaced, in case you want it back

An update of the program changes nothing here. If you remove the program, this folder stays.
A generator is program code. Put only files here that you trust.
`;
