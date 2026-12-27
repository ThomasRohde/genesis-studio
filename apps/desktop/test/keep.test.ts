import { copyFileSync, realpathSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { folder } from '../../../packages/agent/src/recording.ts';
import { parseSettings } from '../../../packages/agent/src/settings.ts';
import { madeList } from '../../../packages/agent/src/source.ts';
import { clashes, hashOf, inside, outside, relist, settle, type Shipped } from '../src/keep.ts';
import { build, current, hostEnv, isCurrent, keepUp, leave, recordOf, removeCopy, shippedIn } from '../src/layout.ts';
import { pack, unpackOne } from '../src/pack.ts';
import { nodeOf, studioOf, type Places } from '../src/place.ts';

let base = '', p: Places;
const write = (file: string, text: string): void => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const read = (file: string): string => readFileSync(file, 'utf8');
const METALS = 'packages/library/src/surface/metals.ts', JELLY = 'packages/library/src/made/jelly.ts', SAVED = 'scenes/saved/mine.scene.json';
/** The Node that unpacks the project. One copy serves all tests, and each program folder has a second name of it. */
const nodes = mkdtempSync(join(tmpdir(), 'genesis-node-')), node = join(nodes, basename(process.execPath));
copyFileSync(process.execPath, node);
afterAll(() => rmSync(nodes, { recursive: true, force: true }));
/** A program folder as the installer leaves it. */
function program(version: string, files: Record<string, string>): void {
  rmSync(p.program, { recursive: true, force: true }); rmSync(join(base, 'project'), { recursive: true, force: true });
  const all: Record<string, string> = { 'package.json': '{}', 'packages/library/src/made/index.ts': 'export {};\n', 'packages/sdk/src/index.ts': version, 'node_modules/three/index.js': version, ...files };
  for (const [f, t] of Object.entries(all)) write(join(base, 'project', f), t);
  for (const d of ['node', 'app']) mkdirSync(join(p.program, d), { recursive: true });
  linkSync(node, join(p.program, 'node', basename(nodeOf(p)))); for (const f of ['pack.ts', 'ready.ts', 'unpack.ts']) copyFileSync(join(import.meta.dirname, '../src', f), join(p.program, 'app', f));
  pack(join(base, 'project'), join(p.program, 'project.pack'));
  const shipped: Shipped = { id: version, version, files: Object.fromEntries(Object.entries(all).filter(([f]) => outside(f) !== null).map(([f, t]) => [f, hashOf(Buffer.from(t))])) };
  write(join(p.program, 'shipped.json'), JSON.stringify(shipped));
}
const inStudio = (f: string): string => join(studioOf(p), f), mine = (f: string): string => join(p.person, f);
const update = async (version: string, files: Record<string, string>, keep = true): Promise<string[]> => { program(version, files); leave(p); const both = clashes(recordOf(p), shippedIn(p.program)); if (both.length) settle({ person: p.person, record: recordOf(p), shipped: shippedIn(p.program) }, both, keep); await build(p); return both; };

beforeEach(async () => { base = mkdtempSync(join(tmpdir(), 'genesis-desktop-')); p = { program: join(base, 'program'), data: join(base, 'data'), person: join(base, 'person') }; mkdirSync(p.data); program('1', { [METALS]: 'brass 1' }); await build(p); });
afterEach(() => { for (const f of [studioOf(p), `${studioOf(p)}.old`, `${studioOf(p)}.new`]) removeCopy(f); rmSync(base, { recursive: true, force: true }); });

describe('names in the two places', () => {
  it('leads there and back', async () => {
    for (const [a, b] of [[SAVED, 'Projects/mine.scene.json'], [JELLY, 'Generators/jelly.ts'], [METALS, `Changed/${METALS}`], ['scenes/new.scene.ts', 'Changed/scenes/new.scene.ts']] as const) { expect(outside(a)).toBe(b); expect(inside(b)).toBe(a); }
  });
  it('leaves out the engine, the list of generators and other kinds of files', async () => {
    for (const f of ['packages/sdk/src/index.ts', 'packages/library/src/made/index.ts', 'scenes/saved/a.exe', 'package.json']) expect(outside(f)).toBeNull();
    for (const f of ['Changed/packages/agent/src/host.ts', 'Changed/scenes/saved/a.scene.json', 'Renders/a.png']) expect(inside(f)).toBeNull();
  });
});
describe('the person keeps', () => {
  it('keeps 1.0.0 settings and existing films when moving to 1.0.1 and permits only the desktop Renders link', async () => {
    await update('1.0.0', {});
    const settings = '.genesis/settings.json';
    write(inStudio(settings), JSON.stringify({ agents: { change: false, picture: false }, updates: false }));
    write(inStudio('out/old.mp4'), 'film');
    await update('1.0.1', {});
    expect(parseSettings(read(inStudio(settings)))).toMatchObject({ agents: { change: false, picture: false }, updates: false });
    expect(read(inStudio('out/old.mp4'))).toBe('film');
    const before = process.env['GENESIS_RENDERS'];
    try {
      process.env['GENESIS_RENDERS'] = hostEnv(p, 'studio', null)['GENESIS_RENDERS']!;
      expect(folder(studioOf(p), 'takes')).toBe(realpathSync(mine('Renders/sound/takes')));
      const link = mine('Renders/sound/versions');
      symlinkSync(p.data, link, 'junction');
      try { expect(() => folder(studioOf(p), 'versions')).toThrow(); } finally { unlinkSync(link); }
    } finally {
      if (before === undefined) delete process.env['GENESIS_RENDERS']; else process.env['GENESIS_RENDERS'] = before;
    }
  });
  it('the time at which a project was saved', async () => {
    const saved = new Date('2026-01-02T03:04:05Z');
    write(inStudio(SAVED), 'scene'); utimesSync(inStudio(SAVED), saved, saved); keepUp(p); await update('2', {});
    expect([mine('Projects/mine.scene.json'), inStudio(SAVED)].map((f) => statSync(f).mtime.toISOString())).toEqual([saved.toISOString(), saved.toISOString()]);
  });
  it('moves a production, its checkpoint, working picture and score together on update', async () => {
    const id = 'f-0123456789abcdef', name = id + '-s-0123456789ab';
    const files = [`scenes/saved/productions/${id}/film.json`, `scenes/saved/productions/${id}/t-000000000001.json`,
      `scenes/saved/${name}.scene.json`, `scenes/sound/${name}/index.ts`];
    for (const f of files) write(inStudio(f), f);
    keepUp(p);
    for (const f of files) expect(read(mine(outside(f)!))).toBe(f);
    write(inStudio(files[3]), 'later score');
    await update('2', {});
    for (const f of files) expect(read(inStudio(f))).toBe(f === files[3] ? 'later score' : f);
  });
  it('projects, generators and changed files through an update, and the engine is replaced as a whole', async () => {
    write(inStudio(SAVED), 'scene'); write(inStudio(JELLY), 'jelly'); write(inStudio(METALS), 'my brass'); keepUp(p);
    expect([read(mine('Projects/mine.scene.json')), read(mine('Generators/jelly.ts')), read(mine(`Changed/${METALS}`))]).toEqual(['scene', 'jelly', 'my brass']);
    expect(await update('2', { [METALS]: 'brass 1' })).toEqual([]);
    expect([read(inStudio(SAVED)), read(inStudio(JELLY)), read(inStudio(METALS)), read(inStudio('packages/sdk/src/index.ts')), read(inStudio('node_modules/three/index.js'))]).toEqual(['scene', 'jelly', 'my brass', '2', '2']);
    expect(read(inStudio('packages/library/src/made/index.ts'))).toContain("export * as jelly from './jelly.ts';");
    expect(isCurrent(p)).toBe(true);
  });
  it('work that was not copied yet when the program ended', async () => { write(inStudio(JELLY), 'late'); await update('2', { [METALS]: 'brass 1' }); expect(read(mine('Generators/jelly.ts'))).toBe('late'); expect(read(inStudio(JELLY))).toBe('late'); });
  it('their file or takes the new one when both changed, and loses neither', async () => {
    write(inStudio(METALS), 'my brass'); keepUp(p);
    expect(await update('2', { [METALS]: 'brass 2' }, true)).toEqual([METALS]); expect(read(inStudio(METALS))).toBe('my brass');
    expect(await update('3', { [METALS]: 'brass 2' })).toEqual([]); // asked once for each change
    expect(await update('4', { [METALS]: 'brass 4' }, false)).toEqual([METALS]); expect(read(inStudio(METALS))).toBe('brass 4');
    const kept = readdirSync(mine('.removed'), { recursive: true }).map(String).find((f) => f.endsWith('.ts'))!; expect(read(mine(join('.removed', kept)))).toBe('my brass');
  });
  it('models and renders when a working copy goes', async () => {
    write(inStudio('out/film.mp4'), 'film'); write(inStudio('models/cup.model'), 'cup'); write(inStudio('.genesis/app/kept.json'), 'kept');
    await update('2', { [METALS]: 'brass 1' });
    expect([read(mine('Renders/film.mp4')), read(mine('Models/cup.model')), read(inStudio('.genesis/app/kept.json'))]).toEqual(['film', 'cup', 'kept']);
  });
  it('a real folder in the place of a link, because the copy is then not removed', async () => {
    unlinkSync(inStudio('out')); write(inStudio('out/film.mp4'), 'film');
    expect(() => removeCopy(studioOf(p))).toThrow(/not a link/); expect(read(inStudio('out/film.mp4'))).toBe('film'); rmSync(inStudio('out'), { recursive: true }); symlinkSync(mine('Renders'), inStudio('out'), 'junction');
  });
});
describe('changes in either place', () => {
  it('takes in files that the person puts into their folder', async () => { write(mine('Projects/gift.scene.json'), 'gift'); write(mine('Generators/gift.ts'), 'code'); keepUp(p); expect(read(inStudio('scenes/saved/gift.scene.json'))).toBe('gift'); expect(read(inStudio('packages/library/src/made/index.ts'))).toContain('gift'); });
  it('a generator that was taken out in the studio stays out after an update, and its code is kept aside', async () => {
    write(inStudio(JELLY), 'jelly'); keepUp(p); rmSync(inStudio(JELLY)); await update('2', {});
    expect([existsSync(inStudio(JELLY)), existsSync(mine('Generators/jelly.ts'))]).toEqual([false, false]);
    const kept = readdirSync(mine('.removed'), { recursive: true }).map(String).find((f) => f.endsWith('.ts'))!; expect(read(mine(join('.removed', kept)))).toBe('jelly');
  });
  it('moves aside what the studio removed', async () => { write(inStudio(JELLY), 'jelly'); keepUp(p); rmSync(inStudio(JELLY)); keepUp(p); expect(existsSync(mine('Generators/jelly.ts'))).toBe(false); expect(readdirSync(mine('.removed/Generators'))).toHaveLength(1); });
  it('removes in the studio what the person removed, and brings the shipped file back', async () => { write(inStudio(JELLY), 'jelly'); write(inStudio(METALS), 'my brass'); keepUp(p); rmSync(mine('Generators/jelly.ts')); rmSync(mine(`Changed/${METALS}`)); keepUp(p); expect(existsSync(inStudio(JELLY))).toBe(false); expect(read(inStudio(METALS))).toBe('brass 1'); });
  it('forgets a change that was taken back', async () => { write(inStudio(METALS), 'my brass'); keepUp(p); write(inStudio(METALS), 'brass 1'); keepUp(p); expect(existsSync(mine(`Changed/${METALS}`))).toBe(false); expect(keepUp(p)).toEqual({ conflicts: [], toPerson: 0, toStudio: 0 }); });
  it('keeps both texts when a file changed in both places', async () => { write(inStudio(SAVED), 'a'); keepUp(p); write(inStudio(SAVED), 'studio'); write(mine('Projects/mine.scene.json'), 'person'); const r = keepUp(p)!; expect(r.conflicts).toHaveLength(1); expect(read(mine(r.conflicts[0]))).toBe('person'); expect(read(mine('Projects/mine.scene.json'))).toBe('studio'); });
  it('does nothing with a copy that was never finished', async () => { rmSync(join(studioOf(p), '.complete.json')); write(mine('Projects/a.scene.json'), 'a'); expect(keepUp(p)).toBeNull(); expect(current(p)).toBeNull(); expect(read(mine('Projects/a.scene.json'))).toBe('a'); });
});
it('takes a damaged copy for no copy, and never for removed files', async () => {
  write(inStudio(JELLY), 'jelly'); keepUp(p);
  rmSync(inStudio('packages/library'), { recursive: true });
  expect(isCurrent(p)).toBe(false); expect(keepUp(p)).toBeNull(); expect(read(mine('Generators/jelly.ts'))).toBe('jelly');
  await build(p); expect(read(inStudio(JELLY))).toBe('jelly');
});
it('refuses a damaged pack', async () => {
  const file = join(p.program, 'project.pack'), bytes = readFileSync(file);
  expect(unpackOne(file, METALS).toString()).toBe('brass 1'); expect(() => unpackOne(file, 'none.ts')).toThrow('did not come');
  writeFileSync(file, bytes.subarray(0, bytes.length - 3)); await expect(build(p)).rejects.toThrow('not complete');
  writeFileSync(file, 'something else'); await expect(build(p)).rejects.toThrow('damaged'); expect(isCurrent(p)).toBe(true);
});
it('takes links away inside a copy and leaves what they lead to', async () => {
  write(join(base, 'target/a.txt'), 'a'); write(join(base, 'copy/deep/b.txt'), 'b');
  symlinkSync(join(base, 'target'), join(base, 'copy/deep/link'), 'junction'); removeCopy(join(base, 'copy'));
  expect(existsSync(join(base, 'copy'))).toBe(false); expect(read(join(base, 'target/a.txt'))).toBe('a');
});
it('writes the list of generators as the host does', async () => { const root = join(import.meta.dirname, '../../..'), here = join(base, 'list'); mkdirSync(join(here, 'packages/library/src/made'), { recursive: true }); for (const f of readdirSync(join(root, 'packages/library/src/made'))) if (f !== 'index.ts') write(join(here, 'packages/library/src/made', f), ''); relist(here); expect(read(join(here, 'packages/library/src/made/index.ts'))).toBe(madeList()); write(join(here, 'packages/library/src/made/glass-jelly.ts'), ''); relist(here); expect(read(join(here, 'packages/library/src/made/index.ts'))).toBe(madeList('packages/library/src/made/glass-jelly.ts')); });
it('finishes unpacking Code and Files before the working copy is ready', async () => {
  const api = 'node_modules/monaco-editor/esm/vs/editor/editor.api.js';
  await update('2', { [api]: 'editor' });
  expect(isCurrent(p)).toBe(true);
  expect(read(inStudio(api))).toBe('editor');
  expect(existsSync(inStudio('.rest'))).toBe(false);
});
it('rebuilds an interrupted 2.0.0 copy even with the same project ID and keeps unsynced work', async () => {
  const api = 'node_modules/monaco-editor/esm/vs/editor/editor.api.js';
  await update('2.0.0', { [api]: 'editor' });
  write(inStudio(SAVED), 'scene');
  write(inStudio('.rest'), '');
  rmSync(inStudio(api), { force: true });
  expect(isCurrent(p)).toBe(false);
  leave(p);
  expect(read(mine('Projects/mine.scene.json'))).toBe('scene');
  await build(p);
  expect(isCurrent(p)).toBe(true);
  expect(read(inStudio(api))).toBe('editor');
  expect(read(inStudio(SAVED))).toBe('scene');
});
