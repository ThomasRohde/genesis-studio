import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { constants, setPriority } from 'node:os';
import { extname, join, relative, isAbsolute } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { GenesisError } from '@genesis/sdk';
import { holdAudio } from './mix-cache.ts';
import { masterPath } from './mix-render.ts';
import { withoutPaths } from './film.ts';
import { sameSecret } from './windows.ts';

/**
 * Serves pictures and films from `out/` to a studio window. A video element cannot send the token of the studio, and the token must not
 * stand in an address. So each address holds a signature that is good for one file in one form, and for nothing else.
 */
export type MediaForm = 'file' | 'thumb' | 'copy' | 'audio';
const TYPES: Record<string, string> = { '.png': 'image/png', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime' };
const COPIES_KEPT = 6 * 2 ** 30, THUMBS_KEPT = 4000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });

/** Runs ffmpeg behind everything else, so that a list of pictures never slows a render down. */
function quietly(exe: string, args: readonly string[], heard?: (text: string) => void): Promise<Buffer> {
  return new Promise((ok, no) => {
    const p = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }), parts: Buffer[] = [];
    let errors = '';
    try { if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* it ended already */ }
    p.stdout.on('data', (d: Buffer) => { if (heard) heard(String(d)); else parts.push(d); }); p.stderr.on('data', (d: Buffer) => { errors += String(d); });
    p.on('error', no); p.on('close', (code) => (code === 0 ? ok(Buffer.concat(parts)) : no(fail('ffmpeg.failed', withoutPaths(errors, args) || `${exe} ended with ${code}`))));
  });
}

export interface MediaInfo { readonly width: number; readonly height: number; readonly seconds: number | null; readonly fps: number | null; readonly codec: string; readonly pixels: string; readonly sound: boolean; readonly recording?: string }

export class Media {
  private readonly root: string;
  private readonly cache: string;
  private readonly secret = randomBytes(32);
  private readonly making = new Map<string, Promise<string>>();
  private readonly queue: (() => void)[] = [];
  private readonly progress = new Map<string, number>();
  private readonly failed = new Map<string, unknown>();
  private free = 3;
  constructor(root: string, cache = join(root, '.genesis')) { this.root = root; this.cache = cache; }

  private sign(form: MediaForm, path: string): string { return createHmac('sha256', this.secret).update(`${form}\0${path}`).digest('hex'); }
  /** The time of the file is part of the address, so a file that was rendered again is not taken from the browser's memory. */
  address(form: MediaForm, path: string): string {
    const at = statSync(join(this.root, path), { throwIfNoEntry: false })?.mtimeMs ?? 0;
    return `/genesis/media/${this.sign(form, path)}/${form}/${path.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(at).toString(36)}`;
  }
  /** The real place of a picture or film below `out/`. A link that leads out of the project does not count as inside. */
  locate(path: string): string {
    const full = join(this.root, path), out = join(this.root, 'out');
    let real: string;
    try { real = realpathSync(full); } catch { throw fail('render.unknown', `${path} is not there any more`); }
    const rel = relative(realpathSync(out), real);
    if (rel.startsWith('..') || isAbsolute(rel) || !(extname(real).toLowerCase() in TYPES)) throw fail('render.path', `${path} is no picture or film under out/`);
    return real;
  }

