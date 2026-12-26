import { keyFor, recordingsOf, type LooseAudio } from './mix-assets.ts';
import { DEVICE, HIDDEN, isShallow, scene } from './scene-data.ts';
import { archive, neededGenerators, usedModels, type Archive, type FrozenScene, type TakeInfo } from './production.ts';
import type { Productions } from './productions.ts';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { decodeModel, MODEL_ID } from '@genesis/geometry/model';
import { GenesisError, toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { packFiles, unpackFiles } from './model-files.ts';
import type { CodeFile, CodeRead } from './code-apart.ts';
import type { Written } from './drafts.ts';

/**
 * A project as one file, to give to somebody: the saved scene, its models, and the generators from `made/` that it uses.
 * Scene and models are data. Generators are programs, and they run in the studio with everything that the person may do there. So a file
 * from somebody else is only read. It waits in the memory of the host until the person has seen its code and said yes or no.
 */
const FILM = 'genesis-production-1.json', SCENE = 'genesis-project-1.json', MOST = { bytes: 256 << 20, scene: 16 << 20, code: 32, text: 512 << 10, models: 32, waiting: 4, memory: 512 << 20 }, WAITS_MS = 30 * 60_000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const damaged = (why: string): GenesisError => fail('share.file', `this is not a project of the studio, or it is damaged: ${why}`, 'ask for the file again');

export interface Code {
  readonly path: string; readonly text: string; readonly generators: readonly { readonly id: string; readonly title: string }[];
  /** Why the studio will not run it: what in it leads out of a picture. */
  readonly notes: readonly string[];
}
export interface SoundOffer { id: string; title: string; kind: string; bytes: number }
interface AudioFile extends LooseAudio { bytes: Buffer }
interface Package { readonly audio: AudioFile[]; readonly film?: Archive; readonly scores?: readonly Code[]; readonly size: number; readonly document: SceneDocument; readonly models: readonly { readonly id: string; readonly bytes: Uint8Array<ArrayBuffer> }[]; readonly code: readonly Code[] }
/** What is left of a scene in this studio, and the parts that it cannot make. Null when nothing can be shown. */
export interface Known { readonly document: SceneDocument | null; readonly left: readonly string[] }
export interface Offer { readonly recordings?: SoundOffer[]; readonly production?: { scenes: number; takes: number; scores: number; brief: string; notes: TakeInfo[]; threads: number; decisions: number }; readonly id: string; readonly title: string; readonly models: number; readonly code: readonly Code[]; readonly without: readonly string[]; readonly opens: boolean }
export interface Taken { readonly production?: string; readonly name: string; readonly title: string; readonly left: readonly string[] }
export interface Studio {
  /** Folder of the generators that people and agents made. */
  readonly made: string;
  /** Text of a made generator. Null when there is none. */
  text(path: string): string | null;
  /** Every generator of the studio with its file. */
  generators(): readonly { readonly id: string; readonly path: string }[];
  /** Looks into code from outside, in a process of its own. */
  read(files: readonly CodeFile[]): Promise<CodeRead[]>;
  model(id: string): Uint8Array | null;
  /** Adds a model that is not there yet, and gives the way back. */
  addModel(id: string, bytes: Uint8Array): () => void;
  scene(name: string): SceneDocument;
  /** Saves under a name that nothing has yet. */
  save(wanted: string, document: SceneDocument): string;
}
/** What needs the window of the person: its generators, and a trial of new ones. */
export interface Window { /** Generators in `except` count as missing, although the studio may have some of that name. */ known(document: SceneDocument, except: readonly string[]): Promise<Known>; write(path: string, text: string): Promise<Pick<Written, 'path' | 'hash'>>; takeBack(path: string, hash: string): void }

const idsOf = (code: readonly Code[]): string[] => code.flatMap((c) => c.generators.map((g) => g.id));
const importsOf = (path: string, text: string): string[] => [...text.matchAll(/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => posix.join(posix.dirname(path), m[1]));


function allSources(film: Archive): FrozenScene[] { return [film.current, ...film.takes.map((t) => t.state)].flatMap((s) => s.sources); }
/** The person reviews each distinct file, including the code in earlier takes. */
function scoresOf(film: Archive): CodeFile[] {
  const unique = new Map<string, CodeFile>();
  for (const { id, score } of allSources(film)) for (const { file, text } of score) {
    if (Buffer.byteLength(text) > MOST.text) throw damaged('a file of sound code is too large');
    const siblings = score.map((x) => x.file).sort();
    const digest = createHash('sha256').update(JSON.stringify([file, siblings, text])).digest('hex');
    unique.set(digest, { path: `Sound/${id}/${digest.slice(0, 8)}/${file}`, text, score: siblings });
  }
  return [...unique.values()];
}
export class Share {
  private readonly studio: Studio;
  private readonly now: () => number;
  private readonly waiting = new Map<string, { readonly given: Package; readonly until: number; busy: boolean }>();
  private readonly films?: Productions;
  constructor(studio: Studio, now = Date.now, films?: Productions) { this.studio = studio; this.now = now; this.films = films; }

  static roomFor(bytes: number): void { if (bytes > MOST.bytes) throw fail('share.size', `the file has ${Math.ceil(bytes / 2 ** 20)} MB, and the studio takes projects up to ${MOST.bytes >> 20} MB`); }
  static readonly LIMIT = MOST.bytes;

  /** One file with everything that another studio needs to show the project. */
  pack(name: string): Uint8Array<ArrayBuffer> {
    const document = this.studio.scene(name), utf8 = new TextEncoder(), { code, models } = this.partsOf(document);
    const hidden = [...code].find(([, t]) => HIDDEN.test(t));
    if (hidden) throw fail('share.hidden', `${posix.basename(hidden[0])} holds invisible characters, and no other studio would take it`, 'remove them from the file');
    return packFiles([{ name: SCENE, bytes: utf8.encode(JSON.stringify(document)) }, ...[...models].map(([id, bytes]) => ({ name: `models/${id}.model`, bytes })), ...[...code].map(([path, t]) => ({ name: `code/${posix.basename(path)}`, bytes: utf8.encode(t) }))]);
  }
  /** Send all named takes. Render caches and private agent conversations never travel. */
  packProduction(id: string, selected?: readonly string[], installed?: ReadonlyMap<string, string>, notes = false, base?: string): Uint8Array<ArrayBuffer> {
    if (!this.films) throw damaged('the studio cannot read a production');
    const data = this.films.collect(id, selected, notes, base), utf8 = new TextEncoder(), text = utf8.encode(JSON.stringify(data));
    if (text.length > 64 << 20) throw fail('share.size', 'The film with its takes is larger than 64 MB.', 'Save a shorter selection of takes.');
    if (installed) for (const { title, sources } of [{ title: 'The current cut', sources: data.current.sources },
      ...data.takes.map(({ info, state }) => ({ title: info.title, sources: state.sources }))]) {
      for (const { document } of sources) {
        const needed = neededGenerators(document.nodes.map((n) => n.generator), installed);
        if (needed.length) throw fail('share.generator', `${title} needs ${needed[0]} in ${document.title}.`, 'Restore that generator in the Library or leave the take out of this file.');
      }
    }
    const code = new Map<string, string>(), models = new Map<string, Uint8Array>();
    for (const { document } of allSources(data)) {
      const parts = this.partsOf(document);
      for (const [file, source] of parts.code) {
        if (HIDDEN.test(source) || Buffer.byteLength(source) > MOST.text) throw fail('share.code', `Check ${file} for hidden characters or a file larger than 512 kB.`);
        code.set(file, source);
      }
      for (const key of usedModels(document)) {
        const bytes = parts.models.get(key);
        if (!bytes) throw fail('share.model', `Bring ${key} back before saving this production.`);
        models.set(key, bytes);
      }
    }
    if (models.size > MOST.models || code.size > MOST.code) throw fail('share.size', 'One production file can carry up to 32 models and 32 generator files.');
    scoresOf(data);
    let used = text.length;
    const audio = [...recordingsOf(data)].map(([key, { ref }]) => {
      const bytes = this.films!.audio(ref);
      Share.roomFor(used += bytes.length);
      return { name: `audio/${key}.wav`, bytes };
    });
    const files = [{ name: FILM, bytes: text }, ...audio, ...[...models].map(([m, bytes]) => ({ name: `models/${m}.model`, bytes })),
      ...[...code].map(([path, source]) => ({ name: `code/${posix.basename(path)}`, bytes: utf8.encode(source) }))];
    Share.roomFor(files.reduce((n, f) => n + f.bytes.length, 32 << 10));
    return packFiles(files);
  }
  /** What a scene needs besides itself: the made files with its generators and all that those import, and its models. */
  partsOf(document: SceneDocument): { readonly code: ReadonlyMap<string, string>; readonly models: ReadonlyMap<string, Uint8Array> } {
    const { studio } = this, used = new Set(document.nodes.map((n) => n.generator.split('@')[0])), code = new Map<string, string>(), models = new Map<string, Uint8Array>();
    const take = (path: string): void => { if (code.has(path) || !path.startsWith(`${studio.made}/`)) return; const t = studio.text(path); if (t === null) return; code.set(path, t); importsOf(path, t).forEach(take); };
    for (const g of studio.generators()) if (used.has(g.id)) take(g.path);
    for (const v of document.nodes.flatMap((n) => Object.values(n.params ?? {}))) { const bytes = typeof v === 'string' && MODEL_ID.test(v) ? studio.model(v) : null; if (bytes) models.set(v as string, bytes); }
    return { code, models };
  }

  /** Reads a file from somebody else. Nothing of it is written, and none of its code runs. */
  async offer(body: Uint8Array, window: Pick<Window, 'known'>): Promise<Offer> {
    Share.roomFor(body.length);
    // A copy, because the parts point into it and nobody else may change it later.
    const bytes = new Uint8Array(body), id = createHash('sha256').update(bytes).digest('hex'), given = await this.read(bytes), known = await window.known(given.document, idsOf(given.code));
    this.tidy();
    this.waiting.delete(id); this.waiting.set(id, { given, until: this.now() + WAITS_MS, busy: false });
    while (this.waiting.size > 1 && (this.waiting.size > MOST.waiting || [...this.waiting.values()].reduce((n, w) => n + w.given.size, 0) > MOST.memory)) this.waiting.delete([...this.waiting].find(([, w]) => !w.busy)?.[0] ?? this.waiting.keys().next().value!);
    if (given.film) {
      const scores = given.scores ?? [], code = [...given.code, ...scores];
      const recordings = given.audio.map(({ ref, title, bytes }) => ({ id: keyFor(ref), title, bytes: bytes.length, kind: ref.kind }));
      return { id, ...(recordings.length ? { recordings } : {}), title: given.film.current.cut.title, models: given.models.length, code, without: [], opens: code.length === 0,
        production: { scenes: given.film.current.sources.length, takes: given.film.takes.length, scores: scores.length, brief: given.film.current.cut.brief, notes: given.film.takes.map((t) => t.info),
          threads: given.film.review?.threads.length ?? 0, decisions: given.film.review?.decisions.length ?? 0 } };
    }
    return { id, title: given.document.title, models: given.models.length, code: given.code, without: known.left, opens: known.document !== null };
  }
  refuse(id: string): void { if (!this.waiting.get(id)?.busy) this.waiting.delete(id); }

  /** Takes exactly what `offer` showed. With `code` its programs become part of the studio. */
  async accept(id: string, code: boolean, window: Window, recordings: string[] = []): Promise<Taken> {
    this.tidy();
    const w = this.waiting.get(id);
    if (!w || w.busy) throw fail('share.gone', w ? 'the studio brings this project in already' : 'the studio does not have this file any more', w ? undefined : 'choose the file again');
    w.busy = true;
    const { document, models, code: files, film } = w.given, written: { path: string; hash: string }[] = [], undo: (() => void)[] = [];
    try {
      if (recordings.length !== w.given.audio.length || w.given.audio.some((a) => !recordings.includes(keyFor(a.ref))))
        throw fail('share.recording', 'Decide on each recording before opening this film.');
      if (film && !code && (files.length || w.given.scores?.length)) throw fail('share.code', 'Review the code before opening this film.');
      if (w.given.scores?.some((s) => s.notes.length > 0)) throw fail('share.sound', 'The studio cannot accept this sound code.', 'Read the warnings and ask for a corrected film.');
      if (code) {
        const never = files.find((f) => f.notes.length > 0);
        if (never) throw fail('share.outside', `the studio does not run ${posix.basename(never.path)}, because it leads out of a picture: ${never.notes[0]}`, 'open the project without its code');
        const fresh = film ? files.filter((f) => this.studio.text(f.path) !== f.text) : files;
        this.clashes(fresh);
        for (const f of inOrder(fresh)) written.push(await window.write(f.path, f.text));
      }
      if (film) {
        if (!this.films) throw damaged('this studio cannot read a production');
        const checked = new Set<string>();
        for (const s of allSources(film)) {
          const key = createHash('sha256').update(JSON.stringify(s.document)).digest('hex');
          if (checked.has(key)) continue;
          checked.add(key);
          const known = await window.known(s.document, []);
          if (!known.document || known.left.length) throw fail('share.scene', `The scene “${s.document.title}” needs parts this studio could not load.`, 'Check the Library and the version of the studio.');
        }
        for (const m of models) undo.push(this.studio.addModel(m.id, m.bytes));
        for (const { ref, bytes } of w.given.audio) undo.push(this.films.receive(ref, bytes));
        const installed = this.films.install(film);
        this.waiting.delete(id);
        return { production: installed.id, name: installed.scenes[0].name, title: installed.title, left: [] };
      }
      // Without its code a part is missing, also when the studio has another one of that name. That one would show something else.
      const known = await window.known(document, code ? [] : idsOf(files));
      if (!known.document) throw fail('share.empty', code ? 'this project shows nothing in this studio, also with its code' : 'without its code nothing of this project can be shown');
      for (const m of models) undo.push(this.studio.addModel(m.id, m.bytes));
      const name = this.studio.save(document.name, known.document);
      this.waiting.delete(id);
      return { name, title: document.title, left: known.left };
    } catch (e) {
      w.busy = false;
      for (const f of undo) f();
      // The last one first, because it may import the others.
      const stays = written.reverse().filter((f) => { try { window.takeBack(f.path, f.hash); return false; } catch { return true; } });
      if (stays.length) throw new GenesisError([...toDiagnostics(e), { severity: 'error', code: 'share.stays', message: `${stays.map((f) => f.path).join(', ')} could not be taken back and still runs in your studio`, hint: 'take it out of the studio by hand' }]);
      throw e;
    }
  }
  private tidy(): void { for (const [id, w] of this.waiting) if (w.until < this.now() && !w.busy) this.waiting.delete(id); }

  /** The names of files are fixed, because files import each other, and so are the ids of generators, because scenes name them. */
  private clashes(files: readonly Code[]): void {
    for (const f of files) {
      if (this.studio.text(f.path) !== null) throw fail('share.clash', `your studio has another file ${posix.basename(f.path)} already`, 'open the project without its code, or rename your own file first');
      const own = this.studio.generators().find((g) => f.generators.some((x) => x.id === g.id));
      if (own) throw fail('share.clash', `your studio has another generator "${own.id}" already`, 'open the project without its code. That part is then missing');
    }
  }
  private async read(bytes: Uint8Array<ArrayBuffer>): Promise<Package> {
    const files = unpackFiles(bytes, 1 + MOST.models + MOST.code + 128), utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    if (!files) throw damaged('its parts do not fit together');
    if (new Set(files.map((f) => f.name)).size !== files.length) throw damaged('a part is there twice');
    const [first, ...rest] = files, textOf = (b: Uint8Array): string => { try { return utf8.decode(b); } catch { throw damaged('a text in it cannot be read'); } };
    if (first.name === FILM ? first.bytes.length > 64 << 20 : first.name !== SCENE || first.bytes.length > MOST.scene) throw damaged('it does not start with a scene or production');
    let json: unknown;
    try { json = JSON.parse(textOf(first.bytes)); } catch (e) { throw e instanceof GenesisError ? e : damaged('its scene cannot be read'); }
    let film: Archive | undefined;
    if (first.name === FILM) {
      const result = archive.safeParse(json);
      if (!result.success || !this.films) throw damaged('the production format is newer than this studio or one of its scenes or takes is incomplete');
      film = result.data;
      // A file name from the other computer is never a reference into this Library.
      for (const { cut } of [film.current, ...film.takes.map((t) => t.state)]) for (const { source } of cut.mix.tracks) {
        if ('take' in source) source.take = keyFor(source) + '.wav';
      }
      // The sender cannot assert that any direction came from the receiving person.
      for (const { cut } of [film.current, ...film.takes.map((t) => t.state)]) cut.directionBy = 'imported';
      for (const { info } of film.takes) info.by = 'imported';
      for (const t of film.review?.threads ?? []) for (const p of t.posts) p.by = 'imported';
      for (const d of film.review?.decisions ?? []) d.by = 'imported';
    }
    const firstScene = film?.current.sources[0].document ?? json;
    if (!isShallow(firstScene)) throw damaged('its scene is nested too deeply');
    const parsed = scene.safeParse(firstScene);
    if (!parsed.success) throw damaged(`its scene is wrong at ${parsed.error.issues[0].path.join('.') || 'the start'}`);
    const models: { id: string; bytes: Uint8Array<ArrayBuffer> }[] = [], texts: CodeFile[] = [];
    const requested = film ? recordingsOf(film) : new Map<string, LooseAudio>(), audio: AudioFile[] = [];
    for (const f of rest) {
      const key = /^audio\/((?:sound|import)-[a-f0-9]{64})\.wav$/.exec(f.name)?.[1];
      if (key) {
        const take = requested.get(key), bytes = Buffer.from(f.bytes.buffer, f.bytes.byteOffset, f.bytes.byteLength);
        if (!take || bytes.length > 116_000_000 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' ||
            createHash('sha256').update(bytes).digest('hex') !== take.ref.hash) throw damaged('a recording is incomplete or changed');
        requested.delete(key); audio.push({ ...take, bytes });
        continue;
      }
      const model = /^models\/([a-z0-9-]{1,80})\.model$/.exec(f.name)?.[1], file = /^code\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*\.ts)$/.exec(f.name)?.[1];
      if (model !== undefined && MODEL_ID.test(model)) {
        const own = f.bytes.slice();
        if (createHash('sha256').update(own).digest('hex').slice(0, 12) !== model.slice(-12)) throw damaged(`the model "${model}" is not the one that it says`);
        try { decodeModel(model, own); } catch (e) { throw damaged(toDiagnostics(e)[0].message); }
        models.push({ id: model, bytes: own });
      } else if (file !== undefined && file !== 'index.ts' && !DEVICE.test(file)) {
        const text = textOf(f.bytes), path = `${this.studio.made}/${file}`;
        if (f.bytes.length > MOST.text) throw fail('share.size', `${file} is larger than ${MOST.text >> 10} kB`);
        if (HIDDEN.test(text)) throw fail('share.hidden', `${file} holds invisible characters, so it may do something else than it shows`, 'do not trust this file. Ask the person who sent it');
        // What the studio has already, letter by letter, brings nothing new.
        if (this.studio.text(path) !== text) texts.push({ path, text });
      } else throw damaged('it holds a part that the studio does not know');
    }
    if (requested.size) throw damaged('a recording is missing');
    if (models.length > MOST.models || texts.length > MOST.code) throw fail('share.size', `a project may bring ${MOST.models} models and ${MOST.code} files of code`);
    const read = await this.studio.read(texts), code = texts.map((f, i): Code => ({ ...f, generators: read[i].generators, notes: read[i].notes.map((d) => `line ${d.path!.split(':')[1]}: ${d.message}`) }));
    if (film) {
      const used = new Set(allSources(film).flatMap((s) => usedModels(s.document)));
      if (used.size !== models.length || models.some((m) => !used.has(m.id))) throw damaged('the models do not match the scenes');
    }
    const scores = film ? scoresOf(film) : [], checked = scores.length ? await this.studio.read(scores) : [];
    if (checked.length !== scores.length) throw damaged('the sound code could not be checked');
    const sound = scores.map((s, i): Code => ({ path: s.path, text: s.text, generators: [], notes: checked[i].notes.map((n) => n.message) }));
    return { size: bytes.length, audio, document: parsed.data as unknown as SceneDocument, models, code, ...(film ? { film, scores: sound } : {}) };
  }
}

/** A file comes after those that it imports, so that the studio never meets one whose import is missing. */
function inOrder(files: readonly Code[]): Code[] {
  const out: Code[] = [], seen = new Set<string>(), visit = (f: Code): void => { if (seen.has(f.path)) return; seen.add(f.path); for (const p of importsOf(f.path, f.text)) { const d = files.find((x) => x.path === p); if (d) visit(d); } out.push(f); };
  files.forEach(visit);
  return out;
}
