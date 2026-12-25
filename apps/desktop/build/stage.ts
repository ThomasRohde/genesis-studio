import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { outside, WATCHED } from '../src/keep.ts';
import { pack } from '../src/pack.ts';
import { writeIcon } from './icon.ts';
import { posters } from './posters.ts';
import { ready } from './ready.ts';

/**
 * Puts together what the installer brings besides Electron, in `out/installer/studio`:
 * the project with the packages that it needs at run time, Node, FFmpeg and the licences of all of them.
 *
 *   node build/stage.ts                                          downloads Node and FFmpeg after build/runtime.json and checks their hashes
 *   node build/stage.ts --node <node.exe> --ffmpeg <folder>      takes programs that are here already, for a trial on this computer
 *   node build/stage.ts --no-posters                             leaves out the pictures of the start page, for a trial without the graphics card
 */
const { values: given } = parseArgs({ options: { node: { type: 'string' }, ffmpeg: { type: 'string' }, 'no-posters': { type: 'boolean' } } });
const ROOT = resolve(import.meta.dirname, '../../..'), OUT = join(ROOT, 'out/installer'), SOURCE = join(OUT, 'source'), STUDIO = join(OUT, 'studio'), PROJECT = join(OUT, 'project'), CACHE = join(OUT, 'cache'), LICENCES = join(STUDIO, 'licences');
const say = (x: string): void => console.log(x);
const run = (exe: string, args: string[], cwd = ROOT): string => execFileSync(exe, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'inherit'] });
const json = <T>(f: string): T => JSON.parse(readFileSync(f, 'utf8')) as T;
function* files(dir: string, under = ''): Generator<string> { for (const e of readdirSync(join(dir, under), { withFileTypes: true })) { const p = under ? `${under}/${e.name}` : e.name; if (e.isDirectory()) yield* files(dir, p); else yield p; } }
const sha = (f: string): string => createHash('sha256').update(readFileSync(f)).digest('hex');

// ---------------------------------------------------------------- the project
for (const d of [STUDIO, PROJECT]) rmSync(d, { recursive: true, force: true });
rmSync(SOURCE, { recursive: true, force: true }); mkdirSync(SOURCE, { recursive: true }); mkdirSync(PROJECT, { recursive: true }); mkdirSync(LICENCES, { recursive: true });
// Edits that are not committed yet count too, files that git does not know do not.
const commit = run('git', ['stash', 'create']).trim() || 'HEAD';
run('git', ['archive', '--format=tar', `--output=${join(OUT, 'tree.tar')}`, commit]);
run(process.platform === 'win32' ? join(process.env['SystemRoot']!, 'System32/tar.exe') : 'tar', ['-xf', join(OUT, 'tree.tar'), '-C', SOURCE]);
/** The packages in one flat folder without links between them. It is made once for each lock file. The tools of the installer stay out, because their packages would take the first places. */
const manifests = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', ...readdirSync(join(SOURCE, 'packages')).map((n) => `packages/${n}/package.json`), 'apps/studio/package.json'], TREE = join(OUT, `packages-${createHash('sha256').update(manifests.map((f) => readFileSync(join(SOURCE, f), 'utf8')).join('\0')).digest('hex').slice(0, 12)}`);
if (!existsSync(TREE)) {
  const part = `${TREE}.part`; rmSync(part, { recursive: true, force: true });
  for (const f of manifests) { mkdirSync(dirname(join(part, f)), { recursive: true }); copyFileSync(join(SOURCE, f), join(part, f)); }
  execFileSync('pnpm install --frozen-lockfile --prefer-offline --ignore-scripts --config.node-linker=hoisted --reporter=append-only', { cwd: part, shell: true, stdio: 'inherit' });
  renameSync(part, TREE);
}
for (const f of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'vite.config.ts', 'README.md', 'THIRD_PARTY_NOTICES.md', 'LICENSE']) if (existsSync(join(SOURCE, f))) copyFileSync(join(SOURCE, f), join(PROJECT, f));
for (const d of ['packages', 'apps/studio', 'scenes', 'reels', 'docs']) cpSync(join(SOURCE, d), join(PROJECT, d), { recursive: true, filter: (f) => !/[\\/](node_modules|test|evaluations|research)$/.test(f) });
for (const d of [...readdirSync(join(TREE, 'packages')).map((n) => `packages/${n}`), 'apps/studio']) if (existsSync(join(TREE, d, 'node_modules')) && readdirSync(join(TREE, d, 'node_modules')).some((n) => !n.startsWith('.') && n !== '@genesis')) throw new Error(`${d} has packages of its own, which this script would leave out`);

