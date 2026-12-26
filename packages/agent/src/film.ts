import { claimPictures, idleLock, type PictureLock } from './film-lock.ts';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { lstat, open, readFile, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { bytesPerPixel, intactFrame, packPng, type Layout } from './png.ts';

/**
 * A film on disk: one picture per finished frame and a film.json that says what they show. The video file is made from
 * them at the end, so a film can stop at any moment and continue later, and a second format costs no second render.
 */

/** Everything that decides how a frame looks. Two runs with equal plans may share their frames. */
export interface FilmPlan {
  readonly document: SceneDocument; readonly fps: number; readonly width: number; readonly height: number;
  readonly samples: number; readonly denoise: number; readonly bounces: number; readonly mode: 'final' | 'preview'; readonly shot?: string;
  /** Absent means 8, so films from before continue. */
  readonly depth?: 16;
  readonly transparent?: true;
}
/** What else can change a pixel. It may change between two runs, and then more frames are compared. */
export interface FilmMachine { readonly source: string; readonly browser: string; readonly gpu: string; readonly driver: string }
export interface FilmRun { readonly startedAt: string; readonly machine: FilmMachine; readonly compared: readonly number[]; rendered: number; lostPages: number }
interface FilmFile { readonly format: 1; readonly plan: FilmPlan; readonly runs: FilmRun[] }

const MANIFEST = 'film.json', LOCK = 'film.lock', LOCK_BEAT = 5_000, RESERVE = 2 * 2 ** 30;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const nameOf = (frame: number): string => `f${String(frame).padStart(6, '0')}.png`;
const gigabytes = (n: number): string => (n < 2 ** 30 ? `${Math.ceil(n / 2 ** 20)} MB` : `${(n / 2 ** 30).toFixed(1)} GB`);

/** Even sides, because video halves the resolution of colour. */
export function fitSize(aspect: readonly [number, number] = [16, 9], long: number, width?: number, height?: number): { width: number; height: number } {
  const [a, b] = aspect, even = (x: number): number => Math.max(16, 2 * Math.round(x / 2));
  if (width !== undefined && height !== undefined) return { width, height };
  if (width !== undefined) return { width, height: even((width * b) / a) };
  if (height !== undefined) return { width: even((height * a) / b), height };
  return a >= b ? { width: long, height: even((long * b) / a) } : { width: even((long * a) / b), height: long };
}

export const layoutOf = (p: FilmPlan): Layout => ({ depth: p.depth ?? 8, alpha: p.transparent ?? false });

/** Text that a person may change without changing the picture. */
const visible = (p: FilmPlan): unknown => {
  const { title: _t, description: _d, nodes, shots, ...doc } = p.document;
  return JSON.parse(JSON.stringify({ ...p, document: { ...doc, nodes: nodes.map(({ label: _l, ...n }) => n), shots: shots.map(({ label: _l, ...s }) => s) } })) as unknown;
};
/** Path of the first value that differs, or null. Order of keys does not count. */
export function firstDifference(a: unknown, b: unknown, path = ''): string | null {
  if (Object.is(a, b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return `${path || 'value'}: ${JSON.stringify(a) ?? 'absent'} before, ${JSON.stringify(b) ?? 'absent'} now`;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) { const d = firstDifference(x[k], y[k], path ? `${path}.${k}` : k); if (d) return d; }
  return null;
}

/** Runs of numbers, such as "0-119, 240". */
export function spans(frames: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < frames.length;) { let j = i; while (frames[j + 1] === frames[j] + 1) j++; out.push(i === j ? `${frames[i]}` : `${frames[i]}-${frames[j]}`); i = j + 1; }
  return out.join(', ');
}

/** Hash of all code that can reach a picture. Scenes are not part of it, because the document is in the plan. */
export function sourceHash(root: string, withoutLocal = false): string {
  const h = createHash('sha256');
  const add = (path: string): void => { h.update(relative(root, path).replaceAll('\\', '/')).update('\0').update(readFileSync(path)).update('\0'); };
  const walk = (dir: string): void => { for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) if (e.isDirectory()) { if (!withoutLocal || e.name !== 'made') walk(join(dir, e.name)); } else add(join(dir, e.name)); };
  for (const p of ['sdk', 'geometry', 'gpu', 'render', 'runtime', 'simulation', 'library']) walk(join(root, 'packages', p, 'src'));
  add(join(root, 'apps/studio/src/bridge.ts')); add(join(root, 'pnpm-lock.yaml'));
  return h.digest('hex').slice(0, 16);
}

