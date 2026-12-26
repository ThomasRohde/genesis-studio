import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type * as z from 'zod';
import { run } from './film.ts';
import type { Media } from './media.ts';
import type { soundCommands } from './sound-commands.ts';

type Request<K extends keyof typeof soundCommands> = z.output<(typeof soundCommands)[K]['input']>;
type Render = (scene: string, sound?: string, film?: string) => Promise<Buffer>;
const format = ['-v', 'error', '-nostdin'];
const safe = ['-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,wav'];

/** Give a model actual samples and a chronologically ordered strip from the same interval.
 * Keep base64 out of text and structuredContent. The MCP bridge unwraps the two payloads. */
export class Audition {
  private readonly root: string;
  private readonly media: Media;
  private readonly render: Render;
  constructor(root: string, media: Media, render: Render) { this.root = root; this.media = media; this.render = render; }

  private folder(name: string): string {
    let path = realpathSync(this.root);
    for (const part of ['out', 'sound', name]) {
      path = join(path, part);
      if (!existsSync(path)) mkdirSync(path);
      if (realpathSync(path) !== path) throw new Error('Use a regular folder under out/sound.');
    }
    return path;
  }

  takes(): string[] {
    return readdirSync(this.folder('takes'), { withFileTypes: true }).filter((f) => f.isFile() && /^[a-z0-9][a-z0-9._-]{0,100}\.wav$/i.test(f.name)).map((f) => f.name);
  }

  private async source<T>(i: { scene?: string | undefined; take?: string | undefined; sound?: string | undefined; film?: string | undefined }, use: (path: string | null) => Promise<T>): Promise<T> {
    if (i.take) {
      if (!this.takes().includes(i.take)) throw new Error('Choose a WAV listed by sound_takes.');
      return use(join(this.folder('takes'), i.take));
    }
    if (!i.scene) return use(null);
    const file = join(this.folder('scratch'), randomUUID() + '.wav');
    const wav = await this.render(i.scene, i.sound, i.film);
    writeFileSync(file, wav, { flag: 'wx' });
    try { return await use(file); } finally { rmSync(file, { force: true }); }
  }

  async review(i: Request<'sound.review'>) {
    const video = i.path ? this.media.locate(i.path) : null;
    const info = i.path ? await this.media.info(i.path) : null;
    if (info && !info.seconds) throw new Error('Select a film in Renders.');
    const seconds = Math.min(i.seconds, (info?.seconds ?? Infinity) - i.start);
    if (seconds < 0.05) throw new Error('Start before the end of the film.');
    const seek = [...format, ...safe, '-ss', String(i.start), '-t', String(seconds)];
    const frames = video ? await run('ffmpeg', [...seek, '-i', video, '-vf',
      'fps=' + 12 / seconds + ':round=up,scale=320:200:force_original_aspect_ratio=decrease,pad=320:200:(ow-iw)/2:(oh-ih)/2,tile=4x3',
      '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', '-']) : null;
    if (video && !frames?.length) throw new Error('No frames in this interval.');
    return this.source(i, async (source) => {
      const file = source ?? (info?.sound ? video : null);
      const pcm = file && i.audio ? await run('ffmpeg', [...seek, '-i', file, '-map', '0:a:0', '-ac', '1', '-ar', '24000', '-f', 's16le', '-']) : null;
      if (pcm && !pcm.length) throw new Error('No samples in this interval.');
      return {
        start: i.start, seconds, duration: info?.seconds, filmHasAudio: info?.sound,
        frames: frames ? '4 columns by 3 rows, left to right then down. Sample interval in seconds: ' + seconds / 12 : undefined,
        audioSource: pcm ? i.take ?? i.scene ?? i.path : null, audioSeconds: pcm ? pcm.length / 48000 : 0,
        jpeg: frames?.toString('base64'), wav: pcm ? wave(pcm).toString('base64') : undefined,
      };
    });
  }

  /** A separate film for comparison. No source file or previously rendered mix is replaced. */
  async remix(i: Request<'sound.remix'>) {
    const file = this.media.locate(i.path), info = await this.media.info(i.path);
    if (!info.seconds || info.seconds > 3600) throw new Error('Select a film up to one hour long.');
    const duration = info.seconds;
    if (i.until !== undefined && i.until > duration) throw new Error('End the layer within the film.');
    if (i.at >= duration) throw new Error('Place the new sound before the end of the film.');
    return this.source(i, async (source) => {
      if (!info.sound && (!source || i.originalDb !== undefined)) throw new Error('This film has no audio. Choose a scene or take without originalDb.');
      const out = join(this.folder('versions'), basename(file).replace(/\.[^.]+$/, '').slice(0, 60) + '-' + randomUUID().slice(0, 8) + '.mp4');
      const eq = 'bass=g=' + i.bassDb + ',treble=g=' + i.trebleDb + ',volume=' + i.gainDb + 'dB';
      const layer = source && i.originalDb !== undefined;
      // Preserve timing including short takes, which end in silence when used alone.
      const length = i.until === undefined ? null : i.until - i.at;
      const trim = length === null ? '' : ',atrim=duration=' + length + ',afade=t=in:d=0.01,afade=t=out:st=' + Math.max(0, length - 0.04) + ':d=0.04';
      const filter = (source ? '[1:a:0]' : '[0:a:0]') + eq + trim + ',adelay=' + Math.round(i.at * 1000) + ':all=1' +
        (layer ? '[new];[0:a:0]volume=' + i.originalDb + 'dB[old];[old][new]amix=inputs=2:normalize=0:duration=longest' : '') +
        ',apad,atrim=duration=' + duration + ',alimiter=limit=0.88:level=false:latency=true[mix]';
      try {
        await run('ffmpeg', [...format, '-n', ...safe, '-i', file, ...(source ? [...safe, '-i', source] : []),
          '-filter_complex', filter, '-map', '0:v:0', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', out]);
      } catch (e) { rmSync(out, { force: true }); throw e; }
      return { path: 'out/sound/versions/' + basename(out), original: i.path, duration };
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
