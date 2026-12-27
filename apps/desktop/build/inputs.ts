import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const filesAtRoot = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'vite.config.ts', 'README.md', 'THIRD_PARTY_NOTICES.md', 'LICENSE'];
export const folders = ['packages', 'apps/studio', 'scenes', 'reels', 'docs'];
export const skip = /[\\/](node_modules|test|evaluations|research)$/;

/** Fingerprint the archive inputs independent of the working copy ID, which also includes built posters.
 * The check compares a fresh checkout with the archive that actually went into this program. */
export function buildInputs(root: string, paths: Iterable<string>): string {
  const hash = createHash('sha256');
  for (const f of [...new Set(paths)].sort()) {
    if (!filesAtRoot.includes(f) && !folders.some((d) => f.startsWith(d + '/')) && !f.startsWith('apps/desktop/')) continue;
    if (f.split('/').slice(0, -1).some((d) => skip.test('/' + d)) || f === 'apps/desktop/README.md') continue;
    const h = createHash('sha256').update(readFileSync(join(root, f))).digest('hex');
    hash.update(`${f}\0${h}\0`);
  }
  return hash.digest('hex');
}
