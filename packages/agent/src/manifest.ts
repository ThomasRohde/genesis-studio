import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Codec } from './film.ts';
import { filmError, usedModels } from './production.ts';
import { soundIdentity } from './mix-render.ts';
import { fold } from './productions.ts';
import type { Prepared } from './sequence-render.ts';

export function soundEngine(): string {
  const agent = import.meta.dirname;
  return fold([soundIdentity(join(agent, '../../..')), ...['mix.ts', 'mix-render.ts', 'mix-output.ts'].map((f) =>
    readFileSync(join(agent, f), 'utf8'))]);
}

/** The same sources can have a different local production id after transfer. Exclude
 * direction, review text and the local scene locator from this portable comparison. */
export function inputsOf({ material, engine, audioEngine }: Prepared) {
  const { cut, sources: saved } = material.saved;
  const sources = saved.map(({ id, document, score }) => ({
    id, picture: fold({ ...document, name: '' }), program: material.program(document), models: usedModels(document),
    score: score.map(({ file, text }) => ({ file, digest: fold(text) })).sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
  }));
  // The receiving Studio assigns a local name. Origin and bytes belong to the production.
  const mix = { ...cut.mix, tracks: cut.mix.tracks.map(({ source, ...track }) => ({
    ...track, source: 'take' in source ? { hash: source.hash, kind: source.kind } : source,
  })) };
  return {
    digest: fold([engine, cut.fps, cut.sequence, cut.mix, sources, audioEngine]), sources, audioEngine,
    edit: fold([cut.fps, cut.sequence, mix, sources]), build: fold([engine, audioEngine]),
  };
}

interface Stream {
  codec_type?: string; codec_name?: string; width?: number; height?: number; pix_fmt?: string;
  r_frame_rate?: string; color_space?: string; color_primaries?: string; color_transfer?: string; color_range?: string;
  sample_rate?: string; channels?: number; nb_read_packets?: string;
}
type Expected = { codec: Codec; width: number; height: number; fps: number; outputFrames: number; sound: boolean };
const invalid = (what: string) => filmError('output', `The encoder returned unexpected ${what}. The source frames are safe.`);
export function inspectStreams(streams: Stream[], want: Expected) {
  const picture = streams.filter((s) => s.codec_type === 'video'), audio = streams.filter((s) => s.codec_type === 'audio');
  const [v] = picture, [a] = audio, [top, bottom] = v?.r_frame_rate?.split('/').map(Number) ?? [];
  if (picture.length !== 1 || v.width !== want.width || v.height !== want.height || !v.pix_fmt ||
      v.codec_name !== (want.codec === 'h265' ? 'hevc' : want.codec)) throw invalid('picture settings');
  if (Number(v.nb_read_packets) !== want.outputFrames || !(bottom > 0) || top !== want.fps * bottom) throw invalid('timing');
  const expectedAudio = want.codec === 'vp9' ? 'opus' : want.codec === 'prores' || want.codec === 'ffv1' ? 'pcm_s24le' : 'aac';
  if (audio.length !== (want.sound ? 1 : 0) || (a && (a.codec_name !== expectedAudio || a.sample_rate !== '48000' ||
      a.channels !== 2 || !(Number(a.nb_read_packets) > 0)))) throw invalid('sound');
  return {
    video: v.codec_name, picture: v.pix_fmt, space: v.color_space, primaries: v.color_primaries,
    transfer: v.color_transfer, range: v.color_range,
    audio: a?.codec_name ?? null, rate: a ? Number(a.sample_rate) : undefined, channels: a?.channels,
  };
}

function fileInfo(path: string) {
  try { return statSync(path, { throwIfNoEntry: false }); }
  catch { throw filmError('read', 'Could not open this film. Check the file and try again.'); }
}
export async function hashFile(path: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const before = fileInfo(path), hash = createHash('sha256');
  if (!before?.isFile()) throw filmError('missing', 'The film has moved. Locate the original and check again.');
  let bytes = 0;
  try {
    for await (const chunk of createReadStream(path, { highWaterMark: 1 << 20, signal })) {
      signal.throwIfAborted(); hash.update(chunk); bytes += chunk.length;
    }
  } catch {
    signal.throwIfAborted();
    throw filmError('read', 'Could not read the entire film. Check the file and try again.');
  }
  const after = fileInfo(path);
  if (!after || before.size !== bytes || bytes !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino)
    throw filmError('changed', 'The film changed during verification. Try again.');
  return { sha256: hash.digest('hex'), bytes };
}