// ---------------------------------------------------------------- its packages
interface Manifest { name: string; version: string; license?: string | { type?: string }; dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; repository?: string | { url?: string }; homepage?: string }
/** Only for work on the studio itself. */
const NOT = new Set(['vitest', 'playwright-core']);
/** Parts of packages that nobody loads. */
const WASTE = /^monaco-editor\/(dev|min|min-maps)\/|\.map$|^three\/(examples\/(fonts|jsm\/libs)|src)\/|^zod\/src\/|^@opentelemetry\/api\/build\/(esm|esnext)\/|^dockview-core\/dist\/cjs\/.*\.js$/;
const needed = new Map<string, Manifest>();
const add = (name: string, from: string, optional: boolean): void => {
  if (name.startsWith('@genesis/') || NOT.has(name)) return;
  let at = from;
  for (;;) { const p = join(at, 'node_modules', name); if (existsSync(join(p, 'package.json'))) { at = p; break; } if (at === TREE || dirname(at) === at) { if (optional) return; throw new Error(`${name} is not installed`); } at = dirname(at); }
  const key = at.slice(TREE.length + 1).replaceAll('\\', '/');
  if (needed.has(key)) return;
  const m = json<Manifest>(join(at, 'package.json')); needed.set(key, m);
  for (const d of Object.keys(m.dependencies ?? {})) add(d, at, false);
  for (const d of [...Object.keys(m.optionalDependencies ?? {}), ...Object.keys(m.peerDependencies ?? {})]) if (existsSync(join(TREE, 'node_modules', d))) add(d, at, true);
};
const top = json<Manifest>(join(TREE, 'package.json'));
for (const m of [top, ...readdirSync(join(TREE, 'packages')).map((n) => json<Manifest>(join(TREE, 'packages', n, 'package.json'))), json<Manifest>(join(TREE, 'apps/studio/package.json'))]) for (const d of Object.keys({ ...m.dependencies, ...(m === top ? m.devDependencies : {}) })) add(d, TREE, false);
let count = 0, bytes = 0, longest = '';
for (const key of needed.keys()) {
  if (/node_modules\/.*node_modules\//.test(key)) continue; // comes with the package around it
  for (const f of files(join(TREE, key))) {
    if (WASTE.test(`${key.slice(13)}/${f}`)) continue;
    const to = join(PROJECT, key, f); mkdirSync(dirname(to), { recursive: true });
    try { linkSync(join(TREE, key, f), to); } catch { copyFileSync(join(TREE, key, f), to); }
    count++; bytes += statSync(to).size; if (`${key}/${f}`.length > longest.length) longest = `${key}/${f}`;
  }
}
say(`${needed.size} packages, ${count} files, ${(bytes / 1e6).toFixed(0)} MB`);
// Windows counts 260 characters, and the working copy lies under C:\Users\<20 characters>\AppData\Local\Genesis Studio\studio.new\.
if (longest.length > 185) throw new Error(`the address is too long for Windows: ${longest}`);

// ---------------------------------------------------------------- node and ffmpeg
const pins = json<{ node: { url: string; sums: string; source: string; version: string }; ffmpeg: { url: string; sha256: string; source: string; version: string } }>(join(import.meta.dirname, 'runtime.json'));
async function fetched(url: string, sha256: string): Promise<string> {
  const file = join(CACHE, basename(url)); mkdirSync(CACHE, { recursive: true });
  if (!existsSync(file) || sha(file) !== sha256) { say(`downloading ${url}`); const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); writeFileSync(`${file}.part`, Buffer.from(await r.arrayBuffer())); renameSync(`${file}.part`, file); }
  if (sha(file) !== sha256) throw new Error(`${file} does not have the hash of build/runtime.json`);
  const to = file.replace(/\.zip$/, ''); if (!existsSync(to)) { mkdirSync(`${to}.part`, { recursive: true }); run(join(process.env['SystemRoot']!, 'System32/tar.exe'), ['-xf', file, '-C', `${to}.part`]); renameSync(`${to}.part`, to); }
  return join(to, readdirSync(to)[0]);
}
mkdirSync(join(STUDIO, 'node')); mkdirSync(join(STUDIO, 'ffmpeg'));
if (given.node) copyFileSync(given.node, join(STUDIO, 'node/node.exe'));
else {
  const name = basename(pins.node.url), line = (await (await fetch(pins.node.sums)).text()).split('\n').find((l) => l.endsWith(`  ${name}`));
  const from = await fetched(pins.node.url, line!.split(' ')[0]);
  copyFileSync(join(from, 'node.exe'), join(STUDIO, 'node/node.exe')); copyFileSync(join(from, 'LICENSE'), join(LICENCES, 'Node.txt'));
}
const encoder = given.ffmpeg ?? (await fetched(pins.ffmpeg.url, pins.ffmpeg.sha256)), bin = existsSync(join(encoder, 'bin')) ? join(encoder, 'bin') : encoder;
for (const f of readdirSync(bin)) if (/^(ffmpeg|ffprobe)\.exe$|\.dll$/.test(f)) copyFileSync(join(bin, f), join(STUDIO, 'ffmpeg', f));
const licence = ['LICENSE.txt', 'LICENSE'].map((f) => join(encoder, f)).find(existsSync);
if (!licence) throw new Error('FFmpeg comes without its licence');
const says = (exe: string, args: string[]): string => run(join(STUDIO, exe), args).trim(), built = says('ffmpeg/ffmpeg.exe', ['-hide_banner', '-buildconf']), version = says('ffmpeg/ffmpeg.exe', ['-version']).split('\n')[0];
for (const e of ['libx264', 'libx265', 'libvpx-vp9', 'libwebp', 'prores_ks', 'ffv1', 'aac', 'libopus']) if (!new RegExp(` ${e} `).test(says('ffmpeg/ffmpeg.exe', ['-hide_banner', '-encoders']))) throw new Error(`this FFmpeg has no ${e}`);
if (/--enable-nonfree/.test(built)) throw new Error('this FFmpeg must not be given to others');
const source = json<{ build: string; parts: { name: string; from: string; version: string }[] }>(join(import.meta.dirname, 'ffmpeg-sources.json'));
if (source.build !== pins.ffmpeg.sha256) throw new Error('ffmpeg-sources.json belongs to another FFmpeg. Run node build/sources.ts list');
writeFileSync(join(LICENCES, 'FFmpeg.txt'), `${version}\n\nGenesis Studio starts FFmpeg as a program of its own and is not linked with it. This build contains x264, x265 and many other libraries, and as a whole it is under the GNU General Public License, version 3.\n\nIts source: ${given.ffmpeg ? 'this is a trial with the FFmpeg of the computer that built it, and must not be published' : pins.ffmpeg.source}\nThe release of Genesis Studio also has the source of FFmpeg, x264 and x265 and the scripts of the build as files beside the installer. This is the exact source of every part, free for everybody:\n\n${source.parts.map((p) => `${p.name}\n  ${p.from}\n  ${p.version}`).join('\n')}\n\n${built}\n\n${readFileSync(licence, 'utf8')}`);

