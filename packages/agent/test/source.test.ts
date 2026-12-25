import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { GenesisError } from '@genesis/sdk';

/** These tests write into the source folders, so they work in a disposable copy of the project, as in drafts.test.ts. Other tests copy the real folders at the same time. */
const box = await vi.hoisted(async () => (await import('../../../tools/lab.ts')).sandbox());
vi.mock('../src/client.ts', async (actual) => ({ ...await actual<object>(), ROOT: box.dir }));
const { bundleTrial, checkSource, hashOf, listSource, locate, readSource, stopChecker, writeSource } = await import('../src/source.ts');
const ROOT = box.dir;

const codeOf = (f: () => unknown): string => { try { f(); return 'allowed'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
const SCENE = 'scenes/calibration.scene.ts', FILE = 'packages/library/src/implicit/gyroid.ts';
const own = mkdtempSync(join(ROOT, 'packages/library/src/zz-test-')), folder = `packages/library/src/${own.replaceAll('\\', '/').split('/').at(-1)!}`;
afterAll(async () => { stopChecker(); rmSync(own, { recursive: true, force: true }); await new Promise((r) => setTimeout(r, 500)); box.remove(); });

describe('source files', () => {
  it('are listed with the generators that they define', () => {
    const all = listSource();
    expect(all.find((f) => f.path === FILE)).toMatchObject({ writable: true });
    expect(all.find((f) => f.path === FILE)!.generators.length).toBeGreaterThan(0);
    expect(all.some((f) => f.path.includes('.genesis') || f.path.includes('/test/') || f.path.startsWith('packages/agent'))).toBe(false);
    expect(all.find((f) => f.path === 'packages/sdk/src/document.ts')).toMatchObject({ writable: false });
  });
  it.each(['../x.ts', '.genesis/studio/host.json', '.genesis/x.ts', 'scenes/../.genesis/x.ts', 'scenes/.hidden.ts', 'scenes/./calibration.scene.ts', 'scenes\\calibration.scene.ts', 'C:/Windows/x.ts', '/etc/x.ts', 'scenes/calibration.scene.ts:stream', 'scenes/calibration.scene.ts\0', 'package.json', 'packages/agent/src/host.ts', 'vite.config.ts', 'packages/library/test/library.test.ts', 'apps/studio/src/studio.tsx'])('%j cannot be read', (p) => { expect(codeOf(() => locate(p, 'read'))).toBe('source.outside'); });
  it.each(['packages/sdk/src/document.ts', 'scenes/a.test.ts', 'scenes/vite.config.ts', 'packages/library/src/types.d.ts'])('%s cannot be written', (p) => { expect(codeOf(() => locate(p, 'write'))).toBe('source.outside'); });
  it('do not lead out of the folders through a link', () => {
    const target = join(ROOT, 'out/tmp/link-target'); mkdirSync(target, { recursive: true }); writeFileSync(join(target, 'secret.ts'), 'export {};');
    symlinkSync(target, join(own, 'link'), 'junction');
    expect(codeOf(() => readSource(`${folder}/link/secret.ts`))).toBe('source.outside');
    expect(codeOf(() => writeSource(`${folder}/link/new.ts`, '', null))).toBe('source.outside');
  });
  it('are written only over the text that the edit started from', () => {
    const path = `${folder}/draft.ts`, a = writeSource(path, 'export const a = 1;\n', null);
    expect(a.hash).toBe(readSource(path).hash);
    expect(codeOf(() => writeSource(path, 'x', null))).toBe('source.conflict');
    expect(codeOf(() => writeSource(path, 'x', hashOf('other')))).toBe('source.conflict');
    expect(codeOf(() => writeSource(path, 'const w = `return p.x * frame.knob;`;', a.hash))).toBe('source.knob');
    writeSource(path, 'export const a = 2;\n', a.hash);
    expect(readFileSync(join(own, 'draft.ts'), 'utf8')).toBe('export const a = 2;\n');
    expect(codeOf(() => writeSource(path, 'x'.repeat(600_000), readSource(path).hash))).toBe('source.size');
  });
});

describe('drafts', () => {
  const text = readSource(SCENE).text, gyroid = readSource(FILE).text;
  it('are type-checked without touching the disk', async () => {
    expect(await checkSource(SCENE, text)).toEqual([]);
    const bad = await checkSource(SCENE, `${text}\nexport const wrong: number = 'a';\n`);
    expect(bad).toMatchObject([{ severity: 'error', code: 'TS2322', line: text.split('\n').length + 1, column: 14 }]);
    expect(readSource(SCENE).text).toBe(text);
  });
  it('are bundled in the place of the file', async () => {
    const r = await bundleTrial(FILE, gyroid.replace(/summary: '/, "summary: 'a draft that nobody saved "));
    expect('code' in r && r.code).toContain('a draft that nobody saved');
    if (!('code' in r)) throw new Error('no bundle');
    // Twice would mean that the library still uses the file on disk.
    expect(r.map.sources.filter((s) => s === FILE)).toHaveLength(1);
    const summary = /summary: '([^']+)'/.exec(gyroid)![1];
    expect(r.code.split('a draft that nobody saved').length).toBe(r.code.split(summary).length);
  });
  const up = '../../../..';
  it.each([
    ['a file of the host', `import x from '${up}/.genesis/studio/host.json'; console.log(x);`, 'source.import'],
    ['a raw file', `import x from '${up}/package.json?raw'; console.log(x);`, 'source.import'],
    ['a url of a file', `import x from '${up}/AGENTS.md?url'; console.log(x);`, 'source.import'],
    ['the host itself', `import '${up}/packages/agent/src/client.ts';`, 'source.import'],
    ['a dynamic import', `void import('${up}/.genesis/studio/host.json');`, 'source.import'],
    ['a glob', `console.log(import.meta.glob('${up}/.genesis/**', { eager: true, query: '?raw' }));`, 'source.import-meta'],
    ['a url from import.meta', `console.log(new URL('${up}/.genesis/studio/host.json', import /* a */ . // b\n meta.url));`, 'source.import-meta'],
    ['node', `import { readFileSync } from 'node:fs'; readFileSync('x');`, 'source.import'],
    ['the network', `import 'https://example.com/x.js';`, 'source.import'],
    ['a data url', `import 'data:text/javascript,1';`, 'source.import'],
  ])('cannot pull in %s', async (_, line, code) => {
    const r = await bundleTrial(FILE, `${line}\n${gyroid}`);
    expect('diagnostics' in r ? r.diagnostics.map((d) => d.code) : 'bundled').toContain(code);
  });
});