export class Film {
  readonly dir: string;
  readonly plan: FilmPlan;
  private readonly runs: FilmRun[];
  private readonly beat: NodeJS.Timeout;
  private readonly lock: PictureLock;
  private readonly writing = new Set<Promise<void>>();
  private readonly damaged = new Set<number>();
  private broken: unknown = null;

  private constructor(dir: string, plan: FilmPlan, runs: FilmRun[], lock: PictureLock) {
    this.dir = dir; this.plan = plan; this.runs = runs;
    this.lock = lock;
    this.beat = setInterval(() => {
      try { if (!lock.renew()) this.lost(); } catch (e) { this.broken ??= e; }
    }, LOCK_BEAT);
    this.beat.unref();
  }

  /** The frames of `out/a.mp4` live in `out/a.frames`, so every format of a film finds the same ones. */
  static folder(out: string): string { return `${out.slice(0, out.length - extname(out).length)}.frames`; }

  /** Opens the frames of an earlier run with the same plan, or starts a new film. One writer at a time. */
  static open(dir: string, plan: FilmPlan): Film {
    const file = join(dir, MANIFEST), lock = join(dir, LOCK);
    let runs: FilmRun[] = [];
    if (existsSync(file)) {
      const before = JSON.parse(readFileSync(file, 'utf8')) as FilmFile;
      if (before.format !== 1) throw fail('film.format', `${file} has the unknown format ${String(before.format)}`);
      const d = firstDifference(visible(before.plan), visible(plan));
      if (d) throw fail('film.changed', `the frames in ${dir} show another film. ${d}`, 'give another --out to start a new film. The old frames stay');
      runs = before.runs;
    } else if (existsSync(dir) && readdirSync(dir).length) throw fail('film.folder', `${dir} is not empty and holds no ${MANIFEST}`, 'give another --out');
    mkdirSync(dir, { recursive: true });
    const held = claimPictures(dir, idleLock(lock));
    if (!held) throw fail('film.busy', 'Another job uses these pictures.', 'Wait for it or cancel it. A lock expires 30 seconds after a crash.');
    const film = new Film(dir, plan, runs, held);
    try {
      for (const f of readdirSync(dir)) if (/^(?:f\d{6}\.png|film\.json)\.part$/.test(f)) rmSync(join(dir, f));
      film.save();
      return film;
    } catch (e) { clearInterval(film.beat); held.release(); throw e; }
  }

  private lost(): never { throw fail('film.busy', 'The picture lock expired. Continue the export from Renders.'); }
  private checkLock(): void { if (!this.lock.owns()) this.lost(); }

  private save(): void {
    this.checkLock();
    const file = join(this.dir, MANIFEST), text: FilmFile = { format: 1, plan: this.plan, runs: this.runs };
    writeFileSync(`${file}.part`, `${JSON.stringify(text, null, 1)}\n`, { flush: true });
    renameSync(`${file}.part`, file);
  }
  get lastRun(): FilmRun | undefined { return this.runs.at(-1); }
  begin(machine: FilmMachine, compared: readonly number[]): FilmRun {
    const run: FilmRun = { startedAt: new Date().toISOString(), machine, compared, rendered: 0, lostPages: 0 };
    this.runs.push(run); this.save();
    return run;
  }

