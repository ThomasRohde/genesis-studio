import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { frameSample, musicPlan } from '@genesis/sound';
import { filmError, inShot, type FrozenScene } from './production.ts';
import { fold, type Productions } from './productions.ts';
import { digest, folder } from './recording.ts';
import { fetchAudio, keyFor } from './mix-assets.ts';
import { arrange, musicSeconds, type Lane, type Music } from './mix.ts';
import { runSound } from './sound.ts';
import { holdAudio, offerAudition, trimAudio } from './mix-cache.ts';
import { writeMaster, type Input, type MixReport } from './mix-output.ts';
import { removeFolder } from './remove.ts';
import { run } from './film.ts';

type Material = ReturnType<Productions['material']>;
type Placed = { lane: Lane; key: string };
export function soundtrack(material: Material): Lane[] {
  const { cut, sources } = material.saved;
  return arrange(cut.mix, material.view.timing, sources.map(({ id, document, score }) =>
    ({ id, title: document.title, duration: document.duration, score: score.map((v) => v.file) })), cut.fps);
}
/** Only the captured score is loaded. Later edits to the project cannot change this performance. */
async function play(root: string, scene: FrozenScene, signal: AbortSignal): Promise<Buffer> {
  const dir = mkdtempSync(join(root, 'packages/agent/.score-'));
  try {
    for (const { file, text } of scene.score) writeFileSync(join(dir, file), text, { flag: 'wx' });
    const answer = await runSound({ scene: scene.document.name, document: scene.document, captured: basename(dir) }, signal);
    if (!answer.wav?.length || answer.wav.length % 8) throw filmError('score', `Check the score of ${scene.document.title}. It returned no stereo sound.`);
    return answer.wav;
  } finally { removeFolder(dir); }
}
/** Sound has its own cache. A new gain or an edit on the timeline needs no new simulation. */
export function soundIdentity(root: string): string {
  const sound = join(root, 'packages/sound/src');
  return fold([readFileSync(join(root, 'packages/agent/src/sound-worker.ts'), 'utf8'),
    ...readdirSync(sound).filter((f) => f.endsWith('.ts')).sort().map((f) => [f, readFileSync(join(sound, f), 'utf8')])]);
}
function cached(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false }), proof = path + '.sha256';
  return !!stat?.isFile() && stat.size > 0 && stat.size <= 512 << 20 && stat.size % 8 === 0 &&
    !!lstatSync(proof, { throwIfNoEntry: false })?.isFile() && digest(readFileSync(path)) === readFileSync(proof, 'utf8');
}
async function playMusic(music: Music, duration: number, signal: AbortSignal): Promise<Buffer> {
  if (duration > musicSeconds) throw filmError('length', 'Use cues of five minutes or less.');
  const plan = musicPlan(music, duration);
  const answer = await runSound({ scene: plan.scene, plan, samples: true }, signal);
  if (!answer.wav?.length || answer.wav.length % 8) throw filmError('music', 'Could not play these notes.');
  return answer.wav;
}

