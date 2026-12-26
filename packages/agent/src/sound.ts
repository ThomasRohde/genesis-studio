import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type * as z from 'zod';
import { GenesisError, type Diagnostic, type SceneDocument } from '@genesis/sdk';
import type { Measured, Plan } from '@genesis/sound';
import { closedOff, ROOT } from './client.ts';
import { hashOf, locate, readSource, writeSource, type SourceProblem } from './source.ts';
import { checkValue, findValues, numeral, replaceValue, type Found, type PartPlace, type Place } from './sound-text.ts';
import type { goalSchema } from './sound-commands.ts';
import type { SoundJob, SoundReport } from './sound-worker.ts';

/** What the Sound view shows and what the rules of the work are. The code on disk is the truth about the sound. This is the truth about the work. */
export type Goal = z.output<typeof goalSchema>;
export interface Change { readonly id: string; readonly path: string; readonly from: number; readonly to: number }
export interface Step {
  readonly n: number; readonly at: number; readonly part: string; readonly why: string;
  /** `rejected` by the agent itself, `undone` by the person. */
  state: 'measuring' | 'done' | 'failed' | 'rejected' | 'undone'; reason?: string;
  readonly path: string; readonly change: Change | null;
  /** Hashes around a change of a whole file. */
  readonly file: { readonly before: string | null; readonly after: string } | null;
  before?: Short; after?: Short;
}
export type Short = Pick<Measured, 'peak' | 'loudness' | 'brightness' | 'pitch'>;
export interface Note { readonly n: number; readonly at: number; readonly part: string | null; readonly text: string; answer?: string; /** The agent has been given it. */ read: boolean }
export interface Held { readonly value: number; /** What stood there before. */ readonly from: number; readonly at: number }
export interface SoundState {
  readonly scene: string;
  task: string | null; goal: Goal | null; status: 'idle' | 'working' | 'review';
  paused: number | null; part: string | null; says: string | null; steps: Step[]; notes: Note[]; held: Record<string, Held>;
  /** Time of the last sign of life of the agent. */
  seen: number | null;
  /** Counts what the person did. An agent waits for the next one. */
  news: number; last: { readonly n: number; readonly what: string }[];
  /** Result of the last round, so that the agent hears it. */
  verdict: 'kept' | 'undone' | null;
  round: { at: number; files: Record<string, string>; known: Record<string, string>; measured: SoundReport['mix'] | null } | null;
}
/** Answer of `sound.state`. */
export interface SoundView extends Omit<SoundState, 'round'> {
  readonly round: boolean; /** When the round began. */ readonly began: number | null; readonly beforeRound: Measured | null; readonly measured: { readonly mix: Measured; readonly sounds: Readonly<Record<string, Measured>> } | null; readonly goalMet: { readonly value: number; readonly met: boolean } | null;
  readonly parts: readonly PartPlace[]; readonly values: readonly Omit<Place, 'start' | 'end'>[]; readonly files: readonly { readonly path: string; readonly hash: string }[]; readonly problem: readonly Diagnostic[];
  readonly was: readonly { readonly id: string; readonly value: number; readonly text: string }[]; readonly changed: readonly { readonly path: string; readonly was: string | null }[];
  readonly conflicts: readonly { readonly id: string; readonly held: number; readonly now: number | null }[]; readonly outside: readonly string[];
}
export interface Tools {
  /** Runs the sound code apart from the host. */
  run(job: SoundJob): Promise<{ report: SoundReport; wav: Buffer | null }>;
  check(path: string, text: string): Promise<SourceProblem[]>;
  /** The scene that is open in the studio, if a window is open. */
  open(): Promise<SceneDocument | null>;
  /** A saved copy need not be open, and has no scene module. */
  writable?(name: string): void;
  saved?(name: string): SceneDocument | undefined;
  changed(scene: string): void;
  /** Throws when the agent that asks has no more say, because the person stopped it. */
  still?(): void;
}
const fail = (code: string, message: string, hint?: string, path?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(path ? { path } : {}), ...(hint ? { hint } : {}) });
const short = (m: Measured): Short => ({ peak: m.peak, loudness: m.loudness, brightness: m.brightness, pitch: m.pitch });
const clock = (t: number): string => new Date(t).toTimeString().slice(0, 5);
export const SOUND_FOLDER = 'scenes/sound';
export const isSoundPath = (path: string): boolean => path.startsWith(`${SOUND_FOLDER}/`);

