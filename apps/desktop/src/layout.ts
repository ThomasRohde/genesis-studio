import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { hashOf, isWhole, relist, sync, type Kinds, type Report, type Shipped } from './keep.ts';
import { unpackOne } from './pack.ts';
import { launcherOf, nodeOf, studioOf, type Places } from './place.ts';
import { withAgents } from './signin.ts';

/** Builds the working copy from the program folder and the person's folder. See place.ts and keep.ts. */
const DONE = '.complete.json';
/** Is there until the files that the studio can start without are unpacked too. */
const REST = '.rest';
/** Big things live where they belong and are only linked. They must be unlinked before anything removes a working copy. */
const linksOf = (p: Places): readonly (readonly [string, string])[] => [['out', join(p.person, 'Renders')], ['models', join(p.person, 'Models')], ['.genesis', join(p.data, 'state')]];
export const shippedIn = (program: string): Shipped => JSON.parse(readFileSync(join(program, 'shipped.json'), 'utf8')) as Shipped;
export const recordOf = (p: Places): string => join(p.data, 'kept.json');
/** The shipped files of the working copy that is there, or null when there is none, or it was never finished or is damaged. Then it is built anew. */
export function current(p: Places): Shipped | null { if (!isWhole(studioOf(p))) return null; try { return JSON.parse(readFileSync(join(studioOf(p), DONE), 'utf8')) as Shipped; } catch { return null; } }
export const isCurrent = (p: Places): boolean => current(p)?.id === shippedIn(p.program).id;

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
/**
 * Deletes a folder and takes links away without following them. Never use `rmSync` with `recursive` on a working copy: in
 * Electron 45 it follows a junction and empties the folder behind it (tried on 2026-12-25; plain Node 25 does not).
 */
export function wipe(folder: string): void {
  if (!existsSync(folder)) return;
  for (const e of readdirSync(folder)) {
    const at = join(folder, e), is = lstatSync(at);
    if (is.isDirectory() && !is.isSymbolicLink()) wipe(at); else again(() => unlinkSync(at));
  }
  again(() => rmdirSync(folder));
}
/** A virus scanner or a program that just ended may hold a file for a moment. */
function again(f: () => void): void { for (let i = 0; ; i++) try { f(); return; } catch (e) { if (i === 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); } }
/** Removes a working copy, and never what its links lead to. */
export function removeCopy(folder: string): void {
  if (!existsSync(folder)) return;
  for (const name of ['out', 'models', '.genesis']) {
    const at = join(folder, name), is = lstatSync(at, { throwIfNoEntry: false });
    if (!is) continue;
    if (!is.isSymbolicLink()) throw new Error(`${at} is a folder and not a link, so it may hold work of the person. Nothing was removed`);
    unlinkSync(at);
  }
  wipe(folder);
}
const nodeIn = (p: Places): string => join(p.program, 'node', basename(nodeOf(p)));
const packOf = (p: Places): string => join(p.program, 'project.pack');
const kinds = (p: Places, root: string, shipped: Shipped): Kinds => ({ root, person: p.person, record: recordOf(p), shipped, original: (path) => unpackOne(packOf(p), path) });

/** Brings the person's folder and the working copy to the same state. The copy must be complete, or its gaps would look like removed files. */
export function keepUp(p: Places): Report | null {
  const now = current(p);
  return now && isCurrent(p) ? sync(kinds(p, studioOf(p), now)) : null;
}
/** The last look at a working copy of an older program. Its shipped files are gone, so nothing is put back into it. */
export function leave(p: Places): void {
  const old = current(p);
  if (old) sync({ ...kinds(p, studioOf(p), old), original: (path) => readFileSync(join(studioOf(p), path)) });
}