  path(frame: number): string { return join(this.dir, nameOf(frame)); }
  /** Inspect a production shot once, under the writer lock. The fast list and live progress
   * do not read several gigabytes. Only a complete replacement overwrites a damaged frame. */
  async inspectCache(signal: AbortSignal): Promise<number[]> {
    signal.throwIfAborted();
    const { width, height, depth = 8 } = this.plan;
    const limit = Math.ceil((width * 3 * (depth / 8) + 1) * height * 1.02) + 1024;
    for (const f of readdirSync(this.dir)) {
      if (!/^f\d{6}\.png$/.test(f)) continue;
      signal.throwIfAborted();
      const path = join(this.dir, f), stat = await lstat(path);
      if (!stat.isFile() || stat.nlink !== 1) throw fail('film.link', 'A cached picture is linked. Choose a new size or move the link out of the cache.');
      const frame = Number(f.slice(1, 7));
      if (stat.size > limit || !intactFrame(await readFile(path, { signal }), width, height, depth)) this.damaged.add(frame);
      else this.damaged.delete(frame);
    }
    return [...this.damaged];
  }

  /** A file counts only when it is whole: right size in its head, and the end marker of a PNG in its tail. */
  has(frame: number): boolean {
    if (this.damaged.has(frame)) return false;
    let fd: number;
    try { fd = openSync(this.path(frame), 'r'); } catch { return false; }
    try {
      const size = statSync(this.path(frame)).size, head = Buffer.alloc(24), tail = Buffer.alloc(8);
      if (size < 45) return false;
      readSync(fd, head, 0, 24, 0); readSync(fd, tail, 0, 8, size - 8);
      return head.readUInt32BE(16) === this.plan.width && head.readUInt32BE(20) === this.plan.height && tail.toString('latin1', 0, 4) === 'IEND';
    } finally { closeSync(fd); }
  }
  finished(first: number, last: number): number[] { const out: number[] = []; for (let f = first; f < last; f++) if (this.has(f)) out.push(f); return out; }

  /** A later trim may share no frames at all with the last one in this store. */
  references(first: number, last: number): number[] {
    const local = this.finished(first, last);
    return local.length ? local : readdirSync(this.dir).filter((s) => /^f\d{6}\.png$/.test(s)).sort()
      .map((s) => Number(s.slice(1, -4))).filter((n) => this.has(n));
  }

  /** Refuses before the first frame, because a film that fills the disk stops everything else on the computer too. */
  room(frames: number): { readonly needed: string; readonly free: string } {
    const s = statfsSync(this.dir), free = s.bavail * s.bsize, needed = frames * this.plan.width * this.plan.height * bytesPerPixel(layoutOf(this.plan));
    if (needed + RESERVE > free) throw fail('film.disk', `${frames} frames need up to ${gigabytes(needed)}, and only ${gigabytes(free)} are free`, `${gigabytes(RESERVE)} always stay free. Make room or render a smaller film`);
    return { needed: gigabytes(needed), free: gigabytes(free) };
  }

  /** Packs and writes in the background, a few frames at a time. `settled` waits for all of them. */
  async put(frame: number, rgba: Uint8Array): Promise<void> {
    const { width, height } = this.plan, path = this.path(frame);
    const job: Promise<void> = (async () => {
      const png = await packPng(width, height, rgba, layoutOf(this.plan)), part = `${path}.part`;
      this.checkLock();
      const file = await open(part, 'wx');
      try { await file.writeFile(png); await file.sync(); } finally { await file.close(); }
      this.checkLock();
      await rename(part, path);
      this.damaged.delete(frame);
    })().catch((e: unknown) => { this.broken ??= e; }).finally(() => { this.writing.delete(job); });
    this.writing.add(job);
    if (this.writing.size >= 4) await Promise.race(this.writing);
    if (this.broken) throw this.broken;
  }
  async settled(): Promise<void> { await Promise.all(this.writing); if (this.broken) throw this.broken; }

