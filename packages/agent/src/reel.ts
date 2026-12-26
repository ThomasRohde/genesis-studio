import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, resolve } from 'node:path';
import * as z from 'zod';
import { GenesisError } from '@genesis/sdk';
import { badge } from './audition.ts';
import { encoder, run, type Codec } from './film.ts';

/**
 * A reel joins parts of finished films into one. The list of cuts is a file in reels/, so a reel can be made again when a
 * film has a better version. Nothing is rendered here.
 */
const clip = z.strictObject({
  film: z.string().describe('A finished film: a video file, or the folder with its frames.'),
  scene: z.string().optional(),
  from: z.number().min(0), to: z.number().min(0),
  why: z.string().min(1).describe('What this cut is for. A cut without a reason does not belong in a reel.'),
  sound: z.string().optional().describe('Sound of the whole film. It is cut at the same places as the picture.'),
});
export const reelSchema = z.strictObject({
  title: z.string(), width: z.number().int().min(16).max(8192).multipleOf(2), height: z.number().int().min(16).max(8192).multipleOf(2), fps: z.number().min(1).max(240),
  fadeIn: z.number().min(0).max(10).default(0), fadeOut: z.number().min(0).max(10).default(0),
  sound: z.string().optional().describe('One sound track for the whole reel. It is mixed with the sound of the clips, starts with the picture and ends with it.'),
  clips: z.array(clip).min(1).max(200),
});
export type Reel = z.output<typeof reelSchema>;

/** Where every cut lies, in seconds and frames of the reel and in seconds of its film. A composer needs no more than this. */
export interface Cue { readonly frame: number; readonly at: number; readonly until: number; readonly scene?: string; readonly film: string; readonly from: number; readonly to: number; readonly why: string }
export interface Source { readonly width: number; readonly height: number; readonly fps: number; readonly frames: number; readonly rgb: boolean }

const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });

export function readReel(file: string): Reel {
  if (!existsSync(file)) throw fail('reel.unknown', `there is no ${file}`, 'reels are files such as reels/showreel.reel.json');
  let given: unknown;
  try { given = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw fail('reel.json', `${file} is not JSON: ${e instanceof Error ? e.message : String(e)}`); }
  const r = reelSchema.safeParse(given);
  if (!r.success) throw new GenesisError(r.error.issues.map((x) => ({ severity: 'error' as const, code: 'reel.input', message: x.message, path: x.path.join('.') })));
  return r.data;
}

const span = (r: Reel, i: number): { first: number; count: number } => { const c = r.clips[i], first = Math.round(c.from * r.fps); return { first, count: Math.round(c.to * r.fps) - first }; };
export function cuesOf(r: Reel): Cue[] {
  let frame = 0;
  return r.clips.map((c, i) => {
    const { count } = span(r, i), cue: Cue = { frame, at: +(frame / r.fps).toFixed(4), until: +((frame + count) / r.fps).toFixed(4), ...(c.scene ? { scene: c.scene } : {}), film: c.film, from: c.from, to: c.to, why: c.why };
    frame += count;
    return cue;
  });
}

