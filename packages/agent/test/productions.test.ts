import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { type SceneDocument } from '@genesis/sdk';
import { removeFolder } from '../src/remove.ts';
import { deliver } from '../src/production-commands.ts';
import { prepare, saveCut, restoreCut, validateCut } from '../src/sequence-render.ts';
import { Projects } from '../src/project.ts';
import { Productions } from '../src/productions.ts';
import { Share, type Studio, type Window } from '../src/share.ts';
import { approved, saveTake, digest } from '../src/recording.ts';
import { encodeWav } from '@genesis/sound';
import { readCode } from '../src/code-apart.ts';
import { packFiles, unpackFiles } from '../src/model-files.ts';

let root: string;
beforeEach(() => { mkdirSync('out', { recursive: true }); root = mkdtempSync('out/test-production-'); });
afterEach(() => removeFolder(root));
const watch = findScene('perpetual-machine'), room = findScene('calibration');
const show: Window = { known: async (document) => ({ document, left: [] }), write: async () => { throw Error('unexpected generator'); }, takeBack: () => undefined };
function setup(folder: string) {
  const scenes = join(root, folder, 'scenes'), projects = new Projects(scenes);
  const input: Studio = {
    made: 'packages/library/src/made', text: () => null, generators: () => [], read: readCode, model: () => null,
    addModel: () => { throw Error('unexpected model'); },
    scene: (name) => projects.read(name).document, save: (name, d) => projects.add(name, d),
  };
  const films = new Productions(scenes, projects, input), share = new Share(input, Date.now, films);
  const score = (name: string) => join(scenes, 'sound', name, 'index.ts');
  mkdirSync(join(scenes, 'sound', watch.name), { recursive: true });
  writeFileSync(score(watch.name), '// score one');
  return { films, projects, share, score, scenes, input };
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
it('keeps the direction of an imported film unadopted, including after a copy, until a person adopts it', async () => {
  const home = setup('home'), other = setup('elsewhere');
  const a = home.films.create('A clock', [room], 24, 'Make the bell silver.');
  const b = home.films.checkpoint(a.id, a.base, 'First', 'Try an early dawn.');
  const offer = await other.share.offer(home.share.packProduction(a.id), show);
  expect(offer.production?.brief).toBe(a.brief);
  expect(offer.production?.notes[0].note).toBe(b.takes[0].note);
  const x = await other.share.accept(offer.id, false, show);
  const d = other.films.read(x.production!);
  expect(d.directionBy).toBe('imported');
  const copy = other.films.copy(d.id, d.base, 'Another', b.takes[0].id);
  expect(copy.directionBy).toBe('imported');
  const agent = other.films.edit(d.id, d.base, { op: 'brief', brief: 'New light' }, false);
  expect(agent.directionBy).toBe('agent');
  const adopted = other.films.edit(d.id, agent.base, { op: 'brief', brief: d.brief }, true);
  expect(adopted.directionBy).toBe('person');
  expect(other.films.edit(d.id, adopted.base, { op: 'undo' }).directionBy).toBe('agent');
});

it('checks the sound sources in a previous take in the code reader and refuses failed checks on the host', async () => {
  const home = setup('home'), other = setup('away');
  const a = home.films.create('A clock', [watch]);
  const name = a.scenes[0].name;
  writeFileSync(home.score(name), "import { note } from '../other/notes.ts';\nexport const a = note;\n");
  home.films.checkpoint(a.id, home.films.read(a.id).base, 'Older');
  writeFileSync(home.score(name), "import { defineRoom } from '@genesis/sound';");
  const offer = await other.share.offer(home.share.packProduction(a.id), show);
  expect(offer.code.find((c) => c.text.includes('defineRoom'))!.notes).toEqual([]);
  expect(offer.code.find((c) => c.text.includes('other'))!.notes.length).toBeGreaterThan(0);
  await expect(other.share.accept(offer.id, true, show)).rejects.toThrow(/sound/i);
  expect(other.films.list()).toEqual([]);
});
it('recovers one take with an unreadable neighbour and can send only the working cut', () => {
  const { films, share, scenes } = setup('home');
  const a = films.create('A clock', [watch]);
  const b = films.checkpoint(a.id, a.base, 'Old morning');
  const c = films.checkpoint(a.id, b.base, 'Good morning');
  const bad = join(scenes, 'saved', 'productions', c.id, b.takes[0].id + '.json');
  writeFileSync(bad, '...');
  expect(() => share.packProduction(c.id)).toThrow(/Old morning/);
  const copy = films.copy(c.id, c.base, 'Rescued', c.takes[0].id);
  expect(copy.takes.map((t) => t.title)).toEqual(['Good morning']);
  expect(copy.skipped).toEqual(['Old morning']);
  expect(films.collect(c.id, []).takes).toHaveLength(0);
  expect(films.collect(c.id, [c.takes[0].id]).takes).toHaveLength(1);
  expect(share.packProduction(c.id, []).length).toBeGreaterThan(0);
});
it('checks the current film and selected takes against the installed generator versions', () => {
  const { films, share, projects } = setup('home');
  const a = films.create('Calendar', [room]);
  const b = films.checkpoint(a.id, a.base, 'Early');
  const now = projects.read(a.scenes[0].name);
  projects.save(a.scenes[0].name, { ...now.document, nodes: now.document.nodes.map((n) => ({ ...n, generator: n.generator.split('@')[0] + '@2' })) }, now.hash);
  const current = films.read(b.id);
  const installed = new Map(current.scenes[0].generators.map((s) => [s.split('@')[0], '2.0.0']));
  expect(() => share.packProduction(a.id, undefined, installed)).toThrow(/Early/);
  expect(share.packProduction(a.id, [], installed).length).toBeGreaterThan(0);
  expect(films.read(a.id, new Map()).problems[0]).toContain(current.scenes[0].generators[0]);
});
it('keeps cuts through a transfer, an old take and undo after restarting', async () => {
  const { films, share } = setup('home'), film = films.create('Transit', [watch, room]), [a, b] = film.scenes;
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: a.id, shot: a.shots[0].id, frames: 35, from: 3 },
    { op: 'insert', scene: b.id, shot: b.shots[0].id, frames: 18, over: 5 }, { op: 'mark', title: 'Impact', frame: 23 }]);
  expect(next.timing.total).toBe(48);
  const old = films.checkpoint(film.id, next.base, 'First'), edit = films.sequence(film.id, old.base, [{ op: 'split', clip: next.sequence.clips[0].id, offset: 18 }]);
  expect(edit.timing.clips.length).toBe(3);
  const away = setup('away'), file = share.packProduction(film.id), proposed = await away.share.offer(file, show);
  const opened = await away.share.accept(proposed.id, true, show), copy = away.films.read(opened.production!);
  expect(copy.sequence).toEqual(edit.sequence);
  expect(away.films.copy(copy.id, copy.base, 'Earlier', copy.takes[0].id).sequence).toEqual(next.sequence);
  const reload = setup('home').films;
  expect(reload.edit(film.id, edit.base, { op: 'undo' }).sequence).toEqual(next.sequence);
  expect(() => films.sequence(film.id, edit.base, [{ op: 'unmark', frame: 23 }])).toThrow();
});
it('renders and continues the captured version after a later edit, with the original dependencies only', () => {
  const { films } = setup('home'), film = films.create('A world inside', [watch, room]), a = film.scenes[0];
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: a.id, shot: a.shots[0].id, frames: 35, from: 3 }]);
  const options = deliver.parse({ id: next.id, base: next.base }), id = 'aabbccddeeff';
  const plan = prepare(root, films.material(next.id, next.base), options, 'v1');
  saveCut(root, id, plan);
  const later = films.sequence(next.id, next.base, [{ op: 'update', clip: next.sequence.clips[0].id, frames: 7 }]);
  expect(later.timing.total).toBe(7);
  validateCut(plan, 'v1');
  const resume = setup('home').films;
  const saved = restoreCut(root, id, options, resume, 'v1');
  expect(saved.status.outputFrames).toBe(35);
  expect(saved.status.clips).toEqual(plan.status.clips);
  expect(() => restoreCut(root, id, options, resume, 'v2')).toThrow();
  expect(() => restoreCut(root, id, { ...options, width: 300 }, resume, 'v1')).toThrow();
  expect(() => validateCut(saved, 'v2')).toThrow();
  expect(() => saveCut(root, id, plan)).toThrow();
  expect(() => restoreCut(root, '../else', options, resume, 'v1')).toThrow();
});
it('carries recordings with their receipts and requires each decision on the receiving computer', async () => {
  const { films, share } = setup('home'), film = films.create('A world inside', [room]), a = film.scenes[0];
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: a.id, shot: a.shots[0].id, frames: 40 }]);
  const fixture = (n: number) => Buffer.from(encodeWav({ left: new Float32Array(48000).fill(n), right: new Float32Array(48000) }));
  const files = [fixture(0.1), fixture(0.2)];
  const mixed = films.mix(film.id, next.base, files.map((bytes, i) => ({
    op: 'add', role: 'music', title: 'Variation ' + i, at: i * 7, frames: 18,
    take: saveTake(join(root, 'home'), bytes, i ? 'sound-1s-abcdef123456.wav' : 'import-test.wav').take,
  })));
  const kept = films.checkpoint(film.id, mixed.base, 'First'), live = films.mix(film.id, kept.base, [{ op: 'remove', track: mixed.mix.tracks[0].id }]);
  expect(live.lanes).toHaveLength(1);
  const bytes = share.packProduction(film.id), away = setup('away'), offer = await away.share.offer(bytes, show);
  const keys = offer.recordings!.map((x) => x.id);
  expect(keys.length).toBe(2);
  await expect(away.share.accept(offer.id, true, show, [keys[0]])).rejects.toThrow(/recording/);
  expect(away.films.list()).toHaveLength(0);
  await expect(away.share.accept(offer.id, true, show, [keys[0], keys[0]])).rejects.toThrow(/recording/);
  const arrived = await away.share.accept(offer.id, true, show, keys);
  const other = away.films.read(arrived.production!), earlier = away.films.copy(other.id, other.base, 'With both', other.takes[0].id);
  expect(earlier.lanes.map((x) => x.at)).toEqual([0, 7]);
  for (const [i, t] of earlier.mix.tracks.entries()) {
    if (!('take' in t.source)) throw Error('missing recording');
    const take = approved(join(root, 'away'), t.source.take);
    expect([take.hash, take.kind]).toEqual([digest(files[i]), i ? 'Generated' : 'Imported']);
  }
  bytes[bytes.length - 1] ^= 1;
  await expect(away.share.offer(bytes, show)).rejects.toThrow();
  expect(films.edit(film.id, live.base, { op: 'undo' }).mix).toEqual(mixed.mix);
});
it('keeps linked changes on split and rolls the entire batch back on an unknown recording', () => {
  const { films } = setup('home'), film = films.create('Picture', [watch]), scene = film.scenes[0];
  const a = films.sequence(film.id, film.base, [{ op: 'insert', scene: scene.id, shot: scene.shots[0].id, frames: 35, from: 3 }]);
  const clip = a.sequence.clips[0].id;
  expect(a.lanes[0]).toMatchObject({ gain: 0, from: 3 });
  const b = films.mix(a.id, a.base, [{ op: 'link', clip, gain: -3, tail: 9 }]);
  expect(() => films.mix(a.id, b.base, [{ op: 'master', gain: -15 }, { op: 'add', role: 'voice', title: 'Invalid', take: 'random.wav', at: 1, frames: 20 }])).toThrow();
  const c = films.sequence(a.id, b.base, [{ op: 'split', clip, offset: 10 }]);
  expect(c.lanes.map((x) => [x.gain, x.tail])).toEqual([[-3, 0], [-3, 9]]);
  expect(c.mix.master).toEqual(0);
});
