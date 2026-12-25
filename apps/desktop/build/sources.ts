import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * The source that belongs to the FFmpeg we give away, see "What others ask of us" in ../README.md.
 *   node build/sources.ts list   reads the build scripts of the build in runtime.json and writes ffmpeg-sources.json
 *   node build/sources.ts get    downloads FFmpeg, x264, x265 and the build scripts into out/installer/release/source
 */
const ROOT = resolve(import.meta.dirname, '../../..'), LIST = join(import.meta.dirname, 'ffmpeg-sources.json');
interface Part { readonly name: string; readonly from: string; readonly version: string }
const pin = (JSON.parse(readFileSync(join(import.meta.dirname, 'runtime.json'), 'utf8')) as { ffmpeg: { url: string; sha256: string } }).ffmpeg;
const tag = /download\/([^/]+)\//.exec(pin.url)![1], commit = /-g([0-9a-f]{8,})-/.exec(pin.url)![1], BUILDER = 'BtbN/FFmpeg-Builds';
const ask = async (url: string): Promise<Response> => { const r = await fetch(url, { headers: { 'user-agent': 'genesis-studio-build' } }); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };

if (process.argv[2] === 'list') {
  const { tree } = await (await ask(`https://api.github.com/repos/${BUILDER}/git/trees/${tag}?recursive=1`)).json() as { tree: { path: string }[] };
  const { sha } = await (await ask(`https://api.github.com/repos/FFmpeg/FFmpeg/commits/${commit}`)).json() as { sha: string };
  const { sha: scripts } = await (await ask(`https://api.github.com/repos/${BUILDER}/commits/${tag}`)).json() as { sha: string };
  const parts = (await Promise.all(tree.map((t) => t.path).filter((p) => /^scripts\.d\/.*\.sh$/.test(p)).map(async (p): Promise<Part[]> => {
    const text = await (await ask(`https://raw.githubusercontent.com/${BUILDER}/${tag}/${p}`)).text(), v = Object.fromEntries([...text.matchAll(/^(SCRIPT_[A-Z]+\d?)="?([^"\n]*)"?/gm)].map((m) => [m[1], m[2]]));
    const when = /ffbuild_enabled\(\) \{([\s\S]*?)\n\}/.exec(text)?.[1].replace(/\s+/g, ' ').trim() ?? '';
    // Not in a GPL build for Windows: parts for Linux, parts that may not be given away, and parts that are switched off. A part too many does no harm.
    if (/TARGET != linux\*? \]\] && return -1|TARGET == linux\*? \]\] \|\| return|VARIANT == nonfree\* \]\] \|\| return/.test(when) || !/return 0$|TARGET == win/.test(when)) return [];
    return ['', '2', '3', '4'].flatMap((n) => { const from = v[`SCRIPT_REPO${n}`], version = v[`SCRIPT_COMMIT${n}`] ?? (v[`SCRIPT_REV${n}`] && `revision ${v[`SCRIPT_REV${n}`]}`); if (!from) return []; if (!version) throw new Error(`${p} names no version`); return [{ name: (/\/p\/([^/]+)\/code$/.exec(from)?.[1] ?? from.replace(/\/$/, '').replace(/\.git$/, '').split('/').pop()!), from, version }]; });
  }))).flat();
  const once = [...new Map(parts.map((p) => [`${p.from} ${p.version}`, p])).values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  writeFileSync(LIST, `${JSON.stringify({ build: pin.sha256, parts: [{ name: 'FFmpeg', from: 'https://github.com/FFmpeg/FFmpeg.git', version: sha }, { name: 'the scripts that built it', from: `https://github.com/${BUILDER}.git`, version: scripts }, ...once] }, null, 1)}\n`);
  console.log(`${once.length + 2} parts in ${LIST}`);
} else if (process.argv[2] === 'get') {
  const { build, parts } = JSON.parse(readFileSync(LIST, 'utf8')) as { build: string; parts: Part[] }, to = join(ROOT, 'out/installer/release/source');
  if (build !== pin.sha256) throw new Error('ffmpeg-sources.json belongs to another build. Run this with "list" first');
  mkdirSync(to, { recursive: true });
  for (const name of ['FFmpeg', 'x264', 'x265', 'the scripts that built it']) {
    const p = parts.find((x) => x.name === name)!, repo = p.from.replace(/\.git$/, ''), short = repo.split('/').pop()!, file = join(to, `source-${short}-${p.version.slice(0, 10)}.tar.gz`);
    if (!existsSync(file) && repo.startsWith('https://github.com/')) writeFileSync(file, Buffer.from(await (await ask(`${repo.replace('github.com', 'codeload.github.com')}/tar.gz/${p.version}`)).arrayBuffer()));
    // Other servers want Git for this. The commit is the hash of what it brings, so it is the right source or none.
    else if (!existsSync(file)) {
      const work = mkdtempSync(join(tmpdir(), 'genesis-source-')), git = (...args: string[]): void => { execFileSync('git', ['-C', work, ...args], { stdio: ['ignore', 'ignore', 'inherit'] }); };
      try { git('init', '-q'); git('fetch', '-q', '--depth', '1', p.from, p.version); git('archive', '--format=tar.gz', `--prefix=${short}-${p.version}/`, '-o', file, p.version); } finally { rmSync(work, { recursive: true, force: true }); }
    }
    console.log(`${file} ${(statSync(file).size / 1e6).toFixed(1)} MB sha256 ${createHash('sha256').update(readFileSync(file)).digest('hex')}`);
  }
} else { console.error('node build/sources.ts list | get'); process.exitCode = 2; }