async function probe(path: string, reel: Reel): Promise<Source> {
  if (statSync(path).isDirectory()) {
    const plan = (JSON.parse(readFileSync(join(path, 'film.json'), 'utf8')) as { plan: { width: number; height: number; fps: number } }).plan;
    return { width: plan.width, height: plan.height, fps: plan.fps, frames: Infinity, rgb: true };
  }
  const text = String(await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,pix_fmt:format=duration', '-of', 'json', path]));
  const { streams: [s], format } = JSON.parse(text) as { streams: { width: number; height: number; r_frame_rate: string; pix_fmt: string }[]; format: { duration?: string } };
  if (!s) throw fail('reel.film', `${path} holds no picture`);
  const [a, b] = s.r_frame_rate.split('/').map(Number);
  return { width: s.width, height: s.height, fps: a / (b || 1), frames: Math.round(Number(format.duration ?? Infinity) * reel.fps), rgb: /^(gbr|rgb|bgr|0rgb|0bgr|argb|abgr)/.test(s.pix_fmt) };
}

/** Everything that is wrong, at once. A reel often waits for more than one film. */
export function problemsOf(r: Reel, sources: readonly (Source | null)[], missing: (path: string) => boolean): string[] {
  const out: string[] = [];
  r.clips.forEach((c, i) => {
    const s = sources[i], { first, count } = span(r, i), who = `clip ${i + 1} (${c.scene ?? c.film})`;
    if (count < 1) out.push(`${who} ends before it starts`);
    if (c.sound !== undefined && missing(c.sound)) out.push(`${who} has no sound file ${c.sound}`);
    if (!s) { out.push(`${who} has no film ${c.film}`); return; }
    if (Math.abs(s.fps - r.fps) > 1e-3) out.push(`${who} runs at ${s.fps} frames per second and the reel at ${r.fps}`);
    if (Math.abs(s.width / s.height / (r.width / r.height) - 1) > 0.01) out.push(`${who} is ${s.width} × ${s.height}, which is another shape than ${r.width} × ${r.height}`);
    if (first + count > s.frames) out.push(`${who} ends at ${c.to} s, after the end of its film at ${(s.frames / s.fps).toFixed(2)} s`);
  });
  if (r.sound !== undefined && missing(r.sound)) out.push(`there is no sound file ${r.sound}`);
  return out;
}

/** The arguments of the one ffmpeg run that cuts, scales, joins and encodes. */
export function reelArguments(r: Reel, sources: readonly Source[], path: (p: string) => string, codec: Codec, isFolder: (p: string) => boolean, recording?: string): string[] {
  const inputs: string[] = [], graph: string[] = [], total = r.clips.reduce((n, _, i) => n + span(r, i).count, 0), seconds = total / r.fps, sounding = r.sound !== undefined || r.clips.some((c) => c.sound !== undefined);
  let next = 0;
  r.clips.forEach((c, i) => {
    const { first, count } = span(r, i), s = sources[i], length = count / r.fps, full = path(c.film);
    if (isFolder(full)) inputs.push('-framerate', String(r.fps), '-start_number', String(first), '-i', join(full, 'f%06d.png'));
    else inputs.push('-ss', Math.max(0, (first - 0.5) / r.fps).toFixed(6), '-i', full); // half a frame early, so that rounding cannot skip the first
    const from = s.rgb ? '' : ':in_color_matrix=bt709:in_range=tv';
    graph.push(`[${next++}:v]trim=end_frame=${count},setpts=N/(${r.fps}*TB),scale=${r.width}:${r.height}:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp${from}:out_color_matrix=bt709:out_range=tv,format=yuv444p10le,setsar=1[v${i}]`);
    if (!sounding) return;
    if (c.sound === undefined) graph.push(`anullsrc=r=48000:cl=stereo,atrim=end=${length}[a${i}]`);
    else {
      inputs.push('-ss', (first / r.fps).toFixed(6), '-i', path(c.sound));
      // Ten milliseconds in and out, or every cut clicks.
      graph.push(`[${next++}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end=${length},asetpts=N/SR/TB,afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, length - 0.01).toFixed(4)}:d=0.01[a${i}]`);
    }
  });
  const fades = [r.fadeIn > 0 ? `fade=t=in:d=${r.fadeIn}` : '', r.fadeOut > 0 ? `fade=t=out:st=${Math.max(0, seconds - r.fadeOut).toFixed(4)}:d=${r.fadeOut}` : ''].filter(Boolean), { filter, options } = encoder(codec, 16, false);
  graph.push(`${r.clips.map((_, i) => `[v${i}]${sounding ? `[a${i}]` : ''}`).join('')}concat=n=${r.clips.length}:v=1:a=${sounding ? 1 : 0}[joined]${sounding ? '[clips]' : ''}`);
  graph.push(`[joined]${[...fades, ...(recording ? [badge(recording)] : []), ...(filter ? [filter] : [])].join(',') || 'null'}[picture]`);
  if (sounding) {
    const last = `afade=t=out:st=${Math.max(0, seconds - Math.max(0.01, r.fadeOut)).toFixed(4)}:d=${Math.max(0.01, r.fadeOut)}`;
    if (r.sound !== undefined) {
      inputs.push('-i', path(r.sound));
      graph.push(`[${next++}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end=${seconds}[score]`, `[clips][score]amix=inputs=2:normalize=0:duration=first,${last}[sound]`);
    } else graph.push(`[clips]${last}[sound]`);
  }
  const audio = codec === 'vp9' ? ['-c:a', 'libopus', '-b:a', '192k'] : codec === 'prores' || codec === 'ffv1' ? ['-c:a', 'pcm_s24le'] : ['-c:a', 'aac', '-b:a', '320k'];
  return ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', graph.join(';'), '-map', '[picture]', ...(sounding ? ['-map', '[sound]', ...audio] : []), '-frames:v', String(total), '-r', String(r.fps), ...options];
}

export interface ReelReport { readonly out: string; readonly cues: string; readonly seconds: number; readonly clips: number; readonly sound: boolean; readonly notes: readonly string[] }
/** Cuts the reel. Next to the video it leaves `<name>.cues.json`, which says where every cut lies. */
export async function makeReel(r: Reel, codec: Codec, out: string, root: string, recording?: string): Promise<ReelReport> {
  const path = (p: string): string => (isAbsolute(p) ? p : resolve(root, p)), there = (p: string): boolean => existsSync(path(p)), folder = (p: string): boolean => statSync(p).isDirectory();
  const sources: (Source | null)[] = await Promise.all(r.clips.map(async (c) => (there(c.film) ? probe(path(c.film), r) : null)));
  const wrong = problemsOf(r, sources, (p) => !there(p));
  r.clips.forEach((c, i) => {
    if (!sources[i] || !folder(path(c.film))) return;
    const { first, count } = span(r, i);
    for (let f = first; f < first + count; f++) if (!existsSync(join(path(c.film), `f${String(f).padStart(6, '0')}.png`))) { wrong.push(`clip ${i + 1} (${c.scene ?? c.film}) needs frame ${f}, which is not rendered yet`); break; }
  });
  if (wrong.length) throw new GenesisError(wrong.map((message) => ({ severity: 'error' as const, code: 'reel.clip', message })));
  const found = sources as Source[], notes = r.clips.flatMap((c, i) => (found[i].width < r.width ? [`clip ${i + 1} (${c.scene ?? c.film}) is enlarged ${(r.width / found[i].width).toFixed(2)} times`] : []));
  const ext = extname(out), stem = out.slice(0, out.length - ext.length), part = `${stem}.part${ext}`, cues = cuesOf(r), cueFile = `${stem}.cues.json`;
  try { await run('ffmpeg', [...reelArguments(r, found, path, codec, folder, recording), ...(recording ? ['-metadata', 'comment=' + recording] : []), part]); renameSync(part, out); } finally { rmSync(part, { force: true }); }
  writeFileSync(cueFile, `${JSON.stringify({ recording, title: r.title, fps: r.fps, seconds: cues.at(-1)!.until, cues }, null, 2)}\n`);
  return { out, cues: cueFile, seconds: cues.at(-1)!.until, clips: r.clips.length, sound: r.sound !== undefined || r.clips.some((c) => c.sound !== undefined), notes };
}
