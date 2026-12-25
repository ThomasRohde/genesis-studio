import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createLogger, createServer, type Plugin, type ViteDevServer } from 'vite';
import type { Lab } from './lab/page.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = join(ROOT, '.genesis', 'quality');
const SOURCES = ['apps', 'packages', 'scenes'] as const;
const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

const running = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** A deliberate fault, written into the snapshot only. It proves that a check can fail. */
export interface Patch { readonly file: string; readonly find: string; readonly replace: string }
export interface SnapshotOptions { /** Git revision. Leave it out for the files as they are now. */ readonly rev?: string; readonly patches?: readonly Patch[] }

/**
 * Copies the sources, so that nobody's edits can reload or half-change a page in the middle of a measurement.
 * A revision comes from git, without touching the working tree or the branch.
 */
function snapshot(id: string, { rev, patches = [] }: SnapshotOptions): { dir: string; source: string } {
  const all = join(HOME, 'snapshots'), dir = join(all, id);
  mkdirSync(dir, { recursive: true });
  for (const old of readdirSync(all)) if (!running(Number(old.split('-')[0]))) rmSync(join(all, old), { recursive: true, force: true }); // left by a crash
  let source: string;
  if (rev) {
    const tar = join(HOME, `${id}.tar`);
    git('archive', '--format=tar', '-o', tar, rev, '--', ...SOURCES);
    const r = spawnSync('tar', ['-xf', `../../${id}.tar`], { cwd: dir, encoding: 'utf8' });
    rmSync(tar, { force: true });
    if (r.status !== 0) throw new Error(`cannot unpack ${rev}: ${r.stderr}`);
    source = git('rev-parse', '--short', rev);
  } else {
    for (const s of SOURCES) cpSync(join(ROOT, s), join(dir, s), { recursive: true, filter: (from) => !/[\\/](node_modules|dist)([\\/]|$)/.test(from) });
    const dirty = git('status', '--porcelain', '--', ...SOURCES).split('\n').filter(Boolean).length;
    source = git('rev-parse', '--short', 'HEAD') + (dirty ? ` + ${dirty} changed files` : '');
  }
  cpSync(join(ROOT, 'tools/lab'), join(dir, 'tools/lab'), { recursive: true });
  for (const p of patches) {
    const file = join(dir, p.file), text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    if (text.split(p.find).length !== 2) throw new Error(`the fault for ${p.file} no longer fits: "${p.find.slice(0, 80)}" must occur exactly once`);
    writeFileSync(file, text.replace(p.find, () => p.replace));
  }
  return { dir, source };
}

/** A disposable copy of the whole project with its own dependencies, installed from the lock file. For tests that write into the project. */
export function sandbox(): { dir: string; source: string; installMs: number; remove: () => void } {
  const { dir, source } = snapshot(`${process.pid}-sandbox`, {}), t = performance.now();
  const remove = (): void => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  for (const f of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'vite.config.ts']) cpSync(join(ROOT, f), join(dir, f));
  const r = spawnSync('pnpm install --frozen-lockfile --prefer-offline --ignore-scripts --reporter=append-only', { cwd: dir, encoding: 'utf8', shell: true, windowsHide: true });
  if (r.status !== 0) { remove(); throw new Error(`a clean install from the lock file fails: ${(r.stdout + r.stderr).slice(-800)}`); }
  return { dir, source, installMs: performance.now() - t, remove };
}

type Result<K extends keyof Lab> = Lab[K] extends (...a: never[]) => infer R ? Awaited<R> : never;
type Argument<K extends keyof Lab> = Lab[K] extends (a: infer A) => unknown ? (unknown extends A ? undefined : A) : undefined;

