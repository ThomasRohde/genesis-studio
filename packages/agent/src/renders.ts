import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { basename, extname, join, relative } from 'node:path';

/**
 * What the project renders and has rendered. Every host writes a small file for each render that it starts, so a studio window sees the
 * films of all hosts. Pictures and films from before, or from a tool that writes no such file, are found in `out/`.
 */
export type RenderKind = 'still' | 'sheet' | 'film' | 'reel';
export type Phase = 'queued' | 'checking' | 'mixing' | 'drawing' | 'encoding' | 'pausing' | 'stopping';
export type RenderState = 'paused' | 'running' | 'done' | 'cancelled' | 'failed' | 'interrupted';
export interface RenderRecord {
  readonly format: 1; readonly id: string; readonly kind: RenderKind;
  /** Null for a film that was found by its frames. */
  readonly by: 'person' | 'agent' | null;
  /** Folder of the host's state, such as `dev` or `cinema-frozen`. */
  readonly host: string;
  readonly scene: string; readonly title: string; readonly width: number; readonly height: number; readonly samples: number; readonly mode: 'final' | 'preview';
  readonly sequence?: import('./production-commands.ts').Delivery;
  /** The successor is durable even if Windows is still holding the old record open. */
  readonly resumedFrom?: string;
  phase?: Phase; ahead?: number;
  readonly startedAt: number; readonly first?: number; readonly fps?: number; readonly codec?: string; readonly time?: number; readonly shot?: string;
  state: Exclude<RenderState, 'interrupted'>; done: number; total: number; msPerFrame: number; out: string; frames?: string; endedAt?: number; notes: readonly string[]; error?: string; dismissed?: true;
}
export interface RenderJob extends Omit<RenderRecord, 'state' | 'format'> { readonly state: RenderState; readonly secondsLeft: number | null; /** Newest finished frame. */ readonly newest?: string; /** The copy of the project that it runs in, or an empty text. */ readonly copy: string }
export interface RenderFile { readonly path: string; readonly bytes: number }
export interface RenderItem {
  /** Path without the ending, which all formats of a film share. */
  readonly id: string; readonly kind: RenderKind; readonly name: string; readonly folder: string; readonly at: number; readonly files: readonly RenderFile[];
  readonly delivery?: Pick<RenderRecord, 'codec' | 'width' | 'height' | 'mode' | 'samples'>;
  readonly scene?: string; readonly title?: string; readonly by?: 'person' | 'agent' | null; readonly time?: number;
}

const BEAT = 5_000, STALE = 30_000, KEPT = 500, WEEK = 7 * 86_400_000, SEQUENCE = 24;
const FILMS = new Set(['.mp4', '.webm', '.mov', '.mkv']), FRAME = /^f\d{6}\.png$/;
/** Endings that the browser can play, best first. */
const PLAYABLE = ['.mp4', '.webm'];
export const playsHere = (path: string): boolean => PLAYABLE.includes(extname(path).toLowerCase());
const slashes = (p: string): string => p.replaceAll('\\', '/');
const folderOf = (root: string): string => join(root, '.genesis/.renders');

