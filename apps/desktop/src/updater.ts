import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { join } from 'node:path';
import { app, dialog, net, session, shell, type BrowserWindow } from 'electron';
import { wipe } from './layout.ts';
import { REPOSITORY, type Places } from './place.ts';
import { RELEASE_KEY } from './release-key.ts';
import { allowed, isNewer, isSigned, MANIFEST, matches, readRelease, SIGNATURE, type Release } from './update.ts';

/** Asks GitHub for a newer version, and the person before anything is downloaded and again before it is installed. */
const DAY = 24 * 60 * 60_000;
interface Choice { check: boolean; skip?: string }

/** One file from GitHub. Each address on the way is checked, not only the first. */
async function get(url: string, limit: number, into: (b: Buffer) => void | Promise<void>): Promise<boolean> {
  if (!allowed(url)) throw new Error('the address is not on GitHub');
  return new Promise((resolve, reject) => {
    const q = net.request({ url, session: session.fromPartition('updates'), redirect: 'manual', credentials: 'omit', cache: 'no-store' }), stop = (): void => { q.abort(); reject(new Error('GitHub did not answer')); };
    let slow = setTimeout(stop, 30_000);
    q.on('redirect', (_status, _method, to) => { if (allowed(to)) q.followRedirect(); else { q.abort(); reject(new Error('GitHub sent the download to an unknown address')); } });
    q.on('error', (e) => { clearTimeout(slow); reject(e); });
    q.on('response', (r) => {
      clearTimeout(slow);
      if (r.statusCode === 404) { q.abort(); resolve(false); return; }
      if (r.statusCode !== 200) { q.abort(); reject(new Error(`GitHub answered with ${r.statusCode}`)); return; }
      let size = 0;
      r.on('data', (b) => { clearTimeout(slow); slow = setTimeout(stop, 60_000); size += b.length; if (size > limit) { q.abort(); reject(new Error('the file is larger than announced')); return; } void into(b); });
      r.on('end', () => { clearTimeout(slow); resolve(true); }); r.on('error', (e: Error) => { clearTimeout(slow); reject(e); }); r.on('aborted', () => { clearTimeout(slow); reject(new Error('the download stopped')); });
    });
    q.end();
  });
}
async function small(name: string): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  return (await get(`${REPOSITORY}/releases/latest/download/${name}`, 64 << 10, (b) => { parts.push(b); })) ? Buffer.concat(parts) : null;
}

export class Updater {
  private readonly file: string;
  private readonly places: Places;
  private readonly window: () => BrowserWindow | null;
  private readonly mayQuit: () => Promise<boolean>;
  private readonly key: string;
  private busy = false;
  constructor(places: Places, window: () => BrowserWindow | null, mayQuit: () => Promise<boolean>, key = RELEASE_KEY) { this.key = key; this.places = places; this.file = join(places.data, 'updates.json'); this.window = window; this.mayQuit = mayQuit; }
  private get choice(): Choice { try { return { check: true, ...(JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Choice>) }; } catch { return { check: true }; } }
  private set choice(c: Choice) { writeFileSync(this.file, JSON.stringify(c)); }
  get automatic(): boolean { return this.choice.check; }
  set automatic(on: boolean) { this.choice = { ...this.choice, check: on }; }
  private get folder(): string { return join(this.places.data, 'download'); }
  start(): void { try { wipe(this.folder); } catch { /* the installer that brought this version still ends */ } const look = (): void => { if (this.automatic) void this.check(false); }; setTimeout(look, 20_000); setInterval(look, DAY); }

  private async ask(o: Electron.MessageBoxOptions): Promise<number> { const w = this.window(); return (await (w ? dialog.showMessageBox(w, { noLink: true, ...o }) : dialog.showMessageBox({ noLink: true, ...o }))).response; }
  /** `asked` is true when the person pressed the menu item, and then hears every answer. */
  async check(asked: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const bytes = await small(MANIFEST), found = bytes && readRelease(bytes);
      if (!found || !isNewer(found.version, app.getVersion())) { if (asked) await this.ask({ type: 'info', message: 'You have the newest version.', detail: `Genesis Studio ${app.getVersion()}` }); return; }
      if (!asked && this.choice.skip === found.version) return;
      if (!this.key) {
        if ((await this.ask({ type: 'info', message: `Genesis Studio ${found.version} is there.`, detail: `You have ${app.getVersion()}. This version cannot check a download, so it installs nothing by itself. The page of the release has the installer.`, buttons: ['Open the page', 'Later'], defaultId: 0, cancelId: 1 })) === 0) await shell.openExternal(`${REPOSITORY}/releases/latest`);
        return;
      }
      if (!isSigned(bytes!, (await small(SIGNATURE))?.toString('utf8') ?? '', this.key)) throw new Error('The new release is not signed with the key of Genesis Studio. Do not install it by hand before you know why');
      // From here on the person has said yes to something, so they hear how it ends.
      asked = true;
      await this.offer(found);
    } catch (e) { if (asked || /not signed/.test(String(e))) await this.ask({ type: 'warning', message: 'The update check did not work.', detail: `${e instanceof Error ? e.message : String(e)}. Your version stays as it is.` }); } finally { this.busy = false; }
  }
  private async offer(r: Release): Promise<void> {
    const mb = Math.round(r.size / 1e6), answer = await this.ask({ type: 'info', message: `Genesis Studio ${r.version} is there. Download it?`, detail: `You have ${app.getVersion()}. The download has ${mb} MB. You are asked again before it is installed.${r.notes ? `\n\n${r.notes}` : ''}`, buttons: ['Download', 'Later', 'Skip this version'], defaultId: 0, cancelId: 1 });
    if (answer === 2) this.choice = { ...this.choice, skip: r.version };
    if (answer !== 0) return;
    const base = this.folder;
    wipe(base); mkdirSync(base, { recursive: true });
    const path = join(mkdtempSync(join(base, 'new-')), r.file), out = createWriteStream(path, { flags: 'wx' });
    let done = 0;
    const w = this.window(), show = (x: number): void => { if (w && !w.isDestroyed()) w.setProgressBar(x); };
    try {
      // The version stands in the address, so a release that appears in between cannot mix with this one.
      const there = await get(`${REPOSITORY}/releases/download/v${r.version}/${r.file}`, r.size, (b) => { done += b.length; out.write(b); show(done / r.size); });
      out.end(); await once(out, 'close');
      if (!there) throw new Error('The release has no installer');
      if (!(await matches(path, r))) throw new Error('The download is damaged or is not the file that was signed. It was thrown away');
      show(-1);
      if ((await this.ask({ type: 'question', message: `Install ${r.version} now?`, detail: 'The studio closes and comes back with the new version. Your projects, generators, models and renders stay where they are. A film that is not finished may not continue with the new version, so finish it first.', buttons: ['Install', 'Not now'], defaultId: 0, cancelId: 1 })) !== 0 || !(await this.mayQuit())) { wipe(base); return; }
      // It lay on the disk while the person read, so it is looked at once more.
      if (!(await matches(path, r))) throw new Error('The installer changed on the disk. It was not started');
      const child = spawn(path, ['--updated', '--force-run'], { detached: true, stdio: 'ignore' });
      await once(child, 'spawn'); child.unref();
      app.quit();
    } catch (e) { if (!out.closed) { out.destroy(); await once(out, 'close').catch(() => undefined); } wipe(base); throw e; } finally { show(-1); }
  }
}
