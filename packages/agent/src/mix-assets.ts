import { existsSync, lstatSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Archive } from './production.ts';
import { filmError } from './production.ts';
import { approved, digest, folder, saveTake } from './recording.ts';
import type { Recording } from './mix.ts';

export const keyFor = (ref: Recording): string => (ref.kind === 'Generated' ? 'sound-' : 'import-') + ref.hash;
export interface LooseAudio { ref: Recording; title: string }
export function recordingsOf(data: Archive): Map<string, LooseAudio> {
  const all = new Map<string, LooseAudio>();
  for (const { cut } of [data.current, ...data.takes.map((v) => v.state)]) for (const { title, source } of cut.mix.tracks) {
    if ('take' in source) all.set(keyFor(source), { ref: source, title });
  }
  if (all.size > 128) throw filmError('size', 'Include no more than 128 recordings in one file. Select fewer takes.');
  return all;
}
/** An agent can choose an existing take. It cannot supply a receipt or decide its origin. */
export function captureAudio(root: string, take: string): Recording {
  try {
    const { hash, kind } = approved(root, take);
    if (kind === 'Imported' || kind === 'Generated') return { take, hash, kind };
  } catch { /* a missing or changed recording needs a fresh decision */ }
  throw filmError('recording', 'Choose a recording in Studio. If it moved or changed, bring it in again.');
}
export function fetchAudio(root: string, ref: Recording): Buffer {
  for (const name of new Set([ref.take, keyFor(ref) + '.wav'])) {
    try {
      const v = approved(root, name);
      if (v.hash === ref.hash && v.kind === ref.kind) return v.data;
    } catch { /* try the portable copy */ }
  }
  throw filmError('recording', `Restore ${ref.take} from the original production or replace the track.`);
}
/** Only the receiving window accepts a recording. Never write to a file name supplied by the sender. */
export function receiveAudio(root: string, ref: Recording, bytes: Buffer): () => void {
  if (digest(bytes) !== ref.hash) throw filmError('recording', 'This recording changed during transfer.');
  const take = keyFor(ref) + '.wav', file = join(folder(root, 'takes'), take);
  if (existsSync(file)) {
    fetchAudio(root, { ...ref, take });
    return () => {};
  }
  saveTake(root, bytes, take);
  const identity = lstatSync(file), receipt = lstatSync(file + '.json');
  return () => {
    try {
      if (lstatSync(file).ino === identity.ino && lstatSync(file + '.json').ino === receipt.ino
        && digest(readFileSync(file)) === ref.hash && approved(root, take).kind === ref.kind) {
        rmSync(file + '.json'); rmSync(file);
      }
    } catch { /* preserve files changed by the person */ }
  };
}
