import type { Mix } from './audition.ts';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as z from 'zod';
import { GenesisError, toDiagnostics, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { aboutScene } from './film-keys.ts';
import { removeFolder } from './remove.ts';
import { hashOf, readSource, writeSource } from './source.ts';
import { backEdits, changesOf, overtaken, placeName, type Change } from './work-changes.ts';
import type { aboutSchema, pictureSchema } from './work-commands.ts';

/** What the Agent view shows, and the rules between a person and an agent. The open scene is the truth about the picture. This is the truth about the work. */
export type About = z.output<typeof aboutSchema>;
/** What the person shows with some words. The file lies with `Shown`. */
export type Picture = z.output<typeof pictureSchema>;
interface Showing { readonly pictures?: readonly Picture[] }
export interface Task extends Showing { readonly n: number; readonly at: number; readonly text: string; readonly about: About | null }
export interface Note extends Showing { readonly n: number; readonly at: number; readonly text: string; readonly about: About | null; answer?: string; /** The agent has been given it. */ read: boolean }
export interface Held { /** For a person, such as "Key light, power". */ readonly name: string; now: string; readonly at: number }
interface Base { readonly n: number; readonly at: number; readonly why: string; /** Id of the agent, when it gave one. */ readonly agent: string | null }
/** `rejected` by the agent itself, `undone` by the person. */
type Fate = 'done' | 'rejected' | 'undone';
export interface EditStep extends Base { readonly kind: 'edit'; readonly changes: readonly Change[]; state: Fate; reason?: string }
/** A generator that a file makes. */
export interface Made { readonly id: string; readonly title: string; /** It was not there before. */ readonly new: boolean }
export interface SourceStep extends Base { readonly kind: 'source'; readonly path: string; /** Hashes of the texts. Null for a new file. */ readonly before: string | null; readonly after: string; readonly generators?: readonly Made[]; state: Fate; reason?: string }
/** A scene with unsaved changes that is not in the window now but waits beside it. First it is the one of the person, and after they brought it back the one of the agent. */
export interface Aside { readonly id: string; readonly title: string; readonly whose: 'person' | 'agent' }
/** Another scene took the place of the one before. It can be taken back only with the whole round. */
export interface SceneStep extends Base { readonly kind: 'scene'; readonly scene: string; readonly title: string; aside?: Aside }
export interface LookStep extends Base { readonly kind: 'look'; readonly what: 'frame' | 'sheet' | 'film' | 'window'; readonly path: string; readonly width: number; readonly height: number; readonly time?: number; readonly shot?: string; /** A small copy is kept. */ readonly copy: boolean }
/** A file that the agent added to the project. It stays when the round is taken back, because nothing else was lost by it. */
export interface FileStep extends Base { readonly kind: 'file'; readonly what: 'project' | 'model' | 'recording' | 'film' | 'take' | 'score'; readonly score?: string; readonly production?: string; readonly film?: { id: string; token: string; why: string }; readonly name: string; /** Something was there before, and is kept. */ readonly before: boolean }
export type Step = EditStep | SourceStep | SceneStep | LookStep | FileStep;
export interface Focus { readonly at: number; readonly node?: string; readonly time?: number; readonly shot?: string; readonly file?: string }
/** Code that did not pass its trial, so nothing was written. */
export interface Draft { readonly at: number; readonly path: string; readonly tries: number; /** What was wrong, for a person who wants to know. */ readonly problem: string }
export interface SharedReview {
  readonly at: number; readonly start: number; readonly seconds: number; readonly soundSeconds?: number; readonly source: string;
  readonly frames: boolean; readonly audio: boolean; readonly levels: boolean; readonly program: string;
}
export interface Past { readonly productions?: readonly string[]; readonly reviews?: readonly SharedReview[]; /** Older records have no scene. */ readonly scene?: string; readonly comments?: readonly { text: string; answer?: string }[]; aside?: Aside; readonly recordings?: string[]; readonly at: number; readonly words: string | null; readonly verdict: 'kept' | 'undone'; readonly steps: number; readonly says: string | null; /** Ideas of the agent for a next task. */ readonly next?: readonly string[]; /** Files that could not go back. */ readonly left?: readonly string[]; readonly whyLeft?: Readonly<Record<string, string>> }
/** The scene in a window, such as when a round began. */
export interface Start { readonly document: SceneDocument; readonly project: ProjectRef | null; /** The scene as it was opened or last saved, when that is another one. */ readonly clean: SceneDocument | null; readonly unsaved: boolean }
export interface ProjectRef { readonly name: string; readonly hash: string }
export interface WorkState {
  tasks: Task[]; status: 'idle' | 'working' | 'review'; paused: number | null; says: string | null; /** Ideas of the agent for what the person could ask next. */ next: readonly string[]; focus: Focus | null; /** Since the last step. */ draft: Draft | null;
  round: { readonly at: number; /** Null when an agent changed the scene without saying why it came. */ readonly words: string | null; readonly task: number | null; readonly about?: About; readonly pictures?: readonly Picture[]; readonly comparison?: Mix; readonly mixes?: Mix[]; readonly reviews?: readonly SharedReview[]; scene: string; /** Id of the window it happens in. */ window: string; /** The person brought the scene from before the round back into the window. */ back?: boolean; /** That paused the agent, and not a press on Pause. It ends with the reason for it. */ halted?: boolean } | null;
  steps: Step[]; notes: Note[]; held: Record<string, Held>; /** What the person holds in scenes that are not in the window now, by the name of the scene. */ away?: Record<string, Record<string, Held>>; past: Past[];
  /** Counts tasks and notes, so that a number never means two things. */
  count: number;
  seen: number | null;
  /** The agent that was here last, by the name it signs with. */
  agent: string | null;
  /** Counts what the person did. An agent waits for the next one. */
  news: number; last: { readonly n: number; readonly what: string; readonly of?: string }[];
}
export interface WorkView extends WorkState { /** Agents that wait for the person at this moment. */ readonly listening: number }

/** The studio windows, by their ids. A call waits a moment for a window that reloads, and fails when it is closed. */
export interface Desk {
  revertScore?: (scene: string, hash: string) => boolean;
  revertFilm?: (id: string, token: string) => boolean;
  removeMix?: (mix: Mix) => Promise<boolean>;
  /** Writes a copy of the scene in a window, so that it can come back. */
  keep?(window: string): Promise<{ id: string; title: string }>;
  /** A scene that waits beside a window. */
  kept?(id: string): Start;
  /** The open scene, and the project on disk behind it. */
  scene(window: string): Promise<Start>;
  /** The open scene with these edits, checked but not applied. */
  tried(window: string, edits: readonly SceneEdit[]): Promise<SceneDocument>;
  /** Writes edits into the history of the window. */
  edit(window: string, edits: readonly SceneEdit[], label: string, author: string): Promise<void>;
  open(window: string, start: Start): Promise<void>;
  /** Throws when the agent that asks has no more say, because the person stopped it. */
  still?(): void;
  /** Checks the other windows and stored work before Undo takes a generator or a module away. */
  checkCode?(path: string, added: readonly string[], remove: boolean): Promise<void>;
  /** Removes a file of the agent that still has this text, and fails when the studio must not. Without it new files always stay. */
  remove?(path: string, hash: string): void;
  /** Tells every window that something about the work changed. */
  changed(): void;
}
const fail = (code: string, message: string, hint?: string, path?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(path ? { path } : {}), ...(hint ? { hint } : {}) });
const clock = (t: number): string => new Date(t).toTimeString().slice(0, 5);
const labelsOf = (...docs: readonly SceneDocument[]) => (id: string): string | undefined => { for (const d of docs) { const n = d.nodes.find((x) => x.id === id); if (n) return n.label ?? n.id; } return undefined; };
const aboutText = (a: About | null): string => { if (!a) return ''; const at = [a.node && (a.param ? `${a.node}.${a.param}` : a.node), a.file, a.time !== undefined && `${+a.time.toFixed(2)} s`, a.shot && `shot ${a.shot}`].filter(Boolean); return at.length ? ` (about ${at.join(', ')} in ${a.scene})` : ''; };
/** Commands that add a file to the project, whichever window the agent works in. */
export const FILES: Readonly<Record<string, FileStep['what']>> = { 'sound.compose': 'score', 'production.create': 'film', 'production.copy': 'film', 'production.add': 'film', 'mix.edit': 'film', 'sequence.edit': 'film', 'production.edit': 'film', 'production.propose': 'take', 'production.checkpoint': 'take', 'scene.save': 'project', 'project.save': 'project', 'model.bring': 'model', 'sound.import': 'recording' };
const picturesText = (p: Showing['pictures']): string => (p?.length ? ` (with ${p.length === 1 ? 'a picture' : `${p.length} pictures`})` : '');
const withPictures = (p: Showing['pictures']): Showing => (p?.length ? { pictures: p } : {});
/** Commands that change the scene or the code. Everything else an agent may do during a pause. */
const CHANGES = new Set(['scene.edit', 'scene.undo', 'scene.redo', 'scene.open', 'scene.create', 'source.write', ...Object.keys(FILES)]);
const LOOKS: Readonly<Record<string, LookStep['what']>> = { 'render.frame': 'frame', 'render.sheet': 'sheet', 'sequence.render': 'film', 'render.video': 'film', 'studio.look': 'window' };
/** Code of the refusal when a draft does not work. */
const TRIAL = 'source.trial';
/** The view shows so many rounds. Of older ones only the beginning of a long report stays. */
const KEPT_REPORTS = 12;
const LIMIT = 500, UNDONE = 'with undo';

