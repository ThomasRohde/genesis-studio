import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { GenesisError, type Diagnostic } from '@genesis/sdk';
import type { Pages } from '../src/drafts.ts';

/** These tests write into the library, so they work in a disposable copy of the project. Other tests and open windows never see it. */
const box = await vi.hoisted(async () => (await import('../../../tools/lab.ts')).sandbox());
vi.mock('../src/client.ts', async (actual) => ({ ...await actual<object>(), ROOT: box.dir }));
const { writeTried } = await import('../src/drafts.ts');
const { outside } = await import('../src/code-read.ts');
const { bundleTrial, generatorsOf, hashOf, listSource, locate, MADE, madeList, putAside, readSource, removeMade, stopChecker, writeSource } = await import('../src/source.ts');

const ROOT = box.dir, NAME = 'zz-test-drop', FILE = `${MADE}/${NAME}.ts`, LIST = join(ROOT, MADE, 'index.ts');
const example = /```ts\n([\s\S]+?)```/.exec(readFileSync('docs/writing-generators.md', 'utf8').replaceAll('\r\n', '\n'))![1], draft = example.replaceAll('made.rippled-drop', 'made.zz-test-drop').replaceAll('made_drop', 'made_zz_test_drop');
const clean = (): void => { if (existsSync(join(ROOT, FILE))) removeMade(FILE, readSource(FILE).hash); };
afterEach(clean);
afterAll(async () => { stopChecker(); await new Promise((r) => setTimeout(r, 500)); box.remove(); });
const codesOf = async (f: () => unknown): Promise<string[]> => { try { await f(); return []; } catch (e) { return e instanceof GenesisError ? e.diagnostics.map((d) => d.code) : [String(e)]; } };
/** Pages that take new code at once, with answers that a test can choose. */
const pages = (o: Partial<Pages> = {}): Pages => { let n = 0; return { trial: async () => ({ problems: [], alone: [], skipped: [] }), libraries: async () => [++n], errors: async () => [], ...o }; };

describe('the folder for new generators', () => {
  it('has a list that fits its files', () => { expect(readFileSync(LIST, 'utf8').replaceAll('\r\n', '\n')).toBe(madeList()); });
  it('lists a file when it comes and forgets it when it goes', () => {
    const before = readFileSync(LIST, 'utf8'), { hash } = writeSource(FILE, draft, null);
    expect(readFileSync(LIST, 'utf8')).toContain(`export * as zz_test_drop from './${NAME}.ts';`);
    expect(generatorsOf(FILE)).toEqual([{ id: 'made.zz-test-drop', title: 'Rippled drop' }]);
    expect(() => removeMade(FILE, hashOf('other'))).toThrow(/changed on disk/);
    removeMade(FILE, hash);
    expect(existsSync(join(ROOT, FILE))).toBe(false);
    expect(readFileSync(LIST, 'utf8')).toBe(before);
  });
  it.each([
    'scenes/saved/.versions/ocean/20261226-000000111.scene.json',
    'scenes/saved/productions/f-0000000000000001/t-000000000002.json',
    '.genesis/a/kept/window-00000000.json',
    '.genesis/.renders/sequences/000000000001.json',
  ])('does not strand the only remaining copy in %s', async (file) => {
    writeSource(FILE, draft, null);
    const path = join(ROOT, file);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, JSON.stringify({ document: { nodes: [{ generator: 'made.zz-test-drop@1' }] } }));
    try { expect(await codesOf(() => putAside(FILE, false))).toEqual(['source.in-use']); expect(existsSync(join(ROOT, FILE))).toBe(true); }
    finally { rmSync(path); }
  });
  it('keeps a helper imported with double quotes in a different generator', async () => {
    writeSource(FILE, 'export const value = 5;', null);
    const other = `${MADE}/zz-owner.ts`;
    const { hash } = writeSource(other, `export { value } from "./${NAME}.ts";`, null);
    try { expect(await codesOf(() => putAside(FILE, false))).toEqual(['source.in-use']); }
    finally { removeMade(other, hash); }
  });
  it('puts a file aside for the person, unless something uses it', async () => {
    writeSource(FILE, draft, null);
    const saved = join(ROOT, 'scenes/saved'), scene = join(saved, 'zz-test.scene.json'); mkdirSync(saved, { recursive: true }); writeFileSync(scene, '{"nodes":[{"id":"a","generator":"made.zz-test-drop@1"}]}');
    try { expect(await codesOf(() => putAside(FILE, false))).toEqual(['source.in-use']); expect(existsSync(join(ROOT, FILE))).toBe(true); } finally { rmSync(scene); }
    const { movedTo } = putAside(FILE, false);
    expect([existsSync(join(ROOT, FILE)), readFileSync(LIST, 'utf8').includes(NAME), readFileSync(join(ROOT, movedTo), 'utf8')]).toEqual([false, false, draft]);
    expect(listSource().some((f) => f.path.includes('.removed'))).toBe(false);
    // The next one comes in as before.
    removeMade(FILE, writeSource(FILE, draft, null).hash); expect(readFileSync(LIST, 'utf8').replaceAll('\r\n', '\n')).toBe(madeList()); rmSync(join(ROOT, movedTo));
  });
  it('takes no id twice, no odd names, and nobody writes its list', async () => {
    expect(await codesOf(() => writeSource(FILE, draft.replace('made.zz-test-drop', 'implicit.gyroid-orb'), null))).toEqual(['source.id']);
    expect(await codesOf(() => locate(`${MADE}/Big_Name.ts`, 'write'))).toEqual(['source.name']);
    expect(await codesOf(() => locate(`${MADE}/index.ts`, 'write'))).toEqual(['source.list']);
    // A new file elsewhere could not be undone, and a shared project would come without it.
    expect(await codesOf(() => locate('packages/library/src/implicit/zz-test-plan.ts', 'write'))).toEqual(['source.place']);
    expect(locate('packages/library/src/implicit/gyroid.ts', 'write').exists).toBe(true); expect(locate(`${MADE}/zz-test-plan.ts`, 'write').exists).toBe(false);
    expect(await codesOf(() => removeMade('packages/library/src/implicit/gyroid.ts', ''))).toEqual(['source.keep']); expect(await codesOf(() => putAside('packages/library/src/implicit/gyroid.ts', true))).toEqual(['source.keep']);
  });
  it('is bundled with a draft that is not on disk', async () => {
    const r = await bundleTrial(FILE, draft);
    expect('code' in r && r.code).toContain('made.zz-test-drop');
    if ('code' in r) expect(r.map.sources.filter((s) => s === FILE)).toHaveLength(1);
    expect(existsSync(join(ROOT, FILE))).toBe(false);
  });
});

