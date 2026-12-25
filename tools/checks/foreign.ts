import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { packFiles, unpackFiles } from '../../packages/agent/src/model-files.ts';
import type { SceneDocument } from '../../packages/sdk/src/index.ts';

type Expect = (what: string, ok: boolean, detail?: unknown) => boolean;
interface Inside { genesis: { document: SceneDocument; waiting: boolean; views: { show(v: string): void } } }
const PART = 'made.rippled-drop', PICK = 'input[aria-label="File of a project"]';

/** A person gets a project with code from somebody else, says no, says yes, gives it on, and takes the code out again. `root` is a disposable copy. */
export async function checkForeign(page: Page, root: string, plain: SceneDocument, expect: Expect, look: (name: string) => Promise<void>): Promise<void> {
  const code = /```ts\n(import \{ defineGenerator[\s\S]*?)```/.exec(readFileSync(join(import.meta.dirname, '../../docs/writing-generators.md'), 'utf8'))![1];
  const gift: SceneDocument = { ...plain, name: 'gift', title: 'A gift from Kim', nodes: [...plain.nodes, { id: 'drop', generator: PART, label: 'The drop' }], output: [...plain.output, { node: 'drop', output: 'scene' }] };
  const bytes = (x: string): Uint8Array => new TextEncoder().encode(x), made = (): string[] => readdirSync(join(root, 'packages/library/src/made')).filter((f) => f !== 'index.ts');
  const parts = (): Promise<string[]> => page.evaluate(() => { const g = (window as unknown as Inside).genesis; return g.document.nodes.map((n) => n.generator); });
  const drawn = (): Promise<unknown> => page.waitForFunction(() => (window as unknown as Partial<Inside>).genesis?.waiting === false, null, { timeout: 240_000 });
  const says = async (text: RegExp, seconds = 60): Promise<string> => { const x = page.locator('.notice, [role=status], [role=alert]').filter({ hasText: text }).first(); await x.waitFor({ timeout: seconds * 1000 }).catch(() => undefined); return (await x.count()) ? x.innerText() : ''; };
  const question = page.locator('dialog[open]').filter({ hasText: 'This project brings its own code' }), run = question.getByRole('button', { name: 'Run the code and open' });
  const projects = async (): Promise<void> => { if (!(await page.locator(PICK).count())) await page.getByRole('button', { name: 'Projects', exact: true }).click(); await page.locator(PICK).first().waitFor({ state: 'attached' }); };
  const bring = async (text: string): Promise<void> => { await projects(); await page.locator(PICK).first().setInputFiles({ name: 'gift.genesis', mimeType: 'application/octet-stream', buffer: Buffer.from(packFiles([{ name: 'genesis-project-1.json', bytes: bytes(JSON.stringify(gift)) }, { name: 'code/rippled-drop.ts', bytes: bytes(text) }])) }); };

  await bring(`${'['.repeat(200_000)}${']'.repeat(200_000)}`);
  const refusal = await says(/did not come in/);
  expect('a file that would stop the studio is refused in words, whatever view is in front', refusal.includes('cannot read rippled-drop.ts'), refusal);
  await page.evaluate(() => (window as unknown as Inside).genesis.views.show('picture'));

  await bring(`${code}\nvoid fetch('/genesis/rpc');\n`); await question.waitFor();
  expect('code that reaches out of a picture cannot be run', (await run.isDisabled()) && (await question.innerText()).includes('"fetch"'), await question.innerText());
  await page.keyboard.press('Escape'); await question.waitFor({ state: 'detached' });

  await bring(code); await question.waitFor(); await page.waitForTimeout(500); await look('5-foreign-code');
  const safe = await page.evaluate(() => document.activeElement?.textContent);
  expect('a project with code asks first, and Enter is the safe answer', safe === 'Open without the code' && made().length === 0, [safe, made()]);
  await page.keyboard.press('Enter'); await question.waitFor({ state: 'detached' });
  const without = await says(/open without its code/);
  expect('  a no opens the rest and names what is missing', without.includes('The drop') && !(await parts()).includes(PART) && made().length === 0, [without, await parts(), made()]);

  await bring(code); await question.waitFor();
  const began = Date.now(); await run.click(); await question.waitFor({ state: 'detached', timeout: 240_000 });
  const took = Math.round((Date.now() - began) / 1000), ran = await says(/its code runs in your studio/); await drawn();
  expect(`  a yes runs the code and shows its part, after ${took} s`, ran !== '' && (await parts()).includes(PART) && made().join() === 'rippled-drop.ts', [ran, await parts(), made()]);
  await look('6-code-runs');

  // The project goes on to somebody else.
  await projects();
  await page.locator('.projects li.on').getByRole('button', { name: 'Save as a file' }).click();
  const out = page.locator('dialog[open]').filter({ hasText: 'Whoever gets this file' }); await out.waitFor(); await look('7-goes-out');
  const list = await out.innerText(), [down] = await Promise.all([page.waitForEvent('download'), out.getByRole('button', { name: 'Save the file' }).click()]);
  const names = unpackFiles(new Uint8Array(readFileSync(await down.path())), 65)?.map((f) => f.name) ?? [];
  expect('  the list before "Save the file" names what is in the file', list.includes('rippled-drop.ts') && names.join() === 'genesis-project-1.json,code/rippled-drop.ts', [list, names]);

  // The code goes out again.
  await page.evaluate(() => (window as unknown as Inside).genesis.views.show('library'));
  const start = page.getByRole('button', { name: /^Take out the code of/ }), group = page.getByRole('group', { name: /^Take out the code of/ }), yes = group.getByRole('button', { name: 'Yes, take it out' }), all = group.getByRole('button', { name: 'Take it out all the same' });
  await start.click(); await yes.click(); await group.getByText('The open scene shows').waitFor({ timeout: 20_000 }).catch(() => undefined);
  expect('  the code stays while the open scene shows it', (await group.innerText()).includes('The drop') && made().length === 1, await group.innerText());
  await group.getByRole('button', { name: 'Cancel' }).click();
  await page.locator('select.scene-name').selectOption('calibration'); await page.waitForFunction(() => (window as unknown as Inside).genesis.document.name === 'calibration'); await drawn();
  await start.click(); await yes.click(); await all.waitFor({ timeout: 30_000 }).catch(() => undefined);
  expect('  a project that needs it is named first', (await all.count()) === 1 && made().length === 1, await group.innerText());
  await look('8-taken-out'); await all.click();
  const gone = await says(/no longer runs/); await drawn();
  const known = await page.evaluate(async (id) => (await import('/@id/@genesis/library' as string) as { createLibrary(): { list(): { id: string }[] } }).createLibrary().list().some((g) => g.id === id), PART).catch(String);
  expect('  then it is out, and its text is kept', gone !== '' && made().length === 0 && known === false && readdirSync(join(root, 'packages/library/.removed')).length === 1, [gone, made(), known]);
}
