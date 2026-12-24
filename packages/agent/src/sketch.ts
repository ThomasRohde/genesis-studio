import { readdirSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { build } from 'vite';
import { ROOT } from './client.ts';

/**
 * Origins of the form `http://s4k2x.localhost:<port>`. They exist for one thing: a frame in which a TSL sketch runs.
 * A sketch is code that somebody is still writing, or found somewhere. It needs WebGPU, which a frame without an origin
 * does not get. So it gets an origin of its own that knows nothing: two files, no token, no source, no connections.
 * Every frame gets another name, because Chrome would put it into the process of an older one, which may still hang.
 * docs/adr/0003-sketch-origin.md has the reasons.
 */
const HOME = join(ROOT, 'apps/studio/src'), ENTRY = join(HOME, 'sketch/frame.ts');
const PAGE = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Sketch</title><style>html,body{margin:0;height:100%;background:#0b0b0b;overflow:hidden}canvas{display:block;width:100%;height:100%;touch-action:none}</style><canvas aria-label="Picture of the sketch"></canvas><script type="module" src="/sketch.js"></script></html>';

let made: { stamp: number; code: Promise<string> } | null = null;
const stampOf = (): number => Math.max(...['sketch', 'code'].flatMap((d) => readdirSync(join(HOME, d)).map((f) => statSync(join(HOME, d, f)).mtimeMs)));
/** One file with three.js inside. It is made again after its source changed. */
function script(): Promise<string> {
  const stamp = stampOf();
  if (made?.stamp === stamp) return made.code;
  const code = build({
    configFile: false, root: HOME, publicDir: false, envDir: false, logLevel: 'silent', css: { postcss: {} },
    build: { write: false, minify: true, target: 'esnext', sourcemap: false, modulePreload: false, copyPublicDir: false, rolldownOptions: { input: ENTRY, output: { format: 'es', codeSplitting: false } } },
  }).then((built) => { const chunk = [built].flat().flatMap((b) => ('output' in b ? b.output : [])).find((o) => o.type === 'chunk'); if (chunk?.type !== 'chunk') throw new Error('the bundler made nothing'); return chunk.code; });
  made = { stamp, code };
  code.catch(() => { made = null; });
  return code;
}

/** Whether a request is for a sketch. Browsers send names below `localhost` to this computer without asking anybody. */
export const isSketch = (host: string | undefined, port: number): boolean => new RegExp(`^s[a-z0-9]{1,12}\\.localhost:${port}$`).test(host ?? '');

/** Answers a request for a sketch origin. Whatever is not one of its two files does not exist there. */
export async function serveSketch(q: IncomingMessage, r: ServerResponse, studio: string): Promise<void> {
  const path = (q.url ?? '').split('?')[0], found = q.method === 'GET' && (path === '/sketch' || path === '/sketch.js');
  r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('cache-control', 'no-store'); r.setHeader('cross-origin-resource-policy', 'same-origin');
  r.setHeader('content-security-policy', `default-src 'none'; script-src 'self' blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors ${studio}`);
  if (!found) { r.writeHead(404, { 'content-type': 'text/plain' }); r.end('not found'); return; }
  if (path === '/sketch') { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE); return; }
  try { const code = await script(); r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(code); } catch (e) { r.writeHead(500, { 'content-type': 'text/plain' }); r.end(String((e as Error).message).slice(0, 2000)); }
}
