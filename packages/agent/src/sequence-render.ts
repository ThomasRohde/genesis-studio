import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { SceneDocument } from '@genesis/sdk';
import { hashFile, inputsOf, inspectStreams, seal, soundEngine, studioVersion } from './manifest.ts';
import { allowance } from './queue.ts';
import { badge } from './audition.ts';
import type { MixReport } from './mix-output.ts';
import { encoder, Film, fitSize, run, type FilmPlan } from './film.ts';
import { packPng, readFrame } from './png.ts';
import { filmError, inShot, still } from './production.ts';
import { fold, type Productions } from './productions.ts';
import { currentAt, type Placed, type Timeline } from './sequence.ts';
import type { Delivery } from './production-commands.ts';

type Material = ReturnType<Productions['material']>;
type Size = { width: number; height: number };
/** A single view into the same animation. Another shot's camera and keyframes cannot invalidate these pixels. */
export function shotPlan(doc: SceneDocument, id: string, fps: number, opts: Delivery & Size): FilmPlan {
  const { shots } = inShot(doc, id);
  const needed = new Set<string>(), pending = [...doc.output, shots[0].camera], nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  while (pending.length) {
    const node = pending.pop()!.node;
    if (needed.has(node)) continue;
    needed.add(node);
    pending.push(...Object.values(nodes.get(node)?.inputs ?? {}).flat());
  }
  const document: SceneDocument = {
    ...doc, name: 'shot', title: 'Shot', description: '',
    shots,
    nodes: doc.nodes.filter((n) => needed.has(n.id)).map(({ label: _label, ...n }) => n),
    tracks: (doc.tracks ?? []).filter((t) => needed.has(t.node)),
  };
  const { width, height, samples, denoise, bounces, mode, depth } = opts;
  return { document, shot: id, width, height, fps, samples, denoise, bounces, mode, ...(depth === 16 ? { depth } : {}) };
}

/** A held frame, a trim and a repeated angle use the same source frame. */
export function usedFrames(clips: readonly Placed[]): { from: number; end: number }[] {
  const ranges: { from: number; end: number }[] = [];
  for (const { from, frames } of [...clips].sort((a, b) => a.from - b.from)) {
    const last = ranges.at(-1), end = from + frames;
    if (last && last.end >= from) last.end = Math.max(last.end, end);
    else ranges.push({ from, end });
  }
  return ranges;
}
interface Group { plan: FilmPlan; clips: Placed[]; dir: string; key: string }
export function prepare(root: string, material: Material, options: Delivery, engine: string) {
  const { view, sources, program } = material, line = view.timing;
  const size = fitSize(sources.get(view.scenes[0].id)!.aspect, options.mode === 'preview' ? 640 : 1920, options.width, options.height);
  const groups = new Map<string, Group>(), lookup = new Map<string, Group>(), angles = new Map<string, Group>();
  const cache = join(root, 'out', '.sequence');
  const ordinary = (dir: string): void => {
    const s = lstatSync(dir, { throwIfNoEntry: false });
    if (s && !s.isDirectory()) throw filmError('cache', 'A shot cache needs an ordinary folder in Renders.');
  };
  ordinary(cache);
  for (const c of line.clips) {
    const angle = JSON.stringify([c.scene, c.shot]);
    let group = angles.get(angle);
    if (!group) {
      const plan = shotPlan(sources.get(c.scene)!, c.shot, view.fps, { ...options, ...size });
      const key = fold([engine, program(plan.document), plan]);
      group = groups.get(key) ?? { plan, clips: [], dir: join(cache, key), key };
      ordinary(group.dir); groups.set(key, group); angles.set(angle, group);
    }
    group.clips.push(c); lookup.set(c.id, group);
  }
  let total = 0, ready = 0;
  const present = new Map<string, Set<number>>();
  for (const g of groups.values()) {
    const found = new Set((existsSync(g.dir) ? readdirSync(g.dir) : []).filter((f) => /^f\d{6}\.png$/.test(f)).map((f) => Number(f.slice(1, -4))));
    present.set(g.key, found);
    for (const { from, end } of usedFrames(g.clips)) {
      total += end - from;
      for (let i = from; i < end; i++) if (found.has(i)) ready++;
    }
  }
  const clips = line.clips.map((c) => {
    const { key } = lookup.get(c.id)!, have = present.get(key)!;
    let frames = 0;
    for (let i = c.from; i < c.from + c.frames; i++) if (have.has(i)) frames++;
    return { id: c.id, key, ready: frames, frames: c.frames };
  });
  const progress = { ...size, fps: view.fps, ready, total, outputFrames: line.total, clips };
  const disk = statfsSync(existsSync(join(root, 'out')) ? join(root, 'out') : root);
  const status = { ...progress, storage: allowance(progress, options, disk.bavail * disk.bsize) };
  const audioEngine = options.sound && (view.mix.tracks.length || material.saved.sources.some((s) => s.score.length)) ? soundEngine() : undefined;
  return { root, status, view, lookup, groups, options, engine, material, audioEngine };
}
export type Prepared = ReturnType<typeof prepare>;

