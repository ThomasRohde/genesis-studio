import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, linkSync, lstatSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type * as z from 'zod';
import { holdAudio } from './mix-cache.ts';
import { isMaster, masterPath } from './mix-render.ts';
import { approved, digest, folder } from './recording.ts';
import { run } from './film.ts';
import type { Inputs } from './launch.ts';
import type { Media } from './media.ts';
import type { soundCommands } from './sound-commands.ts';

type Request<K extends keyof typeof soundCommands> = z.output<(typeof soundCommands)[K]['input']>;
type Render = (scene: string, sound?: string, film?: string) => Promise<Buffer>;
const format = ['-v', 'error', '-nostdin'];
const safe = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav'];

function measured(pcm: Buffer) {
  let peak = 0, power = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) {
    const value = pcm.readInt16LE(i) / 32768;
    peak = Math.max(peak, Math.abs(value)); power += value * value;
  }
  const db = (n: number) => n ? Math.round(200 * Math.log10(n)) / 10 : null;
  return { seconds: pcm.length / 48000, peakDb: db(peak), rmsDb: db(Math.sqrt(power * 2 / pcm.length)), unit: 'dBFS on 24 kHz mono review copy, null for silence' };
}

/** Give a model actual samples and a chronologically ordered strip from the same interval.
 * Keep base64 out of text and structuredContent. The MCP bridge unwraps the two payloads. */
export class Audition {
  private readonly root: string;
  private readonly media: Media;
  private readonly render: Render;
  constructor(root: string, media: Media, render: Render) { this.root = root; this.media = media; this.render = render; }

  private folder(name: string): string { return folder(this.root, name); }

  takes(): string[] {
    return readdirSync(this.folder('takes')).filter((name) => {
      try { approved(this.root, name); return true; } catch { return false; }
    });
  }

  private async source<T>(i: { scene?: string | undefined; take?: string | undefined; sound?: string | undefined; film?: string | undefined }, use: (path: string | null, kind?: string) => Promise<T>): Promise<T> {
    if (!i.take && !i.scene) return use(null);
    const file = join(this.folder('scratch'), randomUUID() + '.wav');
    const take = i.take ? approved(this.root, i.take) : null;
    const wav = take?.data ?? await this.render(i.scene!, i.sound, i.film);
    writeFileSync(file, wav, { flag: 'wx' });
    try { return await use(file, take?.kind); } finally { rmSync(file, { force: true }); }
  }