export class SoundDesk {
  private readonly dir: string;
  private readonly tools: Tools;
  private readonly states = new Map<string, SoundState>();
  private readonly waiting = new Map<string, Set<() => void>>();
  private lane: Promise<unknown> = Promise.resolve();
  private measured: { key: string; report: SoundReport } | null = null;
  constructor(dir: string, tools: Tools) { this.dir = dir; this.tools = tools; }

  // ---------------------------------------------------------------- code
  list(): { scene: string; files: string[] }[] {
    const root = join(ROOT, SOUND_FOLDER);
    return existsSync(root) ? readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(root, e.name, 'index.ts'))).map((e) => ({ scene: e.name, files: this.files(e.name) })) : [];
  }
  private files(scene: string): string[] {
    const folder = join(ROOT, SOUND_FOLDER, scene);
    if (!existsSync(join(folder, 'index.ts'))) throw fail('sound.scene', `there is no sound code for "${scene}"`, `make ${SOUND_FOLDER}/${scene}/index.ts. scenes/sound/perpetual-machine is an example`);
    return readdirSync(folder).filter((f) => /^[a-z0-9-]+\.ts$/.test(f)).sort().map((f) => `${SOUND_FOLDER}/${scene}/${f}`);
  }
  private texts(scene: string): Record<string, string> { return Object.fromEntries(this.files(scene).map((p) => [p, readSource(p).text])); }
  private static find(texts: Record<string, string>): { parts: PartPlace[]; values: Map<string, Place> } {
    const parts: PartPlace[] = [], values = new Map<string, Place>(), seen = new Map<string, string>();
    for (const [path, text] of Object.entries(texts)) {
      const f: Found = findValues(path, text);
      for (const p of f.parts) { if (seen.has(p.id)) throw fail('sound.twice', `"${p.id}" is defined in ${seen.get(p.id)} and in ${path}`); seen.set(p.id, path); parts.push(p); }
      for (const v of f.values) values.set(v.id, v);
    }
    return { parts, values };
  }
  private static placeOf(found: { values: Map<string, Place> }, id: string): Place {
    const p = found.values.get(id);
    if (!p) throw fail('sound.unknown', `there is no value "${id}" that is written as a plain number`, `values: ${[...found.values.keys()].join(', ')}`);
    return p;
  }

  // ---------------------------------------------------------------- state
  private state(scene: string): SoundState {
    const known = this.states.get(scene);
    if (known) return known;
    let s: SoundState = { scene, task: null, goal: null, status: 'idle', paused: null, part: null, says: null, steps: [], notes: [], held: {}, seen: null, news: 0, last: [], verdict: null, round: null };
    const file = join(this.dir, `${scene}.json`);
    // An unreadable file must not silently free the values that the person holds.
    if (existsSync(file)) try { s = { ...s, ...(JSON.parse(readFileSync(file, 'utf8')) as SoundState) }; } catch { throw fail('sound.state', `${file} cannot be read, so it is not known what the person holds`, 'move the file away to start afresh'); }
    for (const x of s.steps) if (x.state === 'measuring') { x.state = 'done'; x.reason = 'the host stopped while it measured'; }
    this.states.set(scene, s);
    return s;
  }
  private save(s: SoundState): void {
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, `${s.scene}.json`);
    writeFileSync(`${file}.new`, JSON.stringify(s)); renameSync(`${file}.new`, file);
    this.tools.changed(s.scene);
  }
  /** Something that the person did. Agents that wait hear about it. */
  private tell(s: SoundState, what: string): void {
    s.last = [...s.last, { n: ++s.news, what }].slice(-40);
    this.save(s);
    for (const f of this.waiting.get(s.scene) ?? []) f();
  }
  private inLane<T>(f: () => Promise<T> | T): Promise<T> { const r = this.lane.then(f); this.lane = r.catch(() => undefined); return r; }

  view(scene: string): SoundView {
    const s = this.state(scene), texts = this.texts(scene), { round, ...open } = s;
    let found: ReturnType<typeof SoundDesk.find> = { parts: [], values: new Map() }, problem: readonly Diagnostic[] = [];
    try { found = SoundDesk.find(texts); } catch (e) { if (!(e instanceof GenesisError)) throw e; problem = e.diagnostics; }
    return {
      ...open, round: round !== null, began: round?.at ?? null, measured: this.measured?.key.startsWith(`${scene}/`) ? { mix: this.measured.report.mix, sounds: this.measured.report.sounds } : null, beforeRound: round?.measured ?? null,
      goalMet: this.goalMet(s), parts: found.parts, values: [...found.values.values()].map(({ start: _s, end: _e, ...v }) => v), files: Object.entries(texts).map(([path, text]) => ({ path, hash: hashOf(text) })), problem,
      // What the round changed, for the marks in the editor and the old curves in the network.
      was: round ? Object.entries(round.files).flatMap(([path, text]) => (text === texts[path] ? [] : findValues(path, text).values.flatMap((v) => { const now = found.values.get(v.id); return now && now.value !== v.value ? [{ id: v.id, value: v.value, text: v.text }] : []; }))) : [],
      changed: round ? Object.entries(texts).flatMap(([path, text]) => (round.files[path] === text ? [] : [{ path, was: round.files[path] ?? null }])) : [],
      // Somebody can always write the files without these commands. It cannot be prevented, so it is shown.
      conflicts: Object.entries(s.held).flatMap(([id, h]) => { const now = found.values.get(id)?.value ?? null; return now === h.value ? [] : [{ id, held: h.value, now }]; }),
      outside: round ? [...new Set([...Object.keys(round.known), ...Object.keys(texts)])].filter((p) => round.known[p] !== (texts[p] === undefined ? undefined : hashOf(texts[p]))) : [],
    };
  }
  private goalMet(s: SoundState): { value: number; met: boolean } | null {
    const r = this.measured, g = s.goal;
    if (!g || !r?.key.startsWith(`${s.scene}/`)) return null;
    const m = g.sound === undefined ? r.report.mix : r.report.sounds[g.sound];
    return m ? { value: m[g.measure], met: (g.min === undefined || m[g.measure] >= g.min) && (g.max === undefined || m[g.measure] <= g.max) } : null;
  }

  // ---------------------------------------------------------------- measuring
  /** Check a proposed score in the restricted worker before copying any file. */
  async checkScore(scene: string, document: SceneDocument): Promise<void> {
    this.files(scene);
    const key = this.key(scene, document);
    await this.tools.run({ scene, document });
    if (this.key(scene, document) !== key) throw fail('sound.moving', 'the score changed during the check', 'try again');
  }
  async measure(scene: string): Promise<SoundReport> {
    this.files(scene);
    const doc = await this.tools.open(), document = doc?.name === scene ? doc : this.tools.saved?.(scene);
    for (let i = 0; i < 4; i++) {
      const key = this.key(scene, document);
      if (this.measured?.key === key) return this.measured.report;
      const { report } = await this.tools.run({ scene, ...(document ? { document } : {}) });
      // The code can change while it is measured. Then the numbers belong to neither version.
      if (this.key(scene, document) === key) { this.measured = { key, report }; return report; }
    }
    throw fail('sound.moving', 'the sound code changed again and again while it was measured', 'try again');
  }
  private key(scene: string, document?: SceneDocument): string {
    const h = createHash('sha256').update(JSON.stringify(document ?? null));
    const add = (dir: string): void => { for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) if (e.isDirectory()) add(`${dir}/${e.name}`); else if (e.isFile()) h.update(`${dir}/${e.name}\0`).update(readFileSync(join(ROOT, dir, e.name))); };
    for (const d of [`${SOUND_FOLDER}/${scene}`, 'packages/sound/src', 'packages/library/src', 'packages/sdk/src', 'packages/runtime/src']) add(d);
    if (!document) h.update(readFileSync(join(ROOT, `scenes/${scene}.scene.ts`)));
    return `${scene}/${h.digest('hex')}`;
  }
  async render(scene: string, sound: string | undefined, before: boolean, film?: string): Promise<Buffer> {
    this.files(scene);
    const doc = await this.tools.open(), name = film ?? scene, document = doc?.name === name ? doc : this.tools.saved?.(name);
    if (!document && film !== undefined && !existsSync(join(ROOT, `scenes/${film}.scene.ts`))) throw fail('scene.unknown', `there is no scene "${film}"`);
    if (film !== undefined && before) throw fail('sound.film', 'the state before the round is kept for the scene itself only', 'leave out film or before');
    const plan = before ? this.before(scene) : undefined;
    const { wav } = await this.tools.run({ scene, wav: true, ...(sound === undefined ? {} : { only: sound }), ...(plan ? { plan } : document ? { document } : film !== undefined ? { film } : {}) });
    if (!wav?.length) throw fail('sound.render', 'the sound process sent no samples');
    return wav;
  }
  before(scene: string): Plan {
    if (!this.state(scene).round) throw fail('sound.before', 'no round of work is open, so there is no "before"');
    return JSON.parse(readFileSync(this.planFile(scene), 'utf8')) as Plan;
  }
  private planFile(scene: string): string { return join(this.dir, `${scene}.before.json`); }

  // ---------------------------------------------------------------- the agent
  private alive(s: SoundState): void { s.seen = Date.now(); }
  private mayChange(s: SoundState): void {
    this.tools.still?.();
    if (!s.round) throw fail('sound.round', 'no round of work is open', 'start one with sound.begin and give the task in the words of the person');
    if (s.paused !== null) throw fail('sound.paused', `the person paused you at ${clock(s.paused)}`, 'wait with sound.wait. You may still read, measure and answer notes');
  }
  private mayTouch(s: SoundState, id: string): void {
    const h = s.held[id];
    if (h) { this.alive(s); this.save(s); throw fail('sound.held', `the person set ${id} to ${numeral(h.value)} at ${clock(h.at)} and holds it`, 'leave it as it is and work with the other values. Only the person can release it', id); }
  }
  async begin(scene: string, task: string, goal?: Goal): Promise<object> {
    const report = await this.measure(scene);
    return this.inLane(() => {
      this.tools.writable?.(scene);
      const s = this.state(scene);
      if (s.paused !== null) this.mayChange({ ...s, round: s.round ?? { at: 0, files: {}, known: {}, measured: null } });
      if (s.round) throw fail('sound.open', `a round is open already: "${s.task}"`, 'go on with it, or ask the person to decide with sound.listen');
      if (goal?.sound !== undefined && !report.sounds[goal.sound]) throw fail('sound.unknown', `there is no sound "${goal.sound}"`, `sounds: ${Object.keys(report.sounds).join(', ')}`);
      const files = this.texts(scene);
      mkdirSync(this.dir, { recursive: true });
      writeFileSync(this.planFile(scene), JSON.stringify(report.plan));
      Object.assign(s, { task, goal: goal ?? null, status: 'working', part: null, says: null, steps: [], notes: s.notes.filter((n) => n.answer === undefined), verdict: null, round: { at: Date.now(), files, known: Object.fromEntries(Object.entries(files).map(([p, t]) => [p, hashOf(t)])), measured: report.mix } });
      this.alive(s); this.save(s);
      return this.view(scene);
    });
  }
  async work(scene: string, part: string, says: string): Promise<object> {
    const s = this.state(scene), found = SoundDesk.find(this.texts(scene));
    if (!found.values.has(part) && !found.parts.some((p) => p.id === part)) throw fail('sound.unknown', `there is no part "${part}"`, `parts: ${found.parts.map((p) => p.id).join(', ')}`);
    if (!s.round) this.mayChange(s);
    s.part = part; s.says = says; this.alive(s); this.save(s);
    return { part, news: s.news, paused: s.paused !== null };
  }
  async set(scene: string, id: string, to: number, why: string): Promise<object> {
    const before = await this.measure(scene).catch(() => null);
    const step = await this.inLane(() => {
      const s = this.state(scene);
      this.mayChange(s);
      const found = SoundDesk.find(this.texts(scene)), p = SoundDesk.placeOf(found, id);
      this.mayTouch(s, id);
      const value = +numeral(to);
      checkValue(found.parts.find((x) => x.id === id.split('.')[0])!.family, id, value);
      if (value === p.value) throw fail('sound.same', `${id} is ${numeral(value)} already`);
      this.put(s, p, value);
      return this.addStep(s, { part: id, why, path: p.path, change: { id, path: p.path, from: p.value, to: value }, file: null });
    });
    return this.finish(scene, step, before);
  }
  async write(scene: string, path: string, text: string, base: string | null, why: string): Promise<object> {
    const real = locate(path, 'write').path;
    if (!real.startsWith(`${SOUND_FOLDER}/${scene}/`) || !/^[a-z0-9-]+\.ts$/.test(real.slice(`${SOUND_FOLDER}/${scene}/`.length))) throw fail('sound.path', `${path} is not sound code of ${scene}`, `files directly under ${SOUND_FOLDER}/${scene}, in small letters`);
    this.mayChange(this.state(scene));
    const errors = (await this.tools.check(real, text)).filter((d) => d.severity === 'error');
    if (errors.length) throw new GenesisError(errors.slice(0, 10).map((d) => ({ severity: 'error' as const, code: d.code, message: `line ${d.line}: ${d.message}`, path: real })));
    const before = await this.measure(scene).catch(() => null);
    let old: string | null = null;
    const step = await this.inLane(() => {
      const s = this.state(scene);
      this.mayChange(s);
      const texts = this.texts(scene), next = this.guardHeld(s, real, text);
      old = texts[real] ?? null;
      this.tools.writable?.(scene);
      const r = writeSource(real, text, base);
      s.round!.known[real] = r.hash;
      if (old !== null) this.keepText(old);
      return this.addStep(s, { part: next.parts.find((p) => p.path === real)?.id ?? s.part ?? 'mix', why, path: real, change: null, file: { before: old === null ? null : hashOf(old), after: r.hash } });
    });
    return this.finish(scene, step, before);
  }
  private addStep(s: SoundState, x: Omit<Step, 'n' | 'at' | 'state'>): Step {
    const step: Step = { ...x, n: s.steps.length + 1, at: Date.now(), state: 'measuring' };
    s.steps.push(step); s.part = step.part; s.says = step.why; s.status = 'working';
    this.alive(s); this.save(s);
    return step;
  }
  /** Measures the step. A change with which the sound does not run at all is taken back, so the person never sits in front of broken sound. */
  private async finish(scene: string, step: Step, before: SoundReport | null): Promise<object> {
    const s = this.state(scene);
    try {
      const after = await this.measure(scene);
      // One sound says more about a step than the sum does, as long as only one sound passes through the part.
      const through = after.network?.boxes.find((b) => b.id === step.part.split('.')[0])?.sounds ?? [], pick = (r: SoundReport): Measured => (through.length === 1 ? r.sounds[through[0]] : undefined) ?? r.mix;
      if (before) step.before = short(pick(before));
      step.after = short(pick(after));
      if (step.state === 'measuring') step.state = 'done';
      this.alive(s); this.save(s);
      return { step, news: s.news, paused: s.paused !== null, measured: { mix: after.mix, sounds: after.sounds }, goalMet: this.goalMet(s) };
    } catch (e) {
      await this.inLane(() => { if (step.state !== 'measuring') return; this.takeBack(s, step); step.state = 'failed'; step.reason = e instanceof GenesisError ? e.diagnostics[0]?.message ?? 'it did not run' : 'it did not run'; this.save(s); });
      throw e;
    }
  }
  /** Texts that a step replaced, by their hash. */
  private keepText(text: string): void { const dir = join(this.dir, 'texts'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${hashOf(text)}.ts.txt`), text); }
  private textOf(hash: string): string { return readFileSync(join(this.dir, 'texts', `${hash}.ts.txt`), 'utf8'); }
  /** Refuses a text that would change, hide or remove a number that the person holds. */
  private guardHeld(s: SoundState, path: string, text: string): { parts: PartPlace[]; values: Map<string, Place> } {
    const texts = this.texts(s.scene), now = SoundDesk.find(texts), next = SoundDesk.find({ ...texts, [path]: text });
    for (const id of Object.keys(s.held)) if (next.values.get(id)?.value !== now.values.get(id)?.value) this.mayTouch(s, id);
    return next;
  }
  private put(s: SoundState, p: Place, to: number): void {
    this.tools.writable?.(s.scene);
    const now = readSource(p.path), r = writeSource(p.path, replaceValue(now.text, p, to), now.hash);
    if (s.round) s.round.known[p.path] = r.hash;
  }
  private takeBack(s: SoundState, step: Step): void {
    const later = 'something changed it afterwards. Take the later steps back first';
    if (step.change) {
      const { id, from, to } = step.change, p = SoundDesk.placeOf(SoundDesk.find(this.texts(s.scene)), id);
      if (p.value !== to) throw fail('sound.later', `${id} is ${numeral(p.value)} now and not ${numeral(to)}, so step ${step.n} cannot be taken back alone`, later, id);
      this.put(s, p, from);
    } else if (step.file) {
      const now = readSource(step.path);
      if (now.hash !== step.file.after) throw fail('sound.later', `${step.path} is not what step ${step.n} wrote`, later, step.path);
      if (step.file.before === null) throw fail('sound.new-file', `step ${step.n} made the file ${step.path}`, 'only "undo all" can remove its use. The file itself stays');
      this.tools.writable?.(s.scene);
      const r = writeSource(step.path, this.textOf(step.file.before), now.hash);
      if (s.round) s.round.known[step.path] = r.hash;
    }
  }
  private stepOf(s: SoundState, n: number): Step {
    const step = s.steps[n - 1];
    if (!step) throw fail('sound.step', `there is no step ${n}`);
    if (step.state !== 'done' && step.state !== 'measuring') throw fail('sound.step', `step ${n} is ${step.state} already`);
    return step;
  }
  async undo(scene: string, n: number, why: string): Promise<object> {
    await this.inLane(() => {
      const s = this.state(scene);
      this.mayChange(s);
      const step = this.stepOf(s, n);
      if (step.change) this.mayTouch(s, step.change.id);
      else if (step.file?.before) this.guardHeld(s, step.path, this.textOf(step.file.before));
      this.takeBack(s, step); step.state = 'rejected'; step.reason = why; this.alive(s); this.save(s);
    });
    const r = await this.measure(scene), s = this.state(scene);
    this.save(s);
    return { step: s.steps[n - 1], news: s.news, measured: { mix: r.mix, sounds: r.sounds }, goalMet: this.goalMet(s) };
  }
  async listen(scene: string, says: string): Promise<object> {
    await this.measure(scene);
    const s = this.state(scene);
    this.mayChange(s);
    if (!s.steps.some((x) => x.state === 'done')) throw fail('sound.nothing', 'nothing has changed in this round, so there is nothing to compare');
    s.status = 'review'; s.says = says; this.alive(s); this.save(s);
    return { asked: true, news: s.news, goalMet: this.goalMet(s), next: 'sound.wait returns when the person decides' };
  }
  answer(scene: string, n: number, text: string): object {
    const s = this.state(scene), note = s.notes.find((x) => x.n === n);
    if (!note) throw fail('sound.note', `there is no note ${n}`);
    note.answer = text; note.read = true; this.alive(s); this.save(s);
    return note;
  }
  async wait(scene: string, since: number, seconds: number): Promise<object> {
    const s = this.state(scene);
    this.alive(s);
    if (s.news <= since && seconds > 0) await new Promise<void>((done) => {
      const all = this.waiting.get(scene) ?? new Set<() => void>(), end = (): void => { clearTimeout(timer); all.delete(end); done(); }, timer = setTimeout(end, seconds * 1000);
      all.add(end); this.waiting.set(scene, all);
    });
    this.alive(s);
    const fresh = s.notes.filter((n) => !n.read);
    for (const n of fresh) n.read = true;
    if (fresh.length) this.save(s);
    return { news: s.news, happened: s.last.filter((x) => x.n > since).map((x) => x.what), status: s.status, paused: s.paused !== null, verdict: s.verdict, held: s.held, openNotes: s.notes.filter((n) => n.answer === undefined).map(({ n, part, text }) => ({ note: n, part, text })) };
  }

  // ---------------------------------------------------------------- the person
  pause(scene: string, on: boolean): object {
    const s = this.state(scene);
    if ((s.paused !== null) !== on) { s.paused = on ? Date.now() : null; this.tell(s, on ? 'The person paused you.' : 'The person lets you go on.'); }
    return { paused: on };
  }
  /** The pause of the whole studio. It holds the scenes in which an agent works on the sound, and lets every one of them go on. */
  pauseAll(on: boolean): void { for (const { scene } of this.list()) { const s = this.state(scene); if (on ? s.round !== null : s.paused !== null) this.pause(scene, on); } }
  /** False while this scene has a pause of its own. */
  free(scene: string): boolean { return this.state(scene).paused === null; }
  hasRound(scene: string): boolean { return !!this.state(scene).round; }
  canReset(scene: string): boolean {
    const s = this.state(scene);
    return !s.round && !s.paused && !Object.keys(s.held).length;
  }
  async hold(scene: string, id: string, from: number, to: number): Promise<object> {
    return this.inLane(() => {
      const s = this.state(scene), found = SoundDesk.find(this.texts(scene)), p = SoundDesk.placeOf(found, id), value = +numeral(to);
      checkValue(found.parts.find((x) => x.id === id.split('.')[0])!.family, id, value);
      if (numeral(from) !== numeral(p.value)) throw fail('sound.conflict', `${id} is ${numeral(p.value)} in the code now, not ${numeral(from)}. Nothing was written`, 'look at the new value and set it again', id);
      if (value !== p.value) this.put(s, p, value);
      s.held[id] = { value, from: s.held[id]?.from ?? p.value, at: Date.now() };
      this.tell(s, `The person set ${id} from ${numeral(p.value)} to ${numeral(value)} and holds it.`);
      return { id, from: p.value, to: value };
    });
  }
  async release(scene: string, id: string, back: boolean): Promise<object> {
    return this.inLane(() => {
      const s = this.state(scene), h = s.held[id];
      if (!h) return { released: id };
      if (back) {
        const p = SoundDesk.placeOf(SoundDesk.find(this.texts(scene)), id);
        if (p.value !== h.value) throw fail('sound.conflict', `${id} is ${numeral(p.value)} in the code now, not ${numeral(h.value)}. Nothing was written`, undefined, id);
        this.put(s, p, h.from);
      }
      delete s.held[id];
      this.tell(s, `The person released ${id}${back ? ` and put it back to ${numeral(h.from)}` : ''}. You may change it again.`);
      return { released: id };
    });
  }
  note(scene: string, part: string | null, text: string): object {
    const s = this.state(scene), note: Note = { n: (s.notes.at(-1)?.n ?? 0) + 1, at: Date.now(), part, text, read: false };
    s.notes.push(note); this.tell(s, `Note ${note.n}${part ? ` on ${part}` : ''}: ${text}`);
    return note;
  }
  async revert(scene: string, n: number): Promise<object> {
    return this.inLane(() => {
      const s = this.state(scene), step = this.stepOf(s, n);
      this.takeBack(s, step); step.state = 'undone'; this.tell(s, `The person took step ${n} back.`);
      return step;
    });
  }
  async decide(scene: string, keep: boolean): Promise<object> {
    return this.inLane(() => {
      const s = this.state(scene);
      if (!s.round) throw fail('sound.round', 'no round of work is open');
      if (!keep) {
        this.tools.writable?.(scene);
        const now = this.texts(scene), { files, known } = s.round, strange = Object.keys(now).filter((p) => known[p] !== hashOf(now[p]));
        if (strange.length) throw fail('sound.outside', `${strange.join(', ')} changed outside this round, and "undo all" would lose that`, 'take single steps back, or keep the round');
        for (const [path, text] of Object.entries(files)) if (now[path] !== text) { if (now[path] !== undefined) this.keepText(now[path]); known[path] = writeSource(path, text, now[path] === undefined ? null : hashOf(now[path])).hash; }
        // What the person set themselves is not the agent's work, so it stays.
        for (const [id, h] of Object.entries(s.held)) { const p = SoundDesk.find(this.texts(scene)).values.get(id); if (p && p.value !== h.value) this.put(s, p, h.value); }
        for (const x of s.steps) if (x.state === 'done' || x.state === 'measuring') x.state = 'undone';
      }
      s.round = null; s.status = 'idle'; s.part = null; s.says = null; s.verdict = keep ? 'kept' : 'undone';
      this.tell(s, keep ? 'The person kept the round.' : 'The person took the whole round back.');
      return { verdict: s.verdict };
    });
  }
  /** A person saves a sound file in the editor. The numbers they changed are theirs from now on. */
  saved(path: string, text: string, base: string | null): Promise<{ path: string; hash: string }> {
    return this.inLane(() => {
      const scene = path.slice(SOUND_FOLDER.length + 1).split('/')[0];
      this.tools.writable?.(scene);
      const old = base === null ? '' : readSource(path).text, r = writeSource(path, text, base);
      if (!existsSync(join(ROOT, SOUND_FOLDER, scene, 'index.ts'))) return r;
      const s = this.state(scene), read = (t: string): readonly Place[] => { try { return findValues(path, t).values; } catch { return []; } }, before = read(old);
      if (s.round) s.round.known[path] = r.hash;
      const mine = read(text).flatMap((v) => { const o = before.find((x) => x.id === v.id); return o && o.value !== v.value ? [{ ...v, from: o.value }] : []; });
      for (const v of mine) s.held[v.id] = { value: v.value, from: s.held[v.id]?.from ?? v.from, at: Date.now() };
      this.tell(s, `The person changed ${path}${mine.length ? ` and holds ${mine.map((v) => `${v.id} = ${numeral(v.value)}`).join(', ')}` : ''}.`);
      return r;
    });
  }
}

const LIMIT_MS = 60_000;
let busy: Promise<unknown> = Promise.resolve();
/** One at a time. The process may read the code and nothing else: no files to write, no network, no programs, no environment. */
export function runSound(job: SoundJob, signal?: AbortSignal): Promise<{ report: SoundReport; wav: Buffer | null }> {
  const next = busy.then(() => new Promise<{ report: SoundReport; wav: Buffer | null }>((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(process.execPath, [...closedOff('packages', 'scenes', 'node_modules', 'package.json'), '--max-old-space-size=1024', '--no-warnings', join(ROOT, 'packages/agent/src/sound-worker.ts'), '--job'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {} });
    const out: Buffer[] = [], err: Buffer[] = [], timer = setTimeout(() => { child.kill(); reject(fail('sound.slow', `the sound code did not finish within ${LIMIT_MS / 1000} s`, 'look for a loop that does not end')); }, LIMIT_MS);
    const stop = (): void => { child.kill(); };
    signal?.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (d: Buffer) => out.push(d)); child.stderr.on('data', (d: Buffer) => { if (err.length < 64) err.push(d); });
    child.stdin.on('error', () => undefined); child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) { reject(signal.reason); return; }
      const all = Buffer.concat(out), size = all.length >= 4 ? all.readUInt32LE(0) : 0;
      type Answer = { report?: SoundReport; diagnostics?: Diagnostic[] };
      const read = (): Answer => { try { return JSON.parse(all.toString('utf8', 4, 4 + size)) as Answer; } catch { return {}; } }, answer = read();
      if (answer.report) resolve({ report: answer.report, wav: all.length > 4 + size ? all.subarray(4 + size) : null });
      else reject(answer.diagnostics ? new GenesisError(answer.diagnostics) : fail('sound.crash', `the sound process ended without an answer: ${Buffer.concat(err).toString('utf8').trim().split('\n').slice(0, 6).join(' ').slice(0, 600) || 'it said nothing'}`));
    });
    child.stdin.end(JSON.stringify(job));
  }));
  busy = next.catch(() => undefined);
  return next;
}
