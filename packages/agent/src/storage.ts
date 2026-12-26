import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { claimPictures, idleLock, type PictureLock } from './film-lock.ts';
import { fold } from './productions.ts';
import { filmError } from './production.ts';

type Action = { stamp: string; final: boolean };
interface Frame { name: string; bytes: number; at: number; inode: number }
interface Group { previous?: string; key: string; final: boolean; inode: number; frames: Frame[]; width: number; height: number }
export interface FrameStorage { blocked?: string; held: number; preview: number; final: number; free: number; stamp: string; removed: number }

const info = (file: string) => lstatSync(file, { throwIfNoEntry: false });
const changed = () => filmError('storage', 'The cached pictures changed. Check the sizes again.');
const free = (root: string): number => {
  const out = join(root, 'out'), stat = statfsSync(existsSync(out) ? out : root);
  return stat.bavail * stat.bsize;
};
const frame = (dir: string, name: string): Frame | undefined => {
  const s = info(join(dir, name));
  return s?.isFile() && s.nlink === 1 ? { name, bytes: s.size, at: s.mtimeMs, inode: s.ino } : undefined;
};
/** Only the dedicated opaque shot layout. Leave active locks, links, legacy scenes, unknown files and directories alone. */
async function list(cache: string, protectedKeys: ReadonlySet<string>, signal: AbortSignal) {
  const groups: Group[] = [];
  let held = 0;
  if (!info(cache)?.isDirectory()) return { groups, held };
  for (const key of readdirSync(cache).sort()) {
    signal.throwIfAborted();
    if (!/^[0-9a-f]{64}$/.test(key)) continue;
    const dir = join(cache, key), folder = info(dir);
    if (!folder?.isDirectory()) continue;
    const file = frame(dir, 'film.json');
    if (!file || file.bytes > 64 << 20) continue;
    let data;
    try { data = JSON.parse(readFileSync(join(dir, file.name), 'utf8')); } catch { continue; }
    const p = data?.plan;
    if (data?.format !== 1 || !Array.isArray(data.runs) || p?.document?.name !== 'shot' || !p.shot ||
        !['final', 'preview'].includes(p.mode) || !Number.isSafeInteger(p.width) || !Number.isSafeInteger(p.height)) continue;
    const lock = join(dir, 'film.lock'), previous = idleLock(lock);
    let skip = protectedKeys.has(key) || (previous === undefined && !!info(lock));
    const frames: Frame[] = [];
    for (const name of readdirSync(dir).sort()) {
      if (name === 'film.json' || name === 'film.lock' || name === 'film.json.part') continue;
      const f = /^f\d{6}\.png(?:\.part)?$/.test(name) && frame(dir, name);
      if (!f) { skip = true; continue; }
      if (f.name.endsWith('.part') && Date.now() - f.at < 30_000) skip = true;
      frames.push(f);
      if (frames.length % 96 === 0) { await setImmediate(); signal.throwIfAborted(); }
    }
    if (skip) { held += frames.reduce((sum, f) => sum + f.bytes, 0); continue; }
    if (frames.length) groups.push({ previous, key, inode: folder.ino, final: p.mode === 'final', width: p.width, height: p.height, frames });
  }
  return { groups, held };
}

/** Never delete a directory. Claim the ordinary film lock and recheck each named file before removing it. */
function remove(cache: string, dir: string, group: Group, expected: Frame, lock: PictureLock) {
  if (!info(cache)?.isDirectory() || !info(dir)?.isDirectory() || info(dir)?.ino !== group.inode) throw changed();
  const found = frame(dir, expected.name);
  if (!found || found.inode !== expected.inode || found.at !== expected.at || found.bytes !== expected.bytes) throw changed();
  const path = join(dir, found.name), fd = openSync(path, 'r'), head = Buffer.alloc(26);
  try {
    const count = readSync(fd, head, 0, head.length, 0);
    if (found.name.endsWith('.part') && count < head.length) {
      const magic = Buffer.from('89504e470d0a1a0a', 'hex'), n = Math.min(count, magic.length);
      if (!head.subarray(0, n).equals(magic.subarray(0, n))) throw changed();
    } else if (count !== head.length || head.readUInt32BE(0) !== 0x89504e47 ||
        head.readUInt32BE(16) !== group.width || head.readUInt32BE(20) !== group.height || head[25] !== 2)
      throw filmError('cache', 'A file is not a Studio picture. Left it in place.');
  } finally { closeSync(fd); }
  if (!lock.owns()) throw changed();
  rmSync(path);
  return found.bytes;
}

export async function frameStorage(root: string, protectedKeys: () => ReadonlySet<string>, signal: AbortSignal, clear?: Action): Promise<FrameStorage> {
  signal.throwIfAborted();
  const cache = join(root, 'out', '.sequence');
  const { groups, held } = await list(cache, protectedKeys(), signal);
  const bytes = (final: boolean) => groups.filter((g) => g.final === final).reduce((sum, g) => sum + g.frames.reduce((n, f) => n + f.bytes, 0), 0);
  const stamp = fold(groups);
  const result = { held, preview: bytes(false), final: bytes(true), stamp, free: free(root), removed: 0 };
  if (!clear) return result;
  if (clear.stamp !== stamp) throw changed();
  for (const group of groups) {
    if (group.final && !clear.final) continue;
    signal.throwIfAborted();
    const dir = join(cache, group.key);
    if (!info(cache)?.isDirectory() || !info(dir)?.isDirectory() || info(dir)?.ino !== group.inode) throw changed();
    const lock = claimPictures(dir, group.previous);
    if (!lock) throw changed();
    try {
      if (protectedKeys().has(group.key)) throw changed();
      for (let i = 0; i < group.frames.length; i++) {
        if (i % 48 === 0) {
          await setImmediate(); signal.throwIfAborted();
          if (!lock.renew()) throw changed();
        }
        result.removed += remove(cache, dir, group, group.frames[i], lock);
      }
    } finally {
      if (info(cache)?.isDirectory() && info(dir)?.isDirectory() && info(dir)?.ino === group.inode) lock.release();
    }
  }
  result.free = free(root);
  return result;
}