  async info(path: string): Promise<MediaInfo> {
    const d = JSON.parse(String(await quietly('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,pix_fmt:format=duration:format_tags=comment', '-of', 'json', this.locate(path)]))) as { streams?: { codec_type: string; codec_name?: string; width?: number; height?: number; avg_frame_rate?: string; pix_fmt?: string }[]; format?: { duration?: string; tags?: { comment?: string } } };
    const v = d.streams?.find((s) => s.codec_type === 'video'), [a, b] = (v?.avg_frame_rate ?? '0/0').split('/').map(Number), seconds = Number(d.format?.duration);
    if (!v?.width || !v.height) throw fail('render.empty', `${path} holds no picture`);
    const film = extname(path).toLowerCase() !== '.png';
    const recording = d.format?.tags?.comment;
    return { ...(recording && /^(Imported|Generated|Imported and generated) audio$/.test(recording) ? { recording } : {}), width: v.width, height: v.height, seconds: film && seconds > 0 ? seconds : null, fps: film && a && b ? a / b : null, codec: v.codec_name ?? '', pixels: v.pix_fmt ?? '', sound: d.streams!.some((s) => s.codec_type === 'audio') };
  }

  private async turn<T>(work: () => Promise<T>): Promise<T> {
    if (this.free > 0) this.free--; else await new Promise<void>((r) => this.queue.push(r));
    try { return await work(); } finally { const next = this.queue.shift(); if (next) next(); else this.free++; }
  }
  /** Makes a file once and keeps it under a name that follows from the original, so a new original gets a new one. */
  private once(folder: string, path: string, ext: string, make: (from: string, to: string) => Promise<unknown>): Promise<string> {
    const from = this.locate(path), s = statSync(from), name = createHash('sha256').update(`${path}\0${s.size}\0${s.mtimeMs}`).digest('hex').slice(0, 24), to = join(this.cache, folder, `${name}${ext}`);
    if (existsSync(to)) return Promise.resolve(to);
    const before = this.making.get(to);
    if (before) return before;
    const job = (async () => {
      mkdirSync(join(this.cache, folder), { recursive: true });
      const part = join(this.cache, folder, `${name}.part${ext}`);
      try { await make(from, part); renameSync(part, to); } finally { rmSync(part, { force: true }); }
      return to;
    })().finally(() => { this.making.delete(to); });
    this.making.set(to, job);
    return job;
  }
  private static prune(dir: string, most: { bytes?: number; files?: number }): void {
    const all = readdirSync(dir).map((f) => { const s = statSync(join(dir, f), { throwIfNoEntry: false }); return { f, size: s?.size ?? 0, at: s?.mtimeMs ?? 0 }; }).filter((x) => !x.f.includes('.part.')).sort((a, b) => b.at - a.at);
    let sum = 0;
    all.forEach((x, i) => { sum += x.size; if (i > 0 && ((most.bytes !== undefined && sum > most.bytes) || (most.files !== undefined && i >= most.files))) rmSync(join(dir, x.f), { force: true }); });
  }

  private readonly shrink = 'scale=480:480:force_original_aspect_ratio=decrease:flags=area';
  /** A small picture. Of a film it shows the middle. The frames of a running film change all the time, so their small pictures are not kept. */
  async thumb(path: string): Promise<Buffer> {
    const webp = (from: string, at: number | null, to: string): string[] => ['-y', '-loglevel', 'error', '-threads', '2', ...(at === null ? [] : ['-ss', at.toFixed(2)]), '-i', from, '-frames:v', '1', '-vf', this.shrink, '-c:v', 'libwebp', '-quality', '82', '-f', 'webp', to];
    if (/\.frames\/[^/]+$/.test(path)) return this.turn(() => quietly('ffmpeg', webp(this.locate(path), null, 'pipe:1')));
    const file = await this.once('.thumbs', path, '.webp', (from, to) => this.turn(async () => {
      const seconds = extname(path).toLowerCase() === '.png' ? null : (await this.info(path)).seconds;
      await quietly('ffmpeg', webp(from, seconds === null ? null : seconds / 2, to));
      if (Math.random() < 0.02) Media.prune(join(this.cache, '.thumbs'), { files: THUMBS_KEPT });
    }));
    return readFileSync(file);
  }
  /**
   * A film in a format that every browser plays, at most Full HD. For lossless and ProRes films. It can take minutes, so an answer
   * comes after two seconds at the latest and says how much is done. Asking again waits for the same copy.
   */
  async copy(path: string): Promise<number> {
    const earlier = this.failed.get(path);
    // A copy that failed between two questions says so at the next one, or the window would start it again for ever.
    if (earlier !== undefined) { this.failed.delete(path); throw earlier; }
    const job = this.once('.copies', path, '.mp4', (from, to) => this.convert(path, from, to)).then(() => { Media.prune(join(this.cache, '.copies'), { bytes: COPIES_KEPT }); return 1; });
    let answered = false;
    job.catch((e: unknown) => { if (answered) this.failed.set(path, e); });
    return Promise.race([job, new Promise<number>((r) => setTimeout(() => { answered = true; r(Math.min(0.99, this.progress.get(path) ?? 0)); }, 2000))]);
  }
  private async convert(path: string, from: string, to: string): Promise<void> {
    const { seconds } = await this.info(path), heard = (text: string): void => { const us = Number(/out_time_us=(\d+)/.exec(text)?.[1]); if (us && seconds) this.progress.set(path, us / 1e6 / seconds); };
    try { await quietly('ffmpeg', ['-y', '-loglevel', 'error', '-progress', 'pipe:1', '-i', from, '-map', '0:v:0', '-map', '0:a:0?', '-vf', "scale='if(gte(iw,ih),min(iw,1920),-2)':'if(gte(iw,ih),-2,min(ih,1920))':out_color_matrix=bt709:out_range=tv:flags=lanczos,crop=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '24', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', to], heard); } finally { this.progress.delete(path); }
  }

  /** Answers a request below /genesis/media/. */
  async serve(q: IncomingMessage, r: ServerResponse): Promise<void> {
    const deny = (status: number): void => { r.writeHead(status, { 'content-type': 'text/plain' }); r.end(status === 404 ? 'not found' : 'refused'); };
    r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('cross-origin-resource-policy', 'same-origin'); r.setHeader('content-security-policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
    if (q.method !== 'GET') { deny(405); return; }
    const [, , , key, form, ...rest] = new URL(q.url ?? '/', 'http://localhost').pathname.split('/');
    let path: string;
    try { path = rest.map(decodeURIComponent).join('/'); } catch { deny(404); return; }
    if ((form !== 'file' && form !== 'thumb' && form !== 'copy' && form !== 'audio') || !sameSecret(key, this.sign(form, path))) { deny(403); return; }
    const keep = { 'cache-control': 'private, max-age=31536000, immutable' };
    try {
      if (form === 'thumb') { const body = await this.thumb(path); r.writeHead(200, { 'content-type': 'image/webp', 'content-length': body.length, ...keep }); r.end(body); return; }
      const from = form === 'audio' ? masterPath(this.root, path) : form === 'copy' ? await this.once('.copies', path, '.mp4', async () => { throw fail('render.copy', 'the copy is gone', 'open the film again'); }) : this.locate(path);
      if (form === 'audio') r.once('close', holdAudio(from));
      const { size } = statSync(from), type = form === 'audio' ? 'audio/wav' : TYPES[extname(from).toLowerCase()], range = rangeOf(q.headers.range, size);
      if (range === 'bad') { r.writeHead(416, { 'content-range': `bytes */${size}` }); r.end(); return; }
      const [a, b] = range ?? [0, size - 1];
      r.writeHead(range ? 206 : 200, { 'content-type': type, 'content-length': b - a + 1, 'accept-ranges': 'bytes', ...(range ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}), ...keep });
      await pipeline(createReadStream(from, { start: a, end: b }), r).catch(() => undefined); // a player drops a request whenever it jumps
    } catch { if (!r.headersSent) deny(404); else r.destroy(); }
  }
}

/** First and last byte that a player asked for. Null means everything. A list of ranges is answered with everything, which is allowed. */
export function rangeOf(header: string | undefined, size: number): [number, number] | 'bad' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const a = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), b = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return a > b || a >= size ? 'bad' : [a, b];
}

/** Shows a file in the file manager of the computer. */
export function reveal(full: string): void {
  const [exe, args] = process.platform === 'win32' ? ['explorer.exe', [`/select,${full}`]] : process.platform === 'darwin' ? ['open', ['-R', full]] : ['xdg-open', [join(full, '..')]];
  spawn(exe as string, args as string[], { detached: true, stdio: 'ignore' }).on('error', () => undefined).unref();
}

/** Text that a picture of this project carries: how it was made. Null when it has none. */
export function madeWith(file: string): Record<string, unknown> | null {
  const png = readFileSync(file);
  for (let at = 8; at + 12 <= png.length;) {
    const n = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8);
    if (type === 'IDAT' || type === 'IEND') return null;
    if (type === 'tEXt') { const [key, value] = png.toString('latin1', at + 8, at + 8 + n).split('\0'); if (key === 'Genesis') try { return JSON.parse(value) as Record<string, unknown>; } catch { return null; } }
    at += n + 12;
  }
  return null;
}
