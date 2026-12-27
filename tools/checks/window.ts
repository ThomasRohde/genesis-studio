import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import type { SceneDocument } from '../../packages/sdk/src/index.ts';
import { launchChrome, sandbox } from '../lab.ts';
import { checkForeign } from './foreign.ts';
import { chooseScene, menu, openScene } from './menus.ts';
import { report, type Report } from './report.ts';

/** Pictures of the window on its way, to look at. */
const LOOK = join(import.meta.dirname, '../../out/quality/window');
/** What the test reads from the page. It changes the scene only as a person does, with the mouse and the keys. */
interface Seen { readonly name: string; readonly waiting: boolean; readonly unsaved: boolean; readonly key: number | undefined; readonly authors: readonly string[]; readonly problems: readonly string[]; readonly notice: string }
interface Inside { genesis?: { document: SceneDocument; waiting: boolean; unsaved: boolean; problems: { message: string }[]; notice: { text: string } | null; engine: { timeline: { entries: { author: string }[] } } } }
const see = (page: Page): Promise<Seen | null> => page.evaluate(() => {
  const g = (window as unknown as Inside).genesis;
  return g ? { name: g.document.name, waiting: g.waiting, unsaved: g.unsaved, key: g.document.nodes.find((n) => n.id === 'light')?.params?.['key'] as number | undefined, authors: g.engine.timeline.entries.map((e) => e.author), problems: g.problems.map((p) => p.message), notice: g.notice?.text ?? '' } : null;
}).catch(() => null); // the page is just loading again

/**
 * The whole way of a person through the studio, in a real window with a real host, together with an agent on the command
 * line. It works in a disposable copy of the project, so it may break and repair source files.
 */