export class WorkDesk {
  private readonly dir: string;
  private readonly desk: Desk;
  private readonly root: string;
  private readonly s: WorkState;
  private readonly waiting = new Set<() => void>();
  private lane: Promise<unknown> = Promise.resolve();
  constructor(dir: string, desk: Desk, root: string) { this.dir = dir; this.desk = desk; this.root = root; this.s = this.load(); }

  // ---------------------------------------------------------------- state
  private load(): WorkState {
    const s: WorkState = { tasks: [], status: 'idle', paused: null, says: null, next: [], focus: null, draft: null, round: null, steps: [], notes: [], held: {}, past: [], count: 0, seen: null, agent: null, news: 0, last: [] }, file = join(this.dir, 'state.json');
    if (!existsSync(file)) return s;
    // An unreadable file must not silently free what the person holds. It is kept aside, and the pause stays until a person lifts it.
    try { return { ...s, ...(JSON.parse(readFileSync(file, 'utf8')) as WorkState) }; } catch { renameSync(file, join(this.dir, `state-unreadable-${Date.now()}.json`)); return { ...s, paused: Date.now() }; }
  }
  private save(): void {
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, 'state.json');
    writeFileSync(`${file}.new`, JSON.stringify(this.s)); renameSync(`${file}.new`, file);
    this.desk.changed();
  }
  /** Something that the person did. Agents that wait hear about it. News about the same thing replaces older news. */
  private tell(what: string, of?: string): void {
    const { s } = this;
    s.last = [...s.last.filter((x) => of === undefined || x.of !== of), { n: ++s.news, what, ...(of === undefined ? {} : { of }) }].slice(-60);
    this.save();
    for (const f of [...this.waiting]) f();
  }
  private inLane<T>(f: () => Promise<T> | T): Promise<T> { const r = this.lane.then(f); this.lane = r.catch(() => undefined); return r; }
  private alive(): void { this.s.seen = Date.now(); }
  /** An agent called. Its name stands in the view. */
  heard(agent: string): void { this.s.agent = agent; this.alive(); }
  view(scene?: string): WorkView {
    const { past } = this.s;
    return { ...this.s, past: scene === undefined ? past : past.filter((p) => aboutScene(p, scene)), listening: this.waiting.size };
  }
  /** Save a receipt for what the host returned. Never store media or infer perception. */
  shared(at: number, entry: SharedReview): void {
    if (this.s.round?.at !== at) return;
    this.s.round = { ...this.s.round, reviews: [...(this.s.round.reviews ?? []), entry].slice(-50) };
    this.save();
  }
  /** Offer both films to the person who requested the mix, even after a reload. */
  comparison(at: number, mix: Mix): void {
    if (this.s.round?.at !== at) return;
    this.s.round = { ...this.s.round, comparison: mix, mixes: [...(this.s.round.mixes ?? []), mix] };
    this.save();
  }
  /** Every picture that some words still name. */
  get pictures(): readonly Picture[] { const { s } = this; return [...s.tasks, ...s.notes, ...(s.round ? [s.round] : [])].flatMap((x: Showing) => x.pictures ?? []); }
  /** Those that belong to the work at hand, so an agent has to see them before it goes on. */
  get toSee(): readonly Picture[] { const { s } = this; return [...(s.round?.pictures ?? []), ...s.notes.filter((n) => n.answer === undefined).flatMap((n) => n.pictures ?? [])]; }
  get open(): boolean { return this.s.round !== null; }
  private start(): Start { return JSON.parse(readFileSync(join(this.dir, 'before.json'), 'utf8')) as Start; }
  before(): SceneDocument { if (!this.s.round) throw fail('work.before', 'no round of work is open, so there is no "before"'); return this.start().document; }
  /** Refuses while the person has paused the work. */
  mayChange(): void { this.desk.still?.(); if (this.s.paused !== null) { this.alive(); throw fail('work.paused', `the person paused you at ${clock(this.s.paused)}`, 'wait with work.wait. You may still read, review a film and answer notes'); } }

  // ---------------------------------------------------------------- what an agent does with other commands
  /**
   * Runs a command of an agent under the rules, and writes down what it changed. `window` is where the agent works. Beside
   * the windows nobody watches, so scripts and headless work go on as if this desk were not there.
   */
  async around(method: string, params: Record<string, unknown>, agent: string | null, window: string | null, go: () => Promise<unknown>): Promise<unknown> {
    if (window === null) return go();
    if (!CHANGES.has(method)) {
      const result = await go();
      // A look at the window without its picture shows nothing that the person would want to see again.
      if (LOOKS[method] && window === this.s.round?.window && (method !== 'studio.look' || params['picture'] === true)) await this.inLane(() => this.looked(LOOKS[method], params, result as Record<string, unknown>, agent));
      return result;
    }
    return this.inLane(async () => {
      this.mayChange();
      // Files belong to the project and not to a window, so the open round has every change of code.
      if (method === 'source.write') return this.wrote(window, params as { path: string; base: string | null; why?: string }, agent, go);
      if (FILES[method]) {
        const from = method === 'scene.save' && this.shownIn(window) ? (await this.desk.scene(window)).document.name : undefined;
        const r = (await go()) as { step?: { name: string; before: boolean } };
        if (from && r.step && (await this.desk.scene(window)).document.name === r.step.name) this.followSave(window, from, r.step.name);
        // A file alone opens no round, and does not end a review.
        if (r.step && this.s.round?.window === window) { this.s.steps.push({ ...this.next(String(params['why'] ?? ''), agent), kind: 'file', what: FILES[method], ...r.step }); this.alive(); this.save(); }
        return r;
      }
      // One round at a time. Work in another window stands in the history of that window.
      if (this.s.round && this.s.round.window !== window) return go();
      if (method === 'scene.open' || method === 'scene.create') return this.opened(window, agent, go);
      const start = await this.desk.scene(window), { document: before } = start;
      this.sameScene(before);
      if (method === 'scene.edit') {
        const { edits, label, why } = params as { edits: SceneEdit[]; label?: string; why?: string }, after = await this.desk.tried(window, edits);
        this.guard(changesOf(before, after), before, after);
        const result = await go();
        this.ensure(window, start);
        const current = (await this.desk.scene(window)).document;
        this.edited(before, current, why ?? label ?? '', agent);
        this.followSave(window, before.name, current.name);
        return result;
      }
      const result = await go();
      const current = (await this.desk.scene(window)).document;
      this.stepped(current);
      this.followSave(window, before.name, current.name);
      this.alive(); this.save();
      return result;
    });
  }
  /** After an undo or redo of the agent, its steps say whether they still stand. */
  private stepped(d: SceneDocument): void {
    for (const x of this.s.steps) if (x.kind === 'edit') {
      if (x.state === 'done' && overtaken(d, x.changes.map((c) => ({ ...c, was: c.now, now: c.was }))).length === 0) { x.state = 'rejected'; x.reason = UNDONE; } else if (x.state === 'rejected' && x.reason === UNDONE && overtaken(d, x.changes).length === 0) { x.state = 'done'; delete x.reason; }
    }
  }
  /** False for commands that this desk has nothing to do with. */
  /** Whether the steps of the open round are shown in this window. */
  shownIn(window: string | null): boolean { return window !== null && this.s.round?.window === window; }
  minds(method: string): boolean { return CHANGES.has(method) || LOOKS[method] !== undefined; }
  /** Save As and a new name continue the same task and protections, also when the name goes back. Opening another scene does neither. */
  followSave(window: string | null, from: string, to: string): void {
    const { round } = this.s;
    if (round && round.window === window && from === round.scene && from !== to) {
      round.scene = to;
      this.save();
    }
  }
  /** Refuses changes at places that belong to the person. */
  private sameScene(d: SceneDocument): void {
    const scene = this.s.round?.scene;
    if (scene && d.name !== scene) throw fail('work.elsewhere', `the open task is in "${scene}"`, 'return to that scene before changing it or taking a step back');
  }
  private guard(changes: readonly Change[], ...docs: readonly SceneDocument[]): void {
    for (const c of changes) {
      // A held setting also protects its node from being removed.
      const at = this.s.held[c.place] ? c.place : c.now === null && !c.place.includes('.') ? Object.keys(this.s.held).find((k) => k.startsWith(`${c.place}.`)) : undefined, h = at === undefined ? undefined : this.s.held[at];
      if (h) { this.alive(); this.save(); throw fail('work.held', `the person set "${placeName(at!, labelsOf(...docs))}" at ${clock(h.at)}${h.now ? ` (${h.now})` : ''}, so it is theirs. Nothing was changed`, 'leave it as it is and work with the rest. Only the person can release it', at); }
    }
  }
  /** An agent that changes something without a word still gets a round, so that the person sees it and can take it back. */
  private ensure(window: string, start: Start): void { if (!this.s.round) this.openRound(null, null, window, start); }
  private add(step: Step): Step { this.s.steps.push(step); this.s.draft = null; if (this.s.status !== 'idle') this.s.status = 'working'; this.alive(); this.save(); return step; }
  private next(why: string, agent: string | null): Base { return { n: (this.s.steps.at(-1)?.n ?? 0) + 1, at: Date.now(), why, agent }; }
  private edited(before: SceneDocument, after: SceneDocument, why: string, agent: string | null): void {
    const changes = changesOf(before, after);
    if (changes.length === 0) return;
    if (this.s.steps.length >= LIMIT) throw fail('work.steps', `a round holds at most ${LIMIT} steps`, 'show the person what you have with work.show');
    this.add({ ...this.next(why, agent), kind: 'edit', changes, state: 'done' });
  }
  private async wrote(window: string, p: { path: string; base: string | null; why?: string }, agent: string | null, go: () => Promise<unknown>): Promise<unknown> {
    const old = p.base === null ? null : readSource(p.path).text;
    let r: { path: string; hash: string; generators?: readonly Made[] };
    try { r = (await go()) as typeof r; } catch (e) {
      const [first, ...more] = toDiagnostics(e), d = this.s.draft;
      if (first.code === TRIAL && this.s.round) { this.s.draft = { at: Date.now(), path: p.path, tries: d?.path === p.path ? d.tries + 1 : 1, problem: (more[0] ?? first).message.slice(0, 400) }; this.alive(); this.save(); }
      throw e;
    }
    if (!this.s.round) this.ensure(window, await this.desk.scene(window));
    if (old !== null) this.keepText(old);
    this.keepText(readSource(r.path).text);
    this.add({ ...this.next(p.why ?? '', agent), kind: 'source', path: r.path, before: old === null ? null : hashOf(old), after: r.hash, ...(r.generators?.length ? { generators: r.generators } : {}), state: 'done' });
    return r;
  }
  private async opened(window: string, agent: string | null, go: () => Promise<unknown>): Promise<unknown> {
    const start = await this.desk.scene(window), result = await go(), { document: d } = await this.desk.scene(window);
    this.ensure(window, start);
    this.nowIn(start.document.name, d.name); delete this.s.round!.back;
    const { kept } = (result ?? {}) as { kept?: string }, aside: Aside | undefined = kept?.startsWith('yours-') ? { id: kept, title: start.document.title, whose: 'person' } : undefined;
    this.add({ ...this.next('', agent), kind: 'scene', scene: d.name, title: d.title, ...(aside ? { aside } : {}) });
    return result;
  }
  /** What the person holds belongs to a scene, so it goes and comes back with it. */
  private nowIn(from: string, to: string): void {
    const { s } = this;
    s.round!.scene = to;
    if (from !== to) { s.away = { ...s.away, [from]: s.held }; s.held = s.away[to] ?? {}; }
  }
  private looked(what: LookStep['what'], p: Record<string, unknown>, r: Record<string, unknown>, agent: string | null): void {
    // Outside a round a render is no part of any work. The Renders view shows it.
    if (!this.s.round) return;
    const base = this.next('', agent), from = typeof r['look'] === 'string' ? join(this.root, r['look']) : null, copy = from !== null && existsSync(from);
    if (copy) { mkdirSync(join(this.dir, 'looks'), { recursive: true }); copyFileSync(from, join(this.dir, 'looks', `${base.n}.png`)); }
    this.add({ ...base, kind: 'look', what, path: String(r['path'] ?? r['out'] ?? ''), width: Number(r['width'] ?? 0), height: Number(r['height'] ?? 0), copy, ...(what === 'frame' ? { time: Number(p['time'] ?? 0) } : {}), ...(typeof p['shot'] === 'string' ? { shot: p['shot'] } : {}) });
  }
  code(n: number): { path: string; before: string | null; after: string } {
    const x = this.s.steps.find((y) => y.n === n);
    if (x?.kind !== 'source') throw fail('work.step', `step ${n} changed no code`);
    return { path: x.path, before: x.before === null ? null : this.textOf(x.before), after: this.textOf(x.after) };
  }
  /** Removing a generator can break another scene even if the change was to an existing file. */
  private async undoCode(x: SourceStep, d: SceneDocument, by: string): Promise<void> {
    const now = readSource(x.path), remove = x.before === null;
    if (now.hash !== x.after) throw fail('work.later', `${x.generators?.length ? `the code of "${x.generators.map((g) => g.title).join(', ')}"` : x.path} changed again after step ${x.n}`, 'take the later steps back first', x.path);
    const added = new Set(x.generators?.filter((g) => g.new).map((g) => g.id));
    if (remove || added.size) {
      const users = d.nodes.filter((n) => added.has(n.generator.split('@')[0])).map((n) => n.label ?? n.id);
      if (users.length) throw fail('work.in-use', `the scene uses this generator in ${users.join(', ')}`, 'take that step back first');
      await this.desk.checkCode?.(x.path, [...added], remove);
    }
    if (by !== 'you') this.mayChange();
    // Both operations recheck the hash on disk after waiting for the windows.
    if (x.before !== null) writeSource(x.path, this.textOf(x.before), now.hash);
    else if (this.desk.remove) this.desk.remove(x.path, now.hash);
    else throw fail('work.new-file', `step ${x.n} made the file ${x.path}, and the studio does not remove it`, 'remove it yourself if you do not want it');
  }
  look(n: number): { png: string } {
    const x = this.s.steps.find((y) => y.n === n), file = join(this.dir, 'looks', `${n}.png`);
    if (x?.kind !== 'look' || !x.copy || !existsSync(file)) throw fail('work.look', `step ${n} has no picture`);
    return { png: readFileSync(file).toString('base64') };
  }
  /** Texts that a step replaced, by their hash. */
  private keepText(text: string): void { const dir = join(this.dir, 'texts'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${hashOf(text)}.ts.txt`), text); }
  private textOf(hash: string): string { return readFileSync(join(this.dir, 'texts', `${hash}.ts.txt`), 'utf8'); }

  // ---------------------------------------------------------------- the agent
  private openRound(words: string | null, task: number | null, window: string, start: Start, about?: About | null, pictures?: Showing['pictures']): void {
    const { s } = this;
    mkdirSync(this.dir, { recursive: true });
    // The pictures of the round before are no longer shown anywhere.
    removeFolder(join(this.dir, 'looks'));
    writeFileSync(join(this.dir, 'before.json'), JSON.stringify(start));
    Object.assign(s, { round: { at: Date.now(), words, task, ...(about ? { about } : {}), ...withPictures(pictures), scene: start.document.name, window }, status: 'working', says: null, next: [], focus: null, draft: null, steps: [], notes: s.notes.filter((n) => n.answer === undefined), held: {}, away: {} });
    this.alive();
  }
  /** The window of the round and its scene, or nothing when no round is open. */
  get place(): { readonly window: string; readonly scene: string } | null { return this.s.round; }
  /** The round goes on in another window, because its own was closed. */
  moveTo(window: string): void { if (this.s.round) { this.s.round.window = window; this.tell('The person closed the window and goes on in another one.'); } }
  begin(i: { task?: number | undefined; words?: string | undefined }, window: string | null): Promise<{ words: string | null; scene: string; news: number }> {
    return this.inLane(async () => {
      const { s } = this;
      this.mayChange();
      if (window === null) throw fail('work.window', 'you have no studio window, so nobody would see your work', 'open one with studio.open, or move to one with scene.use');
      const task = i.task === undefined ? null : s.tasks.find((t) => t.n === i.task);
      if (task === undefined) throw fail('work.task', `there is no waiting task ${i.task}`, `waiting: ${s.tasks.map((t) => t.n).join(', ') || 'none'}`);
      if (s.round) {
        const words = task?.text ?? i.words!;
        // Steps came first and the reason afterwards. The round gets its words now.
        if (s.round.words === null) { s.round = { ...s.round, words, task: task?.n ?? null, ...(task?.about ? { about: task.about } : {}), ...withPictures(task?.pictures) }; if (task) s.tasks = s.tasks.filter((t) => t !== task); this.alive(); this.save(); return this.brief(); }
        throw fail('work.open', `a round is open already: "${s.round.words}"`, s.status === 'review' ? 'the person has not decided about it yet. Wait with work.wait' : 'go on with it, and ask for the decision with work.show');
      }
      this.openRound(task?.text ?? i.words!, task?.n ?? null, window, await this.desk.scene(window), task?.about, task?.pictures);
      if (task) s.tasks = s.tasks.filter((t) => t !== task);
      this.save();
      return { ...this.brief(), ...(task?.about ? { about: task.about } : {}) };
    });
  }
  private brief(): Showing & { words: string | null; scene: string; news: number } { const { words, scene, pictures } = this.s.round!; return { words, scene, news: this.s.news, ...withPictures(pictures) }; }
  private needRound(): void { if (!this.s.round) throw fail('work.round', 'no round of work is open', 'start one with work.begin'); }
  say(i: { says: string } & Omit<Focus, 'at'>): object {
    const { s } = this, { says, ...at } = i;
    this.needRound();
    s.says = says; s.focus = Object.keys(at).length ? { ...at, at: Date.now() } : s.focus; this.alive(); this.save();
    return { news: s.news, paused: s.paused !== null };
  }
  show(says: string, next: readonly string[] = []): object {
    this.needRound(); this.mayChange();
    this.s.status = 'review'; this.s.says = says; this.s.next = next; this.alive(); this.save();
    return { asked: true, news: this.s.news, next: 'work.wait returns when the person answers or decides' };
  }
  answer(n: number, text: string): object {
    const note = this.s.notes.find((x) => x.n === n);
    if (!note) throw fail('work.note', `there is no note ${n}`);
    note.answer = text; note.read = true; this.alive(); this.save();
    return note;
  }
  async wait(since: number, seconds: number, signal?: AbortSignal): Promise<object> {
    const { s } = this;
    this.alive();
    if (s.news <= since && seconds > 0) {
      await new Promise<void>((done, reject) => {
        const end = (): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', end);
          this.waiting.delete(end);
          if (signal?.aborted) {
            this.desk.changed();
            reject(fail('work.disconnected', 'the waiting agent disconnected'));
          } else done();
        };
        const timer = setTimeout(end, seconds * 1000);
        if (signal?.aborted) { end(); return; }
        signal?.addEventListener('abort', end, { once: true });
        this.waiting.add(end);
        this.desk.changed();
      });
      this.alive();
    }
    const fresh = s.notes.filter((n) => !n.read);
    for (const n of fresh) n.read = true;
    if (fresh.length) this.save(); else this.desk.changed();
    return {
      ...(s.round ? { round: s.round } : {}),
      news: s.news, happened: s.last.filter((x) => x.n > since).map((x) => x.what), status: s.status, paused: s.paused !== null,
      tasks: s.tasks.map(({ n, text, about, pictures }) => ({ task: n, text, ...(about ? { about } : {}), ...withPictures(pictures) })),
      held: Object.entries(s.held).map(([place, h]) => ({ place, name: h.name, now: h.now })), openNotes: s.notes.filter((n) => n.answer === undefined).map(({ n, text, about, pictures }) => ({ note: n, text, ...(about ? { about } : {}), ...withPictures(pictures) })),
    };
  }

  // ---------------------------------------------------------------- the person
  ask(text: string, about: About | null, pictures?: Showing['pictures']): object {
    const task: Task = { n: ++this.s.count, at: Date.now(), text, about, ...withPictures(pictures) };
    this.s.tasks.push(task); this.tell(`Task ${task.n}: ${text}${aboutText(about)}${picturesText(pictures)}`);
    return task;
  }
  drop(n: number): object {
    if (!this.s.tasks.some((t) => t.n === n)) throw fail('work.task', `task ${n} is not waiting any more`);
    this.s.tasks = this.s.tasks.filter((t) => t.n !== n); this.tell(`The person withdrew task ${n}.`);
    return { dropped: n };
  }
  note(text: string, about: About | null, pictures?: Showing['pictures']): object {
    const note: Note = { n: ++this.s.count, at: Date.now(), text, about, read: false, ...withPictures(pictures) };
    this.s.notes.push(note);
    // An answer to "look at this" is a wish for more.
    if (this.s.status === 'review') this.s.status = 'working';
    this.tell(`Note ${note.n}: ${text}${aboutText(about)}${picturesText(pictures)}`);
    return note;
  }
  /** Changes the scene in the window for the one that waits beside it. `go` does it and says what waits now. The agent stops when the person has their own scene again, so that it does not work on in the wrong one. */
  swap(id: string, window: string, go: () => Promise<{ now: { id: string; title: string }; shows: SceneDocument }>): Promise<object> {
    return this.inLane(async () => {
      const { s } = this, step = s.steps.find((x): x is SceneStep => x.kind === 'scene' && x.aside?.id === id), past = s.past.find((x) => x.aside?.id === id), whose = (step ?? past)?.aside?.whose ?? 'person', { now, shows } = await go();
      const other: Aside = { ...now, whose: whose === 'person' ? 'agent' : 'person' };
      if (step) step.aside = other; if (past) past.aside = other;
      if (s.round && s.round.window === window) {
        this.nowIn(s.round.scene, shows.name); s.round.back = whose === 'person' && shows.name === this.start().document.name;
        if (whose === 'person' && s.paused === null) { s.paused = Date.now(); s.round.halted = true; }
        if (whose === 'agent') this.goOn();
        this.tell(whose === 'person' ? `The person brought their own scene "${shows.title}" back into the window and paused you. Your scene waits beside it.` : `The person put your scene "${shows.title}" back into the window.${s.paused === null ? ' You may go on.' : ''}`);
      } else this.save();
      return { shows: shows.name, aside: other };
    });
  }
  private goOn(): void { const { s } = this; if (s.round?.halted) { s.paused = null; delete s.round.halted; } }
  pause(on: boolean): object {
    const { s } = this;
    if (s.round) delete s.round.halted;
    if ((s.paused !== null) !== on) { s.paused = on ? Date.now() : null; this.tell(on ? 'The person paused you.' : 'The person lets you go on.'); }
    return { paused: on };
  }
  mine(places: readonly { place: string; name: string; now: string }[], settled: boolean, window: string, scene?: string): object {
    const { s } = this;
    if (s.round?.window !== window) return { held: 0 };
    // The agent may have opened another scene while the hand was still on this one.
    const held = scene === undefined || scene === s.round.scene ? s.held : ((s.away ??= {})[scene] ??= {});
    for (const { place, name, now } of places) held[place] = { name, now, at: held[place]?.at ?? Date.now() };
    if (settled) for (const { place, name, now } of places) this.tell(`The person changed "${name}"${now ? ` (${now})` : ''}. It is theirs now, so leave it alone.`, place); else this.save();
    return { held: Object.keys(s.held).length };
  }
  release(place: string): object {
    const h = this.s.held[place];
    if (h) { delete this.s.held[place]; this.tell(`The person released "${h.name}". You may change it again.`, place); }
    return { released: place };
  }
  /** Takes one step back, for the person or for the agent itself. */
  takeBack(n: number, by: string, why?: string): Promise<object> {
    return this.inLane(async () => {
      this.needRound();
      if (by !== 'you') this.mayChange();
      const x = this.s.steps.find((y) => y.n === n);
      if (!x || (x.kind !== 'edit' && x.kind !== 'source')) throw fail('work.step', x ? `step ${n} changed nothing that can be taken back alone` : `there is no step ${n}`);
      if (x.state !== 'done') throw fail('work.step', `step ${n} was taken back already`);
      const later = 'take the later steps back first';
      if (x.kind === 'edit') {
        const { window } = this.s.round!, { document: d } = await this.desk.scene(window), over = overtaken(d, x.changes);
        this.sameScene(d);
        if (over.length) throw fail('work.later', `"${placeName(over[0].place, labelsOf(d))}" changed again after step ${n}, so the step cannot be taken back alone`, later, over[0].place);
        const edits = backEdits(x.changes);
        if (by !== 'you') this.guard(changesOf(d, await this.desk.tried(window, edits)), d);
        await this.desk.edit(window, edits, `Take back: ${x.why || `step ${n}`}`.slice(0, 120), by);
        this.followSave(window, d.name, (await this.desk.scene(window)).document.name);
      } else {
        await this.undoCode(x, (await this.desk.scene(this.s.round!.window)).document, by);
      }
      x.state = by === 'you' ? 'undone' : 'rejected'; if (why) x.reason = why;
      if (by === 'you') this.tell(`The person took step ${n} back${x.why ? `: ${x.why}` : ''}.`); else { this.alive(); this.save(); }
      return x;
    });
  }
  /** Keeps the round, or puts everything back that the agent changed. What the person changed stays. */
  decide(keep: boolean): Promise<object> {
    return this.inLane(async () => {
      const { s } = this;
      this.needRound();
      const left: string[] = [], reasons = new Map<string, string>(), asides = s.steps.flatMap((x) => (x.kind === 'scene' && x.aside ? [x.aside] : []));
      let aside = asides.findLast((a) => keep || a.whose === 'agent');
      if (!keep) {
        const { window } = s.round!, start = this.start(), first = s.steps.find((x): x is SceneStep => x.kind === 'scene');
        let { document: d } = await this.desk.scene(window), whole = false;
        this.sameScene(d);
        if (first && !s.round!.back) {
          // What the person did in the scene that goes away now stays beside the window too.
          if (Object.keys(s.held).length) aside = this.desk.keep ? { ...(await this.desk.keep(window)), whose: 'person' } : undefined;
          // They may have changed their own scene after the round began. The copy that made room for the other one has it all.
          const own = first.aside?.whose === 'person' ? this.desk.kept?.(first.aside.id) : undefined;
          await this.desk.open(window, own ?? start); this.nowIn(s.round!.scene, start.document.name);
          if (own) d = own.document; else whole = true;
        }
        if (!whole) {
          const mine = (c: Change): boolean => s.held[c.place] !== undefined || (c.was === null && Object.keys(s.held).some((k) => k.startsWith(`${c.place}.`)));
          // A person may have reopened a newer save before the window rejoined this round.
          // Revert only values still at this agent's last edit. Never copy a stale snapshot over the rest.
          const last = new Map<string, Change>();
          for (const step of s.steps) {
            if (step === first) break;
            if (step.kind === 'edit' && step.state === 'done') for (const c of step.changes) last.set(c.place, c);
          }
          for (const c of overtaken(d, [...last.values()])) last.delete(c.place);
          const delta = changesOf(start.document, d);
          // A new node cannot be removed in isolation from its fields. A later edit may
          // have arrived while this window was disconnected, without a work.mine message.
          const keepNode = new Set<string>();
          for (const c of delta) if (!last.has(c.place) || mine(c)) keepNode.add(c.place.split('.')[0]);
          const edits = backEdits(delta.filter((c) => last.has(c.place) && !mine(c) && !(c.was === null && keepNode.has(c.place))));
          if (edits.length) await this.desk.edit(window, edits, 'Take back the work of the agent', 'you');
        }
        for (const x of s.steps) if (x.kind === 'edit' && x.state === 'done') x.state = 'undone';
        // The code goes after the scene, because the scene may have used it. One file that has to stay does not keep the others.
        const { document: back } = s.steps.some((x) => x.kind === 'source') ? await this.desk.scene(window) : { document: d };
        // One change per path, newest first. Never publish an intermediate draft while discovering
        // whether another production needs the finished version. A gap means somebody else wrote too.
        const files = new Map<string, SourceStep[]>();
        for (const x of [...s.steps].reverse()) if (x.kind === 'source' && x.state === 'done') {
          const versions = files.get(x.path);
          if (versions) versions.push(x); else files.set(x.path, [x]);
        }
        for (const [path, versions] of files) try {
          if (versions.some((v, i) => i > 0 && versions[i - 1].before !== v.after)) { left.push(path); continue; }
          const before = versions.at(-1)!.before, generators = versions.flatMap((v) => v.generators ?? []);
          await this.undoCode({ ...versions[0], before, generators }, back, 'you');
          for (const x of versions) x.state = 'undone';
        } catch (e) {
          left.push(path);
          const d = e instanceof GenesisError ? e.diagnostics[0] : null;
          if (d?.code === 'source.in-use' || d?.code === 'work.in-use') reasons.set(path, d.message);
        }
        for (const x of [...s.steps].reverse()) if (x.kind === 'file' && x.film) {
          try { if (this.desk.revertFilm?.(x.film.id, x.film.token)) continue; } catch { /* broken or moved */ }
          left.push(`Film “${x.name}”`);
        }
        for (const x of [...s.steps].reverse()) if (x.kind === 'file' && x.score) {
          try { if (this.desk.revertScore?.(x.name, x.score)) continue; } catch { /* changed, missing or still in use */ }
          left.push(`Score of ${x.name}`);
        }
        for (const mix of [...(s.round!.mixes ?? [])].reverse()) {
          try { if (await this.desk.removeMix?.(mix)) continue; } catch { /* missing, locked or changed */ }
          left.push(mix.path);
        }
      }
      this.goOn();
      const { round } = s;
      const why = reasons.size ? { whyLeft: Object.fromEntries(reasons) } : {};
      const productions = [...new Set(s.steps.flatMap((x) => x.kind === 'file' ? x.production ? [x.production] : x.film ? [x.film.id] : [] : []))];
      s.past = [...s.past, { scene: round!.scene, ...(productions.length ? { productions } : {}), ...(round!.reviews ? { reviews: round!.reviews } : {}), ...(s.notes.length ? { comments: s.notes.map(({ text, answer }) => ({ text, answer })) } : {}), ...(aside ? { aside } : {}), at: Date.now(), words: round!.words, recordings: [...new Set(round!.mixes?.flatMap((mix) => mix.recording ? [mix.recording] : []))], verdict: keep ? 'kept' as const : 'undone' as const, steps: (round?.mixes?.length ?? 0) + s.steps.filter((x) => x.kind !== 'look').length, says: s.says, ...(s.next.length ? { next: s.next } : {}), ...(left.length ? { left: [...new Set(left)], ...why } : {}) }].slice(-50).map((x, i, all) => (i < all.length - KEPT_REPORTS && x.says && x.says.length > 600 ? { ...x, says: `${x.says.slice(0, 600)} …` } : x));
      Object.assign(s, { round: null, status: 'idle', says: null, next: [], focus: null, draft: null, held: {}, away: {}, steps: [], notes: [], last: [] });
      this.tell(keep ? 'The person kept the round. It is finished.' : 'The person took the whole round back. It is finished.');
      return { verdict: keep ? 'kept' : 'undone', left: [...new Set(left)], ...why };
    });
  }
}