interface Proof {
  version: string; inputs: ReturnType<typeof inputsOf>;
  streams: ReturnType<typeof inspectStreams>; file: Awaited<ReturnType<typeof hashFile>>;
}
export function studioVersion(root: string): string {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return /^\d+\.\d+\.\d+$/.test(version) ? version : 'development';
}

/** Keep all format 1 cue sheet fields. This is a checksum for accidental changes. */
export function seal<T extends object>(sheet: T, delivery: Proof) {
  const data = { ...sheet, delivery };
  return { ...data, checksum: fold(data) };
}
export type Verification = { status: 'legacy' | 'invalid' | 'changed' } | {
  status: 'verified'; sha256: string; version: string; input: string;
  picture: string; audio: string | null; space?: string;
  saved?: 'same' | 'different' | 'missing'; canCopy?: boolean; build?: string; buildChanged?: boolean;
};

export function cueText(path: string): string | undefined {
  const file = path + '.cues.json', s = lstatSync(file, { throwIfNoEntry: false });
  if (!s) return;
  if (!s.isFile() || s.size > 16 << 20) throw filmError('cues', 'This manifest is unreadable.');
  return readFileSync(file, 'utf8');
}
const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const label = (v: unknown) => typeof v === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(v);
export async function checkManifest(path: string, signal: AbortSignal): Promise<Verification> {
  signal.throwIfAborted();
  let delivery: Proof;
  try {
    const text = cueText(path);
    if (!text) return { status: text === undefined ? 'legacy' : 'invalid' };
    const { checksum, ...data } = JSON.parse(text);
    if (data.format !== 1 || !Array.isArray(data.cues)) return { status: 'invalid' };
    if (!('delivery' in data) && !checksum) return { status: 'legacy' };
    delivery = data.delivery;
    const { version, inputs, streams, file } = delivery;
    if (fold(data) !== checksum || !digest(file.sha256) || !digest(inputs.digest) ||
        (('build' in inputs || 'edit' in inputs) && (!digest(inputs.build) || !digest(inputs.edit))) ||
        !label(version) || !label(streams.picture) || (streams.audio !== null && !label(streams.audio)) ||
        (streams.space !== undefined && !label(streams.space))) return { status: 'invalid' };
  } catch { return { status: 'invalid' }; }
  const { sha256, bytes } = await hashFile(path, signal);
  if (sha256 !== delivery.file.sha256 || bytes !== delivery.file.bytes) return { status: 'changed' };
  const { version, inputs, streams: { picture, audio, space } } = delivery;
  return { status: 'verified', sha256, version, input: inputs.edit ?? inputs.digest, build: inputs.build, picture, audio, space };
}
interface Preview { path: string; width: number; height: number }
interface WantedPreview { id: string; edit: string; build: string; audible: boolean }

/** Compare the cheap fields first. Only stream the bytes of a movie that could be the current preview.
 * A missing or damaged export must not stop opening the editor or another valid preview. */
export async function findPreview(candidates: readonly Preview[], locate: (path: string) => string, want: WantedPreview, signal: AbortSignal): Promise<Preview | undefined> {
  signal.throwIfAborted();
  for (const candidate of candidates) {
    signal.throwIfAborted();
    try {
      const file = locate(candidate.path);
      const { options, delivery } = JSON.parse(cueText(file) ?? '{}');
      if (options?.mode !== 'preview' || options.id !== want.id || (want.audible && !options.sound)) continue;
      if (delivery?.inputs?.edit !== want.edit || delivery.inputs.build !== want.build) continue;
      const verified = await checkManifest(file, signal);
      if (verified.status === 'verified' && verified.input === want.edit && verified.build === want.build &&
          (verified.audio !== null) === want.audible) return candidate;
    } catch { signal.throwIfAborted(); }
  }
  return undefined;
}