/** One render that this host works on. */
export class RenderEntry {
  readonly record: RenderRecord;
  private readonly file: string;
  private readonly changed: () => void;
  private readonly beat: NodeJS.Timeout;
  private written = 0;
  private again: NodeJS.Timeout | undefined;
  constructor(file: string, record: RenderRecord, changed: () => void) {
    this.file = file; this.record = record; this.changed = changed;
    // Never acknowledge a queued production without both its cut and its recovery record.
    this.write(0, !!record.sequence);
    this.beat = setInterval(() => { try { const now = new Date(); utimesSync(file, now, now); } catch { /* removed by hand */ } }, BEAT);
    this.beat.unref();
    changed();
  }
  /** Persist transitions immediately, even when no frames have been drawn yet. */
  stage(phase: Phase, ahead = 0): void {
    if (this.record.phase === phase && this.record.ahead === ahead) return;
    Object.assign(this.record, { phase, ahead });
    this.write(); this.changed();
  }
  /** Writes at most once a second, because a preview film finishes twenty frames in that time. The last frame is written at once, since the video is made after it and that takes a while. */
  update(p: Partial<Pick<RenderRecord, 'done' | 'total' | 'msPerFrame' | 'notes'>>): void { Object.assign(this.record, p); if (Date.now() - this.written >= 1000 || this.record.done >= this.record.total) this.write(); }
  end(state: 'done' | 'cancelled' | 'failed' | 'paused', p: Partial<Pick<RenderRecord, 'done' | 'notes' | 'error' | 'out'>> = {}): void { clearInterval(this.beat); delete this.record.ahead; delete this.record.phase; Object.assign(this.record, p, { state, endedAt: Date.now() }); this.write(); this.changed(); }
  /** A list must never stop a render. Windows refuses to replace a file while another host reads it, so the write is tried again a moment later. */
  private write(tries = 0, first = false): void {
    this.written = Date.now();
    clearTimeout(this.again);
    try { writeFileSync(`${this.file}.part`, JSON.stringify(this.record), { flush: first }); renameSync(`${this.file}.part`, this.file); } catch (e) {
      if (first) {
        try { rmSync(`${this.file}.part`, { force: true }); } catch { /* Leave a busy file alone. */ }
        throw new Error('Cannot save the render queue. Check that the project drive has space and allows writing.');
      }
      if (tries < 40) this.again = setTimeout(() => { this.write(tries + 1); this.changed(); }, 50); else console.log('the list of renders could not be written', e);
    }
  }
}

type Begin = Omit<RenderRecord, 'format' | 'id' | 'host' | 'state' | 'done' | 'msPerFrame' | 'startedAt' | 'notes'> & { id?: string; done?: number; notes?: readonly string[] };

export class Renders {
  private readonly root: string;
  private readonly host: string;
  private readonly changed: () => void;
  private found: Promise<Found> | null = null;
  private foundAt = 0;
  constructor(root: string, host: string, changed: () => void = () => undefined) { this.root = root; this.host = host; this.changed = changed; }

  begin(b: Begin): RenderEntry {
    const dir = folderOf(this.root), id = b.id ?? randomBytes(4).toString('hex');
    mkdirSync(dir, { recursive: true });
    const old = readdirSync(dir).filter((f) => f.endsWith('.json'));
    if (old.length > KEPT * 1.2) for (const f of old.map((n) => ({ n, at: statSync(join(dir, n), { throwIfNoEntry: false })?.mtimeMs ?? 0 })).sort((x, y) => y.at - x.at).slice(KEPT)) {
      // A paused or crashed delivery may be the only reference to its saved cut.
      try {
        const path = join(dir, f.n), old = this.parse(path);
        if (old.state !== 'running' && (!old.sequence || old.dismissed || (old.state === 'done' && !existsSync(join(this.root, old.out))))) rmSync(path, { force: true });
      } catch { /* Leave a damaged or busy record for recovery. */ }
    }
    return new RenderEntry(join(dir, `${id}.json`), { done: 0, notes: [], ...b, format: 1, id, host: this.host, state: 'running', msPerFrame: 0, startedAt: Date.now() }, this.changed);
  }

  /** The last good reading of each record. A file that is replaced at this moment cannot be read, and its film must not seem to have ended. */
  private readonly read = new Map<string, RenderRecord>();
  private parse(file: string): RenderRecord {
    try { return JSON.parse(readFileSync(file, 'utf8')) as RenderRecord; } catch (e) { const before = this.read.get(file); if (before) return before; throw e; }
  }
  /** Only local film deliveries named by this task, in submission order. A
   * person can resume the same frozen cut under a new ticket and filename. */
  taskFilms(paths: readonly string[]): RenderJob[] {
    if (!paths.length) return [];
    const films = this.records(this.root).filter((j) => j.kind === 'film' && j.sequence);
    const started = new Map(films.filter((j) => j.by === 'agent').map((j) => [j.out, j]));
    const resumed = new Map(films.filter((j) => j.resumedFrom).map((j) => [j.resumedFrom, j]));
    const results = new Map<string, RenderJob>();
    for (const path of paths) {
      let job = started.get(path);
      if (!job) continue;
      const seen = new Set<string>();
      while (!seen.has(job.id)) {
        seen.add(job.id);
        const next = resumed.get(job.id);
        if (!next || next.sequence?.id !== job.sequence?.id) break;
        job = next;
      }
      results.set(job.out, job);
    }
    return [...results.values()];
  }

