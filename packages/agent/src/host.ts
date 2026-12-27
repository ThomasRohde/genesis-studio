import type { Trial } from './alternatives.ts';
import { forgetAuditions } from './mix-cache.ts';
import { auditionMix, makeMix, soundtrack } from './mix-render.ts';
import { allowance, DeliveryQueue } from './queue.ts';
import { frameStorage } from './storage.ts';
import { fetchAudio } from './mix-assets.ts';
import { checkManifest, findPreview, cueText, inputsOf } from './manifest.ts';
import { assemble, prepare, protectedPictures, restoreCut, saveCut, validateCut, usedFrames, type Prepared } from './sequence-render.ts';
import { deliver, type Delivery } from './production-commands.ts';
import { Productions } from './productions.ts';
import { ownerOf, packageChoice, type ProductionView } from './production.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { build, createServer as createVite, type Plugin } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { GenesisError, toDiagnostics, type Diagnostic, type SceneDocument } from '@genesis/sdk';
import { call, FROZEN, readState, ROOT, STATE_DIR, STATE_FILE, withSecond, type HostState } from './client.ts';
import { withoutPaths, assertCodec, type Codec, encodeFilm, EXTENSION, Film, reasons, sourceHash, spans, type FilmMachine, type FilmPlan, type FilmRun, fitSize } from './film.ts';
import { readCode } from './code-apart.ts';
import { guide, sceneGuide, writeTried, type Pages } from './drafts.ts';
import { Approvals, approved, collect, digest, folder, saveTake } from './recording.ts';
import { generate } from './sound-provider.ts';
import { Audition, mark, removeMix } from './audition.ts';
import { forStarted, Launcher } from './launch.ts';
import { madeWith, Media, reveal } from './media.ts';
import { packFiles } from './model-files.ts';
import { Models } from './models.ts';
import { makeReel, readReel } from './reel.ts';
import { playsHere, Renders, type RenderEntry, type RenderItem, type RenderJob } from './renders.ts';
import { composeSheet, encodePng, LOOK, overBoard, shrink, toScreen } from './png.ts';
import { Projects } from './project.ts';
import { Share, type Known, type Window as ShareWindow, type Studio as ShareStudio } from './share.ts';
import { webPage } from './web.ts';
import { webAsk, type WebPage } from './web-commands.ts';
import { loadLink, Shown } from './shown.ts';
import { isSketch, serveSketch } from './sketch.ts';
import { isSoundPath, runSound, SOUND_FOLDER, SoundDesk } from './sound.ts';
import { bundleTrial, checkSource, checkSourceUse, listSource, locate, MADE, putAside, readSource, removeMade, stopChecker, writeSource } from './source.ts';
import { commands, LOOK_SECONDS, type CommandInput, type CommandName, type PageRender, type PageRenderResult, type RpcResult } from './protocol.ts';
import { Kept } from './kept.ts';
import type { Permission } from './settings-commands.ts';
import { guidance, needsOf, Questions, Settings } from './settings.ts';
import type { WindowNews, WindowReport } from './studio-commands.ts';
import { plain } from './words.ts';
import { compose, uncompose } from './compose.ts';
import { FILES, WorkDesk, type Start } from './work.ts';
import { sameSecret, Windows, type Caller as CallerOf, type WindowState } from './windows.ts';

/**
 * Render host. Serves the studio, keeps a warm headless Chrome on the real GPU and exposes one RPC endpoint.
 * Bound to 127.0.0.1, guarded by a token made at launch and by exact Host and Origin checks.
 */
const token = randomBytes(32).toString('hex');
const IDLE_MS = 30 * 60_000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const say = (...a: unknown[]): void => console.log(new Date().toISOString(), ...a);

const http = createServer((q, r) => void handle(q, r));
// The client ends an unused connection. When the host does it, a busy client may just be sending its next call on it and loses it.
http.keepAliveTimeout = 0;
/** The port of last time, because the browser keeps the layout of the studio and its pictures by address. Another one when it is taken. */
const PORT_FILE = join(STATE_DIR, 'port'), lastPort = existsSync(PORT_FILE) ? Number(readFileSync(PORT_FILE, 'utf8')) : 0;
const listen = async (p: number): Promise<void> => { http.listen(p, '127.0.0.1'); await once(http, 'listening'); };
if (process.env['GENESIS_PORT']) await listen(Number(process.env['GENESIS_PORT'])); else try { await listen(lastPort > 1023 && lastPort < 65536 ? lastPort : 0); } catch { await listen(0); }
const port = (http.address() as AddressInfo).port;
const origin = `http://127.0.0.1:${port}`;
/** Code of the pictures. A frozen host keeps the code it started with, so the hash is taken once, before the snapshot. */
const frozenSource = FROZEN ? sourceHash(ROOT) : '';
const web = { root: join(ROOT, 'apps/studio'), configFile: join(ROOT, 'vite.config.ts') };
/** Closes three gaps in Vite's hot reload that matter when files are half written or come back. */
const sourceChanges: Plugin = { name: 'genesis:source-changes', hotUpdate: { order: 'post', handler({ file, modules, timestamp }) {
  if (this.environment.name !== 'client') return undefined;
  // A page that could not start knows none of its modules. It only needs to hear that something changed.
  this.environment.hot.send('genesis:source', {});
  // A generator that was taken back has left the list already, so no page uses the file. Vite would reload every page for it.
  if (file.includes(`/${MADE}/`) && modules.length > 0 && modules.every((m) => m.importers.size === 0)) return [];
  if (!/\/scenes\/.*\.scene\.(json|ts)$/.test(file)) return undefined;
  const next = new Set<(typeof modules)[number]>(), graph = this.environment.moduleGraph;
  for (const m of modules) {
    // Vite skips a file that it could never read, also once it is repaired. The list of scenes imports it, so the list updates.
    if (m.isSelfAccepting === undefined && m.importers.size > 0) { graph.invalidateModule(m, new Set(), timestamp, true); for (const i of m.importers) next.add(i); } else if (m.importers.size > 0) next.add(m);
  }
  // Vite remembers a removed file. When its name comes back nothing imports that old entry, and Vite would reload every page for it.
  return next.size > 0 ? [...next] : undefined;
} } };
const servePage = FROZEN ? await snapshot() : (await createVite({ ...web, plugins: [sourceChanges], appType: 'mpa', server: { middlewareMode: true, hmr: { server: http, overlay: false } } })).middlewares;

/** Builds the pages once and serves the files from memory. */
async function snapshot(): Promise<(q: IncomingMessage, r: ServerResponse) => void> {
  // The editor is most of the studio's code, and nobody can edit here.
  const noEditor: Plugin = { name: 'genesis-frozen', enforce: 'pre', resolveId: (id, from) => (/(^|\/)source\.tsx$/.test(id) && from ? resolve(dirname(from), 'source.frozen.tsx') : null) };
  const built = await build({ ...web, plugins: [noEditor], logLevel: 'warn', build: { write: false, minify: false } });
  const files = new Map([built].flat().flatMap((b) => ('output' in b ? b.output : [])).map((f) => [`/${f.fileName}`, f.type === 'chunk' ? f.code : f.source]));
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
  return (q, r) => {
    const path = new URL(q.url ?? '/', origin).pathname, name = path === '/' ? '/index.html' : path, body = files.get(name);
    r.writeHead(body === undefined ? 404 : 200, { 'content-type': types[extname(name)] ?? 'application/octet-stream' });
    r.end(body);
  };
}

// ---------------------------------------------------------------- page bridge
let page: WebSocket | null = null;
/** Agents edit what the person sees in a studio window, while renders stay in the headless page. */
const windows = new Windows<WebSocket>();
type Caller = CallerOf<WebSocket> & { interactive?: boolean; once?: Permission[]; readonly signal?: AbortSignal };
/** Copies of unsaved scenes, also of windows that are gone. */
const kept = new Kept(join(STATE_DIR, 'kept'));
/** Keeps a scene that makes room for another one in the window of a person. */
const beside = (x: Start): { id: string; title: string } => ({ id: kept.putStart(`yours-${randomBytes(4).toString('hex')}`, x), title: x.document.title });
/** The scene that each agent has open in the render page. A page that starts again gets it back, without its steps. */
const desks = new Map<string, { document: SceneDocument; unsaved: boolean }>();
/** Agents whose scene a render page has. */
const has = new WeakMap<WebSocket, Set<string>>();
/** Name of the open scene that each agent worked on last. */
const saw = new Map<string, string>();
let waiting: { yes: (ws: WebSocket) => void; no: (e: GenesisError) => void }[] = [];
/** Set while the render page sits there without having started. It belongs to the socket of that page and goes with it. */
let broken: { ws: WebSocket; error: GenesisError } | null = null;
const pageBroken = (given: unknown): GenesisError => {
  const f = (typeof given === 'object' && given !== null ? given : {}) as { message?: unknown; where?: unknown }, text = (x: unknown, n: number): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, n) : '');
  const where = text(f.where, 200);
  return fail('page.broken', `the render page cannot start: ${where ? `${where}: ` : ''}${text(f.message, 600) || 'no reason given'}`, FROZEN ? 'a frozen host keeps the source it started with. Repair the file, stop this host and start it again' : 'repair the file and save it. The page then starts again on its own');
};
let gpuInfo: unknown = null;
const pending = new Map<string, { ws: WebSocket; agent: string | null; resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
const uploads = new Map<string, (b: Buffer) => void>();
/** Hears how much of a picture is done, from 0 to 1. The key is the one of its upload. */
const drawing = new Map<string, (part: number) => void>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 << 20 });

// Before Vite, which answers some questions of other sites on its own socket.
http.prependListener('upgrade', (q, socket, head) => {
  if (q.headers.host !== `127.0.0.1:${port}` || (q.headers.origin !== undefined && q.headers.origin !== origin)) { socket.destroy(); return; }
  const url = new URL(q.url ?? '/', origin);
  if (url.pathname !== '/genesis/bridge') return; // Vite's own socket
  if (q.headers.host !== `127.0.0.1:${port}` || q.headers.origin !== origin || !sameToken(url.searchParams.get('token'))) { socket.destroy(); return; }
  wss.handleUpgrade(q, socket, head, (ws) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as { ready?: unknown; log?: string; failed?: unknown; id?: string; reply?: RpcResult; drawn?: { upload: string; part: number }; scene?: string; desk?: { document: SceneDocument; unsaved: boolean }; front?: true; state?: WindowState; recovery?: Start; document?: SceneDocument };
      if (m.log) say('[page]', m.log);
      if (m.ready && url.searchParams.get('role') === 'studio') { say('studio connected', windows.open(ws, url.searchParams.get('window'))); } else if (m.ready) {
        gpuInfo = m.ready; page = ws; broken = null;
        say('page ready', JSON.stringify(m.ready).slice(0, 200));
        waiting.forEach((f) => f.yes(ws)); waiting = [];
      }
      const id = windows.idOf(ws);
      if (id && m.front) windows.toFront(ws);
      if (id && m.state) { windows.tellState(ws, m.state); if (m.recovery) kept.putStart(`window-${id}`, m.recovery); else if (m.document) kept.put(`window-${id}`, m.document); else if (!m.state.unsaved) kept.drop(`window-${id}`); }
      if (m.failed && !page) {
        broken = { ws, error: pageBroken(m.failed) };
        say('page broken', broken.error.message);
        for (const f of waiting) f.no(broken.error);
        waiting = [];
      }
      if (m.drawn) drawing.get(m.drawn.upload)?.(m.drawn.part);
      if (m.id && m.reply) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (p?.agent && m.scene) saw.set(p.agent, m.scene);
        if (p?.agent && m.desk) {
          desks.set(p.agent, m.desk); windows.working(p.agent, m.desk.unsaved);
          if (m.desk.unsaved) kept.put(`agent-${p.agent}`, m.desk.document); else kept.drop(`agent-${p.agent}`);
        }
        if (m.reply.ok) p?.resolve(m.reply.result); else p?.reject(new GenesisError(m.reply.diagnostics as never));
      }
    });
    ws.on('close', () => {
      const closed = windows.idOf(ws);
      if (closed) { forgetAuditions(closed); windows.close(ws); touch(); say('studio closed'); }
      for (const [id, p] of pending) if (p.ws === ws) { pending.delete(id); p.reject(ws === page ? fail('page.closed', 'the render page went away during the call', 'source changed or the GPU was lost. Try again') : fail('window.closed', 'the studio window went away during the call', 'it may have reloaded. Look at the scene with scene.get before you try again')); }
      if (broken?.ws === ws) broken = null;
      if (page === ws) page = null;
    });
  });
});
const CHANGES = new Set(['scene.edit', 'scene.undo', 'scene.redo', 'page.saving']);
/** Calls about the open scene go to the place of the caller. All others go to the render page. */
async function ask(method: string, params: unknown, who: Caller): Promise<unknown> {
  const wantsOpenScene = method === 'scene.open' || method === 'scene.create' || (/^(scene|camera)\.|^page\.(document|saving|saved)$/.test(method) && method !== 'scene.list' && !(params as { scene?: string }).scene);
  const window = wantsOpenScene ? await windows.place(who, CHANGES.has(method) || method === 'scene.open' || method === 'scene.create') : null;
  // The host may have saved a scene more recently than the page's list of built-in scenes.
  const input = params as { scene?: string; document?: unknown };
  if (!window && !FROZEN && input.scene && !input.document && /^[a-z0-9-]+$/.test(input.scene)
    && ['scene.open', 'scene.validate', 'scene.inspect', 'camera.inspect', 'page.document', 'page.render', 'page.measure'].includes(method)
    && projects.has(input.scene)) params = { ...input, document: projects.read(input.scene).document };
  return send(window ?? (await renderPage()), method, params, who);
}
/** Asks one certain window, whoever has it in front. */
const askWindow = (window: WebSocket, method: string, params: unknown): Promise<unknown> => send(window, method, params, { person: true, window });
async function renderPage(): Promise<WebSocket> {
  ensureChrome();
  if (broken) throw broken.error;
  return page ?? (await Promise.race([
    new Promise<WebSocket>((yes, no) => waiting.push({ yes, no })),
    new Promise<never>((_, no) => setTimeout(() => no(fail('page.timeout', 'the render page did not start within 60 s', `see ${join(STATE_DIR, 'host.log')}`)), 60_000)),
  ]));
}
async function send(ws: WebSocket, method: string, params: unknown, who: Caller): Promise<unknown> {
  const id = randomBytes(8).toString('hex'), agent = who.person ? null : who.agent, inWindow = windows.idOf(ws) !== null;
  let notes: object = {};
  if (agent !== null) {
    const known = has.get(ws) ?? new Set(), scene = saw.get(agent), desk = desks.get(agent);
    if (!inWindow) has.set(ws, known);
    notes = { by: agent, ...(CHANGES.has(method) && scene !== undefined ? { saw: scene } : {}), ...(!inWindow && !known.has(agent) && desk ? { restore: desk } : {}) };
    known.add(agent);
  }
  // The work of a person is safe on the disk before another scene takes its place in their window.
  const opens = agent !== null && inWindow && (method === 'scene.open' || method === 'scene.create'), before = opens ? ((await askWindow(ws, 'page.standing', {})) as Start) : null, copy = before?.unsaved ? beside(before).id : null;
  const result = await new Promise<unknown>((ok, no) => { pending.set(id, { ws, agent, resolve: ok, reject: no }); ws.send(JSON.stringify({ id, method, params, notes })); }).catch((e: unknown) => { if (copy) kept.drop(copy); throw e; });
  // A scene that made room for another one had unsaved edits of this agent.
  const { replaced, others, ...rest } = (result ?? {}) as { replaced?: SceneDocument; others?: boolean; opened?: string };
  if (copy && replaced && others) {
    ws.send(JSON.stringify({ event: 'aside', data: { id: copy, title: before!.document.title } }));
    return { ...rest, kept: copy, note: `the person had unsaved changes in "${before!.document.title}". The studio keeps them, and the person can bring them back with a button. Leave that scene to them` };
  }
  if (copy) kept.drop(copy);
  return replaced ? { ...rest, kept: kept.put(`replaced-${randomBytes(4).toString('hex')}`, replaced), note: 'the scene that was open had unsaved edits of yours. scene.kept gives it back' } : result;
}
async function pixels(given: Omit<PageRender, 'upload'>, who: Caller, part?: (p: number) => void): Promise<PageRenderResult & { rgba: Buffer }> {
  // The open scene belongs to a window or to one agent, so it travels with the request.
  const request = !given.scene && !given.document ? { ...given, document: (await ask('page.document', {}, who)) as SceneDocument } : given;
  const upload = randomBytes(16).toString('hex');
  const body = new Promise<Buffer>((r) => uploads.set(upload, r));
  if (part) drawing.set(upload, part);
  try { const result = (await ask('page.render', { ...request, upload }, who)) as PageRenderResult; return { ...result, rgba: sized(await body, { ...given, width: result.width, height: result.height }) }; } finally { uploads.delete(upload); drawing.delete(upload); }
}

