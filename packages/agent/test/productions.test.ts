import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { applyEdit } from '@genesis/runtime';
import type { Trial } from '../src/alternatives.ts';
import { type SceneDocument } from '@genesis/sdk';
import { removeFolder } from '../src/remove.ts';
import { filmCut } from '../src/production.ts';
import { mixEdit } from '../src/mix.ts';
import { deliver } from '../src/production-commands.ts';
import { inputsOf } from '../src/manifest.ts';
import { prepare, protectedPictures, saveCut, restoreCut, validateCut } from '../src/sequence-render.ts';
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
it('can start a film with one editable cut of the cameras in scene order', () => {
  const { films } = setup('home');
  const scenes = [room, watch];
  const initial = films.create('A first look', scenes, 25, 'Let the light catch the glass', true, true);
  expect(initial.sequence.clips.map((c) => [c.scene, c.shot, c.from, c.frames])).toEqual(
    scenes.flatMap((s, i) => s.shots.map((a) => [initial.scenes[i].id, a.id, Math.round(25 * a.start), Math.round(25 * a.end) - Math.round(25 * a.start)])));
  expect(initial.timing.total).toBeGreaterThan(0);
  expect(initial.problems).toEqual([]);
  const trimmed = films.sequence(initial.id, initial.base, [{ op: 'update', clip: initial.sequence.clips[0].id, frames: 6 }]);
  expect(films.edit(initial.id, trimmed.base, { op: 'undo' }).sequence).toEqual(initial.sequence);
  expect(films.create('My own order', scenes).timing.total).toBe(0);
});

it('refuses a first cut without creating a partial film if a shot cannot be represented', () => {
  const { films } = setup('home');
  const quick = { ...room, shots: [{ ...room.shots[0], start: 0, end: .004 }] };
  expect(() => films.create('Bad start', [room, quick], 24, '', false, true)).toThrow(/at least one frame/);
  expect(films.list()).toEqual([]);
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
it('can compare a delivery across installations without sharing a local name, task or source text', () => {
  const { films, score } = setup('home'), film = films.create('A world inside', [watch, room], 24, 'A private direction');
  const a = film.scenes[0], shot = a.shots[0].id;
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: a.id, shot, frames: 35, from: 3 }]);
  const options = deliver.parse({ id: next.id, base: next.base });
  const result = inputsOf(prepare(root, films.material(next.id, next.base), options, 'v1'));
  const other = setup('elsewhere'), copy = other.films.install(films.collect(next.id));
  const compare = (id: string, base: string) => inputsOf(prepare(root, other.films.material(id, base), { ...options, id, base }, 'v1'));
  expect(copy.id).not.toBe(next.id);
  expect(compare(copy.id, copy.base)).toEqual(result);
  expect(JSON.stringify(result)).not.toContain('private direction');
  expect(JSON.stringify(result)).not.toContain(score(watch.name));
  expect(JSON.stringify(result)).not.toContain('score one');
  writeFileSync(other.score(copy.scenes[0].name), '// score two');
  const changed = other.films.read(copy.id);
  expect(compare(copy.id, changed.base).digest).not.toBe(result.digest);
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
  expect(protectedPictures(root, id, options)).toEqual([...plan.groups.keys()]);
  const updated = restoreCut(root, id, options, resume, 'v2', 'edit');
  expect(inputsOf(updated).edit).toEqual(inputsOf(plan).edit);
  expect(inputsOf(updated).build).not.toEqual(inputsOf(plan).build);
  expect(() => restoreCut(root, id, { ...options, width: 300 }, resume, 'v2', 'edit')).toThrow();
  expect(() => restoreCut(root, id, { ...options, width: 300 }, resume, 'v1')).toThrow();
  expect(() => validateCut(saved, 'v2')).toThrow();
  expect(() => saveCut(root, id, plan)).toThrow();
  expect(() => restoreCut(root, '../else', options, resume, 'v1')).toThrow();
  const file = join(root, '.genesis/.renders/sequences', id + '.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...data, keys: ['a'.repeat(64)] }));
  expect(() => protectedPictures(root, id, options)).toThrow();
  expect(() => restoreCut(root, id, options, resume, 'v2', 'edit')).toThrow();
  delete data.inventory; delete data.keys;
  writeFileSync(file, JSON.stringify(data));
  expect(protectedPictures(root, id, options)).toBeUndefined();
  expect(restoreCut(root, id, options, resume, 'v1').status.outputFrames).toBe(35);
  expect(() => restoreCut(root, id, options, resume, 'v2', 'edit')).toThrow();
});
it('applies the same instrument length limit when restoring a cut, including an offset in the source', () => {
  const { films } = setup('home'), film = films.create('A world inside', [room], 30), s = film.scenes[0];
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: s.id, shot: s.shots[0].id, frames: 40 }]);
  const music = { instrument: 'glass', notes: [{ beat: 0, beats: 1, pitch: 60 }] };
  const { title, fps, mix, sequence, brief } = films.mix(film.id, next.base, [
    mixEdit.parse({ op: 'add', role: 'music', title: 'Bell', at: 0, from: 30, frames: 8970, music }),
  ]);
  const cut = { title, fps, mix, sequence, brief, scenes: [{ id: s.id, origin: s.origin, scored: false }] };
  expect(filmCut.safeParse(cut).success).toBe(true);
  mix.tracks[0].from++;
  expect(filmCut.safeParse(cut).success).toBe(false);
});