  /** Only a finished local preview can be attached to a reopened film. No scan of the render tree. */
  previews(id: string) {
    return this.records(this.root).filter((j) => j.state === 'done' && j.sequence?.id === id && j.mode === 'preview' &&
        (j.codec === 'h264' || j.codec === 'vp9') && playsHere(j.out))
      .sort((a, b) => (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt))
      .map(({ out: path, width, height }) => ({ path, width, height }));
  }

  /** Records of one copy of the project. A host that ended in the middle leaves a record that no longer beats. */
  private records(root: string): RenderJob[] {
    const dir = folderOf(root), copy = slashes(relative(this.root, root)), out: RenderJob[] = [];
    if (!existsSync(dir)) return out;
    const place = (p: string): string => (copy ? `${copy}/${p}` : p);
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const r = this.parse(join(dir, f)), at = statSync(join(dir, f)).mtimeMs;
        if (r.format !== 1 || `${r.id}.json` !== f) continue;
        const state = r.state === 'running' && Date.now() - at > STALE ? 'interrupted' : r.state;
        this.read.set(join(dir, f), r);
        const newest = state === 'running' && r.frames ? newestFrame(join(root, r.frames)) : null;
        out.push({ ...r, state, copy, out: place(r.out), ...(r.frames ? { frames: place(r.frames) } : {}), ...(newest ? { newest: place(`${r.frames}/${newest}`) } : {}), secondsLeft: r.msPerFrame ? Math.round((r.msPerFrame * (r.total - r.done)) / 1000) : null, ...(state === 'interrupted' ? { endedAt: at } : {}) });
      } catch { /* half written or removed */ }
    }
    return out;
  }
  /** A film whose host writes no records still shows that it runs: its folder has a lock that beats. */
  private unrecorded(folder: string): RenderJob | null {
    const full = join(this.root, folder);
    try {
      if (Date.now() - statSync(join(full, 'film.lock')).mtimeMs > STALE) return null;
      const { plan, runs } = JSON.parse(readFileSync(join(full, 'film.json'), 'utf8')) as { plan: { document: { name: string; title: string; duration: number }; fps: number; width: number; height: number; samples: number; mode: 'final' | 'preview' }; runs: { startedAt: string }[] };
      const names = readdirSync(full).filter((f) => FRAME.test(f)).sort(), last = names.slice(-9), at = last.map((f) => statSync(join(full, f)).mtimeMs), total = Math.round(plan.document.duration * plan.fps);
      const ms = at.length > 1 ? (at.at(-1)! - at[0]) / (at.length - 1) : 0;
      return { id: folder, kind: 'film', by: null, host: '', copy: slashes(relative(this.root, copyOf(this.root, full))), scene: plan.document.name, title: plan.document.title, width: plan.width, height: plan.height, samples: plan.samples, mode: plan.mode, fps: plan.fps, startedAt: Date.parse(runs.at(-1)?.startedAt ?? '') || 0, state: 'running', done: names.length, total, msPerFrame: ms, secondsLeft: ms ? Math.round((ms * Math.max(0, total - names.length)) / 1000) : null, out: folder.replace(/\.frames$/, ''), frames: folder, notes: [], ...(last.length ? { newest: `${folder}/${last.at(-1)}` } : {}) };
    } catch { return null; }
  }
  /** What lies in `out/`, not older than `age`. The first look takes a moment, and later ones happen while the last answer is used. */
  private look(age = 10_000): Promise<Found> {
    if (this.found && Date.now() - this.foundAt < age) return this.found;
    this.foundAt = Date.now();
    const next = scan(this.root), before = this.found;
    next.then(() => { this.found = next; }, () => { this.found = before; });
    return (this.found = before ?? next);
  }
  /** After a render of this host began or ended, the next look is a new one. */
  forget(): void { this.foundAt = 0; this.found = null; }

  jobs(roots: readonly string[], frames: readonly string[]): RenderJob[] {
    const all = [this.root, ...roots].flatMap((r) => this.records(r)), known = new Set(all.filter((j) => j.state === 'running').map((j) => j.frames));
    return [...all, ...frames.filter((f) => !known.has(f)).flatMap((f) => this.unrecorded(f) ?? [])];
  }
  async list(i: { kind: 'all' | 'film' | 'still' | 'sheet'; text: string; limit: number }): Promise<{ running: RenderJob[]; stopped: RenderJob[]; items: RenderItem[]; total: number }> {
    const { files, roots, frames } = await this.look(i.limit === 0 ? 60_000 : 10_000), jobs = this.jobs(roots, frames).sort((a, b) => b.startedAt - a.startedAt);
    const running = jobs.filter((j) => j.state === 'running').sort((a, b) => (a.ahead ?? 0) - (b.ahead ?? 0));
    // Only the last word on a film counts. One that was finished later, or is running again, did not stop.
    const latest = new Map<string, RenderJob>();
    for (const j of jobs) if (!latest.has(j.out)) latest.set(j.out, j);
    // An agent repeats a picture that failed, so only films and the pictures of a person are worth a word.
    const replaced = new Set(jobs.filter((j) => j.resumedFrom).map((j) => `${j.copy}/${j.resumedFrom}`));
    const stopped = [...latest.values()].filter((j) => !j.dismissed && !replaced.has(`${j.copy}/${j.id}`) && (j.state === 'paused' || (j.sequence && j.state === 'interrupted') ||
      (j.state === 'interrupted' || j.state === 'failed' || j.state === 'cancelled') && (j.kind === 'film' || j.by === 'person') && Date.now() - (j.endedAt ?? j.startedAt) < WEEK));
    if (i.limit === 0) return { running, stopped, items: [], total: 0 };
    const busy = new Set(running.map((j) => j.out)), items = collect(files.filter((f) => !busy.has(f.path)), latest), words = i.text.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = items.filter((x) => (i.kind === 'all' || (x.kind === 'reel' ? 'film' : x.kind) === i.kind) && words.every((w) => `${x.id} ${x.scene ?? ''} ${x.title ?? ''} ${x.delivery?.codec ?? ''}`.toLowerCase().includes(w)));
    return { running, stopped, items: fits.slice(0, i.limit), total: fits.length };
  }
  async job(id: string): Promise<RenderJob | null> { const { roots } = await this.look(); return [this.root, ...roots].flatMap((r) => this.records(r)).find((j) => j.id === id) ?? null; }
  /** The last record of a file. */
  async of(path: string): Promise<RenderJob | null> { const { roots } = await this.look(); return [this.root, ...roots].flatMap((r) => this.records(r)).filter((j) => j.out === path).sort((a, b) => b.startedAt - a.startedAt)[0] ?? null; }
  /** Folder with the address of the host that runs a job. */
  static stateOf(root: string, j: RenderJob): string { return join(root, j.copy, '.genesis', basename(j.host), 'host.json'); }
  canContinue(j: RenderJob): boolean {
    if (j.copy || j.state === 'running' || j.state === 'done') return false;
    try {
      // No stale UI fallback for a decision to start more work.
      const file = join(folderOf(this.root), `${j.id}.json`);
      const r = JSON.parse(readFileSync(file, 'utf8')) as RenderRecord;
      return r.id === j.id && r.out === j.out && !!r.sequence && !r.dismissed && r.state !== 'done' &&
        (r.state !== 'running' || Date.now() - statSync(file).mtimeMs > STALE) && !existsSync(join(this.root, r.out)) &&
        !this.records(this.root).some((item) => item.resumedFrom === j.id);
    } catch { return false; }
  }
  /** Two hosts may both have the same stopped film on screen. Only one can replace it.
   * The successor points back to its predecessor before we attempt to dismiss the old record. */
  continueWith<T>(j: RenderJob, start: (id: string) => T): T | undefined {
    if (!this.canContinue(j)) return;
    const claim = join(folderOf(this.root), `${j.id}.resuming`);
    const old = statSync(claim, { throwIfNoEntry: false });
    if (old && Date.now() - old.mtimeMs > STALE) rmSync(claim, { force: true });
    try { writeFileSync(claim, '', { flag: 'wx' }); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') return; throw e; }
    try {
      if (!this.canContinue(j)) return;
      const next = start(j.id);
      // A failure here must never hide an already-issued ticket from its caller.
      const retire = (attempt: number): void => {
        try { this.dismiss(j); }
        catch { if (attempt < 40) setTimeout(() => retire(attempt + 1), 50).unref(); }
      };
      retire(0);
      return next;
    } finally { try { rmSync(claim, { force: true }); } catch { /* A stale claim expires. */ } }
  }
  dismiss(j: RenderJob): void {
    const file = join(folderOf(join(this.root, j.copy)), `${j.id}.json`), r = JSON.parse(readFileSync(file, 'utf8')) as RenderRecord, at = statSync(file).mtime;
    writeFileSync(`${file}.part`, JSON.stringify({ ...r, dismissed: true }));
    utimesSync(`${file}.part`, at, at); // the time of the last beat says when it ended
    renameSync(`${file}.part`, file);
    this.changed();
  }
}

