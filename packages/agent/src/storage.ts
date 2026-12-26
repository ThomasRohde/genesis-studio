import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, readdirSync, rmSync, statfsSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { fold } from './productions.ts';
import { filmError } from './production.ts';

type Action = { stamp: string; final: boolean };
interface Frame { name: string; bytes: number; at: number; inode: number }
interface Group { key: string; final: boolean; inode: number; frames: Frame[]; width: number; height: number }
export interface FrameStorage { preview: number; final: number; free: number; stamp: string; removed: number }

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
/** Only the dedicated opaque shot layout. Ignore locks, links, legacy scenes, unknown files and directories. */
async function list(cache: string, protectedKeys: ReadonlySet<string>, signal: AbortSignal): Promise<Group[]> {
  const groups: Group[] = [];
  if (!info(cache)?.isDirectory()) return groups;
  for (const key of readdirSync(cache).sort()) {
    signal.throwIfAborted();
    if (!/^[0-9a-f]{64}$/.test(key) || protectedKeys.has(key)) continue;
    const dir = join(cache, key), folder = info(dir);
    if (!folder?.isDirectory()) continue;
    const file = frame(dir, 'film.json');
    if (!file || file.bytes > 64 << 20) continue;
    let data;
    try { data = JSON.parse(readFileSync(join(dir, file.name), 'utf8')); } catch { continue; }
    const p = data?.plan;
    if (data?.format !== 1 || !Array.isArray(data.runs) || p?.document?.name !== 'shot' || !p.shot ||
        !['final', 'preview'].includes(p.mode) || !Number.isSafeInteger(p.width) || !Number.isSafeInteger(p.height)) continue;
    const frames: Frame[] = [];
    for (const name of readdirSync(dir).sort()) {
      if (name === 'film.json') continue;
      const f = /^f\d{6}\.png$/.test(name) && frame(dir, name);
      if (!f) { frames.length = 0; break; }
      frames.push(f);
      if (frames.length % 96 === 0) { await setImmediate(); signal.throwIfAborted(); }
    }
    if (frames.length) groups.push({ key, inode: folder.ino, final: p.mode === 'final', width: p.width, height: p.height, frames });
  }
  return groups;
}

/** Never delete a directory. Claim the ordinary film lock and recheck each named file before removing it. */
function remove(cache: string, dir: string, group: Group, expected: Frame) {
  if (!info(cache)?.isDirectory() || !info(dir)?.isDirectory() || info(dir)?.ino !== group.inode) throw changed();
  const found = frame(dir, expected.name);
  if (!found || found.inode !== expected.inode || found.at !== expected.at || found.bytes !== expected.bytes) throw changed();
  const path = join(dir, found.name), fd = openSync(path, 'r'), head = Buffer.alloc(26);
  try {
    if (readSync(fd, head, 0, head.length, 0) !== head.length || head.readUInt32BE(0) !== 0x89504e47 ||
        head.readUInt32BE(16) !== group.width || head.readUInt32BE(20) !== group.height || head[25] !== 2)
      throw filmError('cache', 'A file is not a Studio picture. Left it in place.');
  } finally { closeSync(fd); }
  rmSync(path);
  return found.bytes;
}

export async function frameStorage(root: string, protectedKeys: () => ReadonlySet<string>, signal: AbortSignal, clear?: Action): Promise<FrameStorage> {
  signal.throwIfAborted();
  const cache = join(root, 'out', '.sequence');
  const groups = await list(cache, protectedKeys(), signal);
  const bytes = (final: boolean) => groups.filter((g) => g.final === final).reduce((sum, g) => sum + g.frames.reduce((n, f) => n + f.bytes, 0), 0);
  const stamp = fold(groups);
  const result = { preview: bytes(false), final: bytes(true), stamp, free: free(root), removed: 0 };
  if (!clear) return result;
  if (clear.stamp !== stamp) throw changed();
  for (const group of groups) {
    if (group.final && !clear.final) continue;
    signal.throwIfAborted();
    const dir = join(cache, group.key), lock = join(dir, 'film.lock');
    if (!info(cache)?.isDirectory() || !info(dir)?.isDirectory() || info(dir)?.ino !== group.inode) throw changed();
    try { writeFileSync(lock, '', { flag: 'wx' }); } catch { throw changed(); }
    const mine = info(lock);
    try {
      if (protectedKeys().has(group.key)) throw changed();
      for (let i = 0; i < group.frames.length; i++) {
        if (i % 48 === 0) {
          await setImmediate(); signal.throwIfAborted();
          if (!mine || info(lock)?.ino !== mine.ino) throw changed();
          const now = new Date();
          utimesSync(lock, now, now);
        }
        result.removed += remove(cache, dir, group, group.frames[i]);
      }
    } finally {
      if (mine && info(cache)?.isDirectory() && info(dir)?.isDirectory() && info(dir)?.ino === group.inode && info(lock)?.ino === mine.ino)
        rmSync(lock, { force: true });
    }
  }
  result.free = free(root);
  return result;
}
