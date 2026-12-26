import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { type SceneDocument } from '@genesis/sdk';
import { removeFolder } from '../src/remove.ts';
import { Projects } from '../src/project.ts';
import { Productions } from '../src/productions.ts';
import { Share, type Studio, type Window } from '../src/share.ts';
import { packFiles, unpackFiles } from '../src/model-files.ts';

let root: string;
beforeEach(() => { mkdirSync('out', { recursive: true }); root = mkdtempSync('out/test-production-'); });
afterEach(() => removeFolder(root));
const watch = findScene('perpetual-machine'), room = findScene('calibration');
const show: Window = { known: async (document) => ({ document, left: [] }), write: async () => { throw Error('unexpected generator'); }, takeBack: () => undefined };
function setup(folder: string) {
  const scenes = join(root, folder, 'scenes'), projects = new Projects(scenes);
  const input: Studio = {
    made: 'packages/library/src/made', text: () => null, generators: () => [], read: async () => [], model: () => null,
    addModel: () => { throw Error('unexpected model'); },
    scene: (name) => projects.read(name).document, save: (name, d) => projects.add(name, d),
  };
  const films = new Productions(scenes, projects, input), share = new Share(input, Date.now, films);
  const score = (name: string) => join(scenes, 'sound', name, 'index.ts');
  mkdirSync(join(scenes, 'sound', watch.name), { recursive: true });
  writeFileSync(score(watch.name), '// score one');
  return { films, projects, share, score, scenes };
}

