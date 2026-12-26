import { existsSync, mkdirSync, readFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { Kept } from '../src/kept.ts';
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
function score(name: string): string {
  const folder = join(root, 'sound', name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'index.ts'), "export { default } from './bell.ts';");
  writeFileSync(join(folder, 'bell.ts'), 'export default { level: 1 };');
  return folder;
}
it('Save As gives each project its own sound source and preserves edits when saving again', () => {
  const source = score('x');
  const a = p.save('mine', doc('one'), null);
  const own = join(root, 'sound/mine/bell.ts');
  expect(readFileSync(own, 'utf8')).toBe('export default { level: 1 };');
  writeFileSync(own, 'export default { level: 0 };');
  p.save('mine', { ...p.read('mine').document, title: 'renamed' }, a.hash);
  p.save('another', p.read('mine').document, null);
  expect(readFileSync(join(root, 'sound/another/bell.ts'), 'utf8')).toBe('export default { level: 0 };');
  expect(readFileSync(join(source, 'bell.ts'), 'utf8')).toBe('export default { level: 1 };');
  expect(p.read('mine').document.title).toBe('renamed');
  expect(p.versions('mine')).toHaveLength(1);
});
it('does not replace other sound or borrow local code when bringing in a project', () => {
  score('x'); score('taken');
  expect(codeOf(() => p.save('taken', doc('one'), null))).toBe('project.sound-taken');
  expect(p.has('taken')).toBe(false);
  expect(p.add('taken', doc('foreign'))).toBe('taken-2');
  expect(existsSync(join(root, 'sound/taken-2'))).toBe(false);
  p.save('silent', { ...doc('quiet'), name: 'blank' }, null);
  expect(existsSync(join(root, 'sound/silent'))).toBe(false);
});
it('does not publish a new project if its score cannot be copied completely', () => {
  mkdirSync(join(score('x'), 'nested'));
  expect(codeOf(() => p.save('mine', doc('one'), null))).toBe('project.sound-files');
  expect(p.list()).toEqual([]);
  expect(existsSync(join(root, 'sound/mine'))).toBe(false);
});
it('recovers the save target, clean state and optimistic lock and still reads legacy copies', () => {
  const d = doc('mine'), file = p.save('mine', d, null), clean = p.read('mine').document;
  const start = { document: { ...clean, title: 'work' }, project: { name: 'mine', hash: file.hash }, clean, unsaved: true };
  const old = new Kept(join(root, 'kept'));
  old.putStart('window-14', start); old.put('window-19', d);
  for (let i = 0; i < 53; ++i) old.put(`agent-${i}`, d);
  const reopened = new Kept(join(root, 'kept'));
  expect(reopened.start('window-19')).toMatchObject({ document: d, project: null, unsaved: true });
  const a = reopened.start('window-14');
  expect(a).toEqual(start);
  p.save('mine', { ...clean, title: 'Another window' }, file.hash);
  expect(codeOf(() => p.save('mine', a.document, a.project!.hash))).toBe('project.conflict');
});
it('recovers a legacy score explicitly and only for the project that was checked', () => {
  const a = p.save('mine', doc('old'), null);
  score('x');
  expect(codeOf(() => p.attach('mine', '../x', a.hash))).toBe('project.no-score');
  expect(codeOf(() => p.attach('mine', 'x', 'old'))).toBe('project.conflict');
  p.attach('mine', 'x', a.hash);
  expect(readFileSync(join(root, 'sound/mine/bell.ts'), 'utf8')).toBe('export default { level: 1 };');
  expect(codeOf(() => p.attach('mine', 'x', a.hash))).toBe('project.sound-taken');
});
it('allows a new scene to keep its own score without copying it, including after removal', () => {
  score('x');
  p.save('x', doc('one'), null);
  p.remove('x'); p.save('x', doc('two'), null);
  expect(p.read('x').document.title).toBe('two');
  expect(existsSync(join(root, 'sound/x/index.ts'))).toBe(true);
});

const fault = vi.hoisted(() => ({ target: '' }));
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return { ...fs, renameSync: (...args: Parameters<typeof fs.renameSync>) => {
    if (args[1] === fault.target) throw Error('locked');
    return fs.renameSync(...args);
  } };
});
it('rolls back a copied score if the scene file cannot be published, so Save As can retry', () => {
  score('x');
  fault.target = join(root, 'saved/mine.scene.json');
  try { expect(() => p.save('mine', doc('one'), null)).toThrow('locked'); }
  finally { fault.target = ''; }
  expect(existsSync(join(root, 'sound/mine'))).toBe(false);
  expect(existsSync(join(root, 'sound/x/index.ts'))).toBe(true);
  p.save('mine', doc('one'), null);
  expect(p.has('mine')).toBe(true);
});
