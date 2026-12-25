import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { freeName, isOurs } from '../src/downloads.ts';

let dir = '';
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'downloads-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('never takes the name of a file that is there or is being written', () => {
  expect(basename(freeName(dir, 'moon.html'))).toBe('moon.html');
  writeFileSync(join(dir, 'moon.html'), ''); expect(basename(freeName(dir, 'moon.html'))).toBe('moon (2).html');
  expect(basename(freeName(dir, 'moon.html', new Set([join(dir, 'moon (2).html').toLowerCase()])))).toBe('moon (3).html');
});
it('takes only files that the studio itself writes, and asks about all others', () => {
  const o = 'http://127.0.0.1:5000', url = `blob:${o}/1`;
  for (const n of ['moon.html', 'a b.genesis']) expect(isOurs(url, n, o)).toBe(true);
  for (const n of ['moon.exe', 'moon.html.lnk', '../moon.html', 'a:b.html', '.html', 'moon']) expect(isOurs(url, n, o)).toBe(false);
  for (const u of ['blob:http://s1.localhost:5000/1', 'blob:http://127.0.0.1:50001/1', 'data:text/html,x', `${o}/x.html`]) expect(isOurs(u, 'moon.html', o)).toBe(false);
});
