import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Keeps what the person made out of the working copy. The studio writes source and projects into the working copy, which an
 * update throws away. So every file there that did not come with the program is copied to the person's folder, and back into
 * the next working copy. The person may also change files in their folder by hand, so this compares three states: the working
 * copy, the person's folder, and what both held when they were last the same.
 */
const MADE = 'packages/library/src/made', LIST = `${MADE}/index.ts`;
/** A damaged copy lacks files that nobody removed. This one is always there. */
export const isWhole = (root: string): boolean => existsSync(join(root, LIST));
export const WATCHED = ['scenes', 'packages/library/src', 'packages/simulation/src'] as const;
/** Folders of the working copy, and what the person sees. The first that fits counts. */
const FOLDERS = [['scenes/saved/', 'Projects/'], [`${MADE}/`, 'Generators/'], ['', 'Changed/']] as const;
const REMOVED = '.removed';

export interface Shipped { readonly id: string; readonly version: string; /** Hash of each file under WATCHED. */ readonly files: Readonly<Record<string, string>> }
/** `both` is the hash that the two places agreed on. `base` is the shipped file that a changed one started from. */
type Kept = Record<string, { both: string; base?: string }>;
export interface Kinds { readonly root: string; readonly person: string; readonly record: string; readonly shipped: Shipped; /** Text of a file that came with the program. */ readonly original: (path: string) => Buffer; /** The working copy is new, so what it lacks was not removed by anybody. */ readonly fresh?: true }

export const hashOf = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
/** Paths in the working copy to paths in the person's folder, and back. Null for files that belong to neither. */
export const outside = (path: string): string | null => {
  if (path === LIST || !WATCHED.some((w) => path.startsWith(`${w}/`)) || !/\.(ts|json)$/.test(path)) return null;
  const [from, to] = FOLDERS.find(([f]) => path.startsWith(f))!;
  return to + path.slice(from.length);
};
export const inside = (path: string): string | null => {
  const f = FOLDERS.find(([, to]) => path.startsWith(to)), back = f ? f[0] + path.slice(f[1].length) : null;
  return back !== null && outside(back) === path ? back : null;
};
function* walk(root: string, folder: string): Generator<string> {
  for (const e of existsSync(join(root, folder)) ? readdirSync(join(root, folder), { withFileTypes: true }) : []) {
    const path = folder ? `${folder}/${e.name}` : e.name;
    if (e.isDirectory()) yield* walk(root, path); else if (e.isFile()) yield path;
  }
}
const read = (file: string): Buffer | null => { try { return readFileSync(file); } catch { return null; } };
/** A crash in the middle leaves the old file. A copy of `like` keeps its time, because the start page tells when a project was saved. */
export function put(file: string, b: Buffer | string, like?: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.${randomBytes(3).toString('hex')}.part`;
  writeFileSync(part, b);
  if (like) { const { atime, mtime } = statSync(like); utimesSync(part, atime, mtime); }
  for (let i = 0; ; i++) try { renameSync(part, file); return; } catch (e) { if (i === 20) { rmSync(part, { force: true }); throw e; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); } // Windows refuses while somebody reads it
}
const stamp = (): string => new Date().toISOString().replace(/[-:TZ]/g, '').replace('.', '-');
/** Nothing of the person is ever deleted, only moved aside. */
function aside(k: Kinds, path: string): string {
  const dot = path.lastIndexOf('.'), to = join(REMOVED, `${path.slice(0, dot)}-${stamp()}${path.slice(dot)}`);
  mkdirSync(dirname(join(k.person, to)), { recursive: true });
  renameSync(join(k.person, path), join(k.person, to));
  return to.replaceAll('\\', '/');
}
/** The list of the person's generators, as the host writes it (`madeList` in packages/agent/src/source.ts). */
export function relist(root: string): void {
  const folder = join(root, MADE), names = existsSync(folder) ? readdirSync(folder).filter((f) => /^[a-z][a-z0-9]*(-[a-z0-9]+)*\.ts$/.test(f) && f !== 'index.ts').sort() : [];
  const text = `// The studio writes this list when a file of this folder comes or goes. Do not edit it.\n${names.map((f) => `export * as ${f.slice(0, -3).replaceAll('-', '_')} from './${f}';\n`).join('') || 'export {};\n'}`;
  if (read(join(root, LIST))?.toString() !== text) put(join(root, LIST), text);
}

export interface Report { /** Files that changed in both places. The person's copy was moved here. */ readonly conflicts: readonly string[]; readonly toPerson: number; readonly toStudio: number }
export function sync(k: Kinds): Report {
  if (!isWhole(k.root)) throw new Error('the working copy is damaged, so nothing was compared');
  const known = JSON.parse(read(k.record)?.toString() ?? '{}') as Kept, next: Kept = {}, conflicts: string[] = [];
  const paths = new Set([...Object.keys(known), ...WATCHED.flatMap((w) => [...walk(k.root, w)]).filter((p) => outside(p) !== null), ...FOLDERS.flatMap(([, to]) => [...walk(k.person, to.slice(0, -1))]).map(inside).filter((p) => p !== null)]);
  let toPerson = 0, toStudio = 0, listed = false;
  for (const path of paths) {
    const file = join(k.root, path), away = outside(path)!, theirs = join(k.person, away), base = k.shipped.files[path];
    const here = read(file), there = read(theirs), both = k.fresh ? undefined : known[path]?.both;
    // A file as it was shipped is not the person's, so it counts as absent.
    const r = here && hashOf(here) !== base ? hashOf(here) : undefined, p = there ? hashOf(there) : undefined;
    const agree = (h: string | undefined): void => { if (h !== undefined) next[path] = { both: h, ...(base === undefined ? {} : { base: known[path]?.base ?? base }) }; };
    const intoStudio = (): void => { if (there) put(file, there, theirs); else if (base !== undefined) put(file, k.original(path)); else rmSync(file, { force: true }); toStudio++; listed ||= path.startsWith(`${MADE}/`); };
    // A copy that says the same as the shipped file is left over from an edit that was taken back.
    if (p !== undefined && p === base && r === undefined) { aside(k, away); continue; }
    if (r === p) agree(r);
    else if (r === both) { intoStudio(); agree(p); }
    else { if (p !== undefined && p !== both) conflicts.push(aside(k, away)); else if (r === undefined) aside(k, away); if (r !== undefined) put(theirs, here!, file); toPerson++; agree(r); }
  }
  if (listed) relist(k.root);
  const text = JSON.stringify(next, null, 1);
  if (read(k.record)?.toString() !== text) put(k.record, text);
  return { conflicts, toPerson, toStudio };
}

/** Files that the person changed and that this version of the program changed as well. */
export function clashes(record: string, shipped: Shipped): string[] {
  return Object.entries(JSON.parse(read(record)?.toString() ?? '{}') as Kept).filter(([path, x]) => x.base !== undefined && shipped.files[path] !== x.base).map(([path]) => path);
}
/** After the person was asked: their files stay in use, or are set aside. */
export function settle(k: Pick<Kinds, 'person' | 'record' | 'shipped'>, paths: readonly string[], keep: boolean): void {
  const known = JSON.parse(read(k.record)?.toString() ?? '{}') as Kept;
  for (const path of paths) {
    const base = k.shipped.files[path], x = known[path];
    if (!x) continue;
    if (keep) { if (base === undefined) delete x.base; else x.base = base; } else { if (existsSync(join(k.person, outside(path)!))) aside(k as Kinds, outside(path)!); delete known[path]; }
  }
  put(k.record, JSON.stringify(known, null, 1));
}