  /** Moves the frames from here on aside. Nothing is deleted. */
  setAside(from: number, stamp: string): number {
    const old = readdirSync(this.dir).filter((f) => /^f\d{6}\.png$/.test(f) && Number(f.slice(1, 7)) >= from);
    if (old.length === 0) return 0;
    const to = join(this.dir, `set-aside-${stamp}`);
    mkdirSync(to, { recursive: true });
    for (const f of old) renameSync(join(this.dir, f), join(to, f));
    return old.length;
  }

  /** Compares a frame that was rendered again with the finished one. Null when every pixel is the same. */
  async compare(frame: number, rgba: Uint8Array): Promise<string | null> {
    const { width, height } = this.plan, layout = layoutOf(this.plan), channels = layout.alpha ? 4 : 3, top = 2 ** layout.depth - 1;
    const raw = await run('ffmpeg', ['-loglevel', 'error', '-i', this.path(frame), '-f', 'rawvideo', '-pix_fmt', layout.depth === 16 ? 'rgba64le' : 'rgba', '-']);
    const whole = (b: Uint8Array): Uint8Array | Uint16Array => (layout.depth === 8 ? b : new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))), before = whole(raw), after = whole(rgba);
    if (before.length !== width * height * 4) throw fail('film.frame', `cannot read ${this.path(frame)} again`);
    let at = -1, count = 0, square = 0;
    for (let i = 0; i < width * height; i++) {
      let off = false;
      for (let c = 0; c < channels; c++) { const d = before[i * 4 + c] - after[i * 4 + c]; if (d) { off = true; square += d * d; } }
      if (off) { count++; if (at < 0) at = i; }
    }
    if (at < 0) return null;
    const px = (a: Uint8Array | Uint16Array, o: number): string => `(${[...a.subarray(o, o + channels)].join(', ')})`, psnr = 10 * Math.log10((top * top * width * height * channels) / square);
    return `frame ${frame} comes out differently. The first of ${count} changed pixels is x ${at % width}, y ${Math.floor(at / width)}: ${px(before, at * 4)} before, ${px(after, at * 4)} now. The pictures agree to ${psnr.toFixed(1)} dB`;
  }

  close(): void {
    clearInterval(this.beat);
    try { if (this.lock.owns()) this.save(); } finally { this.lock.release(); }
  }
}

/** Why the same frame can come out differently, as far as the records of the two runs tell. */
export function reasons(before: FilmMachine | undefined, now: FilmMachine, simulated: boolean): string {
  const changed = before ? ([['source', 'the source code'], ['browser', 'the browser'], ['gpu', 'the GPU'], ['driver', 'the GPU driver']] as const).filter(([k]) => before[k] !== now[k]).map(([k, what]) => (k === 'source' ? `${what} changed` : `${what} changed from ${before[k] || 'unknown'} to ${now[k] || 'unknown'}`)) : [];
  if (changed.length) return changed.join(', and ');
  return simulated ? 'code, browser and driver are the same, so the simulation does not replay exactly' : 'code, browser and driver are the same, so the scene or the renderer depends on something that is not in the document';
}

