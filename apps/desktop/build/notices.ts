import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface Manifest {
  name: string; version: string; license?: string | { type?: string };
  dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>;
  repository?: string | { url?: string; directory?: string }; homepage?: string;
}

const LICENCE = /^(licen[cs]e|copying|notice|third.?party.?(?:notices?|licen[cs]es?))([-.].*)?$/i;
const licence = (m: Manifest): string => typeof m.license === 'string' ? m.license : m.license?.type ?? 'not named';
const repo = (m: Manifest): string => (typeof m.repository === 'string' ? m.repository : m.repository?.url ?? m.homepage ?? '').replace(/^git\+/, '');
const folder = (m: Manifest): string | undefined => typeof m.repository === 'object' ? m.repository.directory : undefined;
const credits = (dir: string): string => readdirSync(dir).sort().filter((f) => LICENCE.test(f) && statSync(join(dir, f)).isFile())
  .map((f) => readFileSync(join(dir, f), 'utf8').trim()).filter(Boolean).join('\n\n');

/** The Windows binding is a binary distribution of Rolldown. Its package names the same source
 * folder and release but omits their notices. Never substitute a different package or revision. */
function sibling(m: Manifest, all: Map<string, Manifest>): string | undefined {
  if (m.name !== '@rolldown/binding-win32-x64-msvc' || licence(m) !== 'MIT' ||
      repo(m) !== 'https://github.com/rolldown/rolldown.git' || folder(m) !== 'packages/rolldown') return;
  for (const [key, r] of all)
    if (r.name === 'rolldown' && r.version === m.version && r.optionalDependencies?.[m.name] === m.version &&
        licence(r) === licence(m) && repo(r) === repo(m) && folder(r) === folder(m)) return key;
}

export function packageNotices(tree: string, all: Map<string, Manifest>): string {
  const texts = [...all].sort(([a], [b]) => a.localeCompare(b)).map(([key, m]) => {
    let text = credits(join(tree, key));
    if (!text) {
      const match = sibling(m, all);
      if (match) text = credits(join(tree, match));
    }
    if (!text) throw new Error(`Missing licence text for ${m.name} ${m.version} (${licence(m)}). Check the package before distribution.`);
    return `${'='.repeat(100)}\n${m.name} ${m.version}\nLicence: ${licence(m)}\nSource: ${repo(m)}\n\n${text}\n`;
  });
  return `Packages that Genesis Studio brings with it, each under its own licence. None of them was changed.\nFor packages under MPL-2.0 the source is at the address that is given here.\n\n${texts.join('\n')}`;
}