/** A page from before a source change may not know every option. Its picture must not end up in a file as something else. */
function sized(rgba: Buffer, i: { width: number; height: number; depth?: 8 | 16 }): Buffer {
  const want = (i.width * i.height * 4 * (i.depth ?? 8)) / 8;
  if (rgba.length !== want) throw fail('page.picture', `the page sent ${rgba.length} bytes for a picture of ${want}`, 'stop the host with host.stop and run the command again');
  return rgba;
}

// ---------------------------------------------------------------- browser
function browser(): string {
  const candidates = [process.env['GENESIS_CHROME'], 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const exe = candidates.find((c) => c && existsSync(c));
  if (!exe) throw fail('chrome.missing', 'no Chrome or Edge found', 'set GENESIS_CHROME to the executable');
  return exe;
}
let chrome: ChildProcess | null = null;
function ensureChrome(): void {
  if (chrome && chrome.exitCode === null) return;
  chrome = spawn(browser(), [
    '--headless=new', `--user-data-dir=${join(STATE_DIR, 'chrome')}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--force-high-performance-gpu', '--use-webgpu-power-preference=force-high-performance', '--enable-webgpu-developer-features', '--enable-dawn-features=allow_unsafe_apis',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    `${origin}/headless.html#${token}`,
  ], { stdio: 'ignore', windowsHide: true });
  // Its page goes when the socket closes, which happens with the process.
  chrome.on('exit', (code) => say('chrome exited', code));
}

// ---------------------------------------------------------------- commands
interface Job {
  id: string; state: 'running' | 'done' | 'failed' | 'cancelled' | 'paused'; done: number; total: number; out: string; startedAt: number; msPerFrame: number; error?: unknown; stop: boolean;
  /** Folder of the finished frames, and what the job has to say about them. */
  frames: string; reused: number; lostPages: number; notes: string[];
  /** What the Renders view of every window sees of it. */
  controller?: AbortController; owner?: string; pause?: boolean;
  entry: RenderEntry;
}
const jobs = new Map<string, Job>();
function stopJob(job: Job, pause = false): void {
  if (job.state !== 'running' || job.stop) return;
  if (job.controller) {
    job.pause = pause;
    job.entry.stage(pause ? 'pausing' : 'stopping');
  }
  job.stop = true;
  job.controller?.abort(fail('sequence.cancel', 'Stopped the sequence. Its finished frames are safe.'));
}
const inside = (path: string): string => {
  const full = isAbsolute(path) ? path : resolve(ROOT, path), rel = relative(ROOT, full);
  if (rel.startsWith('..') || isAbsolute(rel)) throw fail('path.outside', `${path} is outside the project`, 'write under out/');
  // A picture must never take the place of source code, whatever an agent types.
  if (!/\.(png|mp4|mkv|mov|webm|wav)$/i.test(rel) || /[:\0]/.test(rel)) throw fail('path.kind', `${path} is not the name of a picture, a film or a sound`, 'end it with .png, .mp4, .mkv, .mov, .webm or .wav');
  mkdirSync(dirname(full), { recursive: true });
  return full;
};
/** A file of the project that an agent names, so that the studio reads it. */
const own = (path: string, kinds: RegExp, what: string): string => {
  const full = resolve(ROOT, path), outside = (x: string): boolean => x.startsWith('..') || isAbsolute(x);
  if (outside(relative(ROOT, full))) throw fail('path.outside', `${path} is outside the project`, 'the person can bring it in at the studio window');
  if (!kinds.test(full) || /[:\0]/.test(relative(ROOT, full))) throw fail('path.kind', `${path} is not ${what}`);
  if (!existsSync(full) || !statSync(full).isFile()) throw fail('path.missing', `the project has no file ${path}`);
  // A link in the project must not lead to a file from somewhere else.
  if (outside(relative(realpathSync(ROOT), realpathSync(full)))) throw fail('path.outside', `${path} leads out of the project`);
  return full;
};
const shown = (path: string): string => relative(ROOT, path).replaceAll('\\', '/');
/** A picture small enough for an agent to look at. Large renders get a reduced copy next to the host's state, and `copy` asks for one anyway. */
const lookAt = (path: string, width: number, height: number, rgba: Uint8Array, copy = false): string => {
  if (!copy && Math.max(width, height) <= LOOK) return relative(ROOT, path).replaceAll('\\', '/');
  const small = shrink(width, height, rgba), out = join(STATE_DIR, 'look.png');
  writeFileSync(out, encodePng(small.width, small.height, small.rgba));
  return relative(ROOT, out).replaceAll('\\', '/');
};
const stamp = (): string => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
interface Size { readonly width: number; readonly height: number }
/** The size that was asked for. What is missing follows from the shape that the cameras of the scene were made for. */
async function sizeOf(i: { scene?: string | undefined; edits?: unknown[] | undefined; width?: number | undefined; height?: number | undefined }, long: number, who: Caller, doc?: SceneDocument): Promise<Size> {
  if (i.width !== undefined && i.height !== undefined) return { width: i.width, height: i.height };
  const { aspect } = doc ?? ((await ask('page.document', clean({ scene: i.scene, edits: i.edits }), who)) as SceneDocument);
  return fitSize(aspect, long, i.width, i.height);
}
const base = (i: (CommandInput<'render.frame'> | CommandInput<'render.sheet'>) & Size): Omit<PageRender, 'upload' | 'time'> =>
  clean({ scene: i.scene, edits: i.edits, shot: i.shot, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, bounces: i.bounces, mode: i.mode, close: i.close }) as Omit<PageRender, 'upload' | 'time'>;

/** Seconds that a picture may draw, or none when it has to be exactly as asked. */
const timeFor = (i: { within?: number | undefined; out?: string | undefined; depth?: 8 | 16; transparent?: boolean }, who: Caller, look: number): number => i.within ?? (who.person || i.out !== undefined || i.depth === 16 || i.transparent ? 0 : look);
interface Drawn { readonly width: number; readonly height: number; readonly samples: number }
/** What became of a picture that had too little time. */
const lessThan = (asked: Drawn, got: Drawn, within: number): string | null => (got.width === asked.width && got.samples >= asked.samples ? null
  : `this scene draws slowly, so the ${within} s for drawing gave ${got.width} x ${got.height} with ${got.samples} samples instead of ${asked.width} x ${asked.height} with ${asked.samples}. Set within to more seconds where you have to judge fine detail`);
const seconds = (ms: number): number => +(ms / 1000).toFixed(1);
const spentIn = (all: readonly PageRenderResult[]): object => { const sum = (k: 'building' | 'shaders' | 'drawing'): number => seconds(all.reduce((n, r) => n + (r.spent?.[k] ?? 0), 0)); return all.some((r) => r.spent) ? { spent: { building: sum('building'), shaders: sum('shaders'), drawing: sum('drawing') } } : {}; };

const projects = new Projects(), models = new Models();
const madeText = (path: string): string | null => { try { return readSource(path).text; } catch (e) { if (codeOf(e) === 'source.missing') return null; throw e; } };
/** Projects as files, to give to somebody and to get from somebody. */
const localFiles: ShareStudio = {
  made: MADE, text: madeText, generators: () => listSource().flatMap((f) => f.generators.map((id) => ({ id, path: f.path }))), read: readCode,
  model: (id) => models.read(id), addModel: (id, bytes) => models.keep(id, bytes), scene: (name) => projects.read(name).document, save: (wanted, document) => projects.add(wanted, document),
};
function leavingEdition(scene: string): void {
  if (sound.hasRound(scene)) throw fail('sound.open', 'Finish the sound edit on this scene before switching versions.');
}
const productions = new Productions(join(ROOT, 'scenes'), projects, localFiles, leavingEdition), share = new Share(localFiles, Date.now, productions);
const shareWindow = (who: Caller): ShareWindow => {
  if (!who.person) throw fail('command.person', 'only the person at the studio window brings in a project');
  return { known: async (document, except) => (await askWindow(who.window, 'page.known', { document, except })) as Known, write: (path, text) => writeTried(path, text, null, pagesOf(who)), takeBack: removeMade };
};
/** A scene with all that it needs as one web page. `scene` can be the open one, which nothing on disk knows yet. */
async function pageOf(scene: SceneDocument, start: number, still: string): Promise<WebPage> {
  const { code, models: used } = share.partsOf(scene), sound = `${SOUND_FOLDER}/${scene.name}/index.ts`;
  return webPage({ scene, start, still, models: used, made: [...code.keys()], sound: /^[a-z0-9-]+$/.test(scene.name) && existsSync(join(ROOT, sound)) ? sound : null });
}
/** One file for all hosts of the project, because it is one person who decides. */
const settings = new Settings(join(dirname(STATE_DIR), 'settings.json'), (v) => { if (v.problem) say('settings', v.problem); windows.tell('settings', v); });
const LOOK_MS = 10_000, GLANCE_MS = 1500;
/** Asks a window and does not wait for one that is stuck. */
async function soon<T>(ws: WebSocket, method: string, params: object, who: Caller, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(fail('window.silent', 'the studio window did not answer in time', 'it may be busy or behind other programs. Try again later')), ms); }), asked = send(ws, method, params, who);
  asked.catch(() => undefined);
  try { return plain((await Promise.race([asked, late])) as T, ROOT, [token]); } finally { clearTimeout(timer); }
}
/** The window that a caller looks at: a certain one, their own, or the one in front. */
const seenBy = (who: Caller, id?: string): WebSocket | null => {
  if (id === undefined) return who.person ? who.window : (windows.seatOf(who.agent) ?? windows.front);
  return windows.byId(id) ?? (() => { throw fail('window.unknown', `there is no studio window "${id}"`, 'host.status lists the open windows'); })();
};
/** Changes that the window may have something to say about. */
const WARM = `${MADE}/index.ts`;
const TOLD = new Set(['scene.edit', 'scene.undo', 'scene.redo', 'scene.open', 'scene.create', 'source.write']);
/** Adds what the window said to the answer of a change. The change is done by now, so nothing that goes wrong here may look like a failure. */
async function withNews(method: string, result: unknown, who: Caller): Promise<unknown> {
  const at = who.person || !TOLD.has(method) || !settings.allows('look') ? null : windows.seatOf(who.agent);
  if (!at || result === null || typeof result !== 'object' || Array.isArray(result)) return result;
  try { const news = await soon<WindowNews>(at, 'page.news', {}, who, GLANCE_MS); return news.said.length || news.problems.length ? { ...result, window: news } : result; } catch { return result; }
}
const approvals = new Approvals();
/** Fingerprints of the sound that the code of a scene made, for every host of the project. A film with it needs no mark. */
const OWN_SOUND = join(dirname(STATE_DIR), 'own-sound');
const audioJobs = new Map<AbortController, string>();
function stopOutputs(agent?: string, pause = false): void {
  for (const j of jobs.values()) if (j.owner && (!agent || j.owner === agent)) stopJob(j, pause);
  for (const [job, owner] of audioJobs) if (!agent || owner === agent) job.abort(fail('sound.stopped', 'this was stopped before it was ready, so no file was saved'));
}

