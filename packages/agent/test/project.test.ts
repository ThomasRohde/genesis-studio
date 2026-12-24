import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { Projects } from '../src/project.ts';

const doc = (title: string): SceneDocument => ({ name: 'x', title, nodes: [], shots: [], output: [] }) as unknown as SceneDocument;
const codeOf = (f: () => unknown): string => { try { f(); return 'allowed'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
let root: string, p: Projects;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'genesis-')); p = new Projects(root); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('keeps every earlier version', () => {
  const a = p.save('mine', doc('one'), null), b = p.save('mine', doc('two'), a.hash);
  p.save('mine', doc('three'), b.hash);
  const v = p.versions('mine');
  expect(v.map((x) => x.title)).toEqual(['two', 'one']);
  expect(p.read('mine', v[1].version).document).toMatchObject({ title: 'one', name: 'mine' });
  expect(p.read('mine').document.title).toBe('three');
  expect(p.list()).toMatchObject([{ name: 'mine', title: 'three', versions: 2 }]);
  expect(new Date(v[0].savedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
});
it('makes no version when nothing changed', () => { const a = p.save('mine', doc('one'), null); p.save('mine', doc('one'), a.hash); expect(p.versions('mine')).toEqual([]); });
it('never saves over a change that it has not seen', () => {
  p.save('mine', doc('one'), null);
  expect(codeOf(() => p.save('mine', doc('two'), null))).toBe('project.conflict');
  expect(codeOf(() => p.save('mine', doc('two'), 'old'))).toBe('project.conflict');
  expect(p.read('mine').document.title).toBe('one');
});
it('leaves the scenes in source alone', () => { writeFileSync(join(root, 'machine.scene.ts'), ''); expect(codeOf(() => p.save('machine', doc('x'), null))).toBe('project.name-taken'); });
it('moves removed projects aside, one next to the other', async () => {
  for (const t of ['one', 'two']) { p.save('mine', doc(t), null); p.remove('mine'); await new Promise((r) => setTimeout(r, 5)); }
  expect(p.list()).toEqual([]);
  expect(readdirSync(join(root, 'saved/.removed'))).toHaveLength(2);
  expect(codeOf(() => p.remove('mine'))).toBe('project.unknown');
});
it('refuses names and versions that are paths', () => {
  p.save('mine', doc('one'), null);
  for (const n of ['../x', 'a/b', '', '.versions', 'A']) expect(codeOf(() => p.save(n, doc('x'), null))).toBe('project.name');
  expect(codeOf(() => p.read('mine', '../../mine'))).toBe('project.version');
  expect(existsSync(join(root, 'x.scene.json'))).toBe(false);
});