/** Chrome without a window, on the real GPU. */
export function launchChrome(): Promise<Browser> {
  const candidate = process.env['GENESIS_CHROME'];
  return chromium.launch({
    ...(candidate ? { executablePath: candidate } : { channel: 'chrome' }), headless: true,
    args: ['--force-high-performance-gpu', '--use-webgpu-power-preference=force-high-performance', '--enable-webgpu-developer-features', '--enable-dawn-features=allow_unsafe_apis', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
}

/** One browser on the real GPU with one frozen copy of the sources. Independent of the render host. */
export class LabBrowser {
  readonly source: string;
  readonly chrome: string;
  private readonly server: ViteDevServer; private readonly browser: Browser; private readonly page: Page; private readonly dir: string;
  readonly console: string[];
  private constructor(source: string, dir: string, server: ViteDevServer, browser: Browser, page: Page, log: string[]) {
    this.source = source; this.dir = dir; this.server = server; this.browser = browser; this.page = page; this.console = log; this.chrome = browser.version();
  }

  static async open(options: SnapshotOptions = {}): Promise<LabBrowser> {
    const { dir, source } = snapshot(`${process.pid}-${Math.random().toString(36).slice(2, 8)}`, options);
    const alias: { find: RegExp; replacement: string }[] = [];
    for (const n of readdirSync(join(dir, 'packages'))) {
      const manifest = join(dir, 'packages', n, 'package.json');
      if (!existsSync(manifest)) continue;
      const { exports = {} } = JSON.parse(readFileSync(manifest, 'utf8')) as { exports?: Record<string, string> };
      for (const [path, file] of Object.entries(exports)) alias.push({ find: new RegExp(`^@genesis/${n}${path.slice(1)}$`), replacement: join(dir, 'packages', n, file) });
    }
    // The snapshot has no node_modules, so third-party imports resolve as if they came from the original file.
    const here = dir.replaceAll('\\', '/').toLowerCase();
    const dependencies: Plugin = {
      name: 'genesis-lab-dependencies', enforce: 'pre',
      resolveId(id, importer, o) {
        const from = importer?.replaceAll('\\', '/');
        if (!from?.toLowerCase().startsWith(`${here}/`) || /^[./\0]|^[a-z]:|^@genesis\//i.test(id)) return null;
        return this.resolve(id, join(ROOT, from.slice(here.length + 1)), { ...o, skipSelf: true });
      },
    };
    const problems: string[] = [], logger = createLogger('silent');
    logger.error = (m) => { problems.push(stripVTControlCharacters(m)); };
    let server: ViteDevServer | undefined, browser: Browser | undefined;
    try {
      server = await createServer({
        root: dir, configFile: false, customLogger: logger, plugins: [dependencies], cacheDir: join(dir, '.vite'), resolve: { alias },
        optimizeDeps: { entries: ['tools/lab/index.html'] },
        server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [ROOT] } },
      });
      await server.listen();
      browser = await launchChrome();
      const page = await browser.newPage(), log: string[] = [];
      page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.text()); });
      page.setDefaultTimeout(600_000);
      const failed = new Promise<never>((_, no) => {
        page.on('pageerror', (e) => { log.push(e.stack ?? e.message); no(e); });
        page.on('response', (r) => { if (r.status() >= 500) no(new Error(`${new URL(r.url()).pathname} does not load\n${problems.join('\n').slice(0, 800)}`)); });
      });
      failed.catch(() => undefined);
      await page.goto(`http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}/tools/lab/index.html`);
      await Promise.race([page.waitForFunction(() => 'lab' in window, undefined, { timeout: 30_000 }), failed]);
      return new LabBrowser(source, dir, server, browser, page, log);
    } catch (e) {
      await browser?.close(); await server?.close();
      rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }

  async run<K extends keyof Lab>(name: K, argument?: Argument<K>): Promise<Result<K>> {
    return (await this.page.evaluate(({ name, argument }) => ((window as unknown as { lab: Record<string, (a: unknown) => unknown> }).lab[name])(argument), { name: name as string, argument: argument as unknown })) as Result<K>;
  }
  /** Kills the GPU process of this browser only. */
  async crashGpu(): Promise<void> {
    const session = await this.browser.newBrowserCDPSession();
    await session.send('Browser.crashGpuProcess');
    await session.detach();
  }
  async close(): Promise<void> {
    await this.browser.close(); await this.server.close();
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Chrome gave up, as it sometimes does when the GPU or the memory is overloaded. That says nothing about the sources. */
export const browserCrashed = (e: unknown): boolean => e instanceof Error && /Target crashed|Target page, context or browser has been closed/.test(e.message);

export interface GpuLoad { name: string; driver: string; utilisation: number; memoryMiB: number; clockMHz: number; maxClockMHz: number; temperature: number; slowed: string[] }
/** What the GPU is doing now, other programs included. Null without nvidia-smi. */
export function gpuLoad(): GpuLoad | null {
  const r = spawnSync('nvidia-smi', ['--query-gpu=name,driver_version,utilization.gpu,memory.used,clocks.sm,clocks.max.sm,temperature.gpu,clocks_event_reasons.active', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) return null;
  const f = r.stdout.trim().split('\n')[0].split(', '), bits = Number(f[7]);
  const reasons: [number, string][] = [[0x4, 'power cap'], [0x8, 'hardware slowdown'], [0x20, 'software thermal limit'], [0x40, 'hardware thermal limit'], [0x80, 'power brake']];
  return { name: f[0], driver: f[1], utilisation: +f[2], memoryMiB: +f[3], clockMHz: +f[4], maxClockMHz: +f[5], temperature: +f[6], slowed: reasons.filter(([b]) => (bits & b) !== 0).map(([, n]) => n) };
}
export const describeLoad = (l: GpuLoad | null): string => (l ? `${l.utilisation}% busy, ${l.memoryMiB} MiB used, ${l.clockMHz} of ${l.maxClockMHz} MHz, ${l.temperature} °C${l.slowed.length ? `, slowed by ${l.slowed.join(' and ')}` : ''}` : 'unknown');
