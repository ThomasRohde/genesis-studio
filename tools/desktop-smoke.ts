/** Exercise the packaged Windows app without using the installed program or its folders.
 * Run after building the folder or installer. All edits go through the window. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, type Browser, type Page } from 'playwright-core';
import { removeFolder } from '../packages/agent/src/remove.ts';
import { buildInputs } from '../apps/desktop/build/inputs.ts';
import { Host } from '../apps/desktop/src/host.ts';
import { build, isCurrent, tools } from '../apps/desktop/src/layout.ts';
import { READY } from '../apps/desktop/src/ready.ts';
import { chooseScene } from './checks/menus.ts';
import { inspectMovie } from './screening.ts';

const root = join(import.meta.dirname, '..'), out = join(root, 'out');
const program = join(out, 'installer/release/win-unpacked'), exe = join(program, 'Genesis Studio.exe');
const version = (file: string): string => JSON.parse(readFileSync(file, 'utf8')).version;
if (process.platform !== 'win32' || !existsSync(exe)) throw new Error('Build the Windows folder from apps/desktop first.');
const expected = version(join(root, 'package.json'));
const resources = join(program, 'resources/studio');
const shipped = JSON.parse(readFileSync(join(resources, 'shipped.json'), 'utf8'));
assert.equal(shipped.version, expected, 'Rebuild the Windows folder.');
const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0');
assert.equal(shipped.inputs, buildInputs(root, paths), 'Sources changed. Stage any new inputs and rebuild the Windows folder.');
console.log(`Desktop build ${shipped.id} from ${shipped.inputs}`);

const dir = mkdtempSync(join(out, 'desktop-check-')), data = join(dir, 'data'), person = join(dir, 'person');
mkdirSync(join(data, 'state'), { recursive: true });
writeFileSync(join(data, 'state/settings.json'), JSON.stringify({ updates: false, agents: { bring: false, record: false }, ask: true }));

async function launch(check: (page: Page) => Promise<void>): Promise<void> {
  const started = Date.now();
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GENESIS_/i.test(name)));
  const child = spawn(exe, ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0'], {
    cwd: dir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...env, GENESIS_APP_DATA: data, GENESIS_APP_FOLDER: person, GENESIS_RENDERS: join(person, 'Renders') },
  });
  let address = '', startup = '', problem: Error | undefined, failed: Error | undefined, browser: Browser | undefined, page: Page | undefined;
  const closed = new Promise<number | null>((resolve) => child.once('close', resolve));
  child.on('error', (e) => { failed = e; });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    if (address) return;
    startup = (startup + chunk).slice(-4096);
    // Connect only to the loopback address announced by our own process.
    address = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-f-]+)\s/i.exec(startup)?.[1] ?? '';
  });
  try {
    while (!address && !failed && child.exitCode === null && Date.now() - started < 30000) await wait(100);
    if (failed) throw failed;
    assert.ok(address, 'The test window did not start.');
    browser = await chromium.connectOverCDP(address, { timeout: 20000 });
    while (!page && browser.isConnected() && Date.now() - started < 120000) {
      page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('http://127.0.0.1:'));
      if (!page) await wait(250);
    }
    assert.ok(page, 'The Studio page did not open.');
    page.setDefaultTimeout(45000);
    await page.setViewportSize({ width: 1360, height: 850 });
    await page.locator('.welcome .cards b').first().waitFor();
    assert.ok(await page.evaluate(() => !!window.genesisApp));
    const working = JSON.parse(readFileSync(join(data, 'studio/.complete.json'), 'utf8'));
    assert.equal(working.version, expected);
    assert.equal(working.id, shipped.id);
    console.log(`Desktop ${expected} ready in ${Date.now() - started} ms`);
    await check(page);
  } catch (e) {
    await page?.screenshot({ path: join(dir, 'stopped.png'), timeout: 5000 }).catch(() => undefined);
    problem = e instanceof Error ? e : new Error(String(e));
  } finally {
    await page?.close({ runBeforeUnload: true }).catch(() => undefined);
    await browser?.close().catch(() => undefined);
    if (await Promise.race([closed, wait(30000, 'timeout', { ref: false })]) === 'timeout') {
      const faults: Error[] = problem ? [problem] : [];
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        try {
          // Scope the fallback to this launch and its descendants. Never stop programs by image name.
          execFileSync(join(process.env['SystemRoot']!, 'System32/taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'],
            { windowsHide: true, timeout: 15000, stdio: 'pipe' });
        } catch (e) { faults.push(e instanceof Error ? e : new Error(String(e))); }
      }
      // The short-lived CLI detaches the render host. It can outlive the window's process tree.
      try { await new Host({ program: resources, data, person }, exe).stop(); }
      catch (e) { faults.push(e instanceof Error ? e : new Error(String(e))); }
      const stillOpen = await Promise.race([closed, wait(10000, 'timeout', { ref: false })]) === 'timeout';
      const reason = stillOpen ? 'The test program may still be open.' : 'The test program did not quit on time.';
      throw new AggregateError(faults, problem ? `${problem.message}\n${reason}` : reason);
    }
  }
  if (problem) throw problem;
  assert.equal(await closed, 0, 'Studio quit unexpectedly.');
}

async function editor(p: Page, delayScan = false): Promise<void> {
  await chooseScene(p, 'Quiet figure');
  // On restart hold a real shader read until the person has chosen a file.
  const scan = Promise.withResolvers<void>(), shader = 'packages/library/src/interior/curtain.ts';
  let held = false;
  if (delayScan) await p.route('**/genesis/rpc', async (route) => {
    const call = route.request().postDataJSON();
    if (call.method === 'source.read' && call.params.path === shader) { held = true; await scan.promise; }
    await route.continue();
  });
  const search = p.getByLabel('Find a file', { exact: true }), selected = 'scenes/quiet-figure.scene.ts';
  const lines = p.locator('.monaco-editor .view-lines');
  try {
    await p.getByRole('menuitem', { name: 'View', exact: true }).click();
    // The Code layout precedes the individual Code view. It opens both Files and Code.
    await p.getByRole('menu', { name: 'View' }).getByText('Code', { exact: true }).first().click();
    await search.fill('quiet-figure.scene.ts');
    await p.locator(`.files-list button[title="${selected}"]`).click();
    await lines.filter({ hasText: 'defineScene' }).waitFor();
    if (delayScan) {
      assert.ok(held, 'The scan must still be waiting when the file opens.');
      // The editor refreshes its current file after startup finishes. The shader label alone can appear before that.
      const refresh = p.waitForRequest((request) => request.url().endsWith('/genesis/rpc') && request.postDataJSON().method === 'source.read');
      scan.resolve();
      const request = await refresh;
      assert.equal(request.postDataJSON().params.path, selected);
      assert.ok((await request.response())?.ok());
    }
  } finally { scan.resolve(); }
  await search.fill('curtain.ts');
  await p.locator(`.files-list button[title="${shader}"] small`).filter({ hasText: 'WGSL' }).waitFor();
  assert.match(await lines.innerText(), /quiet-figure/);
  await p.locator('.explain').waitFor();
  assert.equal(await p.getByRole('tab', { name: 'quiet-figure.scene.ts', exact: true }).getAttribute('aria-selected'), 'true');
  assert.equal(await p.getByText('This view did not load', { exact: true }).count(), 0);
  console.log('Read Quiet figure through Files and Code.');
}