function jobFile(root: string, id: string, create: boolean): string {
  if (!/^[0-9a-f]{12}$/.test(id)) throw filmError('job', 'Unknown sequence job.');
  let dir = join(root, '.genesis');
  for (const part of ['.renders', 'sequences']) {
    dir = join(dir, part);
    if (create) mkdirSync(dir, { recursive: true });
    if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw filmError('job', 'The saved render folder is missing or linked.');
  }
  return join(dir, id + '.json');
}
const limit = 64 << 20;
const signature = (p: Prepared): string => fold([p.options, p.material.saved, p.engine, [...p.groups.keys()]]);
export function saveCut(root: string, id: string, prepared: Prepared): void {
  const saved = prepared.material.saved, keys = [...prepared.groups.keys()];
  const text = JSON.stringify({ saved, signature: signature(prepared), audioEngine: prepared.audioEngine,
    keys, inventory: fold([id, prepared.options, saved, keys]) });
  if (Buffer.byteLength(text) > limit) throw filmError('size', 'Keep the saved cut below 64 MB.');
  writeFileSync(jobFile(root, id, true), text, { flag: 'wx', flush: true });
}
const changed = () => filmError('changed', 'The render source or its code changed. Check the latest cut and render again.');
function ticket(root: string, id: string, options: Delivery) {
  const path = jobFile(root, id, false), stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > limit) throw filmError('missing', 'The saved cut is missing. Render the current version instead.');
  const { saved, signature, audioEngine, keys, inventory } = JSON.parse(readFileSync(path, 'utf8')) as {
    saved: unknown; signature: string; audioEngine?: string; keys?: string[]; inventory?: string;
  };
  if (keys !== undefined || inventory !== undefined) {
    if (!Array.isArray(keys) || !keys.length || keys.some((k) => typeof k !== 'string' || !/^[0-9a-f]{64}$/.test(k)) ||
        inventory !== fold([id, options, saved, keys])) throw changed();
  }
  return { saved, expected: signature, audioEngine, keys };
}
/** A paused export still owns these pictures when its engine is no longer installed. */
export function protectedPictures(root: string, id: string, options: Delivery) {
  return ticket(root, id, options).keys;
}
export function restoreCut(root: string, id: string, options: Delivery, productions: Productions, engine: string, purpose: 'render' | 'edit' = 'render'): Prepared {
  const { saved, expected, audioEngine, keys } = ticket(root, id, options);
  const prepared = prepare(root, productions.fromSnapshot(still.parse(saved)), options, engine);
  // Only for recovery, with an independent check of the edit against the verified film.
  if (purpose === 'edit' && keys) return prepared;
  if (expected !== signature(prepared) || (audioEngine && audioEngine !== prepared.audioEngine)) throw changed();
  return prepared;
}
export function validateCut({ groups, material, audioEngine }: Prepared, engine: string): void {
  if (audioEngine && soundEngine() !== audioEngine) throw changed();
  for (const { key, plan } of groups.values()) if (key !== fold([engine, material.program(plan.document), plan])) throw changed();
}

