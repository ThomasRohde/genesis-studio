import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyEdit } from '@genesis/runtime';
import { defineScene, GenesisError, type SceneDocument, type SceneEdit } from '@genesis/sdk';

/** Files of the project, in memory. */
const files = vi.hoisted(() => new Map<string, string>());
vi.mock('../src/source.ts', async () => {
  const { createHash } = await import('node:crypto'), hashOf = (t: string): string => createHash('sha256').update(t).digest('hex').slice(0, 16);
  const readSource = (path: string): object => { const text = files.get(path); if (text === undefined) throw new Error(`no file ${path}`); return { path, text, hash: hashOf(text), writable: true }; };
  return { hashOf, readSource, writeSource: (path: string, text: string): object => { files.set(path, text); return { path, hash: hashOf(text) }; } };
});
const { WorkDesk } = await import('../src/work.ts'), { hashOf } = await import('../src/source.ts'), { plainEdits } = await import('../src/work-changes.ts');

const GLASS = 'packages/library/src/made/glass.ts', METAL = 'packages/library/src/surface/metals.ts';
let protect: ((path: string, ids: readonly string[], remove: boolean) => Promise<void>) | undefined;
let dir: string, now: SceneDocument, desk: InstanceType<typeof WorkDesk>, order: string[];
const code = async (p: Promise<unknown>): Promise<string> => { try { await p; return 'accepted'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
const edit = (edits: SceneEdit[]): Promise<unknown> => desk.around('scene.edit', { edits, why: 'For the picture' }, 'a', 'w', async () => { now = plainEdits(edits).reduce(applyEdit, now); });
const write = (path: string, text: string, generators = [{ id: 'made.glass', title: 'Glass jellyfish', new: true }]): Promise<unknown> => desk.around('source.write', { path, text, base: files.has(path) ? hashOf(files.get(path)!) : null, why: 'A body of glass' }, 'a', 'w', async () => { files.set(path, text); return { path, hash: hashOf(text), generators }; });
const jelly: SceneEdit = { op: 'add-node', value: { id: 'jelly', generator: 'made.glass@1' } };

beforeEach(async () => {
  protect = undefined;
  dir = mkdtempSync(join(tmpdir(), 'genesis-code-')); files.clear(); files.set(METAL, 'old metal'); order = [];
  now = defineScene({ name: 'desk', title: 'Desk', seed: 1, duration: 4, fps: 24, loop: true, nodes: [{ id: 'cam', generator: 'camera.orbit@1' }], output: [], shots: [{ id: 'main', start: 0, end: 4, camera: { node: 'cam', output: 'camera' } }] });
  desk = new WorkDesk(dir, {
    scene: async () => ({ document: now, project: null, clean: null, unsaved: false }), tried: async (_w, edits) => plainEdits(edits).reduce(applyEdit, now),
    edit: async (_w, edits) => { order.push('scene'); now = plainEdits(edits).reduce(applyEdit, now); }, open: async (_w, s) => { now = s.document; }, changed: () => undefined,
    checkCode: async (path, ids, remove) => { await protect?.(path, ids, remove); },
    remove: (path) => { order.push(`remove ${path}`); files.delete(path); },
  }, dir);
  await desk.begin({ words: 'A jellyfish of glass' }, 'w');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('keeps the code of a step, before and after', async () => {
  await write(METAL, 'new metal'); await write(GLASS, 'glass 1');
  expect([desk.code(1), desk.code(2)]).toEqual([{ path: METAL, before: 'old metal', after: 'new metal' }, { path: GLASS, before: null, after: 'glass 1' }]);
  expect(desk.view().steps[1]).toMatchObject({ kind: 'source', generators: [{ title: 'Glass jellyfish', new: true }] });
});
it('takes a new generator back, but not while the scene uses it', async () => {
  await write(GLASS, 'glass 1'); await edit([jelly]);
  expect(await code(desk.takeBack(1, 'you'))).toBe('work.in-use'); expect(files.has(GLASS)).toBe(true);
  await desk.takeBack(2, 'you'); await desk.takeBack(1, 'you'); expect(files.has(GLASS)).toBe(false);
});
it('undoes a round: first the scene, then the code, through every version', async () => {
  await write(GLASS, 'glass 1'); await edit([jelly]); await write(GLASS, 'glass 2', [{ id: 'made.glass', title: 'Glass jellyfish', new: false }]); await write(METAL, 'new metal', []);
  await expect(desk.takeBack(1, 'you')).rejects.toThrow('the code of "Glass jellyfish" changed again after step 1');
  const before = await desk.decide(false);
  expect(before).toEqual({ verdict: 'undone', left: [] }); expect([...files]).toEqual([[METAL, 'old metal']]);
  expect(order).toEqual(['scene', `remove ${GLASS}`]); expect(now.nodes).toHaveLength(1);
});
it('leaves a file that the person changed, or that the scene still needs because of the person', async () => {
  await write(METAL, 'new metal', []); files.set(METAL, 'metal of the person');
  await write(GLASS, 'glass 1'); await edit([jelly]);
  now = applyEdit(now, { op: 'set-param', node: 'jelly', param: 'size', value: 3 }); desk.mine([{ place: 'jelly.size', name: 'jelly, size', now: '3' }], true, 'w');
  expect(await desk.decide(false)).toEqual({ verdict: 'undone', left: [GLASS, METAL], whyLeft: { [GLASS]: 'the scene uses this generator in jelly' } });
  expect(desk.view().past.at(-1)?.left).toEqual([GLASS, METAL]);
  expect([files.get(METAL), files.has(GLASS), now.nodes.length]).toEqual(['metal of the person', true, 2]);
});
it('counts drafts that did not work, until one does', async () => {
  const bad = (): Promise<string> => code(desk.around('source.write', { path: GLASS, text: 'x', base: null }, 'a', 'w', async () => { throw new GenesisError([{ severity: 'error', code: 'source.trial', message: 'the draft does not work' }, { severity: 'error', code: 'wgsl', message: 'unknown name "foo"' }]); }));
  expect([await bad(), await bad()]).toEqual(['source.trial', 'source.trial']);
  expect(desk.view()).toMatchObject({ steps: [], draft: { path: GLASS, tries: 2, problem: 'unknown name "foo"' } });
  await write(GLASS, 'glass 1'); expect(desk.view().draft).toBeNull();
});
it('has code in the round that an agent writes from another window', async () => {
  await desk.around('source.write', { path: GLASS, text: 'glass 1', base: null, why: 'A body' }, 'a', 'other', async () => { files.set(GLASS, 'glass 1'); return { path: GLASS, hash: hashOf('glass 1') }; });
  expect(desk.view().steps).toMatchObject([{ kind: 'source', path: GLASS }]);
});
it.each([true, false])('keeps new generators used elsewhere when reversing a step or round (new file %s)', async (fresh) => {
  if (!fresh) files.set(GLASS, 'another generator');
  await write(GLASS, 'glass');
  const called: unknown[] = [];
  protect = async (...args) => { called.push(args); throw new Error('in another film'); };
  await expect(desk.takeBack(1, 'you')).rejects.toThrow('in another film');
  expect(desk.view().steps[0]).toMatchObject({ state: 'done' });
  expect(await desk.decide(false)).toMatchObject({ left: [GLASS] });
  expect(desk.view().past.at(-1)?.left).toEqual([GLASS]);
  expect(files.get(GLASS)).toBe('glass');
  expect(called).toEqual([[GLASS, ['made.glass'], fresh], [GLASS, ['made.glass'], fresh]]);
});
it('checks pause again after waiting for other windows', async () => {
  await write(GLASS, 'glass');
  protect = async () => { desk.pause(true); };
  expect(await code(desk.takeBack(1, 'a'))).toBe('work.paused');
  expect(files.has(GLASS)).toBe(true);
});
it('keeps the dependency explanation with the history', async () => {
  await write(GLASS, 'glass');
  const message = 'a saved take needs glass.ts';
  protect = async () => { throw new GenesisError([{ severity: 'error', code: 'source.in-use', message }]); };
  expect(await desk.decide(false)).toMatchObject({ whyLeft: { [GLASS]: message } });
  expect(desk.view().past.at(-1)?.whyLeft?.[GLASS]).toBe(message);
});
it.each([true, false])('keeps the final version when a different scene needs a later draft (new module %s)', async (fresh) => {
  if (!fresh) files.set(GLASS, 'another generator');
  await write(GLASS, 'first draft');
  await write(METAL, 'more metal', []);
  await write(GLASS, 'has flutes', [{ id: 'made.glass', title: 'Fluted lens', new: false }]);
  const seen: string[] = [];
  protect = async (path, added, remove) => {
    if (path === GLASS && added.includes('made.glass') && remove === fresh) {
      seen.push(files.get(path)!);
      throw new GenesisError([{ severity: 'error', code: 'source.in-use', message: 'another film needs glass.ts' }]);
    }
  };
  expect(await desk.decide(false)).toMatchObject({ left: [GLASS] });
  expect([files.get(GLASS), files.get(METAL), ...seen]).toEqual(['has flutes', 'old metal', 'has flutes']);
});
it('does not undo through a manual change between two writes', async () => {
  await write(GLASS, 'first draft');
  files.set(GLASS, 'a version by the person');
  await write(GLASS, 'latest', [{ id: 'made.glass', title: 'Fluted lens', new: false }]);
  expect(await desk.decide(false)).toMatchObject({ left: [GLASS] });
  expect(files.get(GLASS)).toBe('latest');
});