it('keeps stable identities through rename, undo, redo, restart and independent duplication', () => {
  const { films, projects, score } = setup('home');
  const a = films.create('A world inside', [watch, room]), name = a.scenes[0].name;
  expect(a.scenes[0].shots.map((s) => s.id)).toEqual(watch.shots.map((s) => s.id));
  expect(a.scenes[0].score).toEqual(['index.ts']);
  const b = films.edit(a.id, a.base, { op: 'title', title: 'The clock' });
  expect(b.scenes[0].id).toBe(a.scenes[0].id);
  expect(films.edit(b.id, b.base, { op: 'undo' }).title).toBe('A world inside');
  const c = setup('home').films.read(a.id);
  const d = films.edit(c.id, c.base, { op: 'redo' });
  expect(d.title).toBe('The clock');
  const e = films.copy(d.id, d.base, 'Another clock');
  expect(e.id).not.toBe(a.id);
  expect(e.scenes[0].name).not.toBe(name);
  writeFileSync(score(name), '// new');
  expect(readFileSync(score(e.scenes[0].name), 'utf8')).toBe('// score one');
  expect(readFileSync(score(watch.name), 'utf8')).toBe('// score one');
  expect(projects.read(e.scenes[0].name).document.tracks).toEqual(watch.tracks);
  expect(() => films.edit(d.id, d.base, { op: 'brief', brief: 'Go darker' })).toThrow(/changed/);
});
it('keeps a named moment, opens its old picture and score on a new branch and protects the live film', () => {
  const { films, projects, score } = setup('test');
  const a = films.create('A clock', [watch]), name = a.scenes[0].name;
  const b = films.checkpoint(a.id, a.base, 'First morning', 'Preserve the lens.');
  const saved = projects.read(name);
  projects.save(name, { ...saved.document, title: 'Night' }, saved.hash);
  writeFileSync(score(name), '// night');
  const current = films.read(a.id);
  const restored = films.copy(a.id, current.base, 'Back to morning', b.takes[0].id);
  expect(restored.scenes[0].title).toBe(watch.title);
  expect(readFileSync(score(restored.scenes[0].name), 'utf8')).toBe('// score one');
  expect(films.read(a.id).scenes[0].title).toBe('Night');
  expect(readFileSync(score(name), 'utf8')).toBe('// night');
});
it('makes a missing scene explicit and allows a safe copy from a complete checkpoint', () => {
  const { films, scenes } = setup('test');
  const a = films.create('Morning', [watch, room]), b = films.checkpoint(a.id, a.base, 'Day');
  renameSync(join(scenes, 'saved', b.scenes[0].name + '.scene.json'), join(scenes, 'moved'));
  const d = films.read(b.id);
  expect(d.problems.join(' ')).toContain(b.scenes[0].name);
  expect(() => films.copy(b.id, d.base, 'Damaged')).toThrow();
  expect(films.copy(b.id, d.base, 'Recovered', b.takes[0].id).scenes).toHaveLength(2);
});
it('reports missing imported models and keeps them out of incomplete packages', () => {
  const { films, share } = setup('home');
  const model = 'pin-abcdef001122';
  const d: SceneDocument = { ...room, nodes: [...room.nodes, { id: 'bolt', generator: 'model.imported@1', params: { model } }] };
  const a = films.create('The pin', [d]);
  expect(a.problems.join(' ')).toContain(model);
  expect(() => share.packProduction(a.id)).toThrow(/pin/);
});
it('transfers scenes, choices and sound as one .genesis file after a person reviews code', async () => {
  const home = setup('home'), other = setup('away');
  const a = home.films.create('A clock', [watch, room]);
  home.films.checkpoint(a.id, a.base, 'Keep this');
  writeFileSync(home.score(a.scenes[0].name), '// revised score');
  const bytes = home.share.packProduction(a.id);
  const offer = await other.share.offer(bytes, show);
  expect(offer.production?.scenes).toBe(2);
  expect(offer.code.map((c) => c.text).sort()).toEqual(['// revised score', '// score one']);
  expect(other.films.list()).toEqual([]);
  await expect(other.share.accept(offer.id, false, show)).rejects.toThrow();
  expect(other.projects.list()).toEqual([]);
  other.share.refuse(offer.id);
  const next = await other.share.offer(bytes, show), accepted = await other.share.accept(next.id, true, show);
  const d = other.films.read(accepted.production!);
  expect(d.takes[0].title).toBe('Keep this');
  expect(d.scenes[0].name).toBe(accepted.name);
  expect(readFileSync(other.score(accepted.name), 'utf8')).toBe('// revised score');
  const morning = other.films.copy(d.id, d.base, 'Back', d.takes[0].id);
  expect(readFileSync(other.score(morning.scenes[0].name), 'utf8')).toBe('// score one');
  expect(other.projects.read(morning.scenes[1].name).document.shots).toEqual(room.shots);
  expect(home.films.list()).toHaveLength(1);
});
it('rejects altered paths, extra parts, new schemas and unknown references before anything lands', async () => {
  const home = setup('home'), other = setup('away');
  const a = home.films.create('Test', [watch]);
  const parts = unpackFiles(home.share.packProduction(a.id))!;
  const text = new TextDecoder().decode(parts[0].bytes);
  for (const [from, to] of [['index.ts', '../index.ts'], [a.scenes[0].id, '../../other'], ['"format":1', '"format":9']]) {
    expect(text).toContain(from);
    const bytes = packFiles([{ name: parts[0].name, bytes: new TextEncoder().encode(text.replace(from, to)) }, ...parts.slice(1)]);
    await expect(other.share.offer(bytes, show)).rejects.toThrow();
  }
  await expect(other.share.offer(packFiles([...parts, { name: 'extras', bytes: new Uint8Array() }]), show)).rejects.toThrow();
  expect(other.films.list()).toHaveLength(0);
  expect(readdirSync(join(other.scenes, 'sound'))).toEqual([watch.name]);
});
it('takes agent steps back in order and leaves a later change by the person alone', () => {
  const { films } = setup('home');
  const a = films.create('A world inside', [watch]);
  const b = films.edit(a.id, a.base, { op: 'brief', brief: 'Open on a wide shot' });
  const first = films.receipt(a.id);
  films.add(a.id, b.base, room);
  const last = films.receipt(a.id);
  expect(films.revert(first.id, first.token)).toBe(false);
  expect(films.revert(last.id, last.token)).toBe(true);
  expect(films.revert(first.id, first.token)).toBe(true);
  const d = films.read(a.id);
  expect(d.scenes).toHaveLength(1);
  expect(d.brief).toBe('');
  films.edit(a.id, d.base, { op: 'brief', brief: 'Open on a wide shot' });
  expect(films.revert(first.id, first.token)).toBe(false);
});