/** Only transition frames need decoding. Mix in linear light and preserve the cache precision. */
const tables = new Map<number, Float64Array>();
export async function blendImages(a: Buffer | undefined, b: Buffer, amount: number, width: number, height: number, depth: 8 | 16): Promise<Buffer> {
  const max = 2 ** depth - 1;
  let linear = tables.get(depth);
  if (!linear) {
    linear = Float64Array.from({ length: max + 1 }, (_, i) => {
      const x = i / max;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    tables.set(depth, linear);
  }
  const decode = async (x: Buffer) => {
    const bytes = await readFrame(x, width, height, depth);
    return depth === 16 ? new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2) : bytes;
  };
  const [before, after] = await Promise.all([a && decode(a), decode(b)]);
  for (let i = 0; i < after.length; i++) {
    if ((i & 3) === 3) continue;
    const value = (before ? linear[before[i]] * (1 - amount) : 0) + linear[after[i]] * amount;
    after[i] = Math.round(max * (value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055));
  }
  return packPng(width, height, new Uint8Array(after.buffer, after.byteOffset, after.byteLength), { depth, alpha: false });
}
export async function* framePackets(line: Timeline, film: (clip: Placed) => Film, signal: AbortSignal): AsyncGenerator<Buffer> {
  let last: Buffer | undefined, path = '';
  for (let i = 0; i < line.total; i++) {
    signal.throwIfAborted();
    const { clip, frame, mix, previous } = currentAt(line, i)!, current = film(clip);
    const file = current.path(frame);
    if (!last || path !== file) { path = file; last = await readFile(file); }
    if (mix === 1) yield last;
    else {
      const { width, height, depth } = current.plan;
      const from = previous ? await readFile(film(previous.clip).path(previous.frame)) : undefined;
      yield await blendImages(from, last, mix, width, height, depth ?? 8);
    }
  }
}

/** A streamed reel. A long cut need not be copied on disk or fit in a command line. */
export async function assemble(prepared: Prepared, films: Map<string, Film>, out: string, signal: AbortSignal, sound?: { file: string; report: MixReport }, check?: () => void): Promise<void> {
  const { view, lookup, options, status, engine } = prepared, { filter, options: encode } = encoder(options.codec, options.depth, false);
  const line = view.timing, packets = framePackets(line, (c) => films.get(lookup.get(c.id)!.key)!, signal);
  const temp = join(dirname(out), '.making'), part = join(temp, basename(out)), info = out + '.cues.json';
  mkdirSync(temp, { recursive: true });
  const recording = sound?.report.recording;
  const video = [recording && badge(recording), filter].filter(Boolean).join(',');
  const audio = options.codec === 'vp9' ? ['-c:a', 'libopus', '-b:a', '192k'] : options.codec === 'ffv1' || options.codec === 'prores' ?
    ['-c:a', 'pcm_s24le'] : ['-c:a', 'aac', '-b:a', '256k'];
  const cues = line.clips.map((c) => ({ ...c, label: view.scenes.find((s) => s.id === c.scene)?.shots.find((s) => s.id === c.shot)?.label ?? c.shot, key: lookup.get(c.id)!.key }));
  try {
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(view.fps), '-vcodec', 'png', '-i', 'pipe:0',
      ...(sound ? ['-i', sound.file, '-map', '0:v:0', '-map', '1:a:0', ...audio] : []),
      ...(video ? ['-vf', video] : []), ...(recording ? ['-metadata', 'comment=' + recording] : []), ...encode, part], signal, packets);
    const probe = await run('ffprobe', ['-v', 'error', '-count_packets', '-show_entries',
      'stream=codec_type,codec_name,width,height,pix_fmt,color_space,color_transfer,color_range,color_primaries,r_frame_rate,nb_read_packets,sample_rate,channels',
      '-of', 'json', part], signal);
    const streams = inspectStreams(JSON.parse(probe.toString()).streams, { ...status, codec: options.codec, sound: !!sound });
    const delivery = { version: studioVersion(prepared.root), streams, inputs: inputsOf(prepared), file: await hashFile(part, signal) };
    signal.throwIfAborted();
    check?.();
    if (existsSync(out) || existsSync(info)) throw filmError('destination', 'Choose another output file.');
    const levels = sound ? { ...sound.report, tracks: sound.report.tracks.map(({ id, peak }) => ({ id, peak })) } : undefined;
    const data = { format: 1, title: view.title, options, recording, levels, mix: sound ? view.mix : undefined, fps: view.fps, total: line.total, size: [status.width, status.height], fade: line.fade, engine, cues, moments: view.sequence.moments };
    const manifest = JSON.stringify(seal(data, delivery), null, 2) + '\n';
    if (Buffer.byteLength(manifest) > 16 << 20) throw filmError('size', 'This manifest exceeds 16 MB. Shorten the edit list.');
    writeFileSync(info, manifest, { flag: 'wx', flush: true });
    try { renameSync(part, out); } catch (e) { rmSync(info, { force: true }); throw e; }
  } finally { rmSync(part, { force: true }); }
}