// ---------------------------------------------------------------- pictures of the scenes
// Drawn only when a scene or the code behind it changed since the last build, which then takes about ten minutes.
if (given['no-posters']) say('without pictures for the start page. Not for other people'); else say(`${await posters(PROJECT, join(STUDIO, 'ffmpeg/ffmpeg.exe'))} pictures for the start page`);

// ---------------------------------------------------------------- what Vite would do at the first start
say(`the packages of the page are prepared, ${await ready(PROJECT)} parts of it loaded`);

// ---------------------------------------------------------------- licences of the packages
const LICENCE = /^(licen[cs]e|copying|notice|third.?party.?notices?|thirdpartynotices)([-.].*)?$/i, texts: string[] = [], bare: string[] = [];
for (const [key, m] of [...needed].sort(([a], [b]) => a.localeCompare(b))) {
  const dir = join(TREE, key), own = readdirSync(dir).filter((f) => LICENCE.test(f) && statSync(join(dir, f)).isFile()), kind = typeof m.license === 'string' ? m.license : m.license?.type ?? 'not named', from = typeof m.repository === 'string' ? m.repository : m.repository?.url ?? m.homepage ?? '';
  if (!own.length) bare.push(`${m.name} ${m.version} (${kind})`);
  texts.push(`${'='.repeat(100)}\n${m.name} ${m.version}\nLicence: ${kind}\nSource: ${from.replace(/^git\+/, '')}\n\n${own.map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n') || 'The package brings no text of its licence. The name above is what it says about itself.'}\n`);
}
writeFileSync(join(LICENCES, 'Packages.txt'), `Packages that Genesis Studio brings with it, each under its own licence. None of them was changed.\nFor packages under MPL-2.0 the source is at the address that is given here.\n\n${texts.join('\n')}`);
for (const [from, to] of [['THIRD_PARTY_NOTICES.md', 'Genesis Studio, code from others.md'], ['LICENSE', 'Genesis Studio.txt']]) if (existsSync(join(SOURCE, from))) copyFileSync(join(SOURCE, from), join(LICENCES, to));
writeFileSync(join(LICENCES, 'Electron and Chromium.txt'), 'The licences of Electron and Chromium lie next to the program itself, in the files LICENSE.electron.txt and LICENSES.chromium.html.\n');
if (bare.length) say(`without a licence text: ${bare.join(', ')}`);