describe('code that leads out of the picture', () => {
  it('is not in the code that we have', () => { expect(listSource().filter((f) => f.writable && !f.path.startsWith('scenes/sound/')).flatMap((f) => outside(f.path, readSource(f.path).text)).map((d) => `${d.path} ${d.message}`)).toEqual([]); });
  it.each([
    [`fetch('/x')`, 'fetch'], [`const w = window;`, 'window'], [`const t = globalThis['fetch'];`, 'globalThis'], [`new Function('return 1')()`, 'Function'], [`[].map.constructor('return 1')()`, 'constructor'],
    [`const f = () => { location.href = 'x'; };`, 'location'], [`const x = import('./a.ts');`, 'import()'], ['const s = `a ${document.title}`;', 'document'], [`const y = { a: localStorage };`, 'localStorage'], [`const n = (self as unknown as { x: 1 }).x;`, 'self'],
  ])('is refused: %s', (text, name) => { expect(outside('a.ts', `\n${text}`)[0]).toMatchObject({ code: 'source.outside-name', message: expect.stringContaining(`"${name}"`), path: expect.stringMatching(/^a\.ts:2:/) }); });
  it.each([
    'interface A { document: string; window: number }', 'const o = { window: 1, open: 2 }; o.window + o.open;', '// fetch\nconst s = "window"; const t = `document`;', 'const f = (open: number, { top }: { top: number }) => open + top;', 'const parent = 1; const x = parent + 1;',
  ])('leaves other uses of the words alone: %s', (text) => { expect(outside('a.ts', text)).toEqual([]); });
});

describe('a draft of an agent', () => {
  it('is written when it passes, and names its generators', async () => {
    const r = await writeTried(FILE, draft, null, pages());
    expect(r).toMatchObject({ path: FILE, hash: hashOf(draft), generators: [{ id: 'made.zz-test-drop', title: 'Rippled drop', new: true }], notes: [] });
    const next = draft.replace('radius: p.float(30', 'radius: p.float(31');
    expect((await writeTried(FILE, next, r.hash, pages())).generators).toEqual([{ id: 'made.zz-test-drop', title: 'Rippled drop', new: false }]);
    expect(await codesOf(() => writeTried(FILE, draft, r.hash, pages()))).toEqual(['source.conflict']);
  });
  it('stays off the disk when its types, its names or its trial are wrong', async () => {
    expect(await codesOf(() => writeTried(FILE, draft.replace('p.float(30,', "p.float('30',"), null, pages()))).toEqual(['source.trial', 'TS2345']);
    expect(await codesOf(() => writeTried(FILE, `${draft}\nfetch('x');\n`, null, pages()))).toEqual(['source.trial', 'source.outside-name']);
    const bad = pages({ trial: async () => ({ problems: [{ severity: 'error', message: 'unresolved value', line: 9, column: 3 }], alone: [], skipped: [] }) });
    await expect(writeTried(FILE, draft, null, bad)).rejects.toMatchObject({ diagnostics: [{ code: 'source.trial' }, { path: `${FILE}:9:3`, message: 'unresolved value' }] });
    expect(existsSync(join(ROOT, FILE))).toBe(false);
  });
  it('is taken back when the open scene breaks', async () => {
    let calls = 0;
    const wrong: Diagnostic = { severity: 'error', code: 'x', message: 'the scene broke' }, breaks = (): Pages => pages({ errors: async () => (calls++ % 2 ? [wrong] : []) });
    expect(await codesOf(() => writeTried(FILE, draft, null, breaks()))).toEqual(['source.trial', 'x']);
    expect(existsSync(join(ROOT, FILE))).toBe(false);
    const { hash } = writeSource(FILE, draft, null);
    expect(await codesOf(() => writeTried(FILE, `${draft}// more\n`, hash, breaks()))).toEqual(['source.trial', 'x']);
    expect(readSource(FILE).hash).toBe(hash);
  });
});
describe('Sound files in an incoming film', () => {
  const read = (text: string) => outside('score.ts', text, ['voice.ts', 'score.ts']);
  it('accepts a sibling of this version of the score and the sound engine', () => {
    expect(read("import { defineStrike } from '@genesis/sound'; export { pulse } from './voice.ts';")).toEqual([]);
  });
  it.each(["import 'node:fs';", "export * from '../other/index.ts';", "import './gone.ts';", 'fetch();', 'import(x)', 'import {'])('refuses %s', (text) => {
    expect(read(text).length).toBeGreaterThan(0);
  });
});
