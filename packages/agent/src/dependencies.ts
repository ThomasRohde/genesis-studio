import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { GenesisError, type SceneDocument } from '@genesis/sdk';

/** Packaging and removal must follow the same imports, including a helper that defines no generators. */
export const importsOf = (path: string, text: string): string[] =>
  [...text.matchAll(/\b(?:from\s*|import\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g)]
    .map((m) => posix.join(posix.dirname(path), m[1]));

/** An occasional check at removal time. No persistent index to get out of step with the files. */
export function neededBy(scenes: string, ids: readonly string[], open: readonly SceneDocument[]): string | null {
  if (!ids.length) return null;
  const matches = (text: string): boolean => ids.some((id) => text.includes(`"${id}"`) || text.includes(`"${id}@`));
  for (const scene of open) if (matches(JSON.stringify(scene.nodes))) return `the open scene “${scene.title}”`;
  const saved = join(scenes, 'saved'), state = join(scenes, '..', '.genesis');
  const cannotCheck = (): never => { throw new GenesisError({ severity: 'error', code: 'dependency.check', message: 'A project or recovery file could not be checked. The file stays.' }); };
  // .genesis itself can be a junction to desktop data. Never follow links within it or saved/.
  function names(dir: string, re: RegExp): string[] {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory() && dir !== state) cannotCheck();
    return readdirSync(dir).filter((name) => re.test(name));
  }
  function uses(dir: string, re: RegExp): string | null {
    for (const name of names(dir, re)) {
      const file = join(dir, name), stat = lstatSync(file);
      if (!stat.isFile() || stat.size > (64 << 20)) cannotCheck();
      const text = readFileSync(file, 'utf8');
      if (!matches(text)) continue;
      if (dir !== saved) return name;
      const title = (JSON.parse(text) as { title?: unknown }).title;
      return typeof title === 'string' && title.trim() ? title.slice(0, 120) : name.slice(0, -11);
    }
    return null;
  }
  try {
    const scene = uses(saved, /\.scene\.json$/);
    if (scene) return `the saved scene “${scene}”`;
    const versions = join(saved, '.versions'), films = join(saved, 'productions');
    for (const name of names(versions, /^[a-z0-9-]+$/))
      if (uses(join(versions, name), /\.scene\.json$/)) return `an earlier version of “${name}”`;
    for (const film of names(films, /^f-[0-9a-f]{16}$/))
      if (uses(join(films, film), /^t-[0-9a-f]{12}\.json$/)) return 'a saved take';
    for (const host of names(state, /^[^.]/)) {
      const dir = join(state, host);
      if (lstatSync(dir).isDirectory() && uses(join(dir, 'kept'), /\.json$/)) return 'a recovered scene';
    }
    if (names(join(state, '.renders'), /^sequences$/).length && uses(join(state, '.renders/sequences'), /\.json$/)) return 'a saved render';
    return null;
  } catch { return cannotCheck(); }
}
