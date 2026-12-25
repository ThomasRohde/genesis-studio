import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import { removeFolder } from '../src/remove.ts';

/** Stands for a Node whose recursive removal follows links: by then no link may be left. */
const links = vi.hoisted(() => ({ left: [] as string[] }));
vi.mock('node:fs', async (real) => {
  const fs = await real<typeof import('node:fs')>();
  return { ...fs, rmSync: (dir: string, o: object) => { for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isSymbolicLink()) links.left.push(e.name); fs.rmSync(dir, o); } };
});
it('deletes a folder and nothing behind its links', () => {
  const base = mkdtempSync(join(tmpdir(), 'genesis-remove-')), dir = join(base, 'folder'), mine = join(base, 'mine');
  try {
    mkdirSync(join(dir, 'a/b'), { recursive: true }); mkdirSync(join(mine, 'deep'), { recursive: true }); writeFileSync(join(mine, 'deep/work.txt'), 'work'); writeFileSync(join(dir, 'a/x.txt'), 'x');
    symlinkSync(mine, join(dir, 'a/b/link'), 'junction'); symlinkSync(join(base, 'nowhere'), join(dir, 'dead'), 'junction'); symlinkSync(mine, join(base, 'top'), 'junction');
    removeFolder(dir); removeFolder(join(base, 'top')); removeFolder(join(base, 'never was'));
    expect(links.left).toEqual([]); expect(readdirSync(base)).toEqual(['mine']); expect(readFileSync(join(mine, 'deep/work.txt'), 'utf8')).toBe('work');
  } finally { if (existsSync(base)) rmSync(base, { recursive: true, force: true }); }
});
it('may meet another process that clears the same folder', async () => {
  const base = mkdtempSync(join(tmpdir(), 'genesis-remove-')), mine = join(base, 'mine'), dir = join(base, 'folder');
  try {
    mkdirSync(mine); writeFileSync(join(mine, 'work.txt'), 'work');
    for (let i = 0; i < 200; i++) { mkdirSync(join(dir, `d${i}`), { recursive: true }); symlinkSync(mine, join(dir, `d${i}/link`), 'junction'); }
    const source = `import { removeFolder } from ${JSON.stringify(pathToFileURL(resolve('packages/agent/src/remove.ts')).href)}; removeFolder(process.argv[1]);`;
    const codes = await Promise.all(Array.from({ length: 5 }, () => new Promise<string>((done) => { let err = ''; const c = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', source, dir]); c.stderr.on('data', (d) => { err += String(d); }); c.on('close', (code) => { done(code === 0 ? 'well' : err.slice(0, 400)); }); })));
    expect(codes).toEqual(Array.from({ length: 5 }, () => 'well')); expect(existsSync(dir)).toBe(false); expect(readFileSync(join(mine, 'work.txt'), 'utf8')).toBe('work');
  } finally { rmSync(base, { recursive: true, force: true }); }
});
it('is what the host and the tools use for whole folders', () => {
  const files = globSync(['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts', 'tools/*.ts']).filter((f) => !f.endsWith('remove.ts'));
  expect(files.length).toBeGreaterThan(50);
  expect(files.filter((f) => /\brm(Sync)?\([^;]*recursive: true/.test(readFileSync(f, 'utf8')))).toEqual([]);
});
