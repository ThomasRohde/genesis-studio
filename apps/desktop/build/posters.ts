import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SceneDocument } from '../../../packages/sdk/src/index.ts';
import { CARD, LARGE, posterFile, posterSize, posterTime } from '../../studio/src/ui/posters.ts';

/**
 * Draws a picture of every scene for the start page, with the studio's own path tracer and on the graphics card of this computer.
 * The pictures are never committed. They stay in `out/posters` and are drawn again when a scene or the code behind it changes.
 *
 *   node build/posters.ts                    draws what is missing and puts all of them into apps/studio/posters, for this copy of the project
 *   node build/posters.ts --only <scene>     only this one, for example to choose a better moment
 */
const ROOT = resolve(import.meta.dirname, '../../..'), SAMPLES = 160;
/** Haze, water and clouds take many times longer for each path. With these, every picture is done within five minutes. */
const FEWER: Readonly<Record<string, number>> = { 'infinite-cathedral': 80, 'light-laboratory': 64, 'liquid-alchemy': 64, 'world-engine': 48 };
/** What a picture is made of besides its scene. The person's own generators are not part of the scenes that come with the studio. */
const CODE = ['sdk', 'geometry', 'runtime', 'render', 'simulation', 'library'].map((n) => `packages/${n}/src`);
function* files(dir: string): Generator<string> { for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = `${dir}/${e.name}`; if (e.isDirectory()) { if (e.name !== 'made') yield* files(p); } else yield p; } }
function codeMark(): string { const h = createHash('sha256'); for (const c of CODE) for (const f of files(join(ROOT, c))) h.update(f.slice(ROOT.length)).update(readFileSync(f, 'utf8').replaceAll('\r\n', '\n')); return h.digest('hex').slice(0, 12); }

/** Puts the pictures for the scenes of `project` into it. A scene that lies in this folder but not in the project is left out. */
export async function posters(project: string, ffmpeg = 'ffmpeg', only?: string): Promise<number> {
  const kept = join(ROOT, 'out/posters', codeMark()), to = join(project, 'apps/studio/posters'), missing: SceneDocument[] = [], all: string[] = [];
  mkdirSync(kept, { recursive: true });
  for (const f of readdirSync(join(project, 'scenes')).filter((x) => x.endsWith('.scene.ts')).sort()) {
    const d = ((await import(pathToFileURL(join(ROOT, 'scenes', f)).href)) as { default: SceneDocument }).default;
    if (only && d.name !== only) continue;
    const { width, height } = posterSize(d), own = [posterFile(d), ...(width > height ? [posterFile(d, true)] : [])];
    all.push(...own);
    if (own.some((x) => !existsSync(join(kept, x)))) missing.push(d);
  }
  if (missing.length) {
    // A host of its own with its own copy of the source, so that nobody waits for these pictures and no edit gets into them. The client reads this when it loads.
    Object.assign(process.env, { GENESIS_HOST: 'posters', GENESIS_FROZEN: '1', GENESIS_AGENT: 'posters' });
    const { call, connect } = await import('../../../packages/agent/src/client.ts'), host = await connect();
    try {
      for (const d of missing) {
        const began = performance.now(), s = posterSize(d), wide = s.width > s.height, width = wide ? LARGE : 2 * s.width, height = wide ? Math.round((LARGE * s.height) / s.width / 8) * 8 : 2 * s.height, png = `out/posters/${d.name}.png`;
        const r = await call(host, 'render.frame', { scene: d.name, time: posterTime(d), width, height, samples: FEWER[d.name] ?? SAMPLES, out: png });
        if (!r.ok) throw new Error(`no picture of ${d.title}: ${r.diagnostics.map((x) => x.message).join('. ')}`);
        const webp = (file: string, across: number, quality: number): void => { const part = join(kept, `${file}.part.webp`); execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', join(ROOT, png), '-vf', `scale=${across}:-2:flags=lanczos`, '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', part], { stdio: 'inherit' }); renameSync(part, join(kept, file)); };
        if (wide) webp(posterFile(d, true), LARGE, 86);
        webp(posterFile(d), wide ? CARD : 2 * s.width, 84);
        rmSync(join(ROOT, png), { force: true });
        console.log(`${d.title} at ${posterTime(d).toFixed(1)} s, drawn in ${((performance.now() - began) / 1000).toFixed(0)} s`);
      }
    } finally { await call(host, 'host.stop', {}).catch(() => undefined); }
  }
  if (!only) rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const f of all) copyFileSync(join(kept, f), join(to, f));
  return all.length;
}

if (import.meta.main) {
  const at = process.argv.indexOf('--only');
  console.log(`${await posters(ROOT, undefined, at > 0 ? process.argv[at + 1] : undefined)} pictures in apps/studio/posters`);
}