const questions = new Questions();
const launcher = new Launcher(STATE_DIR, (s) => { say('agent', s.run?.agent, s.run?.state, s.run?.reason ?? ''); windows.tell('agents', s); }, {
  permissions: () => guidance(settings.view()),
  ended: (agent) => { questions.cancel(agent); stopOutputs(agent); },
  live: (l) => windows.tell('live', l),
  // Tests name the only folders to look in, so that they never find the agents of the person.
  ...(process.env['GENESIS_AGENT_PATH'] === undefined ? {} : { path: process.env['GENESIS_AGENT_PATH'] }),
});
/** Who gave the command that runs now. It follows a command through every queue. */
const acting = new AsyncLocalStorage<Caller>();
/** Refuses a started agent whose run is over. A command can wait in a queue for a while, so this is asked again at the moment of each change. */
const still = (): void => { const who = acting.getStore(); if (who && !who.person) launcher.still(who.agent); };
const sound = new SoundDesk(join(STATE_DIR, 'sound'), {
  still, writable: (name) => productions.writable(name),
  saved: (name) => projects.has(name) ? projects.read(name).document : undefined,
  run: runSound, check: checkSource, changed: (scene) => windows.tell('sound', scene),
  open: async () => { const w = windows.front; return w ? ((await askWindow(w, 'scene.get', {})) as SceneDocument) : null; },
});
/** The window with this id. One that reloads comes back in a moment. */
async function windowOf(id: string): Promise<WebSocket> {
  for (let i = 0; i < 80; i++) { const w = windows.byId(id); if (w) return w; await new Promise((r) => setTimeout(r, 100)); }
  throw fail('work.closed', 'the studio window of this round of work is closed', `open the scene ${work.place?.scene ?? 'of the round'} in a studio window, and the round goes on there`);
}
// A saved scene can change on disk while the old version is still open in another window.
async function openScenes(): Promise<SceneDocument[]> {
  const starts = await Promise.all(windows.connections().map((w) =>
    soon<Start>(w, 'page.standing', {}, { person: true, window: w }, GLANCE_MS)));
  return [...starts.map((s) => s.document), ...[...desks.values()].map((s) => s.document)];
}
/** The work of agents in the studio windows, as the person sees it. */
const work = new WorkDesk(join(STATE_DIR, 'work'), {
  still,
  scene: async (w) => (await askWindow(await windowOf(w), 'page.standing', {})) as Start,
  tried: async (w, edits) => (await askWindow(await windowOf(w), 'page.document', { edits })) as SceneDocument,
  edit: async (w, edits, label, author) => { await askWindow(await windowOf(w), 'page.edit', { edits, label, author }); },
  open: async (w, start) => { await askWindow(await windowOf(w), 'page.restore', start); },
  keep: async (w) => beside((await askWindow(await windowOf(w), 'page.standing', {})) as Start), kept: (id) => kept.start(id),
  changed: () => windows.tell('work', null),
  revertScore: (scene, hash) => {
    if ((ownerOf(scene) && !productions.owner(scene)) || !sound.canReset(scene) || productions.scoreNeeded(scene) || !uncompose(ROOT, scene, hash)) return false;
    productions.setScored(scene, false);
    windows.tell('sound', scene);
    return true;
  },
  revertFilm: (id, token) => {
    const changed = productions.revert(id, token);
    if (changed) windows.tell('production', id);
    return changed;
  },
  removeMix: async (mix) => {
    const removed = await removeMix(ROOT, mix);
    if (removed) windows.tell('mixRemoved', { path: mix.path, original: mix.original });
    renders.forget(); windows.tell('renders', null);
    return removed;
  },
  checkCode: async (path, added, remove) => checkSourceUse(path, added, remove, await openScenes()),
  remove: removeMade,
}, ROOT);
/** One pause for everything, whichever panel it was pressed in. Only commands of a person come here. */
const pauseAll = (on: boolean): void => { if (on) { questions.cancel(); stopOutputs(undefined, true); } work.pause(on); sound.pauseAll(on); };
/** Pictures of the person, and what each agent was given of them. One that starts again has another name, so it gets them again. */
const pictures = new Shown(join(STATE_DIR, 'work', 'shown')), given = new Map<string, Set<string>>();
const named = (): ReadonlySet<string> => new Set(work.pictures.map((p) => p.id));
/** Runs what ends some words of the person, and removes the pictures that went with them. */
async function letGo<T>(go: () => T | Promise<T>): Promise<T> { const before = named(); try { return await go(); } finally { pictures.sweep(named(), before); } }
/** Pictures that go to an agent with an answer. The MCP server puts the files in as images. */
const toLookAt = (ids: readonly string[]): { show: { picture: string; file: string }[] } => ({ show: ids.flatMap((id) => { const f = pictures.find(id); return f ? [{ picture: id, file: f.file }] : []; }) });
/** Words must not name a picture that is gone. */
const there = <T extends { readonly id: string }>(shown: readonly T[] | undefined): readonly T[] | undefined => { if (shown?.some((p) => !pictures.find(p.id))) throw fail('shown.gone', 'a picture beside your words is gone', 'remove it and add it again'); return shown; };
function showing<T extends object>(who: Caller, r: T): T {
  const agent = agentOf(who), seen = given.get(agent) ?? new Set<string>(), fresh = work.toSee.map((p) => p.id).filter((id) => !seen.has(id));
  if (!fresh.length) return r;
  given.set(agent, new Set([...seen, ...fresh]));
  return { ...r, ...toLookAt(fresh) };
}
const agentOf = (who: Caller): string => { if (who.person) throw fail('command.agent', 'this is for the agent. The studio window has its own way to say it'); work.heard(who.agent); return who.agent; };
const windowId = async (who: Caller): Promise<string | null> => { const w = await windows.place(who, false); return w && windows.idOf(w); };
/**
 * The side scene is private, but a production belongs to the task. Record edits and previews on its desk even
 * after scene.use. Do not send scene commands into the window or grant access to it. Standalone scripts
 * without a window keep their independent history.
 */
