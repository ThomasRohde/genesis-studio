import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const age = 30_000;
const info = (file: string) => lstatSync(file, { throwIfNoEntry: false });
const read = (file: string) => {
  const stat = info(file);
  if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 48) return;
  const token = readFileSync(file, 'utf8');
  if (token && !/^studio-[a-f0-9]{32}$/.test(token)) return;
  return { token, at: stat.mtimeMs, inode: stat.ino };
};

/** Empty locks came from earlier versions. A new owner always gets a different token. */
export function idleLock(file: string): string | undefined {
  try {
    const held = read(file);
    if (held && Date.now() - held.at >= age) return JSON.stringify(held);
  } catch { /* a changing lock is in use */ }
}

/** Clearing and drawing use the same lease. A stalled worker must never renew or release its successor's lock. */
export function claimPictures(dir: string, previous?: string) {
  const file = join(dir, 'film.lock'), token = 'studio-' + randomBytes(16).toString('hex');
  try {
    if (previous !== undefined) {
      if (idleLock(file) !== previous) return;
      rmSync(file);
    }
    writeFileSync(file, token, { flag: 'wx' });
  } catch { return; }
  const owns = (): boolean => {
    try {
      const current = read(file);
      return current?.token === token && Date.now() - current.at < age;
    } catch { return false; }
  };
  return {
    owns,
    renew() {
      if (!owns()) return false;
      const now = new Date();
      utimesSync(file, now, now);
      return true;
    },
    release() {
      if (owns()) rmSync(file, { force: true });
    },
  };
}

export type PictureLock = NonNullable<ReturnType<typeof claimPictures>>;
