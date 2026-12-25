import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Vite puts each package that the page uses into one file before the page can start, which takes ten seconds and more. The build
 * does that once (build/ready.ts), and here the result gets the address of the working copy on this computer. Vite compares a hash of its settings,
 * and those hold the address. If the hash does not fit, Vite does the work again, so a mistake here only costs time.
 */
export const READY = 'apps/studio/node_modules/.vite';
const SETTINGS = 'settings.txt', LIST = 'deps/_metadata.json';
/** The address with /, and the way that JSON writes it with \. */
const PLAIN = '@genesis-root@', NATIVE = '@genesis-root-native@';
export const viteHash = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8);
const forms = (root: string): readonly (readonly [string, string])[] => [[JSON.stringify(root).slice(1, -1), NATIVE], [root.replaceAll('\\', '/'), PLAIN]];

/** For the build: takes the address out again and leaves the maps out, which nobody reads. `settings` is the text that Vite makes its hash from. */
export function loosen(project: string, settings: string): void {
  const at = join(project, READY), list = JSON.parse(readFileSync(join(at, LIST), 'utf8')) as { configHash: string; lockfileHash: string; hash: string };
  if (viteHash(settings) !== list.configHash || viteHash(list.lockfileHash + list.configHash) !== list.hash) throw new Error('Vite makes its hash in another way now, see src/ready.ts');
  const out = (text: string): string => forms(project).reduce((t, [real, mark]) => t.replaceAll(real, mark), text);
  for (const f of readdirSync(join(at, 'deps'))) if (f.endsWith('.js')) writeFileSync(join(at, 'deps', f), out(readFileSync(join(at, 'deps', f), 'utf8')).replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n'));
  writeFileSync(join(at, SETTINGS), out(settings));
}
/** `folder` is the working copy as it lies now, `root` is the address that it will have. */
export function fit(folder: string, root: string): void {
  const at = join(folder, READY);
  if (!existsSync(join(at, SETTINGS))) return;
  const put = (text: string): string => forms(root).reduce((t, [real, mark]) => t.replaceAll(mark, () => real), text);
  for (const f of readdirSync(join(at, 'deps'))) if (f.endsWith('.js')) { const was = readFileSync(join(at, 'deps', f), 'utf8'), now = put(was); if (now !== was) writeFileSync(join(at, 'deps', f), now); }
  const text = readFileSync(join(at, LIST), 'utf8'), list = JSON.parse(text) as { configHash: string; lockfileHash: string }, configHash = viteHash(put(readFileSync(join(at, SETTINGS), 'utf8')));
  writeFileSync(join(at, LIST), JSON.stringify({ ...list, configHash, hash: viteHash(list.lockfileHash + configHash) }, null, 2));
}