// The uninstaller cannot read the archive of the app.
mkdirSync(join(STUDIO, 'app'));
for (const f of ['clean.ts', 'layout.ts', 'keep.ts', 'pack.ts', 'place.ts', 'ready.ts', 'signin.ts', 'unpack.ts']) copyFileSync(join(import.meta.dirname, '../src', f), join(STUDIO, 'app', f));

// ---------------------------------------------------------------- no secrets
// Whatever way a private key came here, it must not go to other people.
for (const [root, list] of [[PROJECT, files(PROJECT)], [STUDIO, files(STUDIO)], [join(import.meta.dirname, '../src'), files(join(import.meta.dirname, '../src'))]] as const) for (const f of list) {
  if (/(^|\/)(node|ffmpeg|node_modules)\//.test(f)) { if (/\.(pem|key|p12|pfx)$/i.test(f)) throw new Error(`${f} looks like a key`); continue; }
  if (/\.(pem|key|p12|pfx)$/i.test(f) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(readFileSync(join(root, f), 'latin1'))) throw new Error(`${f} has a private key in it. Nothing was built`);
}

// ---------------------------------------------------------------- what the app compares with
const shipped: Record<string, string> = {}, all = createHash('sha256');
for (const f of [...files(PROJECT)].sort()) { if (/(^|\/)node_modules\//.test(f)) continue; const h = sha(join(PROJECT, f)); all.update(`${f}\0${h}\0`); if (WATCHED.some((w) => f.startsWith(`${w}/`)) && outside(f) !== null) shipped[f] = h; }
writeFileSync(join(STUDIO, 'shipped.json'), JSON.stringify({ id: all.digest('hex').slice(0, 24), version: json<Manifest>(join(import.meta.dirname, '../package.json')).version, files: shipped }));
say(`${pack(PROJECT, join(STUDIO, 'project.pack'))} files in one`);
writeIcon(join(OUT, 'icon.ico'));
say(`ready in ${STUDIO}`);
