import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const playing = new Map<string, number>();
const comparisons = new Map<string, { key: string; file: string }[]>();
export function holdAudio(file: string): () => void {
  playing.set(file, (playing.get(file) ?? 0) + 1);
  return () => {
    const n = (playing.get(file) ?? 1) - 1;
    if (!n) playing.delete(file); else playing.set(file, n);
  };
}
export function offerAudition(window: string, key: string, file: string): void {
  const prior = comparisons.get(window) ?? [];
  comparisons.set(window, [{ key, file }, ...prior.slice(prior[0]?.key === key ? 1 : 0)].slice(0, 2));
}
export function forgetAuditions(window: string): void { comparisons.delete(window); }

/** Only complete pairs in the disposable directories. Never visit saved mixes or recordings. */
export function trimAudio(dir: string, role: 'scores' | 'auditions', limit = { bytes: role === 'scores' ? 1024 ** 3 : 512 << 20, age: 7 * 86400_000 }): void {
  const isScore = role === 'scores', pattern = isScore ? /^[0-9a-f]{64}\.f32$/ : /^mix-[a-f0-9]{24}\.wav$/;
  try {
    if (!lstatSync(dir).isDirectory()) return;
    const offered = new Set([...comparisons.values()].flatMap((a) => a.map((v) => v.file)));
    const all = readdirSync(dir).filter((file) => pattern.test(file)).flatMap((name) => {
      const file = join(dir, name), side = file + (isScore ? '.sha256' : '.mix.json');
      const data = lstatSync(file, { throwIfNoEntry: false });
      if (!data?.isFile() || !lstatSync(side, { throwIfNoEntry: false })?.isFile()) return [];
      return [{ file, side, size: data.size, at: data.mtimeMs }];
    });
    const inUse = (file: string) => playing.has(file) || offered.has(file);
    let total = all.reduce((n, item) => n + (inUse(item.file) ? item.size : 0), 0);
    const expires = Date.now() - limit.age;
    for (const { file, side, size, at } of all.sort((a, b) => b.at - a.at)) {
      if (inUse(file)) continue;
      if (at >= expires && total + size <= limit.bytes) { total += size; continue; }
      try { rmSync(file); rmSync(side); } catch { /* a player may be using the file */ }
    }
  } catch { /* a busy cache cannot prevent export */ }
}