  async review(i: Request<'sound.review'>, inputs: Inputs = { audio: true, images: true }, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const audio = i.path && isMaster.test(i.path) ? masterPath(this.root, i.path) : null;
    const video = i.path && !audio ? this.media.locate(i.path) : null;
    const info = video ? await this.media.info(i.path!) : null;
    if (info && !info.seconds) throw new Error('Select a film in Renders.');
    const seconds = Math.min(i.seconds, (info?.seconds ?? Infinity) - i.start);
    if (seconds < 0.05) throw new Error('Start before the end of the film.');
    const seek = [...format, ...safe, '-ss', String(i.start), '-t', String(seconds)];
    const frames = video && inputs.images ? await run('ffmpeg', [...seek, '-i', video, '-vf',
      'fps=' + 12 / seconds + ':round=up,scale=320:200:force_original_aspect_ratio=decrease,pad=320:200:(ow-iw)/2:(oh-ih)/2,tile=4x3',
      '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', '-'], signal) : null;
    if (video && inputs.images && !frames?.length) throw new Error('No frames in this interval.');
    const release = audio ? holdAudio(audio) : undefined;
    return this.source(i, async (source) => {
      const file = source ?? audio ?? (info?.sound ? video : null);
      const pcm = file && i.audio ? await run('ffmpeg', [...seek, '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '24000', '-f', 's16le', '-'], signal) : null;
      signal?.throwIfAborted();
      if (pcm && !pcm.length) throw new Error('No samples in this interval.');
      const samples = inputs.audio ? pcm : null;
      const shared = [frames ? 'Timed pictures' : video ? 'No pictures sent' : 'No video',
        samples ? 'audio samples' : pcm ? 'sound levels only. No audio samples sent. Do not claim to have listened' :
        !i.audio ? 'no audio requested' : 'no audio track'].join(' · ');
      return {
        shared, levels: pcm ? measured(pcm) : undefined,
        start: i.start, seconds, duration: info?.seconds, filmHasAudio: info?.sound,
        frames: frames ? '4 columns by 3 rows, left to right then down. Sample interval in seconds: ' + seconds / 12 : undefined,
        audioSource: samples ? i.take ?? i.scene ?? i.path : null, audioSeconds: samples ? samples.length / 48000 : 0,
        jpeg: frames?.toString('base64'), wav: samples ? wave(samples).toString('base64') : undefined,
      };
    }).finally(() => release?.());
  }

  /** A mix is called after its film, such as `emergence-mix-2.mp4`. A mix of a mix gets the next number. */
  private nameFor(film: string): string {
    const stem = basename(film, extname(film)).replace(/-mix-\d+$/, '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'film', there = new Set(readdirSync(this.folder('versions')).map((f) => f.toLowerCase()));
    let n = 1;
    while (['', '.wav', '.mix.json'].some((end) => there.has(`${stem}-mix-${n}.mp4${end}`.toLowerCase()))) n++;
    return `${stem}-mix-${n}.mp4`;
  }
  /** A separate film for comparison. No source file or previously rendered mix is replaced. */
  async remix(i: Request<'sound.remix'>, signal?: AbortSignal, check = () => {}, publish: (mix: Mix) => void = () => {}) {
    const file = this.media.locate(i.path), info = await this.media.info(i.path);
    if (!info.seconds || info.seconds > 3600) throw new Error('Select a film up to one hour long.');
    const duration = info.seconds;
    if (i.until !== undefined && i.until > duration) throw new Error('End the layer within the film.');
    if (i.at >= duration) throw new Error('Place the new sound before the end of the film.');
    return this.source(i, async (source, kind) => {
      signal?.throwIfAborted();
      if (!info.sound && (!source || i.originalDb !== undefined)) throw new Error('This film has no audio. Choose a scene or take without originalDb.');
      const temp = join(this.folder('scratch'), randomUUID() + '.part');
      const previous = info.recording ?? mark(file);
      const recording = kind && previous && previous !== kind + ' audio' ? 'Imported and generated audio' : kind ? kind + ' audio' : previous;
      const video = recording && recording !== previous ? ['-vf', badge(recording), '-c:v', 'libx264', '-crf', '16'] : ['-c:v', 'copy'];
      const eq = 'bass=g=' + i.bassDb + ',treble=g=' + i.trebleDb + ',volume=' + i.gainDb + 'dB';
      const layer = source && i.originalDb !== undefined;
      // Preserve timing including short takes, which end in silence when used alone.
      const length = i.until === undefined ? null : i.until - i.at;
      const trim = length === null ? '' : ',atrim=duration=' + length + ',afade=t=in:d=0.01,afade=t=out:st=' + Math.max(0, length - 0.04) + ':d=0.04';
      const filter = (source ? '[1:a:0]' : '[0:a:0]') + eq + trim + ',adelay=' + Math.round(i.at * 1000) + ':all=1' +
        (layer ? '[new];[0:a:0]volume=' + i.originalDb + 'dB[old];[old][new]amix=inputs=2:normalize=0:duration=longest' : '') +
        ',apad,atrim=duration=' + duration + ',alimiter=limit=0.88:level=false:latency=true[mix]';
      const made: string[] = [], audio = temp + '.audio';
      try {
        // Finish the audio first. Interleaving a delayed layer with a video encoder can stall FFmpeg.
        await run('ffmpeg', [...format, '-n', ...safe, '-i', file, ...(source ? [...safe, '-i', source] : []),
          '-filter_complex', filter, '-map', '[mix]', '-c:a', 'aac', '-b:a', '256k', '-f', 'mp4', audio], signal);
        signal?.throwIfAborted();
        await run('ffmpeg', [...format, '-n', ...safe, '-i', file, ...safe, '-i', audio,
          '-map', '0:v:0', '-map', '1:a:0', ...video, ...(recording ? ['-metadata', 'comment=' + recording] : []),
          '-c:a', 'copy', '-movflags', '+faststart', '-f', 'mp4', temp], signal);
        const hash = await hashFile(temp), heard = source && await hashFile(source);
        // No await from here to the publication, so nobody else takes the name.
        const out = join(this.folder('versions'), this.nameFor(i.path)), path = 'out/sound/versions/' + basename(out);
        const layers = heard ? [{ file: i.take ? 'out/sound/takes/' + i.take : path + '.wav', hash: heard }] : [];
        const recipe = JSON.stringify({ ...i, source: i.path, layers, recording, duration }, null, 2);
        const mix = { original: i.path, path, duration, recording, hash, recipe: digest(recipe), snapshot: i.scene ? layers[0].hash : undefined };
        signal?.throwIfAborted();
        check();
        if (source && i.scene) { linkSync(source, out + '.wav'); made.push(out + '.wav'); }
        writeFileSync(out + '.mix.json', recipe, { flag: 'wx' }); made.push(out + '.mix.json');
        linkSync(temp, out); made.push(out);
        publish(mix);
        return mix;
      } catch (e) {
        for (const path of made.reverse()) rmSync(path, { force: true });
        throw e;
      } finally { rmSync(audio, { force: true }); rmSync(temp, { force: true }); }
    });
  }
}

function wave(data: Buffer): Buffer {
  const b = Buffer.alloc(44);
  b.write('RIFF'); b.writeUInt32LE(36 + data.length, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(data.length, 40);
  return Buffer.concat([b, data]);
}

export interface Mix {
  original: string; path: string; duration: number; recording: string | undefined;
  hash: string; recipe: string; snapshot: string | undefined;
}

export const badge = (label: string): string =>
  "drawtext=text='" + label + "':fontsize=max(10\\,h/38):fontcolor=white:box=1:boxcolor=black:boxborderw=3:x=6:y=h-th-6";

export function mark(file: string): string | undefined {
  try {
    const recipe = readFileSync(existsSync(file + '.mix.json') ? file + '.mix.json' : existsSync(file + '.cues.json') ? file + '.cues.json' : file.slice(0, -extname(file).length) + '.cues.json', 'utf8');
    const { recording } = JSON.parse(recipe);
    if (['Imported audio', 'Generated audio', 'Imported and generated audio'].includes(recording)) return recording;
  } catch { /* Older films have no recipe. */ }
  return undefined;
}

async function hashFile(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export async function removeMix(root: string, mix: Mix): Promise<boolean> {
  if (!/^out\/sound\/versions\/[A-Za-z0-9-]{1,80}\.mp4$/.test(mix.path) || mix.path === mix.original) return false;
  const file = join(folder(root, 'versions'), basename(mix.path));
  const files = new Map([[file, mix.hash], [file + '.mix.json', mix.recipe]]);
  if (mix.snapshot) files.set(file + '.wav', mix.snapshot);
  const stats = [...files.keys()].map((path) => lstatSync(path));
  let i = 0;
  for (const [path, hash] of files) if (!stats[i++].isFile() || await hashFile(path) !== hash) return false;
  i = 0;
  for (const path of files.keys()) {
    const before = stats[i++], now = lstatSync(path);
    if (!now.isFile() || before.ino !== now.ino || before.ctimeMs !== now.ctimeMs) return false;
  }
  for (const path of files.keys()) rmSync(path);
  return true;
}