async function score(root: string, key: string, signal: AbortSignal, render: () => Promise<Buffer>): Promise<string> {
  const dir = join(root, '.genesis/.scores');
  mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir).isDirectory()) throw filmError('score', 'Studio needs an ordinary folder for its sound cache.');
  const file = join(dir, key + '.f32');
  if (cached(file)) return file;
  const bytes = await render();
  signal.throwIfAborted();
  const part = file + '.' + randomBytes(8).toString('hex');
  try {
    writeFileSync(part, bytes, { flag: 'wx' }); writeFileSync(part + '.sha256', digest(bytes), { flag: 'wx' });
    if (!cached(file)) { renameSync(part, file); renameSync(part + '.sha256', file + '.sha256'); }
  } finally { rmSync(part, { force: true }); rmSync(part + '.sha256', { force: true }); }
  return file;
}
function room(dir: string, samples: number): void {
  const { bsize, bavail } = statfsSync(dir);
  if (bsize * bavail < samples * 14 + (32 << 20)) throw filmError('space', 'Free space for the soundtrack and its working copy, then try again.');
}
/** The output belongs to the caller. All short-lived decodes stay inside a private folder. */
export async function makeMix(root: string, material: Material, engine: string, out: string, signal: AbortSignal, solo?: string): Promise<MixReport> {
  const { mix, timing, fps } = material.view, { total } = timing;
  const wanted = soundtrack(material).filter((l) => solo ? l.id === solo : !l.mute && l.at < total);
  if (solo && !wanted.length) throw filmError('solo', 'Choose a track of this film.');
  const cache = folder(root, 'scratch'), sources = new Map(material.saved.sources.map((v) => [v.id, v])), sound = soundIdentity(root);
  room(cache, frameSample(total, fps));
  const release: (() => void)[] = [];
  const scratch = mkdtempSync(join(cache, 'mix-')), files = new Map<string, string>(), active: Input[] = [], placed: Placed[] = [];
  try {
    for (const lane of wanted) {
      signal.throwIfAborted();
      const shot = lane.role === 'scene' ? timing.clips.find((c) => c.id === lane.id)?.shot : undefined;
      const ref = lane.source, duration = (lane.from + lane.frames) / fps;
      const key = 'scene' in ref ? JSON.stringify([ref.scene, shot]) : 'take' in ref ? keyFor(ref) :
        fold(['music', sound, duration, ref.music]);
      if (!files.has(key)) {
        if ('scene' in ref) {
          const s = sources.get(ref.scene);
          if (!s?.score.length) throw filmError('score', `Restore the score for ${lane.title}.`);
          const source = { ...s, document: inShot(s.document, shot) };
          const fingerprint = fold([sound, engine, source, material.program(s.document)]);
          const file = await score(root, fingerprint, signal, () => play(root, source, signal));
          release.push(holdAudio(file)); files.set(key, file);
        } else if ('music' in ref) {
          const file = await score(root, key, signal, () => playMusic(ref.music, duration, signal));
          release.push(holdAudio(file)); files.set(key, file);
        } else {
          const data = fetchAudio(root, ref), file = join(scratch, key + '.f32');
          await run('ffmpeg', ['-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'pipe', '-f', 'wav', '-i', 'pipe:0',
            '-map', '0:a:0', '-ac', '2', '-ar', '48000', '-f', 'f32le', '-fs', '1073741824', file], signal,
            (async function* () { yield data; })());
          if (lstatSync(file).size >= 1 << 30) throw filmError('recording', 'Choose a shorter recording.');
          files.set(key, file);
        }
      }
      placed.push({ lane, key });
    }
    for (const { lane, key } of placed) active.push({ lane, file: files.get(key)! });
    room(cache, frameSample(total, fps));
    const made = await writeMaster(out, total, fps, mix.master, active, signal);
    for (const t of mix.tracks) if (t.at >= total && !t.mute) made.warnings.push(`${t.title} is past the end of the film.`);
    return made;
  } finally {
    for (const done of release) done();
    trimAudio(join(root, '.genesis/.scores'), 'scores');
    removeFolder(scratch);
  }
}
export const isMaster = /^out\/sound\/(mixes|auditions)\/mix-[0-9a-f]{24}\.wav$/;
/** Validate a local audition without extending general media access to other WAV files. */
export function masterPath(root: string, path: string): string {
  const group = isMaster.exec(path)?.[1];
  if (!group) throw filmError('mix', 'Choose a film soundtrack.');
  const file = join(folder(root, group), basename(path));
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw filmError('mix', 'Make this soundtrack again.');
  return file;
}
export async function auditionMix(root: string, material: Material, engine: string, request: { id: string; base: string; solo?: string; save: boolean },
  signal: AbortSignal, check: () => void, window?: string | null) {
  const group = request.save ? 'mixes' : 'auditions', name = 'mix-' + randomBytes(12).toString('hex') + '.wav';
  const file = join(folder(root, group), name), path = `out/sound/${group}/${name}`;
  const scratch = join(folder(root, 'scratch'), name), side = file + '.mix.json';
  try {
    const report = await makeMix(root, material, engine, scratch, signal, request.solo);
    check();
    if (existsSync(file)) throw filmError('mix', 'This destination is taken.');
    const { tracks, ...levels } = report;
    const recipe = { format: 1, ...request, engine, ...levels, mix: material.view.mix, sequence: material.view.sequence,
      sources: material.saved.sources.map((s) => ({ id: s.id, hash: fold(s) })), tracks: tracks.map(({ id, peak }) => ({ id, peak })) };
    writeFileSync(side, JSON.stringify(recipe, null, 2), { flag: 'wx', flush: true });
    try { renameSync(scratch, file); } catch (e) { rmSync(side, { force: true }); throw e; }
    if (!request.save) {
      if (window) offerAudition(window, request.base + '/' + (request.solo ?? ''), file);
      const release = holdAudio(file);
      try { trimAudio(folder(root, 'auditions'), 'auditions'); } finally { release(); }
    }
    return { path, report };
  } finally { rmSync(scratch, { force: true }); }
}