/** See unpack.ts for why another program does this. */
function unpackWithNode(p: Places, to: string, root: string, said: (done: number, all: number) => void, rest?: AbortSignal): Promise<void> {
  const node = spawn(nodeIn(p), ['--no-warnings', join(p.program, 'app/unpack.ts'), packOf(p), to, root, ...(rest ? ['rest'] : [])], { ...(rest ? { signal: rest } : {}), env: cleanOf(process.env), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let wrong = '';
  node.stderr.on('data', (b: Buffer) => { wrong += b; });
  createInterface({ input: node.stdout }).on('line', (l) => { const [done, all] = l.split(' ').map(Number); if (all > 0) said(done, all); });
  return new Promise((ok, no) => node.once('error', no).once('close', (code) => { if (code === 0) ok(); else no(new Error(`the studio could not be unpacked. ${wrong.trim().slice(-600)}`)); }));
}
/** Unpacks what `build` left for later. A stop or a crash in the middle does no harm, because the next start does it again. */
export async function finish(p: Places, stop: AbortSignal): Promise<void> {
  const at = studioOf(p), mark = join(at, REST);
  if (!existsSync(mark)) return;
  await unpackWithNode(p, at, at, () => undefined, stop);
  rmSync(mark, { force: true });
}
export async function build(p: Places, said: (done: number, all: number) => void = () => undefined): Promise<Report> {
  const shipped = shippedIn(p.program), to = studioOf(p), fresh = `${to}.new`, old = `${to}.old`;
  removeCopy(fresh); removeCopy(old);
  await unpackWithNode(p, fresh, to, said);
  relist(fresh);
  mkdirSync(p.person, { recursive: true });
  const report = sync({ ...kinds(p, fresh, shipped), fresh: true });
  if (existsSync(to)) renameSync(to, old);
  renameSync(fresh, to);
  // Junctions hold whole addresses, so they are made when the copy is in its place.
  mkdirSync(join(to, 'node_modules/@genesis'), { recursive: true });
  for (const n of readdirSync(join(to, 'packages'))) symlinkSync(join(to, 'packages', n), join(to, 'node_modules/@genesis', n), 'junction');
  for (const [name, target] of linksOf(p)) { mkdirSync(target, { recursive: true }); if (!isLink(join(to, name))) symlinkSync(target, join(to, name), 'junction'); }
  writeFileSync(join(to, REST), '');
  writeFileSync(join(to, DONE), JSON.stringify(shipped));
  removeCopy(old);
  return report;
}

/** Node and the start file for agents outside the app, at addresses that stay the same after an update. */
export function tools(p: Places): void {
  const node = nodeOf(p), brought = nodeIn(p), aside = `${node}.old`;
  mkdirSync(dirname(node), { recursive: true });
  try { rmSync(aside, { force: true }); } catch { /* an agent still runs with it */ }
  if (!existsSync(node) || hashOf(readFileSync(node)) !== hashOf(readFileSync(brought))) {
    // Windows lets a running program be renamed, but not replaced.
    if (existsSync(node)) renameSync(node, existsSync(aside) ? `${aside}-${Date.now()}` : aside);
    copyFileSync(brought, node);
  }
  const start = `// Genesis Studio writes this file. Agents start it to work in the studio.\nimport { pathToFileURL } from 'node:url';\nObject.assign(process.env, ${JSON.stringify(hostEnv(p, process.execPath, null))});\nprocess.env.PATH = ${JSON.stringify(join(p.program, 'ffmpeg'))} + ${JSON.stringify(process.platform === 'win32' ? ';' : ':')} + (process.env.PATH ?? '');\nawait import(pathToFileURL(${JSON.stringify(join(studioOf(p), 'packages/agent/src/mcp.ts'))}).href);\n`;
  writeFileSync(launcherOf(p), start);
}
/** What the host reads from its environment. `app` opens windows and draws the pictures for renders. */
export function hostEnv(p: Places, app: string, from: NodeJS.ProcessEnv | null): Record<string, string> {
  const own = { GENESIS_HOST: 'app', GENESIS_RENDERS: join(p.person, 'Renders'), GENESIS_CHROME: app, ...(process.env['GENESIS_APP_DATA'] ? { GENESIS_APP_DATA: p.data, GENESIS_APP_FOLDER: p.person } : {}) };
  if (!from) return own;
  const kept = cleanOf(from);
  const name = Object.keys(kept).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...kept, [name]: `${join(p.program, 'ffmpeg')}${process.platform === 'win32' ? ';' : ':'}${withAgents(kept[name] ?? '', kept)}`, ...own };
}
/** An app that was started by a tool must not hand the settings of that tool to others. */
export const cleanOf = (from: NodeJS.ProcessEnv): Record<string, string> => Object.fromEntries(Object.entries(from).filter((x): x is [string, string] => x[1] !== undefined && !/^(GENESIS_|ELECTRON_|NODE_OPTIONS$|NODE_ENV$)/i.test(x[0])));