/** Simulate a cache miss before the first host starts, even on a machine that can use the prebuilt cache. */
async function coldEditor(): Promise<void> {
  const places = { program: resources, data, person };
  await build(places);
  tools(places);
  renameSync(join(data, 'studio', READY), join(dir, 'prebuilt'));
  assert.ok(isCurrent(places), 'Starting the app must not replace the missing cache with a prebuilt one.');
  await launch(editor);
  await launch((p) => editor(p, true));
}

async function film(): Promise<void> {
  const title = 'Three seconds of glass';
  await launch(async (p) => {
    const home = p.locator('.welcome');
    await home.getByLabel('Opening scene').selectOption({ label: 'Calibration' });
    await home.getByLabel('Film title').fill(title);
    await home.getByLabel('Show film guide').check();
    await home.getByRole('button', { name: 'Create film', exact: true }).click();
    const length = p.getByLabel('Frames in frames', { exact: true });
    await length.fill('72'); await length.press('Enter');
    await p.locator('.film-guide').getByText('1 shot · 3 s · 24 fps').waitFor();
    const press = async (name: string) => p.getByRole('button', { name, exact: true }).click();
    await press('Soundtrack');
    await press('Write music');
    await press('Add to film');
    await p.locator('.mixer').getByText('Edit notes · 4').waitFor();
    await press('Export film');
    const form = p.locator('.film-question');
    await form.getByLabel('Preset').selectOption({ label: 'Quick review' });
    await form.getByLabel('Width').selectOption('480');
    await form.getByRole('button', { name: 'Add to queue' }).click();
    await p.locator('.renders .shots button').filter({ hasText: title }).click({ timeout: 240000 });
    await press('Verify film');
    await p.getByText('File matches manifest', { exact: true }).waitFor();
    await p.getByText('The saved production matches this cut.', { exact: true }).waitFor();
    await p.screenshot({ path: join(dir, 'film.png') });
    const films = join(person, 'Renders', 'films');
    const movies = readdirSync(films).filter((file) => file.endsWith('.mp4'));
    assert.equal(movies.length, 1, 'Expected one finished film.');
    inspectMovie(join(resources, 'ffmpeg'), join(films, movies[0]));
    console.log('Verified the cut. Decoded 72 frames at 480 × 270 and three seconds of stereo piano.');
  });
  await launch(async (p) => {
    await p.locator('.recent button').filter({ hasText: title }).click();
    assert.equal(await p.getByLabel('Frames in frames', { exact: true }).inputValue(), '72');
    await p.getByRole('button', { name: 'Soundtrack', exact: true }).click();
    await p.locator('.mixer').getByText('Edit notes · 4').waitFor();
    console.log('Reopened with the same timing and piano part.');
  });
}

try {
  if (process.argv.includes('--cold-editor')) await coldEditor();
  else await film();
} catch (e) {
  console.error('Kept the failed check in', dir);
  throw e;
}
// The working copy contains junctions. Never follow them on cleanup.
removeFolder(dir, 20);
