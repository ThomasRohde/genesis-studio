import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import * as z from 'zod';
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
const SCENE = 'genesis-project-1.json', MOST = { bytes: 256 << 20, scene: 16 << 20, code: 32, text: 512 << 10, models: 32, waiting: 4, memory: 512 << 20 }, WAITS_MS = 30 * 60_000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const damaged = (why: string): GenesisError => fail('share.file', `this is not a project of the studio, or it is damaged: ${why}`, 'ask for the file again');
/** Text that shows something else than it does: controls, directions of writing, and signs without a width. */
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/u;
/** Names that Windows gives to devices. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)\.ts$/;
/** Words that the studio shows as its own text. A stranger wrote them, so they stay on one line and hide nothing. */
const words = (most: number) => z.string().max(most).transform((x) => x.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim());
const nodeId = z.string().max(200).regex(/^[a-z][a-z0-9-]*$/), reference = z.object({ node: nodeId, output: z.string().max(200) });
const value = z.union([z.number(), z.boolean(), z.string().max(100_000), z.tuple([z.number(), z.number(), z.number()])]);
/** No honest scene is deeper. It looks without calling itself, because a deep one would end that. */
function isShallow(x: unknown): boolean {
  let row: unknown[] = [x];
  for (let deep = 0; row.length > 0; deep++) { if (deep > 12) return false; row = row.flatMap((v) => (typeof v === 'object' && v !== null ? Object.values(v) : [])); }
  return true;
}
/** Only what the host and the first look at the scene rely on. The studio checks the rest against its generators. */
const scene = z.looseObject({
  genesis: z.literal(1), name: z.string().max(200), title: words(200).transform((x) => x || 'Without a title'), description: words(4000).optional(),
  nodes: z.array(z.looseObject({ id: nodeId, generator: z.string().max(200), label: words(400).optional(), params: z.record(z.string(), value).optional(), inputs: z.record(z.string(), z.union([reference, z.array(reference)])).optional() })).max(5000),
  output: z.array(reference).max(5000), shots: z.array(z.looseObject({ id: z.string().max(200), label: words(400).optional(), start: z.number(), end: z.number(), camera: reference })).max(1000),
  tracks: z.array(z.looseObject({ node: nodeId, param: z.string().max(200), keys: z.array(z.looseObject({ t: z.number(), value })).max(100_000) })).max(5000).optional(),
}).superRefine((d, no) => {
  const ids = new Set(d.nodes.map((n) => n.id)), used = [...d.output, ...d.shots.map((s) => s.camera), ...(d.tracks ?? []), ...d.nodes.flatMap((n) => Object.values(n.inputs ?? {}).flat())];
  if (ids.size !== d.nodes.length) no.addIssue({ code: 'custom', message: 'twice', path: ['nodes'] });
  if (used.some((r) => !ids.has(r.node))) no.addIssue({ code: 'custom', message: 'unknown', path: ['connections'] });
});

export interface Code {
  readonly path: string; readonly text: string; readonly generators: readonly { readonly id: string; readonly title: string }[];
  /** Why the studio will not run it: what in it leads out of a picture. */
  readonly notes: readonly string[];
}
interface Package { readonly size: number; readonly document: SceneDocument; readonly models: readonly { readonly id: string; readonly bytes: Uint8Array<ArrayBuffer> }[]; readonly code: readonly Code[] }
/** What is left of a scene in this studio, and the parts that it cannot make. Null when nothing can be shown. */
export interface Known { readonly document: SceneDocument | null; readonly left: readonly string[] }
export interface Offer { readonly id: string; readonly title: string; readonly models: number; readonly code: readonly Code[]; readonly without: readonly string[]; readonly opens: boolean }
export interface Taken { readonly name: string; readonly title: string; readonly left: readonly string[] }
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

export class Share {
  private readonly studio: Studio;
  private readonly now: () => number;
  private readonly waiting = new Map<string, { readonly given: Package; readonly until: number; busy: boolean }>();
  constructor(studio: Studio, now = Date.now) { this.studio = studio; this.now = now; }