it('can change, undo, package and restore independent film music without any scene score or recording', async () => {
  const { films, share } = setup('home'), film = films.create('A world inside', [room], 24), s = film.scenes[0];
  const next = films.sequence(film.id, film.base, [{ op: 'insert', scene: s.id, shot: s.shots[0].id, frames: 40 }]);
  const music = { instrument: 'glass', tempo: 96, notes: [{ beat: .5, beats: 1.5, pitch: 62.5, level: .4, pan: .3 }] };
  const mixed = films.mix(film.id, next.base, [mixEdit.parse({ op: 'add', role: 'music', title: 'The vault', at: 4, frames: 33, music })]);
  expect(mixed.lanes).toHaveLength(1);
  expect(mixed.picture).toEqual(next.picture);
  expect(mixed.content).not.toEqual(next.content);
  const kept = films.checkpoint(film.id, mixed.base, 'First'), track = mixed.mix.tracks[0].id;
  const live = films.mix(film.id, kept.base, [mixEdit.parse({ op: 'set', track, music: { ...music, instrument: 'bowed' } })]);
  expect(live.lanes[0]).toMatchObject({ id: track, source: { music: { instrument: 'bowed' } } });
  expect(() => films.mix(film.id, kept.base, [{ op: 'remove', track }])).toThrow();
  const here = setup('home').films;
  const restored = here.edit(film.id, live.base, { op: 'undo' });
  expect(restored.mix).toEqual(mixed.mix);
  expect(here.edit(film.id, restored.base, { op: 'redo' }).mix).toEqual(live.mix);
  const bytes = share.packProduction(film.id), away = setup('elsewhere'), offer = await away.share.offer(bytes, show);
  expect(offer.recordings?.length ?? 0).toBe(0);
  const got = await away.share.accept(offer.id, true, show, []);
  const copy = away.films.read(got.production!);
  expect(copy.mix).toEqual(live.mix);
  const first = away.films.copy(copy.id, copy.base, 'Glass', copy.takes[0].id);
  expect(first.mix).toEqual(mixed.mix);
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
  const homeCut = inputsOf(prepare(root, films.material(live.id, live.base), deliver.parse({ id: live.id, base: live.base }), 'v'));
  const awayCut = inputsOf(prepare(root, away.films.material(other.id, other.base), deliver.parse({ id: other.id, base: other.base }), 'v'));
  expect(awayCut.edit).toBe(homeCut.edit);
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
  // Finished pictures stay good through edits of the sound and the moments.
  expect(b.content).not.toBe(a.content); expect(b.picture).toBe(a.picture);
  const marked = films.sequence(a.id, c.base, [{ op: 'mark', frame: 4, title: 'Start' }]);
  expect(marked.picture).toBe(c.picture);
  expect(films.sequence(a.id, marked.base, [{ op: 'fade', frames: 5 }]).picture).not.toBe(c.picture);
});
const trial: Trial = async (doc, edits) => edits.reduce(applyEdit, doc);
it('can compare and adopt a take that differs by a single note, then undo it', async () => {
  const { films } = setup('home');
  let f = films.create('Transit', [room]);
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene: f.scenes[0].id, shot: room.shots[0].id, frames: 40 }]);
  const tune = (pitch: number) => ({ instrument: 'glass', notes: [{ beat: 0, beats: 1, pitch }] });
  f = films.mix(f.id, f.base, [mixEdit.parse({ op: 'add', role: 'music', title: 'Rising', at: 0, frames: 40, music: tune(60) })]);
  const a = f.mix, edit = mixEdit.parse({ op: 'set', track: a.tracks[0].id, music: tune(61) });
  f = await films.propose(f.id, f.base, { title: 'Higher', note: 'One semitone', audio: [edit] }, 'agent', trial);
  expect(f.mix).toEqual(a);
  const take = f.takes[0].id;
  expect(films.compare(f.id, f.base, [take])[0].changes.map((c) => c.key)).toEqual(['mix']);
  f = await films.adopt(f.id, f.base, [{ take, key: 'mix' }], 'Use the higher note', trial);
  expect(f.mix.tracks[0].source).toMatchObject({ music: tune(61) });
  expect(films.edit(f.id, f.base, { op: 'undo' }).mix).toEqual(a);
});