const newestFrame = (dir: string): string | null => { try { return readdirSync(dir).filter((f) => FRAME.test(f)).sort().at(-1) ?? null; } catch { return null; } };
/** The copy of the project that a path belongs to. */
function copyOf(root: string, path: string): string { for (let p = join(path, '..'); p.length > root.length; p = join(p, '..')) if (existsSync(join(p, 'package.json'))) return p; return root; }

interface Found { readonly files: readonly { path: string; bytes: number; at: number }[]; readonly frames: readonly string[]; readonly roots: readonly string[] }
/** Walks through `out/`. A copy of the whole project counts too, but only its own `out/`. Numbered pictures in long rows are frames of something and no renders. */
export async function scan(root: string): Promise<Found> {
  const files: { path: string; bytes: number; at: number }[] = [], frames: string[] = [], roots: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
    if (list.some((e) => e.name === 'package.json')) { roots.push(dir); await walk(join(dir, 'out')); return; }
    const rows = new Map<string, number>(), rowOf = (n: string): string | null => /^(.*?)\d{3,}\.png$/.exec(n)?.[1] ?? null;
    for (const e of list) { const r = rowOf(e.name); if (r !== null) rows.set(r, (rows.get(r) ?? 0) + 1); }
    await Promise.all(list.map(async (e) => {
      const full = join(dir, e.name), ext = extname(e.name).toLowerCase(), row = rowOf(e.name);
      if (e.isDirectory()) { if (e.name.endsWith('.frames')) frames.push(slashes(relative(root, full))); else if (e.name !== 'node_modules' && !e.name.startsWith('.')) await walk(full); return; }
      if (!e.isFile() || !(ext === '.png' || FILMS.has(ext)) || /\.part\.\w+$/.test(e.name) || (row !== null && rows.get(row)! >= SEQUENCE)) return;
      const s = await stat(full).catch(() => null);
      if (s && s.size > 0) files.push({ path: slashes(relative(root, full)), bytes: s.size, at: s.mtimeMs });
    }));
  };
  await walk(join(root, 'out'));
  return { files, frames, roots };
}