  static roomFor(bytes: number): void { if (bytes > MOST.bytes) throw fail('share.size', `the file has ${Math.ceil(bytes / 2 ** 20)} MB, and the studio takes projects up to ${MOST.bytes >> 20} MB`); }
  static readonly LIMIT = MOST.bytes;

  /** One file with everything that another studio needs to show the project. */
  pack(name: string): Uint8Array<ArrayBuffer> {
    const document = this.studio.scene(name), utf8 = new TextEncoder(), { code, models } = this.partsOf(document);
    const hidden = [...code].find(([, t]) => HIDDEN.test(t));
    if (hidden) throw fail('share.hidden', `${posix.basename(hidden[0])} holds invisible characters, and no other studio would take it`, 'remove them from the file');
    return packFiles([{ name: SCENE, bytes: utf8.encode(JSON.stringify(document)) }, ...[...models].map(([id, bytes]) => ({ name: `models/${id}.model`, bytes })), ...[...code].map(([path, t]) => ({ name: `code/${posix.basename(path)}`, bytes: utf8.encode(t) }))]);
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
    return { id, title: given.document.title, models: given.models.length, code: given.code, without: known.left, opens: known.document !== null };
  }
  refuse(id: string): void { if (!this.waiting.get(id)?.busy) this.waiting.delete(id); }

  /** Takes exactly what `offer` showed. With `code` its programs become part of the studio. */
  async accept(id: string, code: boolean, window: Window): Promise<Taken> {
    this.tidy();
    const w = this.waiting.get(id);
    if (!w || w.busy) throw fail('share.gone', w ? 'the studio brings this project in already' : 'the studio does not have this file any more', w ? undefined : 'choose the file again');
    w.busy = true;
    const { document, models, code: files } = w.given, written: { path: string; hash: string }[] = [], undo: (() => void)[] = [];
    try {
      if (code) {
        const never = files.find((f) => f.notes.length > 0);
        if (never) throw fail('share.outside', `the studio does not run ${posix.basename(never.path)}, because it leads out of a picture: ${never.notes[0]}`, 'open the project without its code');
        this.clashes(files);
        for (const f of inOrder(files)) written.push(await window.write(f.path, f.text));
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
    const files = unpackFiles(bytes, 1 + MOST.models + MOST.code), utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    if (!files) throw damaged('its parts do not fit together');
    if (new Set(files.map((f) => f.name)).size !== files.length) throw damaged('a part is there twice');
    const [first, ...rest] = files, textOf = (b: Uint8Array): string => { try { return utf8.decode(b); } catch { throw damaged('a text in it cannot be read'); } };
    if (first.name !== SCENE || first.bytes.length > MOST.scene) throw damaged('it does not start with a scene');
    let json: unknown;
    try { json = JSON.parse(textOf(first.bytes)); } catch (e) { throw e instanceof GenesisError ? e : damaged('its scene cannot be read'); }
    if (!isShallow(json)) throw damaged('its scene is nested too deeply');
    const parsed = scene.safeParse(json);
    if (!parsed.success) throw damaged(`its scene is wrong at ${parsed.error.issues[0].path.join('.') || 'the start'}`);
    const models: { id: string; bytes: Uint8Array<ArrayBuffer> }[] = [], texts: CodeFile[] = [];
    for (const f of rest) {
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
    if (models.length > MOST.models || texts.length > MOST.code) throw fail('share.size', `a project may bring ${MOST.models} models and ${MOST.code} files of code`);
    const read = await this.studio.read(texts), code = texts.map((f, i): Code => ({ ...f, generators: read[i].generators, notes: read[i].notes.map((d) => `line ${d.path!.split(':')[1]}: ${d.message}`) }));
    return { size: bytes.length, document: parsed.data as unknown as SceneDocument, models, code };
  }
}

/** A file comes after those that it imports, so that the studio never meets one whose import is missing. */
function inOrder(files: readonly Code[]): Code[] {
  const out: Code[] = [], seen = new Set<string>(), visit = (f: Code): void => { if (seen.has(f.path)) return; seen.add(f.path); for (const p of importsOf(f.path, f.text)) { const d = files.find((x) => x.path === p); if (d) visit(d); } out.push(f); };
  files.forEach(visit);
  return out;
}