it('makes three takes without changing the original, combines settings and reopens either side of Undo', async () => {
  const { films, projects, score } = setup('home');
  let f = films.create('Transit', [watch]), scene = f.scenes[0].id;
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene, shot: watch.shots[0].id, frames: 40 }]);
  const first = f.scenes[0], camera = watch.shots[0].camera.node, original = projects.read(first.name);
  const picks = [];
  for (const [k, exposure] of [1.5, 1, 0.6].entries()) {
    f = await films.propose(f.id, f.base, { title: 'Light ' + k, note: 'Follow the pulse', picture: [{ scene, edits: [
      { op: 'set-grade', value: { exposure } }, { op: 'set-param', node: camera, param: 'focalLength', value: 44 + k },
    ] }] }, 'agent', trial);
    expect(projects.read(first.name)).toEqual(original);
    const take = f.takes[0].id;
    const detail = films.compare(f.id, f.base, [take])[0];
    expect(detail.changes.map((c) => c.key)).toContain(scene + '/~grade.exposure');
    if (k !== 1) picks.push({ take, key: scene + '/' + (!k ? '~grade.exposure' : camera + '.focalLength') });
  }
  expect(f.takes[0].by).toBe('agent');
  const [third, second] = f.takes;
  const before = films.material(f.id, f.base, third.id);
  expect(before.saved.sources[0].document.grade.exposure).toBe(0.6);
  f = films.decision(f.id, f.base, { op: 'decline', take: second.id });
  expect(f.review.declined).toContain(second.id);
  await expect(films.adopt(f.id, f.base, [{ take: second.id, key: picks[0].key }], 'No', trial)).rejects.toThrow();
  f = await films.adopt(f.id, f.base, picks, 'Bright room and longer lens', trial);
  expect(f.scenes[0].id).toBe(first.id);
  expect(f.scenes[0].name).not.toBe(first.name);
  expect(projects.read(first.name)).toEqual(original);
  const chosen = projects.read(f.scenes[0].name);
  expect(chosen.document.grade.exposure).toBe(1.5);
  expect(chosen.document.nodes.find((n) => n.id === camera)?.params?.['focalLength']).toBe(46);
  expect(f.review.decisions.at(-1)?.choices).toHaveLength(2);
  expect(films.owner(f.scenes[0].name)).toBe(f.id);
  expect(films.protects(first.name)).toBe(true);
  writeFileSync(score(f.scenes[0].name), '// new music');
  expect(readFileSync(score(first.name), 'utf8')).toBe('// score one');
  const fresh = setup('home').films;
  const a = fresh.edit(f.id, fresh.read(f.id).base, { op: 'undo' });
  expect(a.scenes[0].name).toBe(first.name);
  expect(a.chosen).toBeUndefined();
  const b = fresh.edit(f.id, a.base, { op: 'redo' });
  expect(b.scenes[0].name).toBe(f.scenes[0].name);
  expect(b.chosen).toBe(f.chosen);
  const copy = films.copy(b.id, b.base, 'Another night');
  expect(copy.scenes[0].name).not.toBe(f.scenes[0].name);
  expect(projects.read(copy.scenes[0].name).document.grade.exposure).toBe(1.5);
  expect(readFileSync(score(copy.scenes[0].name), 'utf8')).toBe('// new music');
});
it('anchors a frame comment to the clip, scene, shot, object and patch and follows retiming', async () => {
  const { films } = setup('threads');
  let f = films.create('Study', [watch]);
  const scene = f.scenes[0], node = watch.nodes[0].id;
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene: scene.id, shot: scene.shots[0].id, from: 6, frames: 44 }]);
  const clip = f.timing.clips[0].id;
  const note = { op: 'comment' as const, text: 'Keep the edge lit', frame: 17, node, area: { x: .25, y: .16, w: .4, h: .5 } };
  expect(() => films.note(f.id, f.base, { ...note, node: 'lost' }, 'person')).toThrow();
  f = films.note(f.id, f.base, note, 'person');
  const thread = f.review.threads[0];
  expect(f.comments[0].changed).toBe(false);
  expect(thread.anchor).toMatchObject({ clip, scene: scene.id, shot: scene.shots[0].id, source: 23, node, area: note.area });
  f = films.note(f.id, f.base, { op: 'reply', thread: thread.id, text: 'Try the side light.' }, 'agent');
  expect(f.review.threads[0].posts[1].by).toBe('agent');
  f = films.sequence(f.id, f.base, [{ op: 'update', clip, from: 14 }]);
  expect(f.comments[0].now).toBe(9);
  f = films.decision(f.id, f.base, { op: 'resolve', thread: thread.id });
  expect(f.comments[0].closed).toBe(true);
  f = films.sequence(f.id, f.base, [{ op: 'update', clip, from: 26 }]);
  expect(f.comments[0].now).toBeNull();
  const copy = films.copy(f.id, f.base, 'New view');
  expect(copy.review.threads).toEqual(f.review.threads);
  f = films.edit(f.id, f.base, { op: 'undo' });
  expect(f.comments[0].now).toBe(9);
  expect(f.comments[0].closed).toBe(true);
});
it('refuses stale take changes, duplicate choices and a branch that fails scene validation', async () => {
  const { films } = setup('conflict');
  let f = films.create('Study', [room]);
  const picture = [{ scene: f.scenes[0].id, edits: [{ op: 'set-grade' as const, value: { exposure: 2 } }] }];
  const step = { title: 'Light', note: 'More air', picture };
  const broken: Trial = async () => { throw Error('unusable'); };
  await expect(films.propose(f.id, f.base, step, 'agent', broken)).rejects.toThrow('unusable');
  f = await films.propose(f.id, f.base, step, 'agent', trial);
  const pick = { take: f.takes[0].id, key: f.scenes[0].id + '/~grade.exposure' };
  await expect(films.adopt(f.id, f.base, [pick, pick], '', trial)).rejects.toThrow();
  const newer = films.edit(f.id, f.base, { op: 'title', title: 'Moon' });
  await expect(films.adopt(f.id, f.base, [pick], '', trial)).rejects.toThrow();
  await expect(films.adopt(f.id, newer.base, [pick], '', broken)).rejects.toThrow();
  expect(films.read(f.id).base).toBe(newer.base);
});
it('keeps a held frame in a comment through splitting and never follows a duplicate', () => {
  const { films } = setup('split');
  let f = films.create('Freeze', [room]);
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene: f.scenes[0].id, shot: 'main', frames: 40, hold: 15 }]);
  const clip = f.timing.clips[0].id;
  f = films.note(f.id, f.base, { op: 'comment', text: 'Fade here', frame: 48 }, 'person');
  expect(f.comments[0].now).toBe(48);
  f = films.sequence(f.id, f.base, [{ op: 'split', clip, offset: 15 }]);
  expect(f.comments[0].now).toBe(48);
  const rest = f.timing.clips[1].id;
  f = films.sequence(f.id, f.base, [{ op: 'duplicate', clip: rest }, { op: 'remove', clip }]);
  expect(f.comments[0].now).toBe(33);
  f = films.sequence(f.id, f.base, [{ op: 'update', clip: rest, hold: 3 }]);
  expect(f.comments[0].now).toBeNull();
});
it('selectively shares discussions and reclassifies their authors and decisions on arrival', async () => {
  const { share, films } = setup('here'), away = setup('there');
  let f = films.create('Comments', [room]);
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene: f.scenes[0].id, shot: 'main', frames: 32 }]);
  f = await films.propose(f.id, f.base, { title: 'Private sketch', note: 'Study', cut: [{ op: 'update', clip: f.timing.clips[0].id, frames: 17 }] }, 'agent', trial);
  const take = f.takes[0].id;
  f = films.note(f.id, f.base, { op: 'comment', text: 'Personal notes', frame: 2, take }, 'person');
  f = await films.adopt(f.id, f.base, [{ take, key: 'sequence' }], 'Private decision', trial);
  expect(films.collect(f.id, []).review?.decisions ?? []).toHaveLength(0);
  expect(films.collect(f.id, []).review?.threads ?? []).toHaveLength(0);
  expect(films.collect(f.id, [], true).current.cut.chosen).toBeUndefined();
  const silent = share.packProduction(f.id, undefined);
  const empty = await away.share.offer(silent, show);
  expect(empty.production?.threads).toBe(0);
  away.share.refuse(empty.id);
  const offer = await away.share.offer(share.packProduction(f.id, [take], undefined, true, f.base), show);
  expect(offer.production).toMatchObject({ threads: 1, decisions: 1 });
  const result = await away.share.accept(offer.id, false, show);
  const copy = away.films.read(result.production!);
  expect(copy.comments[0].posts[0].by).toBe('imported');
  expect(copy.review.decisions[0].by).toBe('imported');
  expect(copy.takes[0].by).toBe('imported');
  expect(copy.chosen).toBe(f.chosen);
  expect(away.films.compare(copy.id, copy.base, [take])[0].timing.total).toBe(17);
  films.decision(f.id, f.base, { op: 'decline', take });
  expect(() => share.packProduction(f.id, [take], undefined, true, f.base)).toThrow(/changed/);
});
it('does not adopt a take edited on disk after comparison', async () => {
  const { films, scenes } = setup('disk');
  let f = films.create('Light', [room]);
  f = await films.propose(f.id, f.base, { title: 'Lamp', note: 'Soft', picture: [{ scene: f.scenes[0].id, edits: [{ op: 'set-grade', value: { exposure: 2 } }] }] }, 'person', trial);
  const take = f.takes[0].id, key = films.compare(f.id, f.base, [take])[0].changes[0].key;
  const path = join(scenes, 'saved', 'productions', f.id, take + '.json');
  const changed = JSON.parse(readFileSync(path, 'utf8'));
  changed.sources[0].document.grade.exposure = 0.1;
  writeFileSync(path, JSON.stringify(changed));
  await expect(films.adopt(f.id, f.base, [{ take, key }], 'Lamp', trial)).rejects.toThrow(/Lamp/);
  expect(films.read(f.id).base).toBe(f.base);
});
it('marks a comment on an earlier picture without losing the original area on undo', async () => {
  const { films } = setup('light');
  let f = films.create('Glint', [room]);
  const scene = f.scenes[0].id;
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene, shot: 'main', frames: 22 }]);
  const area = { x: .2, y: .1, w: .4, h: .3 };
  f = films.note(f.id, f.base, { op: 'comment', text: 'Here', area, frame: 9 }, 'person');
  f = await films.propose(f.id, f.base, { title: 'Closer', note: 'Frame', picture: [{ scene, edits: [
    { op: 'set-param', node: 'camera', param: 'distance', value: 260 },
  ] }] }, 'agent', trial);
  f = await films.adopt(f.id, f.base, [{ take: f.takes[0].id, key: scene + '/camera.distance' }], 'Closer', trial);
  expect(f.comments[0]).toMatchObject({ now: 9, changed: true });
  f = films.edit(f.id, f.base, { op: 'undo' });
  expect(f.comments[0]).toMatchObject({ now: 9, changed: false, anchor: { area } });
});
it('keeps later work reachable after undoing an adoption and clearing redo', async () => {
  const { films, projects, score } = setup('later');
  let f = films.create('A light', [watch]);
  const scene = f.scenes[0].id;
  f = await films.propose(f.id, f.base, { title: 'Lamp', note: 'Intensity', picture: [{ scene, edits: [
    { op: 'set-grade', value: { exposure: 2 } },
  ] }] }, 'agent', trial);
  f = await films.adopt(f.id, f.base, [{ take: f.takes[0].id, key: scene + '/~grade.exposure' }], 'Glow', trial);
  const name = f.scenes[0].name, d = projects.read(name).document;
  projects.save(name, { ...d, title: 'New room' });
  writeFileSync(score(name), '// quiet sound');
  f = films.edit(f.id, films.read(f.id).base, { op: 'undo' });
  f = films.edit(f.id, f.base, { op: 'title', title: 'New cut' });
  expect(f.redo).toBeUndefined();
  const saved = f.takes.find((t) => t.automatic);
  expect(saved).toBeDefined();
  const kept = films.copy(f.id, f.base, 'Music returned', saved!.id);
  expect(kept.scenes[0].title).toBe('New room');
  expect(readFileSync(score(kept.scenes[0].name), 'utf8')).toBe('// quiet sound');
});
it('drops decisions and discussions for unavailable takes when rescuing a copy', async () => {
  const { films, scenes } = setup('lost');
  let f = films.create('Shadow', [room]);
  f = films.sequence(f.id, f.base, [{ op: 'insert', scene: f.scenes[0].id, shot: 'main', frames: 22 }]);
  f = await films.propose(f.id, f.base, { title: 'Short', note: 'Faster', cut: [{ op: 'update', clip: f.timing.clips[0].id, frames: 17 }] }, 'agent', trial);
  const take = f.takes[0].id;
  f = films.note(f.id, f.base, { op: 'comment', text: 'At the cut', take, frame: 15 }, 'agent');
  f = await films.adopt(f.id, f.base, [{ take, key: 'sequence' }], 'Faster', trial);
  f = films.decision(f.id, f.base, { op: 'decline', take });
  writeFileSync(join(scenes, 'saved', 'productions', f.id, take + '.json'), 'lost');
  const copy = films.copy(f.id, f.base, 'Recovered');
  expect(copy.chosen).toBeUndefined();
  expect(copy.review).toEqual({ declined: [], threads: [], decisions: [] });
});
