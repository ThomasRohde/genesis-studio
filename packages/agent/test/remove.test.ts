import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
it('is what the host and the tools use for whole folders', () => {
  const files = globSync(['packages/*/src/**/*.ts', 'apps/*/src/**/*.ts', 'tools/*.ts']).filter((f) => !f.endsWith('remove.ts'));
  expect(files.length).toBeGreaterThan(50);
  expect(files.filter((f) => /\brm(Sync)?\([^;]*recursive: true/.test(readFileSync(f, 'utf8')))).toEqual([]);
});