export const run = (exe: string, args: readonly string[], signal?: AbortSignal, input?: AsyncIterable<Buffer>): Promise<Buffer> => new Promise((ok, no) => {
  const p = spawn(exe, args, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true }), parts: Buffer[] = [];
  // Wait for close before the caller removes a partially written movie on Windows.
  const cancel = (): void => { p.kill('SIGKILL'); };
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  let failed: unknown;
  const sent = input && pipeline(input, p.stdin!, { signal }).catch((e: unknown) => { failed = e; cancel(); });
  p.stdout!.on('data', (d: Buffer) => parts.push(d));
  let errors = '';
  p.stderr!.on('data', (d: Buffer) => { errors += String(d); });
  p.on('error', () => no(fail('ffmpeg.failed', 'Cannot run the media program.')));
  p.on('close', async (code) => {
    await sent;
    signal?.removeEventListener('abort', cancel);
    if (signal?.aborted) no(signal.reason);
    else if (failed && !errors) no(failed);
    else if (code === 0 && !failed) ok(Buffer.concat(parts));
    else no(fail('ffmpeg.failed', withoutPaths(errors, args) || 'Media processing failed (exit ' + code + ').'));
  });
});
/** What a media program complains about, for a person and for an agent. Files keep only their names, because a full path holds the name of the user. */
export function withoutPaths(errors: string, args: readonly string[]): string {
  let text = errors.trim();
  for (const full of args.filter((x) => isAbsolute(x)).sort((a, b) => b.length - a.length)) text = text.replaceAll(full, basename(full));
  for (const folder of [process.cwd(), homedir()]) for (const x of [folder, folder.replaceAll('\\', '/')]) text = text.replaceAll(x, '…');
  // Something else still names the user, such as a path in another spelling. Then the text stays here.
  return text.toLowerCase().includes(basename(homedir()).toLowerCase()) ? '' : text.slice(0, 600);
}

export type Codec = 'h264' | 'h265' | 'prores' | 'ffv1' | 'vp9';
export const EXTENSION: Record<Codec, string> = { h264: 'mp4', h265: 'mp4', prores: 'mov', ffv1: 'mkv', vp9: 'webm' };
/** Refused before the first frame, not after the last one. */
export function assertCodec(codec: Codec, transparent: boolean): void {
  if (transparent && (codec === 'h264' || codec === 'h265')) throw fail('video.alpha', `${codec} files cannot be transparent`, 'use prores for editing, vp9 for the web, or ffv1 for the exact frames');
}

/** How a codec is asked for: the last filter, or null to leave the frames as they are, and the options. */
export function encoder(codec: Codec, depth: 8 | 16, alpha: boolean): { readonly filter: string | null; readonly options: readonly string[] } {
  assertCodec(codec, alpha);
  const tag = 'range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
  const to = (format: string): string => `scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+lanczos,format=${format},setparams=${tag}`;
  switch (codec) {
    case 'h264': return { filter: to('yuv420p'), options: ['-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-movflags', '+faststart'] };
    case 'h265': return { filter: to('yuv420p10le'), options: ['-c:v', 'libx265', '-preset', 'medium', '-crf', '16', '-tag:v', 'hvc1', '-movflags', '+faststart'] };
    case 'prores': return { filter: to(alpha ? 'yuva444p10le' : 'yuv422p10le'), options: ['-c:v', 'prores_ks', '-profile:v', alpha ? '4444' : '3', '-vendor', 'apl0', ...(alpha ? ['-alpha_bits', '16'] : [])] };
    case 'ffv1': return { filter: null, options: ['-c:v', 'ffv1', '-level', '3', '-pix_fmt', depth === 16 ? (alpha ? 'gbrap16le' : 'gbrp16le') : alpha ? 'bgra' : 'bgr0'] };
    case 'vp9': return { filter: to(alpha ? 'yuva420p' : depth === 16 ? 'yuv420p10le' : 'yuv420p'), options: ['-c:v', 'libvpx-vp9', '-crf', '18', '-b:v', '0', '-row-mt', '1', '-cpu-used', '2'] };
  }
}

/** Encodes frames first … first + count − 1. The file appears under its name only when it is complete. */
export async function encodeFilm(film: Film, first: number, count: number, codec: Codec, out: string): Promise<void> {
  const { depth, alpha } = layoutOf(film.plan), { filter, options } = encoder(codec, depth, alpha);
  const ext = extname(out), part = `${out.slice(0, out.length - ext.length)}.part${ext}`;
  try {
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(film.plan.fps), '-start_number', String(first), '-i', join(film.dir, 'f%06d.png'), '-frames:v', String(count), ...(filter ? ['-vf', filter] : []), ...options, part]);
    renameSync(part, out);
  } finally { rmSync(part, { force: true }); }
}
