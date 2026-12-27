import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, type Plugin } from 'vite';
import { readInfo } from '@genesis/geometry/model';
import { GenesisError, type SceneDocument } from '@genesis/sdk';
import { ROOT } from './client.ts';
import type { WebPage } from './web-commands.ts';

/**
 * A scene as one web page. The page holds the renderer, the scene, its models, its sound and the generators that it uses, and draws
 * the scene live in any browser with WebGPU. It loads nothing, so it also works from a folder, from an email or without a net.
 */
const HOME = join(ROOT, 'apps/studio/src/web'), SCENE = 'virtual:genesis/scene', MOST = 64 << 20;
export interface WebParts {
  readonly scene: SceneDocument;
  /** Data URL of a picture that stands in until the scene draws itself, and in browsers that cannot draw it. */
  readonly still: string;
  readonly models: ReadonlyMap<string, Uint8Array>;
  /** Seconds into the scene at which the page begins, the moment of the picture. */
  readonly start: number;
  /** Files of made generators that the scene uses. Others stay at home. */
  readonly made: readonly string[];
  /** The file with the sound of the scene. */
  readonly sound: string | null;
}
const slashes = (p: string): string => p.replaceAll('\\', '/');
const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The one thing that differs from scene to scene. */
function contents({ scene, start, models, made, sound }: WebParts): Plugin {
  const list = slashes(join(ROOT, 'packages/library/src/made/index.ts')), id = `\0${SCENE}`;
  const held = Object.fromEntries([...models].map(([m, b]) => [m, Buffer.from(b).toString('base64')]));
  return {
    name: 'genesis-web', enforce: 'pre',
    resolveId: (x) => (x === SCENE ? id : null),
    load(x) {
      if (x === id) return `export const scene = ${JSON.stringify(scene)};\nexport const start = ${start};\nexport const models = ${JSON.stringify(held)};\n${sound ? `export { default as track } from ${JSON.stringify(slashes(join(ROOT, sound)))};` : 'export const track = null;'}`;
      if (slashes(x.split('?')[0]) === list) return made.map((f, i) => `export * as made${i} from ${JSON.stringify(slashes(join(ROOT, f)))};`).join('\n') || 'export {};';
      return null;
    },
  };
}
/** Every page carries the licences of the code in it. */
export function licences(modules: readonly string[]): string {
  const from = new Map<string, string>();
  for (const m of modules) { const at = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(slashes(m)); if (at) from.set(at[2], at[1]); }
  const text = (dir: string, name: string): string => { const f = readdirSync(dir).find((x) => /^licen[cs]e/i.test(x)); if (!f) throw new Error(`${name} has no licence file`); return `${name}\n\n${readFileSync(join(dir, f), 'utf8').trim()}`; };
  return [text(ROOT, 'Genesis Studio'), ...[...from].sort().map(([name, dir]) => text(dir, name)), readFileSync(join(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8').trim()].join('\n\n----\n\n').replaceAll('--', '- -');
}
export async function webPage(parts: WebParts): Promise<WebPage> {
  if (!/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(parts.still)) throw new GenesisError({ severity: 'error', code: 'web.still', message: 'the picture of the page is not a picture' });
  const built = [await build({
    configFile: false, root: HOME, publicDir: false, envDir: false, logLevel: 'silent', css: { postcss: {} }, plugins: [contents(parts)], worker: { format: 'iife' },
    build: { write: false, minify: true, target: 'esnext', sourcemap: false, modulePreload: false, copyPublicDir: false, rolldownOptions: { input: join(HOME, 'main.ts'), output: { format: 'es', codeSplitting: false } } },
  })].flat().flatMap((b) => ('output' in b ? b.output : [])), chunks = built.filter((o) => o.type === 'chunk');
  if (chunks.length !== 1 || built.length !== 1) throw new Error(`the page is not in one piece: ${built.map((o) => o.fileName).join(', ')}`);
  const words: Record<string, string> = { TITLE: safe(parts.scene.title), STILL: parts.still, CODE: gzipSync(chunks[0].code, { level: 9 }).toString('base64'), LICENCES: licences(chunks[0].moduleIds) };
  const page = readFileSync(join(HOME, 'page.html'), 'utf8').replace(/%(TITLE|STILL|CODE|LICENCES)%/g, (_, k: string) => words[k]);
  if (page.length > MOST) throw new GenesisError({ severity: 'error', code: 'web.size', message: `the page would have ${Math.ceil(page.length / 2 ** 20)} MB, and the studio makes pages up to ${MOST >> 20} MB`, hint: 'use smaller models' });
  return { page, sound: parts.sound !== null, code: parts.made.map((f) => basename(f)), models: [...parts.models.values()].map((b) => { const { title, source } = readInfo(b).info; return { title, source }; }) };
}