export async function checkWindow(): Promise<Report> {
  const r = report('window'), box = sandbox(), env = { ...process.env, GENESIS_HOST: 'window' };
  const expect = (what: string, ok: boolean, detail: unknown = ''): boolean => { (ok ? r.notes : r.failures).push(ok ? what : `${what}: ${(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)}`); return ok; };
  const cli = (...args: string[]): Promise<{ code: number; out: string; err: string }> => new Promise((done) => {
    execFile(process.execPath, [join(box.dir, 'packages/agent/src/cli.ts'), ...args], { cwd: box.dir, env, timeout: 180_000, windowsHide: true, maxBuffer: 64 << 20 }, (x, out, err) => done({ code: x ? 1 : 0, out, err }));
  });
  const ask = async <T>(...args: string[]): Promise<T> => { const x = await cli(...args); if (x.code !== 0) throw new Error(`genesis ${args.join(' ')} failed: ${x.err.slice(0, 500)}`); return JSON.parse(x.out) as T; };
  const setKey = (key: number) => cli('scene.edit', '--edits', JSON.stringify([{ op: 'set-param', node: 'light', param: 'key', value: key }]));
  const browser = await launchChrome(), context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const breaches = new Set<string>();
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`page rule ${e.effectiveDirective}: ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)));
  context.on('console', (m) => { if (m.text().startsWith('page rule ')) breaches.add(m.text().replace(/#\S+/g, '')); });
  const until = async (page: Page, ok: (s: Seen) => boolean, seconds = 60): Promise<Seen | null> => {
    let s: Seen | null = null;
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((f) => setTimeout(f, 250))) { s = await see(page); if (s && ok(s)) return s; }
    return s;
  };
  const enter = async (address: string): Promise<Page> => { const p = await context.newPage(); p.setDefaultTimeout(60_000); await p.goto(address); await p.waitForSelector('.welcome'); return p; };
  const pictureOf = async (page: Page, name: string): Promise<void> => { await page.screenshot({ path: join(LOOK, `${name}.png`) }).catch(() => undefined); };
  try {
    // Start.
    const status = await ask<{ studio: string; origin: string }>('host.status');
    let page = await enter(status.studio), began = performance.now();
    const cards = await page.locator('.welcome .cards li').count(), pictures = page.locator('.welcome .cards img');
    const took: string[] = [];
    // The installed program brings these pictures. Without them the page draws each one, with breaks for the graphics card: up to two minutes for a scene with a simulation.
    for (const end = Date.now() + 720_000; Date.now() < end && took.length < cards; await page.waitForTimeout(250)) {
      const there = await page.locator('.welcome .cards li:has(img) b').allTextContents(), at = ((performance.now() - began) / 1000).toFixed(0);
      for (const name of there) if (!took.some((x) => x.startsWith(`${name} `))) took.push(`${name} ${at} s`);
    }
    const drawn = await pictures.count();
    expect(`the start page shows ${cards} scenes with a picture each`, cards > 5 && drawn === cards, `${drawn} pictures for ${cards} scenes`);
    r.notes.push(`  the pictures took ${((performance.now() - began) / 1000).toFixed(0)} s the first time: ${took.join(', ')}`);
    await pictureOf(page, '1-start');
    await chooseScene(page, 'Calibration');
    let s = await until(page, (x) => x.name === 'calibration' && !x.waiting);
    expect('a scene opens from the start page and is drawn', s?.name === 'calibration' && !s.waiting && s.problems.length === 0 && (await page.locator('.welcome').count()) === 0, s);

    // The closed Library once queued every portrait ahead of the film preview.
    await page.locator('.dv-tab').filter({ hasText: /^Library$/ }).first().click();
    const shelf = page.locator('.library canvas');
    await shelf.last().scrollIntoViewIfNeeded();
    const painted = (el: Element): boolean => {
      const c = el as HTMLCanvasElement;
      return c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((x) => x !== 0);
    };
    for (const end = Date.now() + 45_000; Date.now() < end && !await shelf.last().evaluate(painted);) await page.waitForTimeout(250);
    expect('the Library draws the visible card and leaves the middle of the shelf alone',
      await shelf.last().evaluate(painted) && !await shelf.nth(Math.floor(await shelf.count() / 2)).evaluate(painted));
    await page.locator('.dv-tab').filter({ hasText: /^Scene$/ }).first().click();

    // An agent works, and the person corrects it.
    expect('an agent sees the scene of the window', (await ask<SceneDocument>('scene.get')).name === 'calibration');
    const worked = await setKey(30);
    s = await until(page, (x) => x.key === 30, 10);
    expect('  its change appears in the window under its name', worked.code === 0 && s?.key === 30 && s.authors.at(-1) !== 'you', worked.err || s);
    await page.locator('.tree button').filter({ hasText: /light/i }).first().click();
    const field = page.getByLabel('Key value', { exact: true });
    await field.fill('22'); await page.evaluate(() => (window as unknown as { genesis: { changed(): void } }).genesis.changed()); await page.waitForTimeout(300);
    expect('  a number that is being typed stays when the panels redraw', (await field.inputValue()) === '22', await field.inputValue());
    await field.fill('22'); await field.press('Enter');
    s = await until(page, (x) => x.key === 22, 10);
    expect('  the person changes the same value', s?.key === 22 && s.authors.at(-1) === 'you', s);
    expect('  the agent cannot undo the step of the person', (await cli('scene.undo')).code === 1 && (await see(page))?.key === 22);
    await menu(page, 'Edit', 'Undo'); await menu(page, 'Edit', 'Undo');
    s = await until(page, (x) => x.key === undefined, 10);
    expect('  the person takes back both steps', s?.key === undefined, s);
    await page.keyboard.press('Alt+e'); await page.keyboard.press('r'); await page.keyboard.press('Enter');
    s = await until(page, (x) => x.key === 30, 10);
    expect('  and brings one again with the keyboard alone, in the menu Edit', s?.key === 30, s);
    await page.getByRole('menuitem', { name: 'File', exact: true }).click(); await pictureOf(page, '1b-menu'); await page.keyboard.press('Escape');
    const bar = await page.locator('.bar button:visible, .bar [role=menuitem]:visible').allInnerTexts();
    expect('  no command of the menus is a button too', !bar.some((x) => /^(Undo|Redo|Save|Projects|Start page)/.test(x)), bar);

    // The same with a task from the Agent view. The test plays the agent, so nothing starts a real one.
    await page.evaluate(() => (window as unknown as { genesis: { views: { show(v: string): void } } }).genesis.views.show('agent'));
    // A change that nobody asked for has opened a round of its own. The person keeps it, and only then gives a task.
    await page.getByRole('button', { name: 'Keep', exact: true }).click(); await page.getByLabel('Task for the agent').waitFor();
    await page.getByLabel('Agent that gets the task').selectOption('myself');
    await page.getByLabel('Task for the agent').fill('Make the picture warmer'); await page.getByRole('button', { name: 'Give task' }).click();
    type Desk = { tasks: { n: number; text: string }[]; notes: { n: number; text: string }[] };
    let desk: Desk = { tasks: [], notes: [] };
    for (const end = Date.now() + 15_000; Date.now() < end && desk.tasks.length === 0; await page.waitForTimeout(500)) desk = await ask<Desk>('work.state');
    expect('a task from the Agent view reaches the agent', desk.tasks[0]?.text === 'Make the picture warmer', desk);
    await ask('work.begin', '--task', String(desk.tasks[0]?.n ?? 1));
    await ask('scene.edit', '--edits', JSON.stringify([{ op: 'set-param', node: 'light', param: 'keyTemperature', value: 3200 }]), '--why', 'Warmer light from above');
    const step = page.locator('.view-agent').getByText('Warmer light from above').first();
    await step.waitFor({ timeout: 15_000 }).catch(() => undefined);
    expect('  its step shows there with the reason', (await step.count()) === 1, await page.locator('.view-agent').innerText().catch(String));
    await page.getByLabel('Tell the agent').fill('Not too orange'); await page.getByRole('button', { name: 'Send' }).click();
    await page.waitForTimeout(1500); desk = await ask<Desk>('work.state');
    expect('  a correction of the person reaches the agent', desk.notes.some((n) => n.text === 'Not too orange'), desk);
    await page.getByRole('button', { name: 'Pause', exact: true }).click(); await page.waitForTimeout(1000);
    const paused = await setKey(33);
    expect('  a pause holds the agent back', paused.code === 1 && (await see(page))?.key === 30, paused.err || paused.out);
    await page.getByRole('button', { name: 'Let it continue' }).click(); await page.waitForTimeout(1000);
    await page.setViewportSize({ width: 1152, height: 720 });
    await ask('work.show', '--says', 'The light from above is warmer now. It leaves the side lights at the original brightness. '.repeat(5));
    await page.getByRole('button', { name: 'Keep', exact: true }).waitFor(); await pictureOf(page, '2-agent');
    // A long answer used to inherit the sound panel's scroll box. Keep was
    // present in the DOM but could only be reached by scrolling a second time.
    const action = page.locator('.agent-decide.review > .actions:last-child');
    const visible = await action.evaluate((e) => {
      const area = e.closest('.agent-log')!, answer = e.parentElement!;
      return e.getBoundingClientRect().bottom <= area.getBoundingClientRect().bottom + 1 &&
        answer.scrollHeight <= answer.clientHeight + 1;
    });
    expect('  the decision stays visible below a long answer on a small screen', visible);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Keep', exact: true }).click(); await page.waitForTimeout(1500);
    const kept = (await ask<SceneDocument>('scene.get')).nodes.find((n) => n.id === 'light')?.params;
    expect('  the person keeps the result', kept?.['keyTemperature'] === 3200 && kept['key'] === 30, kept);

    // The person says in App settings what agents may do.
    const show = (view: string): Promise<void> => page.evaluate((v) => (window as unknown as { genesis: { views: { show(v: string): void } } }).genesis.views.show(v), view);
    await show('app'); const may = page.locator('.app-settings').getByLabel(/^Change scenes and sound/);
    await may.waitFor(); await page.waitForTimeout(500); await pictureOf(page, '2b-app-settings');
    type Look = { views: { inFront: string[] }; scene: string };
    const looked = await ask<Look | { window: Look }>('studio.look'), seen = 'views' in looked ? looked : looked.window;
    expect('App settings opens, and an agent sees that it is in front', JSON.stringify(seen).includes('"app"') || JSON.stringify(seen).includes('App settings'), looked);
    await may.click(); await page.waitForTimeout(1000);
    const held = await setKey(34), itself = await cli('settings.set', '--agents', '{"change":true}');
    expect('  a switch that the person turns off holds the agent back', held.code === 1 && !(await may.isChecked()) && (await see(page))?.key === 30, held.err || held.out);
    expect('  the agent cannot turn it on again', itself.code === 1 && !(await may.isChecked()), itself.err || itself.out);
    await may.click(); await page.waitForTimeout(1000);
    expect('  and back on, the agent may go on', (await setKey(30)).code === 0 && (await may.isChecked()));
    await show('settings');

    // The source changes, breaks and is repaired.
    const file = join(box.dir, 'packages/library/src/implicit/gyroid.ts'), source = readFileSync(file, 'utf8');
    writeFileSync(file, `${source}\n// touched\n`); await page.waitForTimeout(4000);
    s = await until(page, (x) => x.key === 30 && x.unsaved, 20);
    expect('unsaved work survives a change of the source', s?.key === 30 && s.unsaved, s);
    try {
      writeFileSync(file, source.replace(/^export /m, 'export export ')); await page.waitForTimeout(3000);
      // The window may be loading again on its own at the same moment.
      for (let i = 0; i < 3 && (await page.locator('.fatal').count()) === 0; i++) { await page.reload().catch(() => undefined); await page.waitForSelector('.fatal', { timeout: 15_000 }).catch(() => undefined); }
      expect('a window that starts with broken source says so', (await page.locator('.fatal').innerText().catch(() => '')).includes('gyroid.ts'), await page.locator('body').innerText());
    } finally { writeFileSync(file, source); }
    s = await until(page, (x) => x.key === 30 && !x.waiting);
    expect('  and has the unsaved work again after the repair', s?.key === 30 && s.unsaved && (await page.locator('.welcome').count()) === 0, s);

    // The GPU process dies.
    const session = await browser.newBrowserCDPSession(); began = performance.now();
    await session.send('Browser.crashGpuProcess'); await session.detach();
    const since = (): string => ((performance.now() - began) / 1000).toFixed(1);
    await until(page, (x) => x.notice.includes('GPU stopped')); const back = since();
    s = await until(page, (x) => x.notice.includes('GPU stopped') && !x.waiting);
    expect('unsaved work survives a graphics card that stops', s?.key === 30 && s.unsaved && !s.waiting, s);
    r.notes.push(`  the window was back after ${back} s, and its picture after ${since()} s`);

    // A finished picture, and saving.
    await page.getByRole('button', { name: 'Render', exact: true }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.locator('select').nth(1).selectOption('720'); await dialog.getByLabel('Samples value').fill('8'); await dialog.getByLabel('Samples value').press('Enter');
    await dialog.getByRole('button', { name: 'Render still' }).click();
    const shown = page.locator('.renders [aria-label=Finished] li').first();
    await shown.locator('img').waitFor({ timeout: 120_000 }).catch(() => undefined);
    const out = (await shown.count()) ? (await shown.locator('button').getAttribute('title'))?.split('\n')[0] ?? '' : '';
    expect('the window renders a still, and the Renders view shows it', out !== '' && existsSync(join(box.dir, out)) && statSync(join(box.dir, out)).size > 10_000, out || (await page.locator('body').innerText()));
    await pictureOf(page, '3-render');
    await page.keyboard.press('Control+s');
    await page.getByLabel('Title').fill('Brighter key'); await page.getByLabel('Title').press('Enter');
    s = await until(page, (x) => !x.unsaved, 20);
    const saved = join(box.dir, 'scenes/saved/brighter-key.scene.json');
    expect('the scene is saved as a project', s?.name === 'brighter-key' && !s.unsaved && existsSync(saved) && readFileSync(saved, 'utf8').includes('"key": 30'), s);

    // Work that was never saved, and a window that was closed.
    for (let i = 0; i < 3 && s?.key !== 41; i++) { await field.fill('41'); await field.press('Enter'); s = await until(page, (x) => x.key === 41, 3); } await page.waitForTimeout(2500);
    expect('the person goes on after saving', s?.key === 41 && s.unsaved, s);
    await page.close(); page = await enter(status.studio);
    const own = page.locator('.welcome').getByRole('button', { name: /^Brighter key/ });
    await own.waitFor({ timeout: 20_000 }).catch(() => undefined);
    expect('a new window lists the project on its start page', (await own.count()) === 1);
    // A separate notice can offer the agent round left by setKey above.
    const offer = page.locator('.welcome .notice').getByRole('button', { name: 'Open it', exact: true });
    await offer.waitFor({ timeout: 20_000 }).catch(() => undefined);
    await pictureOf(page, '4-again');
    if (expect('  and offers the edits that were not saved', (await offer.count()) === 1, await page.locator('.welcome header').innerText())) {
      await offer.click(); s = await until(page, (x) => x.key === 41, 20);
      expect('  they come back', s?.key === 41 && s.unsaved && (await page.locator('.welcome').count()) === 0, s);
    }

    // A project from somebody else.
    await openScene(page, 'Calibration'); await page.getByRole('button', { name: 'Drop the changes' }).click();
    s = await until(page, (x) => x.name === 'calibration' && !x.waiting);
    expect('another scene opens after a question about the edits', s?.name === 'calibration' && !s.unsaved, s);
    await checkForeign(page, box.dir, await page.evaluate(async () => (await import('/src/scenes.ts' as string) as { findScene(n: string): SceneDocument }).findScene('calibration')), expect, (name) => pictureOf(page, name));
    // Start from home in a fresh window. Changing tools must not move either of the two clocks.
    const film = await enter(status.studio), home = film.locator('.welcome');
    await home.getByLabel('Opening scene').selectOption({ label: 'Calibration' });
    await home.getByLabel('Film title').fill('Window test');
    const guideOffer = home.getByRole('checkbox', { name: 'Show film guide' });
    expect('the film guide is optional', !await guideOffer.isChecked());
    await guideOffer.check();
    await home.getByRole('button', { name: 'Create film' }).click();
    const modes = film.getByRole('navigation', { name: 'Workspace' }), playhead = film.getByLabel('Film playhead');
    await playhead.waitFor();
    const guide = film.locator('.film-guide');
    await guide.getByText('Window test', { exact: true }).waitFor();
    await guide.getByRole('button', { name: 'Score the film' }).press('Enter');
    expect('the film guide reads the actual cut and opens with the keyboard',
      (await guide.innerText()).includes('1 shot · 4 s') && await guide.getByText('Write music', { exact: true }).isVisible());
    const finish = guide.getByRole('button', { name: 'Finish and share' });
    await finish.press('Enter');
    await film.waitForFunction(() => {
      const panel = document.querySelector('.film-guide')?.getBoundingClientRect();
      const heading = document.querySelector('.film-guide .guide-chapter:last-of-type [aria-expanded=true]')?.getBoundingClientRect();
      return panel && heading && heading.top >= panel.top - 1 && heading.bottom <= panel.bottom + 1;
    });
    await film.locator('.cut-screen').focus();
    await film.keyboard.press('Shift+ArrowRight');
    const go = async (name: string) => modes.getByRole('button', { name, exact: true }).click();
    await go('Sound');
    await film.locator('.mixer').waitFor();
    await film.setViewportSize({ width: 760, height: 680 });
    await go('Film');
    await film.locator('.cut-edit').waitFor();
    expect('the cut keeps its own playhead when leaving the mixer in a resized window',
      await playhead.inputValue() === '10' && !(await film.locator('.transport').isVisible()));
    await go('Picture');
    expect('the scene starts at its own time', await film.locator('.transport time').first().textContent() === '00:00:00');
    await go('Film');
    expect('the playhead survives the trip through Picture', await playhead.inputValue() === '10');
    await film.close();

    expect('no view breaks the rules of the page', breaches.size === 0, [...breaches]);

    // The browser keeps the layout and the pictures by address.
    await cli('host.stop', '--force'); await new Promise((f) => setTimeout(f, 2000)); await page.close();
    expect('a new host has the address of the last one', (await ask<{ origin: string }>('host.status')).origin === status.origin);
  } catch (e) {
    const log = join(box.dir, '.genesis/window/host.log');
    for (const p of context.pages()) await pictureOf(p, 'stopped-here');
    r.failures.push(e instanceof Error ? e.message.slice(0, 800) : String(e), ...(existsSync(log) ? [`host log: ${readFileSync(log, 'utf8').slice(-800)}`] : []));
  } finally {
    await browser.close();
    await cli('host.stop', '--force'); await new Promise((f) => setTimeout(f, 1500));
    try { box.remove(); } catch (e) { r.notes.push(`could not remove ${box.dir}: ${String(e)}`); }
  }
  return r;
}
