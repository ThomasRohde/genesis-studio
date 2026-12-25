import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

const src = resolve('apps/studio/src');

it('new code of the library never reloads the studio window', () => {
  // One importer that does not accept the library is enough for a reload, and the person loses the undo history.
  const importers = readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && f !== 'trial/worker.ts' && !f.startsWith('web/')) // run only inside a bundle, for the sandbox and for a web page
    .map((f) => ({ f, text: readFileSync(join(src, f), 'utf8') })).filter(({ text }) => /^import (?!type).*from '@genesis\/library/m.test(text));
  expect(importers.map((x) => x.f)).toContain('bridge.ts');
  const inWindow = readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('web/'));
  expect(inWindow.filter((f) => /from '[./]*\/web\//.test(readFileSync(join(src, f), 'utf8')))).toEqual([]);
  expect(importers.filter(({ text }) => !text.includes("import.meta.hot.accept('@genesis/library'")).map((x) => x.f)).toEqual([]);
});
