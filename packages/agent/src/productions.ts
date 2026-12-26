import { arrange, changeMix, emptyMix, followCut, type MixEdit, type Recording } from './mix.ts';
import { captureAudio, fetchAudio, receiveAudio } from './mix-assets.ts';
import { emptySequence, editSequence, cutProblems, timeline, type CutEdit, type ClipCopy } from './sequence.ts';
import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { hashOf } from './source.ts';
import { removeFolder } from './remove.ts';
import { type Projects } from './project.ts';
import { Share, type Studio } from './share.ts';
import {
  archive, neededGenerators, usedModels, filmError as fail, filmId, ledger, locator, ownerOf, still, type Archive, type FilmChange, type FilmCut, type FrozenScene, type Ledger,
  type ProductionInfo, type ProductionView, type SceneCard, type SceneLink, type Snapshot, type TakeInfo,
} from './production.ts';

const idFor = (prefix: string): string => `${prefix}-${randomBytes(prefix === 'f' ? 8 : 6).toString('hex')}`;
const message = (e: unknown): string => toDiagnostics(e)[0].message;
export const fold = (v: unknown): string => hashOf(JSON.stringify(v, (_k, x: unknown) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x));
const MAX = 64 << 20;
const fileText = (file: string): string => {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > MAX) throw fail('missing', 'A production file is missing, linked or too large.', 'Restore it from a checkpoint or a .genesis copy.');
  return readFileSync(file, 'utf8');
};
function directory(folder: string, create = false): boolean {
  const st = lstatSync(folder, { throwIfNoEntry: false });
  if (st && !st.isDirectory()) throw fail('folder', 'The studio needs an ordinary folder here, without links.');
  if (!st && create) mkdirSync(folder);
  return !!st || create;
}
/** Write the manifest last. Earlier takes and active files stay intact on a short write. */
function publish(path: string, data: unknown): void {
  const text = JSON.stringify(data, null, 2) + '\n';
  if (Buffer.byteLength(text) > MAX) throw fail('size', 'This production file exceeds 64 MB.', 'Start a new film from a checkpoint.');
  const temp = path + '.' + idFor('save') + '.part';
  try { writeFileSync(temp, text, { flag: 'wx' }); renameSync(temp, path); }
  finally { rmSync(temp, { force: true }); }
}
/** One source of truth for an open scene. Only a named, immutable checkpoint freezes its state. */
export class Productions {
  private readonly root: string;
  private readonly projects: Projects;
  private readonly share: Share;
  constructor(scenes: string, projects: Projects, studio: Studio) {
    this.root = scenes; this.projects = projects; this.share = new Share(studio);
  }
  private home(create = false): string {
    let path = this.root;
    for (const dir of ['saved', 'productions']) { path = join(path, dir); directory(path, create); }
    return path;
  }
  private path(id: string, file = 'film.json'): string {
    if (!filmId.safeParse(id).success) throw fail('id', 'Choose a film from the list.');
    const folder = join(this.home(), id);
    directory(folder);
    return join(folder, file);
  }
  private book(id: string): Ledger {
    const file = this.path(id);
    try {
      const book = ledger.parse(JSON.parse(fileText(file)));
      if (book.id === id) return book;
    } catch { /* give the person a safe way forward */ }
    throw fail('read', `The film ${id} is missing, damaged or from a newer Studio.`, 'Open the latest .genesis copy. Keep the scene files for recovery.');
  }
  list(): ProductionInfo[] {
    const home = this.home();
    if (!existsSync(home)) return [];
    return readdirSync(home, { withFileTypes: true }).filter((e) => e.isDirectory() && filmId.safeParse(e.name).success).map(({ name: id }) => {
      try {
        const { current, takes } = this.book(id);
        return { id, title: current.title, at: statSync(this.path(id)).mtimeMs, count: current.scenes.length, takes: takes.length };
      } catch (e) { return { id, title: id, at: 0, count: 0, takes: 0, problem: message(e) }; }
    }).sort((a, b) => b.at - a.at);
  }
  owner(name: string): string | null {
    const id = ownerOf(name);
    if (!id) return null;
    const book = this.book(id);
    return book.current.scenes.some((link) => locator(id, link.id) === name) ? id : null;
  }
  protects(name: string): boolean {
    const id = ownerOf(name);
    if (!id) return false;
    const b = this.book(id);
    return [b.current, ...b.past.map((x) => x.cut), ...b.future.map((x) => x.cut)]
      .some((cut) => cut.scenes.some((link) => locator(id, link.id) === name));
  }
  /** Scores, like scene code, belong to the scene across cut edits. A named take has its own files. */
  setScored(name: string, present: boolean): void {
    const id = ownerOf(name);
    if (!id) return;
    const b = this.book(id);
    let changed = false;
    for (const cut of [b.current, ...b.past.map((x) => x.cut), ...b.future.map((x) => x.cut)]) {
      const link = cut.scenes.find((s) => locator(id, s.id) === name);
      if (link && link.scored !== present) { link.scored = present; changed = true; }
    }
    if (changed) { b.serial++; publish(this.path(id), b); }
  }
  scoreNeeded(name: string): boolean {
    const id = ownerOf(name);
    if (!id) return false;
    const b = this.book(id);
    return [b.current, ...b.past.map((x) => x.cut), ...b.future.map((x) => x.cut)].some((cut) => {
      const scene = cut.scenes.find((s) => locator(id, s.id) === name)?.id;
      return !!scene && (cut.mix.tracks.some(({ source }) => 'scene' in source && source.scene === scene)
        || cut.mix.links.some((l) => cut.sequence.clips.some((c) => c.id === l.clip && c.scene === scene)));
    });
  }
  private score(name: string): FrozenScene['score'] {
    if (!/^[a-z0-9-]+$/.test(name)) throw fail('name', 'Choose the saved scene first.');
    const sound = join(this.root, 'sound'), dir = join(sound, name);
    if (!directory(sound) || !directory(dir)) return [];
    return readdirSync(dir).sort().map((file) => {
      const full = join(dir, file);
      if (!/^[a-z0-9-]+\.ts$/.test(file) || !lstatSync(full).isFile() || statSync(full).size > 512 << 10) throw fail('score', `Check the files of the score for ${name}.`, 'Keep plain .ts files up to 512 kB in the same folder.');
      return { file, text: fileText(full) };
    });
  }
  private fresh(d: SceneDocument): { link: SceneLink; source: FrozenScene } {
    const id = idFor('s'), score = this.score(d.name);
    return { link: { id, origin: d.name, scored: !!score.length }, source: { id, document: d, score } };
  }
  private source(id: string, link: SceneLink): FrozenScene {
    const name = locator(id, link.id), file = join(this.root, 'saved', name + '.scene.json');
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw fail('scene', `Restore ${name}.scene.json in Projects or open an earlier take as a copy.`);
    const { document } = this.projects.read(name), score = this.score(name);
    if (document.name !== name) throw fail('moved', `Restore the scene called ${name} in Projects.`);
    if ((link.scored || score.length) && !score.some((f) => f.file === 'index.ts')) throw fail('score', `Restore the score of ${name} or open an earlier take as a copy.`);
    return { id: link.id, document, score };
  }
  private scene(id: string, link: SceneLink, problems: string[]): SceneCard {
    const name = locator(id, link.id);
    try {
      const { document, score } = this.source(id, link), { code, models } = this.share.partsOf(document);
      const needed = usedModels(document), generators = [...new Set(document.nodes.map((n) => n.generator))];
      for (const m of needed) if (!models.has(m)) problems.push(`${document.title} needs ${m}. Bring its original 3D file into the Library again.`);
      const picture = fold([{ ...document, name: '' }, [...code].map(([path, text]) => [path, hashOf(text)])]);
      return { ...link, name, aspect: document.aspect, title: document.title, duration: document.duration, fps: document.fps, shots: document.shots, picture, sound: fold(score), score: score.map((x) => x.file), models: needed, generators, code: [...code.keys()] };
    } catch (e) {
      problems.push(message(e));
      return { ...link, name, title: link.origin, duration: 0, fps: 0, shots: [], picture: '', sound: '', score: [], models: [], generators: [], code: [] };
    }
  }
  private view(b: Ledger): ProductionView {
    const { id, current, takes } = b, problems: string[] = [], scenes = current.scenes.map((link) => this.scene(id, link, problems));
    const base = fold([b, scenes.map((s) => [s.picture, s.sound])]);
    problems.push(...cutProblems(current.sequence, scenes, current.fps));
    const timing = timeline(current.sequence), lanes = arrange(current.mix, timing, scenes, current.fps);
    for (const t of current.mix.tracks) {
      const { source } = t;
      if ('scene' in source && !scenes.some((s) => s.id === source.scene && s.score.length)) problems.push(`${t.title} needs its scene score. Restore it or remove the track.`);
    }
    return { id, base, timing, lanes, ...current, scenes, takes, problems, undo: b.past.at(-1)?.why, redo: b.future.at(-1)?.why };
  }
  read(id: string, installed?: ReadonlyMap<string, string>): ProductionView {
    const view = this.view(this.book(id));
    if (installed) for (const scene of view.scenes) for (const ref of neededGenerators(scene.generators, installed))
      view.problems.push(`${scene.title} needs ${ref}. Restore that generator in the Library.`);
    return view;
  }
  private checked(id: string, base: string): Ledger {
    const b = this.book(id);
    if (this.view(b).base !== base) throw fail('conflict', 'This film changed since you opened it.', 'Refresh the film and check your edit.');
    return b;
  }
  private snapshot(b: Ledger): Snapshot {
    const view = this.view(b);
    if (view.problems.length) throw fail('incomplete', view.problems.join(' '));
    return still.parse({ cut: b.current, sources: b.current.scenes.map((link) => this.source(b.id, link)) });
  }
  private readTake(b: Ledger, take: string): Snapshot {
    const info = b.takes.find((x) => x.id === take);
    if (!info) throw fail('take', 'Choose a take of this film.');
    try { return still.parse(JSON.parse(fileText(this.path(b.id, info.id + '.json')))); }
    catch { throw fail('take', `The copy named ${info.title} could not be read. Restore it from a package.`); }
  }
  /** Every source is new. Roll back only our own newly allocated files if the last publish fails. */
  private writeScenes(id: string, sources: FrozenScene[], commit: () => void): void {
    const undo: (() => void)[] = [];
    try {
      for (const { id: key, document, score } of sources) {
        const name = locator(id, key), sound = join(this.root, 'sound'), dir = join(sound, name);
        const saved = this.projects.save(name, document, null, null);
        undo.push(() => {
          if (this.projects.read(name).hash === saved.hash) rmSync(join(this.root, 'saved', name + '.scene.json'));
        });
        if (score.length) {
          directory(sound, true); mkdirSync(dir);
          undo.push(() => removeFolder(dir));
          // Reveal the entry point last. The audio worker reads the whole folder.
          const entry = score.find((x) => x.file === 'index.ts')!;
          for (const f of [...score.filter((x) => x !== entry), entry]) writeFileSync(join(dir, f.file), f.text, { flag: 'wx' });
        }
      }
      commit();
    } catch (e) {
      for (const rollback of undo.reverse()) try { rollback(); } catch { /* a newer file always wins */ }
      throw e;
    }
  }
  create(title: string, documents: SceneDocument[], fps?: number, brief = '', person = true): ProductionView {
    const fresh = documents.map((d) => this.fresh(d));
    const cut: FilmCut = { title, sequence: emptySequence(), mix: emptyMix(), directionBy: person ? 'person' : 'agent', fps: fps ?? documents[0]?.fps ?? 24, brief, scenes: fresh.map((s) => s.link) };
    return this.install({ format: 1, current: { cut, sources: fresh.map((s) => s.source) }, takes: [] });
  }
  install(data: Archive): ProductionView {
    const { current, takes } = archive.parse(data), id = idFor('f');
    const book: Ledger = { format: 1, serial: 1, id, current: current.cut, takes: takes.map((t) => t.info), past: [], future: [] };
    const dir = join(this.home(true), id);
    mkdirSync(dir);
    try {
      for (const { info, state } of takes) publish(this.path(id, info.id + '.json'), state);
      this.writeScenes(id, current.sources, () => publish(this.path(id), book));
    } catch (e) { removeFolder(dir); throw e; }
    return this.view(book);
  }
  collect(id: string, selected?: readonly string[]): Archive {
    const b = this.book(id), current = this.snapshot(b);
    const include = selected ? new Set(selected) : undefined;
    const takes = b.takes.filter((info) => !include || include.has(info.id));
    if (include && takes.length !== include.size) throw fail('take', 'Refresh the film and choose the takes again.');
    return { format: 1, current, takes: takes.map((info) => ({ info, state: this.readTake(b, info.id) })) };
  }
  copy(id: string, base: string, title: string, take?: string): ProductionView {
    const b = this.checked(id, base), current = take ? this.readTake(b, take) : this.snapshot(b);
    const skipped: string[] = [], takes: Archive['takes'] = [];
    for (const info of b.takes) {
      try { takes.push({ info, state: this.readTake(b, info.id) }); }
      catch { skipped.push(info.title); }
    }
    current.cut.title = title;
    const view = this.install({ format: 1, current, takes });
    return skipped.length ? { ...view, skipped } : view;
  }
  checkpoint(id: string, base: string, title: string, note = ''): ProductionView {
    const b = this.checked(id, base), state = this.snapshot(b), info: TakeInfo = { id: idFor('t'), at: Date.now(), title, note };
    const next = ledger.parse({ ...b, serial: b.serial + 1, takes: [info, ...b.takes] });
    const path = this.path(id, info.id + '.json');
    if (existsSync(path)) throw fail('take', 'Try that take again.');
    publish(path, state);
    try { publish(this.path(id), next); } catch (e) { rmSync(path, { force: true }); throw e; }
    return this.view(next);
  }
  private changed(b: Ledger, current: FilmCut, why: string, added: FrozenScene[] = []): ProductionView {
    const next = ledger.parse({ ...b, serial: b.serial + 1, current, past: [...b.past, { why, token: randomBytes(12).toString('hex'), cut: b.current }].slice(-64), future: [] });
    this.writeScenes(b.id, added, () => publish(this.path(b.id), next));
    return this.view(next);
  }
  add(id: string, base: string, d: SceneDocument): ProductionView {
    const b = this.checked(id, base), { link, source } = this.fresh(d);
    const current = { ...b.current, scenes: [...b.current.scenes, link] };
    still.parse({ cut: { ...current, scenes: [link] }, sources: [source] });
    return this.changed(b, current, 'Add a scene', [source]);
  }
  material(id: string, base: string) {
    return this.fromSnapshot(this.snapshot(this.checked(id, base)));
  }
  /** A render and its continuation keep the scenes they started with, even while the person edits the film. */
  fromSnapshot(saved: Snapshot) {
    const scenes = saved.sources.map(({ id, document }) => ({ id, title: document.title, duration: document.duration, shots: document.shots }));
    const view = { ...saved.cut, scenes, timing: timeline(saved.cut.sequence) };
    const [problem] = cutProblems(view.sequence, scenes, view.fps);
    if (problem) throw fail('incomplete', problem);
    if (!view.timing.total) throw fail('empty', 'Add a shot to the sequence first.');
    const sources = new Map(saved.sources.map((v) => [v.id, v.document]));
    const program = (d: SceneDocument): string => {
      const { code, models } = this.share.partsOf(d);
      for (const m of usedModels(d)) if (!models.has(m)) throw fail('model', `Bring ${m} back to the Library.`);
      return fold([...code]);
    };
    return { saved, view, sources, program };
  }
  sequence(id: string, base: string, edits: CutEdit[]): ProductionView {
    const b = this.checked(id, base), { scenes } = this.view(b);
    const copies: ClipCopy[] = [];
    const sequence = editSequence(b.current.sequence, edits, scenes, b.current.fps, () => idFor('c'), copies);
    return this.changed(b, { ...b.current, sequence, mix: followCut(b.current.mix, sequence, copies) }, 'Edit the sequence');
  }
  mix(id: string, base: string, edits: MixEdit[]): ProductionView {
    const b = this.checked(id, base), { scenes, timing } = this.view(b);
    const mix = changeMix(b.current.mix, edits, timing, scenes, b.current.fps, () => idFor('a'), (name) => captureAudio(dirname(this.root), name));
    return this.changed(b, { ...b.current, mix }, 'Edit the soundtrack');
  }
  audio(ref: Recording): Buffer { return fetchAudio(dirname(this.root), ref); }
  receive(ref: Recording, bytes: Buffer): () => void { return receiveAudio(dirname(this.root), ref, bytes); }
  /** Undo an agent step only while it is still the last edit. A person's newer cut wins. */
  receipt(id: string): { id: string; token: string; why: string } {
    const { token, why } = this.book(id).past.at(-1)!;
    return { id, token, why };
  }
  revert(id: string, token: string): boolean {
    const b = this.book(id);
    if (b.past.at(-1)?.token !== token) return false;
    this.edit(id, this.view(b).base, { op: 'undo' });
    return true;
  }
  edit(id: string, base: string, change: FilmChange, person = true): ProductionView {
    const b = this.checked(id, base);
    if (change.op === 'title') return this.changed(b, { ...b.current, title: change.title }, 'Rename the film');
    if (change.op === 'brief') return this.changed(b, { ...b.current, brief: change.brief, directionBy: person ? 'person' : 'agent' }, 'Change the direction');
    const undo = change.op === 'undo', from = undo ? b.past : b.future, to = undo ? b.future : b.past;
    const turn = from.pop();
    if (!turn) throw fail('empty', `There is nothing to ${change.op}.`);
    to.push({ ...turn, cut: b.current });
    b.current = turn.cut; b.serial++;
    publish(this.path(id), b);
    return this.view(b);
  }
}