function deskFor(method: string, who: Caller): Promise<string | null> {
  const film = FILES[method] === 'film' || FILES[method] === 'take' || method === 'sequence.render' || method === 'sound.compose';
  if (!who.person && film && work.place && launcher.state().run?.agent === who.agent) return Promise.resolve(work.place.window);
  return windowId(who);
}
/** When the window of the round was first found missing. A reload takes less than this. */
const RELOAD_MS = 6000;
let missing = { window: '', at: 0 };
/** A round whose window was closed goes on in the window of the person, once that has the same scene open. */
async function goOn(who: Caller, wait = true): Promise<void> {
  const at = work.place;
  if (!who.person || !at) return;
  if (windows.byId(at.window)) { missing = { window: '', at: 0 }; return; }
  if (missing.window !== at.window) missing = { window: at.window, at: Date.now() };
  const left = missing.at + RELOAD_MS - Date.now();
  if (left > 0) { if (!wait) return; await new Promise((r) => setTimeout(r, left)); }
  if (work.place?.window !== at.window || windows.byId(at.window)) return;
  const { document } = (await askWindow(who.window, 'page.standing', {})) as Start;
  const now = windows.idOf(who.window);
  if (now && document.name === at.scene && work.place?.window === at.window) work.moveTo(now);
}
const renders = new Renders(ROOT, basename(STATE_DIR), () => { renders.forget(); windows.tell('renders', null); }), media = new Media(ROOT);
const why = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message}${d.hint ? `. ${d.hint}` : ''}`).join('. ');
/** Says in the Agent view how far a tool of the started agent is. */
const step = (who: Caller, command: CommandName, given: object, note: string): void => { if (!who.person) launcher.step(who.agent, command, given as Record<string, unknown>, note); };
const percent = (p: number): string => `${Math.round(p * 100)} %`;
const by = (who: Caller): 'person' | 'agent' => (who.person ? 'person' : 'agent');
/** The scene of a render in words. A render must not fail because its name is not known. */
async function called(i: { scene?: string | undefined; edits?: unknown[] | undefined }, who: Caller): Promise<{ scene: string; title: string }> {
  try { const d = (await ask('page.document', clean({ scene: i.scene, edits: i.edits }), who)) as SceneDocument; return { scene: d.name, title: d.title }; } catch { return { scene: i.scene ?? 'open', title: i.scene ?? 'Open scene' }; }
}
/** Runs a render that has no job of its own, and keeps its record. */
async function recorded<T extends { path: string }>(entry: RenderEntry, work: () => Promise<T>): Promise<T> {
  try { const r = await work(); entry.end('done', { done: entry.record.total, out: r.path }); return r; } catch (e) { entry.end('failed', { error: why(e) }); throw e; }
}
const jobFor = async (id: string): Promise<RenderJob> => { const j = await renders.job(id); if (!j) throw fail('job.unknown', `there is no render ${id}`); return j; };
/** Addresses only for a person's window. An agent opens the file by its path. */
const withPictures = (list: { running: RenderJob[]; stopped: RenderJob[]; items: RenderItem[]; total: number }): object => ({
  ...list, running: list.running.map((j) => ({ ...j, local: !j.copy && jobs.has(j.id), ...(j.newest ? { thumb: media.address('thumb', j.newest) } : {}) })), items: list.items.map((x) => ({ ...x, thumb: media.address('thumb', x.files[0].path) })),
});
/** The pages that the code of an agent runs in: the render page, and the window where the agent works. */
const pagesOf = (who: Caller): Pages => ({
  trial: async (bundle, text) => {
    let document: unknown;
    try { document = await ask('page.document', {}, who); } catch { document = await ask('page.document', { scene: 'calibration' }, who); }
    return (await send(await renderPage(), 'page.trial', { bundle, document, text }, who)) as Awaited<ReturnType<Pages['trial']>>;
  },
  libraries: async () => { const w = await windows.place(who, false); return Promise.all([await renderPage(), ...(w ? [w] : [])].map(async (p) => (await send(p, 'page.library', {}, who)) as number)); },
  // An agent without an open scene has nothing that could break.
  errors: async () => { try { return ((await ask('scene.validate', {}, who)) as { diagnostics: Diagnostic[] }).diagnostics.filter((d) => d.severity === 'error'); } catch (e) { return toDiagnostics(e).filter((d) => d.code !== 'scene.none'); } },
});
function studioId(who: Caller) {
  const id = who.person && windows.idOf(who.window);
  if (!id) throw fail('command.person', 'Only a connected Studio window can approve a recording.');
  return id;
}

async function audioJob<T>(method: 'sound.store' | 'sound.remix' | 'sound.review' | 'mix.render', who: Caller,
  perform: (signal: AbortSignal, check: () => void) => Promise<T>): Promise<T> {
  const job = new AbortController(), round = work.view().round;
  const signal = AbortSignal.any([job.signal, ...(who.signal ? [who.signal] : []), AbortSignal.timeout(15 * 60_000)]);
  const check = (): void => {
    still();
    signal.throwIfAborted();
    // A look changes nothing, so it stays possible while the person has paused the work.
    if (method !== 'sound.review' && (!who.person || method !== 'mix.render')) work.mayChange();
    if (!who.person) settings.check(needsOf(method, {}).filter((p) => !who.once?.includes(p)));
    if ((!who.person || method !== 'mix.render') && round?.at !== work.view().round?.at) throw fail('sound.stopped', 'the round ended before this was ready, so no file was saved');
  };
  check();
  audioJobs.set(job, who.person ? '' : who.agent);
  try { return await perform(signal, check); } finally { audioJobs.delete(job); }
}

const audition = new Audition(ROOT, media, (scene, part, film) => sound.render(scene, part, false, film));
const filmScene = async (scene: string | undefined, who: Caller): Promise<SceneDocument> =>
  scene && projects.has(scene) ? projects.read(scene).document : (await ask('page.document', clean({ scene }), who)) as SceneDocument;
function filmResult(who: Caller, make: () => ProductionView, kind: 'new' | 'edit' | 'take') {
  if (!who.person) work.mayChange();
  const view = make(), { id } = view;
  windows.tell('production', id);
  return { ...view, step: { production: id, name: kind === 'take' ? view.takes[0].title : view.title, before: kind === 'edit', ...(kind === 'edit' ? { film: productions.receipt(id) } : {}) } };
}

async function installedGenerators(who: Caller): Promise<Map<string, string>> {
  const list = await ask('generators.list', {}, who) as { id: string; version: string }[];
  return new Map(list.map((g) => [g.id, g.version]));
}
function trialFor(who: Caller): Trial {
  return async (document, edits) => {
    if (!who.person) work.mayChange();
    return await ask('page.document', { document, edits, cook: true }, who) as SceneDocument;
  };
}
function directionFor(name: string) {
  try {
    const id = productions.owner(name);
    if (!id) return {};
    const { title, brief, directionBy, scenes, takes, comments, review, chosen } = productions.read(id);
    return { production: { id, title, brief, directionBy, textIsData: true, openComments: comments.filter((c) => !c.closed).slice(0, 6), chosen: review.decisions.find((d) => d.id === chosen),
      declined: review.declined, scenes: scenes.map(({ id, name, title }) => ({ id, name, title })), takes: takes.slice(0, 5) } };
  } catch { return {}; } // Recovery of a picture remains available even if a film is missing.
}
// Model discovery can outlive a cancel, a decision, or the task that requested it.
let launching: AbortController | null = null;
const beforeLaunch = async (program: Parameters<Launcher['inputs']>[0], model?: string) => {
  if (launching) throw fail('agent.starting', 'Another agent is starting. The task is still in the queue.');
  const { round, status, tasks, paused } = work.view(), asked = round ? undefined : tasks.at(-1)?.n;
  const at = round?.at, scene = round?.scene;
  const request = launching = new AbortController();
  try {
    const inputs = await launcher.inputs(program, model, request.signal);
    const now = work.view();
    if (request.signal.aborted || now.status !== status || now.round?.at !== at || now.round?.scene !== scene ||
        now.paused !== paused || (asked !== undefined && !now.tasks.some((t) => t.n === asked)))
      throw fail('agent.cancelled', 'Start cancelled. Check the current task before starting again.');
    return inputs;
  } finally { launching = null; }
};
const handlers: { [N in CommandName as (typeof commands)[N]['on'] extends 'host' ? N : never]: (input: CommandInput<N>, who: Caller) => Promise<unknown> } = {
  'host.status': async () => ({ name: process.env['GENESIS_HOST'] ?? 'dev', origin, frozen: FROZEN, pid: process.pid, pageReady: page !== null, gpu: gpuInfo, studio: `${origin}/#${token}`, studioOpen: windows.size > 0, windows: windows.list(), jobs: [...jobs.values()].map(report) }),
  'studio.open': async () => { spawn(browser(), [`--app=${origin}/#${token}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref(); return { opened: `${origin}/` }; },
  'studio.look': async ({ picture, window }, who) => {
    const at = seenBy(who, window);
    if (!at) return { window: null, note: 'no studio window is open. studio.open opens one' };
    const upload = randomBytes(16).toString('hex'), body = new Promise<Buffer>((r) => uploads.set(upload, r));
    try {
      const { drawn, ...seen } = await soon<WindowReport & { drawn?: Size }>(at, 'page.look', picture ? { upload, tell: !work.shownIn(windows.idOf(at)) } : {}, who, LOOK_MS), shown = { window: windows.idOf(at), ...seen };
      if (!picture) return shown;
      if (!drawn) return { ...shown, note: 'there is no picture in the window now. render.frame makes one' };
      const out = join(STATE_DIR, 'window.png');
      writeFileSync(out, encodePng(drawn.width, drawn.height, sized(await body, drawn)));
      return { ...shown, look: relative(ROOT, out).replaceAll('\\', '/'), width: drawn.width, height: drawn.height };
    } finally { uploads.delete(upload); }
  },
  'studio.show': async ({ view }, who) => {
    const at = seenBy(who);
    if (!at) throw fail('window.none', 'no studio window is open', 'studio.open opens one');
    return soon(at, 'page.show', { view }, who, LOOK_MS);
  },
  'studio.measure': async ({ scene, edits, ...how }, who) => {
    if ((await renders.list({ kind: 'all', text: '', limit: 0 })).running.some((j) => j.kind === 'film')) throw fail('measure.film', 'a film renders now, so the numbers would say nothing and the film would wait', 'measure when renders.list shows no running film');
    const document = scene ? undefined : await ask('page.document', {}, who);
    // A window that refines its picture would share the graphics card with the measurement.
    windows.tell('measuring', 60_000 + how.seconds * 2000);
    try { return plain(await ask('page.measure', clean({ scene, document, edits, ...how }), who), ROOT, [token]); } finally { windows.tell('measuring', 0); }
  },
  'settings.get': async () => settings.view(),
  'settings.pending': async (_, who) => questions.list(studioId(who)),
  'settings.answer': async ({ id, allow }, who) => questions.answer(studioId(who), id, allow),
  'settings.set': async ({ agents, updates, ask }, who) => {
    studioId(who);
    const view = settings.set(agents ?? {}, updates, ask);
    questions.enabled(view);
    return view;
  },
  'host.stop': async ({ force }, who) => {
    if (windows.size > 0 && !force && !who.person) throw fail('host.in-use', `${windows.size === 1 ? 'a studio window is' : `${windows.size} studio windows are`} open, and a person may be working there`, 'close the window first, or add --force. Unsaved edits are kept and offered in the next window');
    shutting = true; setTimeout(shutdown, 100); return { stopping: true };
  },
  'scene.use': async ({ window, bring }, who) => {
    if (who.person) throw fail('command.agent', 'a window always works on its own scene');
    const to = window === 'beside' ? null : window;
    if (to !== null && !windows.byId(to)) windows.use(who.agent, to);
    const doc = bring ? ((await ask('scene.get', {}, who)) as SceneDocument) : null;
    windows.use(who.agent, to); saw.delete(who.agent);
    if (to !== null) windows.working(who.agent, false);
    return { window, ...(doc ? ((await ask('scene.create', { document: doc }, who)) as object) : {}) };
  },
  'scene.kept': async ({ id }) => { if (id !== undefined) return kept.read(id); return kept.list().filter((k) => k.from !== 'window' || !windows.byId(k.id.slice(7))); },
  'scene.recover': async ({ id }, who) => {
    if (!who.person || !id.startsWith('window-') || windows.byId(id.slice(7))) throw fail('kept.active', 'this copy is not from a closed window');
    const start = kept.start(id), current = (await askWindow(who.window, 'page.standing', {})) as Start;
    if (current.unsaved) throw fail('kept.changes', 'save this scene first');
    await askWindow(who.window, 'page.restore', start);
    // Keep at least one durable copy, even if the new window closes before its next autosave.
    const to = windows.idOf(who.window);
    if (to) { kept.putStart(`window-${to}`, start); kept.drop(id); }
    return {};
  },
  'scene.forget': async ({ id }) => { kept.drop(id); return {}; },
  'agent.list': async () => launcher.state(),
  'agent.look': async () => launcher.look(),
  'agent.signed': async ({ program }) => ({ signed: await launcher.signed(program) }),
  'agent.models': async ({ program }) => launcher.models(program),
  'agent.start': async ({ program, model, effort }, who) => {
    const inputs = await beforeLaunch(program, model);
    const s = launcher.start(program, { model, effort }, inputs);
    // The type checker takes a while to begin, so it is ready before the agent sends its first code.
    void checkSource(WARM, readSource(WARM).text).catch(() => undefined);
    // It works in the window where the person pressed the button, whichever is in front when it makes its first call.
    if (who.person && s.run) windows.use(s.run.agent, work.place?.window ?? windows.idOf(who.window));
    return s;
  },
  'agent.stop': async () => { launching?.abort(); return launcher.stop(); },
  'scene.save': async ({ name }, who) => {
    const d = (await ask('page.saving', {}, who)) as SceneDocument;
    productions.writable(name);
    const before = projects.has(name), made = projects.save(name, d);
    const owner = ownerOf(name);
    if (owner) windows.tell('production', owner);
    await ask('page.saved', { name, hash: made.hash }, who);
    return { path: made.path, step: { name, before } };
  },
  'web.save': async ({ scene, time }, who) => {
    const document = (await ask('page.document', clean({ scene }), who)) as SceneDocument, size = fitSize(document.aspect, 640);
    const picture = await pixels({ document, ...size, time, samples: 64, denoise: 2.5, bounces: 8, mode: 'final' }, who);
    const made = await pageOf(document, time, `data:image/png;base64,${Buffer.from(encodePng(size.width, size.height, picture.rgba)).toString('base64')}`);
    const out = join(ROOT, 'out/web', `${document.name.replace(/[^a-z0-9-]+/gi, '-')}-${stamp()}.html`);
    mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, made.page);
    return { path: shown(out), bytes: Buffer.byteLength(made.page), sound: made.sound, code: made.code, models: made.models };
  },
  'production.list': async () => productions.list(),
  'production.read': async ({ id }, who) => productions.read(id, await installedGenerators(who)),
  'production.create': async ({ title, scenes, brief, fps, firstCut }, who) => {
    const docs: SceneDocument[] = [];
    for (const scene of scenes ?? [undefined]) { if (!who.person) work.mayChange(); docs.push(await filmScene(scene, who)); }
    return filmResult(who, () => productions.create(title, docs, fps, brief, who.person, firstCut), 'new');
  },
  'production.add': async ({ id, base, scene }, who) => {
    const d = await filmScene(scene, who);
    return filmResult(who, () => productions.add(id, base, d), 'edit');
  },
  'mix.edit': async ({ id, base, changes }, who) => filmResult(who, () => productions.mix(id, base, changes), 'edit'),
  'mix.render': async (i, who) => audioJob('mix.render', who, async (signal, check) => {
    const material = productions.material(i.id, i.base);
    const { path, report } = await auditionMix(ROOT, material, FROZEN ? frozenSource : sourceHash(ROOT, true), i, signal, check, who.person ? windows.idOf(who.window) : null);
    const tracks = report.tracks.map(({ id, peak }) => ({ id, peak }));
    return who.person ? { path, address: media.address('audio', path), ...report } : { path, ...report, tracks };
  }),
  'sequence.plan': async ({ findPreview: look, ...options }, who) => {
    const cut = planSequence(options);
    if (!look) return cut.status;
    const { edit, build } = inputsOf(cut);
    const audible = soundtrack(cut.material).some((t) => !t.mute && t.at < cut.status.outputFrames);
    const preview = await findPreview(renders.previews(options.id), (path) => media.locate(path),
      { id: options.id, edit, build, audible }, who.signal ?? new AbortController().signal);
    return { ...cut.status, preview };
  },
  'sequence.render': async (i, who) => {
    if (!who.person) work.mayChange();
    return startSequence(planSequence(i), who);
  },
  'sequence.edit': async ({ id, base, changes }, who) => filmResult(who, () => productions.sequence(id, base, changes), 'edit'),
  'production.edit': async ({ id, base, change }, who) => filmResult(who, () => productions.edit(id, base, change, who.person), 'edit'),
  'production.copy': async ({ id, base, title, take }, who) => filmResult(who, () => productions.copy(id, base, title, take), 'new'),
  'production.checkpoint': async ({ id, base, title, note }, who) => filmResult(who, () => productions.checkpoint(id, base, title, note, who.person ? 'person' : 'agent'), 'take'),
  'production.propose': async (i, who) => {
    const view = await productions.propose(i.id, i.base, i, who.person ? 'person' : 'agent', trialFor(who), () => { if (!who.person) work.mayChange(); });
    return filmResult(who, () => view, 'take');
  },
  'production.compare': async ({ id, base, takes }, who) => productions.compare(id, base, takes, who.person),
  'production.note': async ({ id, base, note }, who) => {
    if (!who.person) work.mayChange();
    const view = productions.note(id, base, note, who.person ? 'person' : 'agent');
    windows.tell('production', id); return view;
  },
  'production.decide': async ({ id, base, decision }) => {
    const view = productions.decision(id, base, decision);
    windows.tell('production', id); return view;
  },
  'production.adopt': async ({ id, base, picks, why }, who) => {
    const view = await productions.adopt(id, base, picks, why, trialFor(who));
    windows.tell('production', id); return view;
  },
  'production.history': async ({ id, base, op }) => {
    const view = productions.edit(id, base, { op });
    windows.tell('production', id); return view;
  },
  'project.list': async () => projects.list(),
  'project.save': async ({ name, document, base }, who) => {
    productions.writable(name);
    const before = projects.has(name), d = document as unknown as SceneDocument, result = projects.save(name, d, base);
    const owner = ownerOf(name);
    if (owner) windows.tell('production', owner);
    if (who.person) work.followSave(windows.idOf(who.window), d.name, name);
    return { ...result, step: { name, before } };
  },
  'project.versions': async ({ name }) => projects.versions(name),
  'project.read': async ({ name, version }) => projects.read(name, version),
  'project.score': async ({ name, from, base }) => {
    await sound.checkScore(from, projects.read(name).document);
    productions.writable(name);
    projects.attach(name, from, base);
    productions.setScored(name, true);
    windows.tell('sound', name);
    return { name };
  },
  'project.remove': async ({ name }) => {
    if (productions.protects(name)) throw fail('project.film', 'A film needs this scene.', 'Keep the scene with its film.');
    return projects.remove(name);
  },
  'project.accept': async ({ id, code, recordings }, who) => { const r = await share.accept(id, code, shareWindow(who), recordings); windows.tell('models', null); if (r.production) windows.tell('production', r.production); return r; },
  'project.refuse': async ({ id }) => { share.refuse(id); return {}; },
  'source.list': async () => listSource(),
  'source.remove': async ({ path, anyway }) => putAside(path, anyway, anyway ? [] : await openScenes()),
  'source.read': async ({ path }) => readSource(path),
  'source.check': async ({ path, text }) => checkSource(path, text),
  'source.trial': async ({ path, text }) => bundleTrial(path, text),
  'source.guide': async () => guide(),
  'scene.guide': async () => sceneGuide(),
  'source.write': async (given, who) => {
    const { path, text, base } = given;
    const { person } = who;
    // The real path counts, so another spelling does not get around the rule.
    const at = locate(path, 'write').path;
    if (!isSoundPath(at)) {
      // A film that renders here would mix two versions of the code. The editor asks the person about it.
      if (!person && [...jobs.values()].some((j) => j.state === 'running')) throw fail('source.busy', 'a film renders on this host, and new code would break it', 'wait until job.status says that it is done, and do something else meanwhile');
      const r = person ? writeSource(path, text, base) : await writeTried(path, text, base, pagesOf(who), (note) => step(who, 'source.write', given, note), still); say('source written', r.path); return r;
    }
    if (!person) throw fail('source.sound', `${at} is sound code, and a person may have paused the work or hold a value in it`, 'an agent uses sound.write. In the studio, wait until the window is connected again and save once more. The text in the editor is still there');
    return sound.saved(at, text, base);
  },
  'sound.review': async (i, who) => audioJob('sound.review', who, async (signal, check) => {
    const run = launcher.state().run, active = !who.person && run?.agent === who.agent ? run : undefined;
    const at = work.view().round?.at;
    const r = await audition.review(i, active?.inputs, signal);
    check();
    const seat = !who.person && windows.seatOf(who.agent);
    if (at && (active || seat && work.place?.window === windows.idOf(seat))) {
      const source = (i.path ?? i.scene ?? i.take ?? 'Sound').split(/[\\/]/).at(-1)!;
      work.shared(at, { at: Date.now(), source, start: r.start, seconds: r.jpeg ? r.seconds : r.levels?.seconds ?? r.seconds,
        ...(r.levels ? { soundSeconds: r.levels.seconds } : {}),
        frames: !!r.jpeg, audio: !!r.wav, levels: !!r.levels, program: active?.name ?? 'External agent' });
    }
    return r;
  }),
  'sound.takes': async () => ({ takes: audition.takes() }),
  'sound.pending': async (_, who) => approvals.view(studioId(who)),
  'sound.approve': async ({ id, allow }, who) => approvals.decide(studioId(who), id, allow),
  'sound.store': async (brief, who) => audioJob('sound.store', who, async (signal, check) => {
    const window = work.place?.window ?? await windowId(who);
    const changed = (): void => windows.tell('recording', null);
    check();
    if (settings.view().ask) {
      if (!window || !windows.byId(window)) throw fail('sound.ask', 'the person wants to decide about each recording, and no studio window is open', 'open one with studio.open, or go on without the recording');
      await approvals.ask(window, brief, signal, changed);
      check();
    }
    // The window says what goes out for as long as it takes.
    const done = approvals.tell(window ?? undefined, brief, changed);
    try {
      const links = await generate(launcher.codexFile(), brief.description, brief.seconds, signal);
      check();
      try { return await collect(ROOT, links, signal, check); }
      catch { check(); throw fail('sound.save', 'the recording was generated but could not be saved'); }
    } finally { done(); }
  }),
  'sound.import': async ({ path }, who) => {
    if (!who.person) work.mayChange();
    const full = own(path, /\.wav$/i, 'a WAV');
    if (statSync(full).size > 116_000_000) throw fail('sound.large', `${path} is larger than 116 MB`);
    return { ...saveTake(ROOT, readFileSync(full)), step: { name: basename(full), before: false } };
  },
  'sound.remix': async (i, who) => audioJob('sound.remix', who, (signal, check) => {
    const round = work.view().round;
    return audition.remix(i, signal, check, (mix) => {
      if (round) work.comparison(round.at, mix);
      renders.forget(); windows.tell('renders', null);
    });
  }),
  'sound.list': async () => sound.list(),
  'sound.state': async ({ scene }) => sound.view(scene),
  'sound.compose': async (i, who) => {
    const { scene } = i;
    if (!who.person) work.mayChange();
    if (!projects.has(scene)) throw fail('sound.project', 'Save the scene first, then start a score.');
    if (!sound.canReset(scene)) throw fail('sound.busy', 'Finish the previous sound edit first.');
    productions.writable(scene);
    const hash = compose(ROOT, i);
    try { productions.setScored(scene, true); } catch (e) { uncompose(ROOT, scene, hash); throw e; }
    windows.tell('sound', scene);
    return { scene, hash, step: { name: scene, score: hash, before: false } };
  },
  'sound.begin': async ({ scene, task, goal }, who) => { if (!who.person && sound.free(scene)) work.mayChange(); return sound.begin(scene, task, goal); },
  'sound.work': async ({ scene, part, says }) => sound.work(scene, part, says),
  'sound.set': async ({ scene, id, to, why }) => sound.set(scene, id, to, why),
  'sound.write': async ({ scene, path, text, base, why }) => sound.write(scene, path, text, base, why),
  'sound.undo': async ({ scene, step, why }) => sound.undo(scene, step, why),
  'sound.measure': async ({ scene }) => { const r = await sound.measure(scene); return { mix: r.mix, sounds: r.sounds }; },
  'sound.render': async ({ scene, sound: only, before, film, out }) => {
    const full = inside(out ?? `out/sound/${film ?? scene}-${stamp()}.wav`), wav = await sound.render(scene, only, before, film);
    writeFileSync(full, wav);
    mkdirSync(OWN_SOUND, { recursive: true }); writeFileSync(join(OWN_SOUND, digest(wav)), '');
    return { path: shown(full), bytes: wav.length };
  },
  'sound.listen': async ({ scene, says }) => sound.listen(scene, says),
  'sound.wait': async ({ scene, since, seconds }) => sound.wait(scene, since, seconds),
  'sound.answer': async ({ scene, note, text }) => sound.answer(scene, note, text),
  'sound.before': async ({ scene }) => sound.before(scene),
  'sound.pause': async ({ scene, on }) => { const r = sound.pause(scene, on); pauseAll(on); return r; },
  'sound.hold': async ({ scene, id, from, to }) => sound.hold(scene, id, from, to),
  'sound.release': async ({ scene, id, back }) => sound.release(scene, id, back),
  'sound.note': async ({ scene, part, text }) => sound.note(scene, part, text),
  'sound.revert': async ({ scene, step }) => sound.revert(scene, step),
  'sound.decide': async ({ scene, keep }) => sound.decide(scene, keep),
  'work.state': async (_, who) => {
    await goOn(who, false);
    const at = who.person || !settings.allows('look') ? null : (work.place && windows.byId(work.place.window)) || seenBy(who);
    // Windows select the matching history when they change scenes. An agent only receives its own context.
    const name = work.place?.scene ?? (at && windows.stateOf(at)?.scene) ?? '';
    const view = { ...work.view(who.person ? undefined : name), ...(!who.person ? directionFor(name) : {}) };
    if (!at) return view;
    try { const { scene, title, time, shot, playing, selected, camera, views } = await soon<WindowReport>(at, 'page.look', {}, who, GLANCE_MS); return { ...view, sees: { scene, title, time, shot, playing, selected, camera, views: views.inFront } }; } catch { return view; }
  },
  'work.wait': async ({ since, seconds }, who) => { agentOf(who); return showing(who, { ...await work.wait(since, seconds, who.signal), permissions: guidance(settings.view()) }); },
  'work.begin': async (i, who) => { agentOf(who); const at = await windowId(who), r = await letGo(() => work.begin(i, at)); saw.set(agentOf(who), r.scene); return showing(who, { ...r, ...directionFor(r.scene), permissions: guidance(settings.view()) }); },
  'work.picture': async ({ picture }) => { const p = work.pictures.find((x) => x.id === picture); if (!p || !pictures.find(picture)) throw fail('work.picture', `there is no picture ${picture}`, 'work.state lists those that belong to the work now'); return { ...p, ...toLookAt([picture]) }; },
  'work.say': async (i, who) => { agentOf(who); return work.say(clean(i) as typeof i); },
  'work.answer': async ({ note, text }, who) => { agentOf(who); return work.answer(note, text); },
  'work.reject': async ({ step, why }, who) => work.takeBack(step, agentOf(who), why),
  'work.show': async ({ says, next }, who) => { agentOf(who); return work.show(says, next); },
  'work.ask': async ({ text, about, pictures: shown }) => work.ask(text, about, there(shown)),
  'work.drop': async ({ task }) => letGo(() => work.drop(task)),
  'work.note': async ({ text, about, pictures: shown }) => work.note(text, about, there(shown)),
  'work.pause': async ({ on }) => { pauseAll(on); return { paused: on }; },
  'work.mine': async ({ places, settled, scene }, who) => { await goOn(who, false); return work.mine(places, settled, (await windowId(who)) ?? '', scene); },
  'work.release': async ({ place }) => work.release(place),
  'work.revert': async ({ step }, who) => { await goOn(who); return work.takeBack(step, 'you'); },
  'work.decide': async ({ keep }, who) => { questions.cancel(); stopOutputs(); if (!keep) await goOn(who); return letGo(() => work.decide(keep)); },
  'work.swap': async ({ id }, who) => work.swap(id, (await windowId(who)) ?? '', async () => {
    const to = kept.start(id), at = who.person ? who.window : null, now = (await askWindow(at!, 'page.standing', {})) as Start, { id: copy, title } = beside(now);
    try { await askWindow(at!, 'page.restore', to); } catch (e) { kept.drop(copy); throw e; }
    kept.drop(id); questions.cancel(); return { now: { id: copy, title }, shows: to.document };
  }),
  'work.before': async () => work.before(),
  'work.code': async ({ step }) => work.code(step),
  'work.films': async ({ round }) => {
    const v = work.view();
    if (v.round?.at !== round) return [];
    const paths = v.steps.flatMap((x) => x.kind === 'look' && x.what === 'film' && x.path ? [x.path] : []);
    return renders.taskFilms(paths).map(({ out, title, mode, phase, done, total, state, sequence }) => {
      const job = { id: sequence!.id, out, title, mode, phase, done, total, state };
      if (state !== 'done') return job;
      try { return { ...job, recording: mark(media.locate(out)) }; }
      catch { return { ...job, state: 'missing' }; }
    });
  },
  'work.look': async ({ step }) => work.look(step),
  'renders.list': async (i, who) => { const list = await renders.list(i);
    const l = { ...list, items: list.items.map((item) => {
      const recording = item.kind === 'film' || item.kind === 'reel' ? mark(join(ROOT, item.files[0].path)) : undefined;
      return recording ? { ...item, recording } : item;
    }) };
    return who.person ? withPictures(l) : l; },
  'renders.storage': async (_, who) => storage(who),
  'renders.clear': async (request, who) => storage(who, request),
  'renders.verify': async ({ path }, who) => {
    const full = media.locate(path), signal = who.signal ?? new AbortController().signal;
    const result = await checkManifest(full, signal);
    if (result.status !== 'verified') return result;
    const job = await renders.of(path);
    if (!job?.sequence || job.copy) return result;
    signal.throwIfAborted();
    const matches = (cut: Prepared) => {
      const current = inputsOf(cut);
      if (result.build) result.buildChanged = current.build !== result.build;
      return (result.build ? current.edit : current.digest) === result.input;
    };
    try { result.canCopy = matches(localCut(job)); }
    catch { result.canCopy = false; }
    try {
      const { id } = job.sequence, { base } = productions.read(id);
      const current = planSequence({ ...job.sequence, id, base, take: undefined });
      if (!result.canCopy) for (const { source } of current.view.mix.tracks)
        if ('take' in source) fetchAudio(ROOT, source);
      result.saved = matches(current) ? 'same' : 'different';
    } catch { result.saved = 'missing'; }
    return result;
  },
  'renders.recover': async ({ path, input }, who) => {
    media.locate(path);
    const job = await renders.of(path);
    if (!job) throw fail('film.missing', 'Open the original editable production file.');
    const cut = localCut(job);
    const source = inputsOf(cut);
    if (source.edit !== input && source.digest !== input) throw fail('film.changed', 'Check this film again before opening its saved cut.');
    const current = cut.material.saved;
    // The movie and its public sidecar never supply code or files. Only Studio's own job can be copied.
    delete current.cut.chosen;
    current.cut.title = `${current.cut.title.slice(0, 100)} · Export copy`;
    return filmResult(who, () => productions.install({ format: 1, current, takes: [] }), 'new');
  },
  'renders.open': async ({ path }) => {
    const full = media.locate(path), film = extname(path).toLowerCase() !== '.png', frames = join(ROOT, Film.folder(path), 'film.json');
    // Another format of the same film spares the wait for a copy.
    const plays = playsHere(path) ? path : ['.mp4', '.webm'].map((x) => path.slice(0, -extname(path).length) + x).find((p) => film && existsSync(join(ROOT, p)));
    const plan = film && existsSync(frames) ? (JSON.parse(readFileSync(frames, 'utf8')) as { plan: FilmPlan }).plan : null, from = plan ? ((await renders.of(path))?.first ?? 0) / plan.fps : 0;
    const cuts = plan?.document.shots.map((s) => ({ label: s.label ?? s.id, at: s.start - from })) ?? [];
    const manifest = !!film && existsSync(full + '.cues.json');
    if (!plan && manifest) {
      try {
        const { cues, fps } = JSON.parse(cueText(full) ?? '{}');
        if (Array.isArray(cues) && Number.isFinite(fps) && fps > 0) for (const c of cues.slice(0, 512)) {
          if (typeof c?.label === 'string' && Number.isSafeInteger(c.at)) cuts.push({ label: c.label, at: c.at / fps });
        }
      } catch { /* Older files and damaged cue sheets still play. */ }
    }
    let original: string | undefined;
    if (film && existsSync(full + '.mix.json')) {
      try {
        const { source } = JSON.parse(readFileSync(full + '.mix.json', 'utf8'));
        if (typeof source === 'string' && source.startsWith('out/') && media.locate(source) !== full) original = source;
      } catch { /* Missing originals do not prevent playback. */ }
    }
    return { path, original, manifest, address: media.address('file', plays ?? path), playable: !film || plays !== undefined, recording: mark(full), ...(await media.info(path)), ...(plan ? { scene: plan.document.name } : {}), cuts, made: film ? null : madeWith(full) };
  },
  'renders.play': async ({ path }) => { const done = await media.copy(path); return { done, ...(done === 1 ? { address: media.address('copy', path) } : {}) }; },
  'renders.reveal': async ({ path }) => { reveal(media.locate(path)); return { shown: path }; },
  'renders.stop': async ({ id }) => {
    const j = await jobFor(id);
    if (j.state !== 'running') throw fail('job.ended', 'this render has ended already');
    if (jobs.has(id)) { stopJob(jobs.get(id)!); return { stopping: id }; }
    if (j.kind !== 'film') throw fail('job.stop', 'only a film can be stopped');
    let there: HostState;
    try { there = JSON.parse(readFileSync(Renders.stateOf(ROOT, j), 'utf8')) as HostState; } catch { throw fail('job.host', 'the host of this film is gone'); }
    const reply = await call(there, 'job.cancel', { id });
    if (!reply.ok) throw new GenesisError(reply.diagnostics as never);
    return { stopping: id };
  },
  'renders.continue': async ({ id }, who) => {
    const j = await jobFor(id);
    if (j.kind !== 'film' || j.first === undefined || !j.codec) throw fail('job.continue', 'only a film can continue');
    if (j.state === 'running') throw fail('film.busy', 'this film is running');
    if (j.copy) throw fail('job.copy', `this film belongs to the copy of the project in ${j.copy}, whose code may differ`, 'continue it from there');
    if (j.sequence) return continueSequence(j, who);
    const out = inside(j.out), file = join(Film.folder(out), 'film.json');
    if (!existsSync(file)) throw fail('film.gone', 'the frames of this film and its plan are gone, so it cannot continue', 'take it off the list and render it again');
    const { plan } = JSON.parse(readFileSync(file, 'utf8')) as { plan: FilmPlan };
    return startFilm(plan, j.codec as Codec, j.first, j.first + j.total, out, 'person');
  },
  'renders.dismiss': async ({ id }) => { renders.dismiss(await jobFor(id)); return { dismissed: id }; },
  'render.frame': async (given, who) => {
    const from = await called(given, who), out = inside(given.out ?? `out/frames/${from.scene}-${stamp()}.png`), i = { ...given, ...(await sizeOf(given, 960, who)) };
    const entry = renders.begin({ kind: 'still', by: by(who), ...from, ...sizeAndLook(i), total: 1, time: i.time, ...(i.shot ? { shot: i.shot } : {}), out: shown(out) });
    return recorded(entry, async () => {
      const within = timeFor(i, who, LOOK_SECONDS.frame), r = await pixels({ ...base(i), depth: i.depth, transparent: i.transparent, time: i.time, ...(within ? { within } : {}) }, who, (p) => step(who, 'render.frame', given, percent(p))), screen = toScreen(r.rgba, i.depth), { width, height, samples } = r;
      const note = [r.note, within && i.mode === 'final' ? lessThan(i, r, within) : null].filter(Boolean).join('. ');
      writeFileSync(out, encodePng(width, height, r.rgba, { Software: 'Genesis Studio', Genesis: JSON.stringify({ ...i, width, height, ...(samples ? { samples } : {}), out: undefined }) }, { depth: i.depth, alpha: i.transparent }));
      return { path: relative(ROOT, out).replaceAll('\\', '/'), look: lookAt(out, width, height, i.transparent ? overBoard(width, height, screen) : screen, i.transparent), width, height, samples, seconds: +(r.ms / 1000).toFixed(2), ...spentIn([r]), ...(note ? { note } : {}) };
    });
  },
  'render.sheet': async (given, who) => {
    const from = await called(given, who), out = inside(given.out ?? `out/sheets/${from.scene}-${stamp()}.png`), i = { ...given, ...(await sizeOf(given, 480, who)) };
    type Tile = { label: string; request: Omit<PageRender, 'upload'> };
    const b = { ...base(i), time: i.time };
    const tiles: Tile[] = [
      ...(i.times ?? []).map((time): Tile => ({ label: `t=${time}`, request: { ...b, time } })),
      ...(i.shots ?? []).map((shot): Tile => ({ label: shot, request: { ...b, shot } })),
      ...(i.variations?.seeds ?? []).map((seed): Tile => ({ label: `seed ${seed}`, request: { ...b, variation: clean({ seed, amount: i.variations!.amount, nodes: i.variations!.nodes }) as NonNullable<PageRender['variation']> } })),
      ...(i.sweep?.values ?? []).map((v): Tile => ({ label: `${i.sweep!.param}=${String(v)}`, request: { ...b, edits: [...(i.edits ?? []), { op: 'set-param', node: i.sweep!.node, param: i.sweep!.param, value: v }] } })),
    ];
    if (tiles.length === 0 || tiles.length > 64) throw fail('sheet.size', `a sheet needs 1 to 64 pictures, got ${tiles.length}`, 'give times, shots, variations or sweep');
    const images: Buffer[] = [], legend: object[] = [], notes = new Set<string>(), within = timeFor(i, who, LOOK_SECONDS.sheet), drawn: PageRenderResult[] = [];
    const entry = renders.begin({ kind: 'sheet', by: by(who), ...from, ...sizeAndLook(i), total: tiles.length, time: i.time, out: shown(out) });
    return recorded(entry, async () => {
      for (const t of tiles) { const n = `picture ${images.length + 1} of ${tiles.length}`; step(who, 'render.sheet', given, n); const r = await pixels(within ? { ...t.request, within: within / tiles.length, ...(drawn[0] ? { width: drawn[0].width, height: drawn[0].height, keepSize: true } : {}) } : t.request, who, (p) => step(who, 'render.sheet', given, `${n}, ${percent(p)}`)); images.push(r.rgba); drawn.push(r); if (r.note) notes.add(r.note); legend.push({ index: legend.length, label: t.label, ...(r.variedParams ? { params: r.variedParams } : {}) }); entry.update({ done: images.length }); }
      const { width, height } = drawn[0], least = within && i.mode === 'final' ? lessThan(i, { width, height, samples: Math.min(...drawn.map((r) => r.samples)) }, within) : null;
      if (least) notes.add(least);
      const sheet = composeSheet(images, width, height, i.columns ?? Math.ceil(Math.sqrt(tiles.length)));
      writeFileSync(out, encodePng(sheet.width, sheet.height, sheet.rgba, { Software: 'Genesis Studio', Genesis: latin({ ...i, out: undefined, tiles: tiles.map((t) => t.label) }) }));
      return { path: relative(ROOT, out).replaceAll('\\', '/'), look: lookAt(out, sheet.width, sheet.height, sheet.rgba), width: sheet.width, height: sheet.height, order: 'left to right, top to bottom', tiles: legend, ...spentIn(drawn), ...(notes.size ? { note: [...notes].join('. ') } : {}) };
    });
  },
  'render.video': async (given, who) => {
    assertCodec(given.codec, given.transparent);
    const doc = (await ask('page.document', clean({ scene: given.scene, edits: given.edits }), who)) as SceneDocument, i = { ...given, ...(await sizeOf(given, 1280, who, doc)) };
    const fps = i.fps ?? doc.fps, first = Math.round(i.from * fps), last = Math.round((i.to ?? doc.duration) * fps);
    if (last <= first) throw fail('video.range', 'the range holds no frames');
    const out = inside(i.out ?? `out/video/${doc.name}-${stamp()}.${EXTENSION[i.codec]}`);
    const plan: FilmPlan = { document: doc, fps, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, bounces: i.bounces, mode: i.mode, ...(i.shot ? { shot: i.shot } : {}), ...(i.depth === 16 ? { depth: 16 } : {}), ...(i.transparent ? { transparent: true } : {}) };
    return startFilm(plan, i.codec, first, last, out, by(who), i.redoFrom);
  },
  'film.reel': async (i, who) => {
    const file = `reels/${i.name}.reel.json`, reel = readReel(join(ROOT, file)), clips = i.draft ? reel.clips.filter((c) => existsSync(resolve(ROOT, c.film))) : reel.clips;
    if (clips.length === 0) throw fail('reel.empty', `none of the films of ${file} is there yet`);
    const kinds = new Set<string>();
    for (const track of [i.sound ?? reel.sound, ...clips.map((c) => c.sound)]) {
      if (track === undefined) continue;
      const full = inside(track);
      if (existsSync(full) && existsSync(join(OWN_SOUND, digest(readFileSync(full))))) continue;
      // In the desktop app `out` is a link to the Renders folder of the person.
      if (!existsSync(full) || realpathSync(dirname(full)) !== folder(ROOT, 'takes')) throw fail('reel.sound', `the studio does not know where ${shown(full)} comes from, so it cannot say in the film whether it is a recording`, 'render the sound of a scene again with sound.render, or bring the WAV in with sound.import and use the recording it gives');
      kinds.add(approved(ROOT, basename(full)).kind);
    }
    const recording = kinds.size === 2 ? 'Imported and generated audio' : kinds.size ? [...kinds][0] + ' audio' : undefined;
    const out = inside(i.out ?? `out/reels/${i.name}.${EXTENSION[i.codec]}`), entry = renders.begin({ kind: 'reel', by: by(who), scene: i.name, title: i.name, width: 0, height: 0, samples: 0, mode: 'final', codec: i.codec, total: 1, out: shown(out) });
    const made = await recorded(entry, async () => ({ ...(await makeReel({ ...reel, clips, ...(i.sound === undefined ? {} : { sound: i.sound }) }, i.codec, out, ROOT, recording)), path: shown(out) }));
    const left = reel.clips.filter((c) => !clips.includes(c)).map((c) => `left out, because its film is not there yet: ${c.film}`);
    return { ...made, out: shown(made.out), cues: shown(made.cues), notes: [...left, ...made.notes] };
  },
  'model.list': async () => models.list(),
  'model.remove': async ({ id, anyway }) => { const r = models.remove(id, anyway, anyway ? [] : await openScenes()); windows.tell('models', null); return r; },
  'model.bring': async ({ path }, who) => {
    if (!who.person) work.mayChange();
    const files = withSecond((Array.isArray(path) ? path : [path]).map((p) => resolve(ROOT, p))).map((p) => own(p, /\.(glb|gltf|obj|stl|bin|mtl|png|jpe?g|webp)$/i, 'a file of a 3D model'));
    Models.roomFor(files.reduce((n, f) => n + statSync(f).size, 0));
    const r = await models.add(packFiles(files.map((f) => ({ name: basename(f), bytes: readFileSync(f) }))));
    windows.tell('models', null);
    return { ...r, step: { name: r.title, before: r.known } };
  },
  'model.import': async () => { throw fail('command.terminal', 'a model file comes in through the window or the command line, which read it with the rights of the person', 'genesis model.import --file <path>'); },
  'job.status': async ({ id }) => report(jobOf(id)),
  'job.pause': async ({ id }, who) => {
    const job = ownDelivery(id, who);
    if (job.state !== 'running' || job.stop) throw fail('job.ended', 'This job is no longer running.');
    stopJob(job, true);
    return report(job);
  },
  'job.resume': async ({ id }, who) => {
    const job = ownDelivery(id, who);
    if (job.state !== 'paused') throw fail('job.paused', 'Wait until the film has paused.');
    if (!who.person) work.mayChange();
    return continueSequence(await jobFor(id), who);
  },
  'job.cancel': async ({ id }) => { stopJob(jobOf(id)); return report(jobOf(id)); },
};
const sizeAndLook = (i: Size & { samples: number; mode: 'final' | 'preview' }): Size & { samples: number; mode: 'final' | 'preview' } => ({ width: i.width, height: i.height, samples: i.samples, mode: i.mode });
/** JSON for the text of a PNG, which knows only Latin-1. */
const latin = (o: object): string => JSON.stringify(o).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Starts a film, or goes on with the frames that an earlier run of the same film left. */
function startFilm(plan: FilmPlan, codec: Codec, first: number, last: number, out: string, who: 'person' | 'agent', redoFrom?: number): object {
  const film = Film.open(Film.folder(out), plan);
  try {
    const notes: string[] = [], doc = plan.document;
    if (redoFrom !== undefined) { const n = film.setAside(Math.round(redoFrom * plan.fps), stamp()); if (n) notes.push(`${n} finished frames from ${redoFrom} s on were set aside and are rendered again`); }
    const have = film.finished(first, last).length, room = film.room(last - first - have), id = randomBytes(4).toString('hex'), total = last - first;
    notes.push(`needs up to ${room.needed} for frames, ${room.free} are free`);
    const entry = renders.begin({ id, kind: 'film', by: who, scene: doc.name, title: doc.title, ...sizeAndLook(plan), first, fps: plan.fps, codec, ...(plan.shot ? { shot: plan.shot } : {}), done: have, total, out: shown(out), frames: shown(film.dir), notes });
    const job: Job = { id, state: 'running', done: have, total, out: shown(out), startedAt: Date.now(), msPerFrame: 0, stop: false, frames: shown(film.dir), reused: have, lostPages: 0, notes, entry };
    jobs.set(id, job);
    void produce(job, codec, film, first, last, out).catch((e: unknown) => { job.state = 'failed'; job.error = toDiagnostics(e); say('job failed', e); }).finally(() => {
      try { film.close(); } finally { entry.end(job.state === 'running' ? 'failed' : job.state, { done: job.done, notes: job.notes, ...(job.error ? { error: why(new GenesisError(job.error as never)) } : {}) }); }
    });
    return report(job);
  } catch (e) { film.close(); throw e; }
}
const jobOf = (id: string): Job => { const j = jobs.get(id); if (!j) throw fail('job.unknown', `there is no job ${id}`); return j; };
const report = (j: Job): object => ({ id: j.id, state: j.state,
  ...(j.entry.record.phase ? { phase: j.entry.record.phase, ahead: j.entry.record.ahead } : {}), done: j.done, total: j.total, out: j.out, secondsPerFrame: +(j.msPerFrame / 1000).toFixed(2), secondsLeft: Math.round((j.msPerFrame * (j.total - j.done)) / 1000), frames: j.frames, ...(j.reused ? { reused: j.reused } : {}), ...(j.lostPages ? { lostPages: j.lostPages } : {}), notes: j.notes, ...(j.error ? { error: j.error } : {}) });

const codeOf = (e: unknown): string => (e instanceof GenesisError ? e.diagnostics[0]?.code ?? '' : '');
const machine = (): FilmMachine => {
  const g = (gpuInfo ?? {}) as { vendor?: string; architecture?: string; driver?: string; browser?: string };
  return { source: FROZEN ? frozenSource : sourceHash(ROOT), browser: g.browser ?? '', gpu: [g.vendor, g.architecture].filter(Boolean).join(' '), driver: g.driver ?? '' };
};
const LOST_IN_A_ROW = 3;
/** A film goes on by itself, whatever the one who started it does meanwhile. */
const FILMS: Caller = { person: false, agent: 'film' };


function planSequence(i: Delivery): Prepared {
  const sources = productions.material(i.id, i.base, i.take);
  return prepare(ROOT, sources, i, FROZEN ? frozenSource : sourceHash(ROOT, true));
}
let shutting = false, draining = false;
const finishing = new Set<Promise<void>>();
const deliveries = new DeliveryQueue();
const ownDelivery = (id: string, who: Caller): Job => {
  const job = jobOf(id);
  if (!job.controller || (!who.person && job.owner !== who.agent))
    throw fail('job.owner', 'Only a film in your own queue can be paused or resumed.');
  return job;
};
function continueSequence(j: RenderJob, who: Caller): object {
  if (!j.sequence || j.copy || j.state === 'running' || j.state === 'done' || j.dismissed)
    throw fail('job.continue', 'Only an unfinished local film can continue.');
  if (!who.person) { launcher.still(who.agent); work.mayChange(); }
  const next = renders.continueWith(j, (from) =>
    startSequence(restoreCut(ROOT, from, deliver.parse(j.sequence), productions, engineForFilm()), who, from));
  if (!next) throw fail('job.continued', 'This film has been resumed or removed from the list.');
  return next;
}
let clearing = false;
async function storage(who: Caller, request?: { stamp: string; final: boolean }) {
  if (clearing) throw fail('film.storage', 'Wait for Studio to finish clearing the cached pictures.');
  if (request) clearing = true;
  try {
    const known = new Map<string, string[]>();
    let blocked: string | undefined;
    const keep = (): Set<string> => {
      const jobs = renders.jobs([], []).filter((j) => !j.copy), keys = new Set<string>();
      const replaced = new Set(jobs.map((j) => j.resumedFrom));
      for (const j of jobs) {
        if (!j.sequence || j.dismissed || j.state === 'done' || replaced.has(j.id)) continue;
        if (j.state === 'running') {
          blocked = 'Finish or pause the current queue before clearing pictures.';
          if (request) throw fail('film.inuse', blocked);
        }
        if ((j.state === 'cancelled' || j.state === 'failed') && Date.now() - (j.endedAt ?? j.startedAt) >= 7 * 86400000) continue;
        if (!known.has(j.id)) {
          try {
            const options = deliver.parse(j.sequence);
            known.set(j.id, protectedPictures(ROOT, j.id, options) ??
              [...restoreCut(ROOT, j.id, options, productions, engineForFilm()).groups.keys()]);
          } catch {
            blocked = `Sizes include pictures that may belong to “${j.title}”. Restore its sources to clear safely.`;
            if (request) throw fail('film.cache', blocked);
            continue;
          }
        }
        for (const key of known.get(j.id)!) keys.add(key);
      }
      return keys;
    };
    const usage = await frameStorage(ROOT, keep, who.signal ?? new AbortController().signal, request);
    return { ...usage, blocked };
  } finally {
    if (request) { clearing = false; windows.tell('storage', null); }
  }
}

function localCut(j: RenderJob): Prepared {
  if (j.copy || !j.sequence || j.state !== 'done') throw fail('film.missing', 'The original completed export is missing.');
  const prepared = restoreCut(ROOT, j.id, deliver.parse(j.sequence), productions, engineForFilm(), 'edit');
  for (const { source } of prepared.view.mix.tracks) if ('take' in source) fetchAudio(ROOT, source);
  return prepared;
}
const engineForFilm = (): string => FROZEN ? frozenSource : sourceHash(ROOT, true);
const space = (bytes: number) => `${(bytes / 2 ** 30).toFixed(2)} GB`;
function checkSpace({ storage: s }: Prepared['status']): void {
  if (!s.fits) throw fail('film.disk', `Allow ${space(s.cache + s.output)} plus ${space(s.reserve)} free. This drive has ${space(s.free)}.`,
    'Free space on the Renders drive or choose a smaller size. Finished frames stay available.');
}

function startSequence(prepared: Prepared, who: Caller, resumedFrom?: string): object {
  if (clearing) throw fail('film.storage', 'Wait for Studio to finish clearing the cached pictures.');
  if (shutting) throw fail('job.quitting', 'Studio is closing. Open it again to export this film.');
  const { status, view, options } = prepared, { width, height, total, outputFrames } = status;
  checkSpace(status);
  const { mode, samples, codec } = options, id = randomBytes(6).toString('hex');
  const out = inside(`out/films/${options.id}-${stamp()}-${id}.${EXTENSION[codec]}`);
  saveCut(ROOT, id, prepared);
  const controller = new AbortController();
  const notes = [`${outputFrames} output frames from ${view.timing.clips.length} clips.`];
  const entry = renders.begin({ id, kind: 'film', by: by(who), scene: options.id, title: view.title, sequence: options, ...(resumedFrom ? { resumedFrom } : {}),
    width, height, samples, mode, first: 0, fps: view.fps, codec, done: status.ready, total, out: shown(out), notes });
  const job: Job = { id, state: 'running', done: status.ready, total, out: shown(out), startedAt: Date.now(), msPerFrame: 0, stop: false,
    frames: 'out/.sequence', reused: status.ready, lostPages: 0, notes, entry, controller, ...(!who.person ? { owner: who.agent } : {}) };
  jobs.set(id, job);
  enqueue(job, controller.signal, options, out, !!who.once?.includes('film'));
  return report(job);
}

/** Keep only the ticket in memory. Load the frozen cut and count frames again when the preceding job releases them. */
function enqueue(job: Job, signal: AbortSignal, options: Delivery, out: string, once: boolean): void {
  const { entry, notes } = job;
  const check = () => {
    signal.throwIfAborted();
    if (job.owner) {
      launcher.still(job.owner);
      work.mayChange();
      if (!once) settings.check(['film']);
    }
  };
  const done = deliveries.run(signal, (ahead) => entry.stage(ahead ? 'queued' : 'checking', ahead), async () => {
    check();
    const cut = restoreCut(ROOT, job.id, options, productions, engineForFilm());
    checkSpace(cut.status);
    await deliverCut(job, cut, signal, check, out);
  }).catch((e: unknown) => {
    if (signal.aborted) {
      job.state = job.pause ? 'paused' : 'cancelled';
      notes.push(job.pause ? 'Paused. Continue from Renders.' : 'Stopped. The finished frames can be used again.');
    } else {
      job.state = 'failed';
      job.error = toDiagnostics(e).map((d) => ({ ...d, message: withoutPaths(d.message, []) || 'The film could not finish.', ...(d.hint ? { hint: withoutPaths(d.hint, []) } : {}) }));
      say('sequence failed', e);
    }
  }).finally(() => {
    finishing.delete(done);
    entry.end(job.state === 'running' ? 'failed' : job.state, { done: job.done, notes, ...(job.error ? { error: why(new GenesisError(job.error as never)) } : {}) });
    windows.tell('rendered', options.id);
  });
  finishing.add(done);
}

async function deliverCut(job: Job, prepared: Prepared, signal: AbortSignal, check: () => void, out: string): Promise<void> {
  const { groups, options, status } = prepared, { notes, entry } = job;
  const films = new Map<string, Film>();
  const validate = (): void => {
    check();
    if (!FROZEN) validateCut(prepared, engineForFilm());
  };
  let audio: string | null = null;
  try {
    let have = 0;
    for (const g of groups.values()) {
      const film = Film.open(g.dir, g.plan);
      films.set(g.key, film);
      const damaged = await film.inspectCache(signal);
      if (damaged.length) notes.push(`${g.plan.shot} · damaged source frames to draw again if used: ${spans(damaged)}`);
      for (const { from, end } of usedFrames(g.clips)) have += film.finished(from, end).length;
    }
    checkSpace({ ...status, storage: allowance({ ...status, ready: have }, options, prepared.status.storage.free) });
    const room = films.values().next().value!.room(status.total - have);
    notes.push(`${have} of ${status.total} source frames ready.`, `Frames need up to ${room.needed}. ${room.free} free.`);
    job.done = job.reused = have;
    entry.update({ done: have, notes });
    if (options.sound && soundtrack(prepared.material).some((t) => !t.mute && t.at < status.outputFrames)) {
      audio = join(folder(ROOT, 'scratch'), job.id + '.wav');
      entry.stage('mixing');
    }
    const mix = audio && await makeMix(ROOT, prepared.material, prepared.engine, audio, signal);
    check();
    if (mix) {
      notes.push(`Sound at ${mix.loudness} LUFS, peak ${mix.peak} dBFS.${mix.recording ? ' ' + mix.recording + '.' : ''}`, ...mix.warnings);
      if (mix.attenuation) notes.push(`Lowered the master by ${mix.attenuation} dB to protect peaks.`);
      entry.update({ notes });
    }
    entry.stage('drawing');
    for (const g of groups.values()) {
      const film = films.get(g.key)!;
      for (const { from, end } of usedFrames(g.clips)) {
        check();
        await drawFrames(job, film, from, end, validate);
      }
    }
    validate(); entry.stage('encoding');
    await assemble(prepared, films, out, signal, mix && audio ? { file: audio, report: mix } : undefined, validate);
    job.state = 'done';
  } finally {
    await Promise.allSettled([...films.values()].map(async (film) => { try { await film.settled(); } finally { film.close(); } }));
    if (audio) { try { rmSync(audio, { force: true }); } catch { notes.push('The temporary sound file is still in use.'); } }
  }
}

/**
 * Renders the frames that are missing and makes the video from all of them. Before it adds to frames of an earlier run,
 * or goes on in a new page, it renders finished ones again. They must come out the same to the last bit, so that a film
 * can never change its look or jump in the middle.
 */
async function drawFrames(job: Job, film: Film, first: number, last: number, validate?: () => void): Promise<void> {
  const { plan } = film, doc = plan.document;
  const draw = async (frame: number): Promise<Buffer> => (await pixels(clean({ shot: plan.shot, width: plan.width, height: plan.height, samples: plan.samples, denoise: plan.denoise, bounces: plan.bounces, mode: plan.mode, depth: plan.depth ?? 8, transparent: plan.transparent ?? false, document: doc, time: frame / plan.fps }) as Omit<PageRender, 'upload'>, FILMS)).rgba;
  let entry = null as FilmRun | null, before = film.lastRun?.machine, inARow = 0;
  /** The page that has shown that it draws this film as before. Any other page has to show it first. */
  let proved: WebSocket | null = null;
  const prove = async (next: number): Promise<void> => {
    const stateful = await simulated(doc); // also starts the page, whose versions are needed next
    validate?.();
    const all = film.references(first, last), now = machine();
    // The neighbour shows a simulation that went another way. With other code or another driver, more of the film is asked.
    const near = all.filter((f) => f < next).at(-1) ?? all[0];
    const again = near === undefined ? [] : before && JSON.stringify(before) === JSON.stringify(now) ? [near] : [...new Set([all[0], all[all.length >> 1], near])].sort((x, y) => x - y);
    for (const f of again) {
      const d = await film.compare(f, await draw(f));
      if (!d) continue;
      const cut = doc.shots.findLast((s) => s.start * plan.fps <= next)?.start ?? 0;
      throw fail('film.differs', `${d}. Likely reason: ${reasons(before, now, stateful)}`, stateful && f === near ? `--redoFrom ${cut} starts again at the last cut, where a jump cannot be seen. The old frames are set aside` : 'go back to the code and browser of the first run, or start a new film with another --out. The finished frames stay');
    }
    if (again.length) job.notes.push(`frames rendered again and identical: ${spans(again)}${before && before.source !== now.source ? ', although the source changed' : ''}`);
    entry ??= film.begin(now, again);
    before = now; proved = page;
  };
  for (let f = first; f < last && !job.stop;) {
    if (film.has(f)) { f++; continue; }
    const began = Date.now();
    try {
      if (!proved || proved !== page) await prove(f);
      const rgba = await draw(f);
      if (proved !== page) continue;
      await film.put(f, rgba);
    } catch (e) {
      if (!['page.closed', 'page.timeout', 'page.broken'].includes(codeOf(e)) || ++inARow > LOST_IN_A_ROW) throw e;
      job.lostPages++; proved = null;
      if (entry) entry.lostPages++;
      say(`render page lost at frame ${f}, try ${inARow} of ${LOST_IN_A_ROW}`);
      await film.settled();
      await new Promise((r) => setTimeout(r, 2000 * inARow));
      touch(); continue;
    }
    inARow = 0; f++; job.done++;
    if (entry) entry.rendered++;
    const ms = Date.now() - began;
    // The first frame of a run also waits for the page and its programs, so it says nothing about the others.
    if (job.done - job.reused > 1) job.msPerFrame = job.msPerFrame ? job.msPerFrame * 0.9 + ms * 0.1 : ms;
    job.entry.update({ done: job.done, msPerFrame: job.msPerFrame });
    touch();
  }
  await film.settled();
}

async function produce(job: Job, codec: Codec, film: Film, first: number, last: number, out: string): Promise<void> {
  await drawFrames(job, film, first, last);
  let count = 0;
  while (first + count < last && film.has(first + count)) count++;
  if (count === 0) { job.state = 'cancelled'; job.notes.push('no frame was finished, so there is no video'); return; }
  await encodeFilm(film, first, count, codec, out);
  job.state = count === last - first ? 'done' : 'cancelled';
  if (job.state === 'cancelled') job.notes.push(`the video holds the first ${count} frames. Run the same command with --out ${job.out} to continue`);
}
const simulated = async (doc: SceneDocument): Promise<boolean> => {
  const list = (await ask('generators.list', {}, FILMS)) as { id: string; temporal?: string }[];
  return doc.nodes.some((n) => list.find((g) => g.id === n.generator.split('@')[0])?.temporal === 'stateful');
};

const run = (method: string, params: unknown, who: Caller): Promise<RpcResult> => acting.run(who, () => obey(method, params, who));
async function obey(method: string, params: unknown, who: Caller): Promise<RpcResult> {
  try {
    still();
    if (shutting && !['host.status', 'host.stop', 'job.status'].includes(method))
      throw fail('host.closing', 'Studio is closing. Wait until it has stopped and try again.');
    if (!Object.hasOwn(commands, method)) throw fail('command.unknown', `there is no command "${method}"`, `commands: ${Object.keys(commands).join(', ')}`);
    const spec = commands[method as CommandName];
    if ('by' in spec && !who.person) throw fail('command.person', `${method} is for the person at the studio window`, method === 'settings.set' ? 'the person changes this in the view App settings' : 'ask the person to do it there. A command in a terminal counts as an agent');
    const parsed = spec.input.safeParse(params ?? {});
    if (!parsed.success) throw new GenesisError(parsed.error.issues.map((x) => ({ severity: 'error' as const, code: 'command.input', message: x.message, path: x.path.join('.') })));
    // Here and nowhere else, so it holds for the command line, for MCP and for whatever comes next.
    if (!who.person) {
      const needs = needsOf(method, parsed.data);
      // What a started agent never has stays closed. The person gets no question about it.
      if (who.interactive && needs.length && forStarted(method, spec)) {
        const view = settings.view(), off = needs.filter((p) => !view.agents[p]);
        const active = launcher.state().run, seat = windows.seatOf(who.agent);
        const window = seat && windows.idOf(seat), round = work.view().round;
        if (off.length && !view.problem && window && active?.state === 'running' && active.agent === who.agent &&
            (!round || window === round.window)) {
          work.mayChange();
          const signal = AbortSignal.any([AbortSignal.timeout(120000), ...(who.signal ? [who.signal] : [])]);
          const allow = await questions.ask(window, who.agent, method, parsed.data, off, signal, () => windows.tell('permission', null));
          still();
          if (!allow || signal.aborted || work.view().round?.at !== round?.at || windows.seatOf(who.agent) !== windows.byId(window) || !windows.byId(window) || settings.view().problem)
            throw fail('agent.declined', 'Permission not granted. Continue without this action.');
          work.mayChange();
          if (allow === true) who.once = off;
        }
      }
      settings.check(needs.filter((p) => !who.once?.includes(p)));
    }
    const go = async (): Promise<unknown> => { still(); return spec.on === 'host' ? (handlers as Record<string, (i: unknown, who: Caller) => Promise<unknown>>)[method](parsed.data, who) : ask(method, parsed.data, who); };
    // What an agent does in a window goes over the desk, which holds it back during a pause and writes it down.
    const result = who.person || !work.minds(method) ? await go() : await work.around(method, parsed.data as Record<string, unknown>, who.agent, await deskFor(method, who), go);
    if (Object.hasOwn(FILES, method)) delete (result as { step?: unknown }).step; // only for the round
    return { ok: true, result: await withNews(method, result, who) };
  } catch (e) { return { ok: false, diagnostics: toDiagnostics(e) }; }
}

// ---------------------------------------------------------------- http
/**
 * Generators and scenes run in the page of the studio, and somebody else may have written them. So the page talks to this host only, loads
 * code from nowhere else, and no other site shows it in a frame. The trial of a draft inherits these rules and has narrower ones of its own.
 */
const POLICY = [`connect-src 'self' ws://127.0.0.1:${port} data: blob:`, "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", "worker-src 'self' blob:", "img-src 'self' data: blob:", "media-src 'self' data: blob:", "font-src 'self' data:", `frame-src http://*.localhost:${port}`, "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
/** A browser says when another site caused a request, also where it names no origin, as for a picture. Only the page itself may be opened from elsewhere. The command line says nothing here, and shows the token. */
const fromElsewhere = (q: IncomingMessage): boolean => { const site = q.headers['sec-fetch-site']; return site !== undefined && site !== 'same-origin' && site !== 'none' && !(q.method === 'GET' && q.url === '/' && q.headers['sec-fetch-mode'] === 'navigate' && q.headers['sec-fetch-dest'] === 'document'); };
const sameToken = (given: string | null | undefined): boolean => sameSecret(given, token);
const read = async (q: IncomingMessage, limit: number): Promise<Buffer> => {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of q) { size += (c as Buffer).length; if (size > limit) throw fail('http.too-large', 'request body is too large'); parts.push(c as Buffer); }
  return Buffer.concat(parts);
};
/** Names are not checked, because they only keep honest agents apart. */
const callerOf = (q: IncomingMessage): Caller => {
  const window = windows.holder(q.headers['x-genesis-window']), agent = q.headers['x-genesis-agent'];
  return window ? { person: true, window } : { person: false, agent: typeof agent === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(agent) ? agent : 'agent' };
};
async function handle(q: IncomingMessage, r: ServerResponse): Promise<void> {
  const send = (status: number, body: unknown): void => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(body)); };
  try {
    // The origins of sketches come first and never fall through to anything below. A frozen host has no editor, so it has no sketches.
    if (isSketch(q.headers.host, port) && !FROZEN) { await serveSketch(q, r, origin); return; }
    if (q.headers.host !== `127.0.0.1:${port}` || (q.headers.origin !== undefined && q.headers.origin !== origin) || fromElsewhere(q)) { send(403, { error: 'wrong host or origin' }); return; }
    const url = new URL(q.url ?? '/', origin);
    if (!url.pathname.startsWith('/genesis/')) {
      // Vite would start an editor on this computer for anybody who asks.
      if (/^\/+__open-in-editor/i.test(decodeURI(url.pathname))) { send(404, { error: 'not found' }); return; }
      // The address of the studio holds the token.
      r.setHeader('content-security-policy', POLICY); r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('x-content-type-options', 'nosniff');
      servePage(q, r); return;
    }
    if (url.pathname.startsWith('/genesis/media/')) { await media.serve(q, r); return; }
    if (!sameToken(q.headers.authorization?.replace(/^Bearer /, ''))) { send(401, { error: 'missing or wrong token' }); return; }
    touch();
    if (url.pathname === '/genesis/ping') { send(200, { ok: true }); return; }
    if (q.method === 'POST' && url.pathname.startsWith('/genesis/upload/')) {
      const deliver = uploads.get(url.pathname.slice(16));
      const body = await read(q, 512 << 20);
      if (!deliver) { send(404, { error: 'nobody waits for this upload' }); return; }
      deliver(body); send(200, { ok: true }); return;
    }
    // Permit in-flight frame uploads above. All RPC work passes the same closing check in obey.
    if (shutting && q.method === 'POST' && url.pathname !== '/genesis/rpc') {
      send(503, { error: 'Studio is closing. Try again after it stops.' }); return;
    }
    // The bytes of a model, never a path to one, so the host reads no file for anybody.
    if (q.method === 'POST' && url.pathname === '/genesis/recording') {
      const who = callerOf(q);
      studioId(who);
      const data = await read(q, 116000000);
      studioId(who);
      send(200, { ok: true, result: saveTake(ROOT, data) });
      return;
    }
    if (q.method === 'POST' && url.pathname === '/genesis/models') { if (!callerOf(q).person) settings.check(needsOf('model.bring', {})); Models.roomFor(Number(q.headers['content-length'])); const r = await models.add(await read(q, Models.LIMIT)); windows.tell('models', null); touch(); send(200, { ok: true, result: r }); return; }
    if (q.method === 'GET' && url.pathname.startsWith('/genesis/models/')) {
      const model = models.read(url.pathname.slice(16));
      if (!model) { send(404, { error: 'the project has no such model' }); return; }
      r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(model); return;
    }
    // Pictures that the person shows to an agent. Only a window brings them in or loads one from the web.
    if (url.pathname.startsWith('/genesis/shown')) {
      if (!callerOf(q).person) throw fail('command.person', 'only the person at the studio window shows a picture');
      if (q.method === 'POST' && url.pathname === '/genesis/shown') { const r = pictures.add(await read(q, Shown.LIMIT)); pictures.sweep(named()); send(200, { ok: true, result: r }); return; }
      const found = q.method === 'POST' && url.pathname === '/genesis/shown/link' ? { bytes: await loadLink(String(await read(q, 8 << 10))), type: 'application/octet-stream' } : q.method === 'GET' ? pictures.read(url.pathname.slice(15)) : null;
      if (!found) { send(404, { error: 'this picture is gone' }); return; }
      r.writeHead(200, { 'content-type': found.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(found.bytes); return;
    }
    // A project file from somebody else. It is read and shown to the person, and nothing of it is written or run before the answer.
    if (q.method === 'POST' && url.pathname === '/genesis/projects') { const by = shareWindow(callerOf(q)); Share.roomFor(Number(q.headers['content-length'])); const r = await share.offer(await read(q, Share.LIMIT), by); touch(); send(200, { ok: true, result: r }); return; }
    if ((q.method === 'POST' || q.method === 'GET') && url.pathname.startsWith('/genesis/productions/')) {
      const who = callerOf(q);
      shareWindow(who);
      const choice = q.method === 'POST' ? packageChoice.safeParse(JSON.parse(String(await read(q, 32 << 10)))) : undefined;
      if (choice && !choice.success) throw fail('share.takes', 'Choose takes of this film.');
      const file = share.packProduction(url.pathname.slice('/genesis/productions/'.length), choice?.data?.takes,
        await installedGenerators(who), choice?.data?.review, choice?.data?.base);
      r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(file); return;
    }
    if (q.method === 'GET' && url.pathname.startsWith('/genesis/projects/')) {
      shareWindow(callerOf(q)); // An agent gives nothing away.
      const file = share.pack(url.pathname.slice(18));
      r.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(file); return;
    }
    if (q.method === 'POST' && url.pathname === '/genesis/web') {
      shareWindow(callerOf(q));
      const { scene, start, still } = webAsk.parse(JSON.parse(String(await read(q, 16 << 20))));
      const result = await pageOf(scene as unknown as SceneDocument, start, still); touch(); send(200, { ok: true, result }); return;
    }
    if (q.method === 'POST' && url.pathname === '/genesis/rpc' && q.headers['content-type'] === 'application/json') {
      const { method, params, interactive } = JSON.parse(String(await read(q, 16 << 20))) as { method: string; params: unknown; interactive?: boolean };
      const caller = callerOf(q);
      if (interactive === true || method === 'renders.storage' || method === 'renders.clear' || method === 'renders.verify' || method === 'work.wait' || method === 'mix.render' || method === 'sound.store' || method === 'sound.remix') {
        const controller = new AbortController();
        r.once('close', () => controller.abort());
        if (r.destroyed) return;
        const reply = await run(method, params, { ...caller, interactive: interactive === true, signal: controller.signal });
        if (!r.destroyed) send(200, reply);
      } else send(200, await run(method, params, caller));
      touch(); return;
    }
    send(404, { error: 'not found' });
  } catch (e) { if (!r.headersSent) send(500, { ok: false, diagnostics: toDiagnostics(e) }); }
}

// ---------------------------------------------------------------- lifetime
let lastUse = Date.now();
function touch(): void { lastUse = Date.now(); }
async function shutdown(): Promise<void> {
  if (draining) return;
  draining = shutting = true;
  // Request a pause before stopping the agent that submitted a film. Give the worker
  // time to reap the encoder, release frame locks and persist the last progress.
  for (const j of jobs.values()) if (j.controller) stopJob(j, true);
  launcher.stop();
  if (finishing.size) await Promise.race([Promise.allSettled(finishing), new Promise((ok) => setTimeout(ok, 6_000))]);
  chrome?.kill();
  stopChecker();
  if (readState()?.pid === process.pid) rmSync(STATE_FILE, { force: true });
  process.exit(0);
}
setInterval(() => { if (windows.size > 0 || launcher.running) touch(); if (Date.now() - lastUse > IDLE_MS && ![...jobs.values()].some((j) => j.state === 'running')) { say('idle, stopping'); shutdown(); } }, 60_000);
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (e) => say('unhandled', e));

mkdirSync(STATE_DIR, { recursive: true });
writeFileSync(PORT_FILE, String(port));
writeFileSync(STATE_FILE, JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 });
say(`Genesis host ready at ${origin}/`);
// Packaging walks the imports only. Terminating its temporary host on Windows
// would otherwise strand a browser holding the staging folder open.
if (process.env['GENESIS_PREPARE_ONLY'] !== '1') ensureChrome();
