import { app, BrowserWindow, clipboard, dialog, Menu, nativeTheme, session, shell, type MenuItemConstructorOptions } from 'electron';
import { existsSync, mkdirSync, watch, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardPage, guardSession, PAGE } from './guard.ts';
import { Host } from './host.ts';
import { clashes, settle, WATCHED } from './keep.ts';
import { build, isCurrent, keepUp, leave, recordOf, shippedIn, tools } from './layout.ts';
import { launcherOf, nodeOf, placesOf, REPOSITORY, studioOf } from './place.ts';
import { Updater } from './updater.ts';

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
  const places = placesOf(process.resourcesPath), host = new Host(places, process.execPath);
  app.setPath('userData', join(places.data, 'window'));
  nativeTheme.themeSource = 'dark';
  if (!app.requestSingleInstanceLock()) { app.exit(0); return; }
  let main: BrowserWindow | null = null, address = '', leaving = false, timer: NodeJS.Timeout | undefined;
  const front = (): BrowserWindow | null => BrowserWindow.getFocusedWindow() ?? main;
  /** Copies what the person made to their folder a moment after it changed. */
  const keep = (): void => {
    clearTimeout(timer);
    try { const r = keepUp(places); if (r?.conflicts.length) void dialog.showMessageBox({ type: 'info', message: 'A file changed in two places.', detail: `The studio goes on with its own version. Yours from the folder is now here:\n${r.conflicts.map((c) => join(places.person, c)).join('\n')}` }); } catch (e) { console.error('keeping the files did not work', e); timer = setTimeout(keep, 5000); }
  };
  const soon = (): void => { clearTimeout(timer); timer = setTimeout(keep, 400); };

  function open(): BrowserWindow {
    const w = new BrowserWindow({ width: 1600, height: 1000, show: false, backgroundColor: '#0b0b0b', title: 'Genesis Studio', webPreferences: { ...PAGE } });
    w.once('ready-to-show', () => { w.maximize(); w.show(); });
    w.on('focus', soon);
    w.on('closed', () => { if (main === w) main = BrowserWindow.getAllWindows()[0] ?? null; });
    w.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') void dialog.showMessageBox(w, { type: 'warning', message: 'The studio window stopped.', detail: 'Unsaved edits are kept and offered again.', buttons: ['Load it again', 'Close'] }).then((a) => { if (a.response === 0) w.reload(); else w.close(); }); });
    void w.loadURL(address);
    return w;
  }
  /** False when the person wants to stay because of a film. */
  async function mayQuit(): Promise<boolean> {
    const running = (await host.running())?.jobs.filter((j) => j.state === 'running') ?? [];
    if (!running.length) return true;
    const j = running[0], a = await dialog.showMessageBox({ type: 'question', message: 'A film is still rendering.', detail: `${j.out}: ${j.done} of ${j.total} frames are done. The finished frames stay, and the Renders view can continue the film later.`, buttons: ['Keep rendering', 'Stop the film and quit'], defaultId: 0, cancelId: 0, noLink: true });
    return a.response === 1;
  }
  /** A page writes down what it has when its window closes, so it gets a moment for that. */
  async function closeAll(): Promise<void> {
    for (const w of BrowserWindow.getAllWindows()) w.close();
    for (let i = 0; i < 30 && BrowserWindow.getAllWindows().length; i++) await new Promise((r) => setTimeout(r, 100));
    for (const w of BrowserWindow.getAllWindows()) w.destroy();
  }
  const updater = new Updater(places, front, mayQuit);

  async function prepare(): Promise<void> {
    mkdirSync(places.data, { recursive: true });
    if (!isCurrent(places) || !existsSync(nodeOf(places))) {
      await host.stop();
      leave(places);
      const shipped = shippedIn(places.program), both = clashes(recordOf(places), shipped);
      if (both.length) {
        const a = await dialog.showMessageBox({ type: 'question', message: both.length === 1 ? 'You changed a file of the studio that this version changes too.' : `You changed ${both.length} files of the studio that this version changes too.`, detail: `${both.slice(0, 12).join('\n')}${both.length > 12 ? `\nand ${both.length - 12} more` : ''}\n\nYour versions were made for the older studio and may not fit. If you take the new ones, yours are moved to the folder ".removed" in ${places.person}.`, buttons: ['Take the new files', 'Keep mine'], defaultId: 0, cancelId: 0, noLink: true });
        settle({ person: places.person, record: recordOf(places), shipped }, both, a.response === 1);
      }
      await build(places);
      writeFileSync(join(places.person, 'READ ME.txt'), ABOUT_FOLDER);
    }
    tools(places);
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
    void (async () => { if (!(await mayQuit())) { main ??= open(); return; } leaving = true; await closeAll(); await host.stop().catch((x: unknown) => console.error(x)); keep(); app.quit(); })();
  });
  app.on('window-all-closed', () => { if (!leaving) app.quit(); });

  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu()));
    const wait = new BrowserWindow({ width: 440, height: 170, frame: false, resizable: false, show: false, backgroundColor: '#0b0b0b', title: 'Genesis Studio', webPreferences: { ...PAGE, javascript: false } });
    wait.once('ready-to-show', () => wait.show());
    await wait.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="margin:0;height:100vh;display:grid;place-content:center;gap:8px;text-align:center;background:#0b0b0b;color:#ddd;font:15px system-ui"><b>Genesis Studio</b><span style="color:#999">${isCurrent(places) ? 'The studio starts.' : 'The studio is set up. This takes a moment, only this once.'}</span>`)}`);
    try {
      await prepare();
      const s = await host.status(), at = local(s.studio);
      if (!at) throw new Error('the host gave no address');
      address = s.studio; origin = at.origin;
      await guardSession(session.defaultSession, rules);
      main = open();
      main.once('show', () => { if (!wait.isDestroyed()) wait.destroy(); });
      for (const f of WATCHED) watch(join(studioOf(places), f), { recursive: true }, soon).on('error', (e) => console.error('watching stopped', f, e));
      updater.start();
    } catch (e) {
      wait.destroy();
      dialog.showErrorBox('Genesis Studio did not start', `${e instanceof Error ? e.message : String(e)}\n\nThe log is here:\n${host.log}`);
      leaving = true; await host.stop().catch(() => undefined); app.quit();
    }
  });

  function menu(): MenuItemConstructorOptions[] {
    const server = { command: nodeOf(places), args: [launcherOf(places)] };
    const copy = (label: string, text: string): MenuItemConstructorOptions => ({ label, click: () => { clipboard.writeText(text); void dialog.showMessageBox({ type: 'info', message: 'It is in the clipboard.', detail: text }); } });
    return [
      { label: 'File', submenu: [{ label: 'New window', click: () => { if (address) main = open(); } }, { label: 'Open my folder', click: () => void shell.openPath(places.person) }, { type: 'separator' }, { role: 'quit' }] },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
      { label: 'Agents', submenu: [copy('Copy the command for Claude Code', `claude mcp add --scope user genesis-studio -- "${server.command}" "${server.args[0]}"`), copy('Copy the command for Codex', `codex mcp add genesis-studio -- "${server.command}" "${server.args[0]}"`), copy('Copy the settings as JSON', JSON.stringify({ mcpServers: { 'genesis-studio': server } }, null, 2))] },
      { label: 'Help', submenu: [
        { label: 'Search for updates', click: () => void updater.check(true) },
        { label: 'Search for updates once a day', type: 'checkbox', checked: updater.automatic, click: (i) => { updater.automatic = i.checked; } },
        { type: 'separator' }, { label: 'Page of the project', click: () => void shell.openExternal(REPOSITORY) },
        { label: 'Licences', click: () => void shell.openPath(join(places.program, 'licences')) },
        { label: 'About', click: () => void dialog.showMessageBox({ type: 'info', message: `Genesis Studio ${app.getVersion()}`, detail: `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}\n\nThis program is not signed with a Windows certificate.` }) },
      ] },
    ];
  }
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