/** Puts the formats of a film together and adds what the records know. */
export function collect(files: Found['files'], records: ReadonlyMap<string, RenderJob>): RenderItem[] {
  const groups = new Map<string, { path: string; bytes: number; at: number }[]>();
  for (const f of files) { const film = FILMS.has(extname(f.path).toLowerCase()), id = film ? f.path.slice(0, -extname(f.path).length) : f.path, g = groups.get(id); if (g) g.push(f); else groups.set(id, [f]); }
  const rank = (p: string): number => { const n = PLAYABLE.indexOf(extname(p).toLowerCase()); return n < 0 ? PLAYABLE.length : n; };
  return [...groups].map(([id, g]): RenderItem => {
    const sorted = g.sort((a, b) => rank(a.path) - rank(b.path)), path = sorted[0].path, record = g.map((f) => records.get(f.path)).find((r) => r !== undefined), folder = path.slice(0, path.lastIndexOf('/')), film = FILMS.has(extname(path).toLowerCase());
    const kind = record?.kind ?? (film ? (/(^|\/)reels(\/|$)/.test(folder) ? 'reel' : 'film') : /(^|\/)sheets?(\/|$)/.test(folder) || /sheet/i.test(basename(path)) ? 'sheet' : 'still');
    const delivery = record?.sequence && { width: record.width, height: record.height, codec: record.codec, mode: record.mode, samples: record.samples };
    return { id, kind, name: basename(id, film ? '' : '.png'), folder, at: Math.max(...g.map((f) => f.at)), files: sorted.map(({ path: p, bytes }) => ({ path: p, bytes })), ...(delivery ? { delivery } : {}), ...(record ? { scene: record.scene, title: record.title, by: record.by, ...(record.time !== undefined ? { time: record.time } : record.first !== undefined && record.fps ? { time: record.first / record.fps } : {}) } : {}) };
  }).sort((a, b) => b.at - a.at);
}
