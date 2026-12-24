import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { build, createServer as createVite, type Plugin } from 'vite';
import { WebSocketServer, type WebSocket } from 'ws';
import { GenesisError, toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { FROZEN, ROOT, STATE_DIR, STATE_FILE } from './client.ts';
import { assertCodec, encodeFilm, EXTENSION, Film, reasons, sourceHash, spans, type FilmMachine, type FilmPlan, type FilmRun, fitSize } from './film.ts';
import { makeReel, readReel } from './reel.ts';
import { composeSheet, encodePng, LOOK, overBoard, shrink, toScreen } from './png.ts';
import { Projects } from './project.ts';
import { isSketch, serveSketch } from './sketch.ts';
import { isSoundPath, runSound, SoundDesk } from './sound.ts';
import { bundleTrial, checkSource, listSource, locate, readSource, stopChecker, writeSource } from './source.ts';
import { commands, type CommandInput, type CommandName, type PageRender, type PageRenderResult, type RpcResult } from './protocol.ts';
import { sameSecret, Windows } from './windows.ts';

/**
 * Render host. Serves the studio, keeps a warm headless Chrome on the real GPU and exposes one RPC endpoint.
 * Bound to 127.0.0.1, guarded by a token made at launch and by exact Host and Origin checks.
 */
const token = randomBytes(32).toString('hex');
const IDLE_MS = 30 * 60_000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const say = (...a: unknown[]): void => console.log(new Date().toISOString(), ...a);

const http = createServer((q, r) => void handle(q, r));
http.listen(Number(process.env['GENESIS_PORT'] ?? 0), '127.0.0.1');
await once(http, 'listening');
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
/** An open studio window owns the open scene. Agents then edit what the person sees, while renders stay in the headless page. */
let studio: WebSocket | null = null;
const windows = new Windows();
let waiting: { yes: (ws: WebSocket) => void; no: (e: GenesisError) => void }[] = [];
/** Set while the render page sits there without having started. It belongs to the socket of that page and goes with it. */
let broken: { ws: WebSocket; error: GenesisError } | null = null;
const pageBroken = (given: unknown): GenesisError => {
  const f = (typeof given === 'object' && given !== null ? given : {}) as { message?: unknown; where?: unknown }, text = (x: unknown, n: number): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, n) : '');
  const where = text(f.where, 200);
  return fail('page.broken', `the render page cannot start: ${where ? `${where}: ` : ''}${text(f.message, 600) || 'no reason given'}`, FROZEN ? 'a frozen host keeps the source it started with. Repair the file, stop this host and start it again' : 'repair the file and save it. The page then starts again on its own');
};
let gpuInfo: unknown = null;
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
const uploads = new Map<string, (b: Buffer) => void>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 << 20 });

http.on('upgrade', (q, socket, head) => {
  if (q.headers.host !== `127.0.0.1:${port}`) { socket.destroy(); return; }
  const url = new URL(q.url ?? '/', origin);
  if (url.pathname !== '/genesis/bridge') return; // Vite's own socket
  if (q.headers.host !== `127.0.0.1:${port}` || q.headers.origin !== origin || !sameToken(url.searchParams.get('token'))) { socket.destroy(); return; }
  wss.handleUpgrade(q, socket, head, (ws) => {
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as { ready?: unknown; log?: string; failed?: unknown; id?: string; reply?: RpcResult };
      if (m.log) say('[page]', m.log);
      if (m.ready && url.searchParams.get('role') === 'studio') { studio = ws; windows.open(ws); say('studio connected'); } else if (m.ready) {
        gpuInfo = m.ready; page = ws; broken = null;
        say('page ready', JSON.stringify(m.ready).slice(0, 200));
        waiting.forEach((f) => f.yes(ws)); waiting = [];
      }
      if (m.failed && !page) {
        broken = { ws, error: pageBroken(m.failed) };
        say('page broken', broken.error.message);
        for (const f of waiting) f.no(broken.error);
        waiting = [];
      }
      if (m.id && m.reply) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.reply.ok) p?.resolve(m.reply.result); else p?.reject(new GenesisError(m.reply.diagnostics as never));
      }
    });
    ws.on('close', () => {
      windows.close(ws);
      if (studio === ws) { studio = null; say('studio closed'); }
      if (broken?.ws === ws) broken = null;
      if (page !== ws) return;
      page = null;
      for (const p of pending.values()) p.reject(fail('page.closed', 'the render page went away during the call', 'source changed or the GPU was lost. Try again'));
      pending.clear();
    });
  });
});
async function ask(method: string, params: unknown): Promise<unknown> {
  const wantsOpenScene = (method.startsWith('scene.') || method === 'page.document') && (method === 'scene.open' || !(params as { scene?: string }).scene);
  if (!(studio && wantsOpenScene)) ensureChrome();
  if (broken && !(wantsOpenScene && studio)) throw broken.error;
  const ws = (wantsOpenScene ? studio : null) ?? page ?? (await Promise.race([
    new Promise<WebSocket>((yes, no) => waiting.push({ yes, no })),
    new Promise<never>((_, no) => setTimeout(() => no(fail('page.timeout', 'the render page did not start within 60 s', `see ${join(STATE_DIR, 'host.log')}`)), 60_000)),
  ]));
  const id = randomBytes(8).toString('hex');
  return new Promise((ok, no) => { pending.set(id, { resolve: ok, reject: no }); ws.send(JSON.stringify({ id, method, params })); });
}
async function pixels(given: Omit<PageRender, 'upload'>): Promise<PageRenderResult & { rgba: Buffer }> {
  // The headless page does not know the scene that is open in the studio, so it travels with the request.
  const request = studio && !given.scene && !given.document ? { ...given, document: (await ask('scene.get', {})) as SceneDocument } : given;
  const upload = randomBytes(16).toString('hex');
  const body = new Promise<Buffer>((r) => uploads.set(upload, r));
  try { const result = (await ask('page.render', { ...request, upload })) as PageRenderResult; return { ...result, rgba: sized(await body, given) }; } finally { uploads.delete(upload); }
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
  chrome.on('exit', (code) => { say('chrome exited', code); page = null; broken = null; });
}

// ---------------------------------------------------------------- commands
interface Job {
  id: string; state: 'running' | 'done' | 'failed' | 'cancelled'; done: number; total: number; out: string; startedAt: number; msPerFrame: number; error?: unknown; stop: boolean;
  /** Folder of the finished frames, and what the job has to say about them. */
  frames: string; reused: number; lostPages: number; notes: string[];
}
const jobs = new Map<string, Job>();
const inside = (path: string): string => {
  const full = isAbsolute(path) ? path : resolve(ROOT, path), rel = relative(ROOT, full);
  if (rel.startsWith('..') || isAbsolute(rel)) throw fail('path.outside', `${path} is outside the project`, 'write under out/');
  mkdirSync(dirname(full), { recursive: true });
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
async function sizeOf(i: { scene?: string | undefined; edits?: unknown[] | undefined; width?: number | undefined; height?: number | undefined }, long: number, doc?: SceneDocument): Promise<Size> {
  if (i.width !== undefined && i.height !== undefined) return { width: i.width, height: i.height };
  const { aspect } = doc ?? ((await ask('page.document', clean({ scene: i.scene, edits: i.edits }))) as SceneDocument);
  return fitSize(aspect, long, i.width, i.height);
}
const base = (i: (CommandInput<'render.frame'> | CommandInput<'render.sheet'> | CommandInput<'render.video'>) & Size): Omit<PageRender, 'upload' | 'time'> =>
  clean({ scene: i.scene, edits: i.edits, shot: i.shot, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, bounces: i.bounces, mode: i.mode }) as Omit<PageRender, 'upload' | 'time'>;

const projects = new Projects();
const sound = new SoundDesk(join(STATE_DIR, 'sound'), {
  run: runSound, check: checkSource, changed: (scene) => windows.tell('sound', scene),
  open: async () => (studio ? ((await ask('scene.get', {})) as SceneDocument) : null),
});
/** `person` is true for calls from a studio window. */
const handlers: { [N in CommandName as (typeof commands)[N]['on'] extends 'host' ? N : never]: (input: CommandInput<N>, person: boolean) => Promise<unknown> } = {
  'host.status': async () => ({ origin, frozen: FROZEN, pid: process.pid, pageReady: page !== null, gpu: gpuInfo, studio: `${origin}/#${token}`, studioOpen: studio !== null, jobs: [...jobs.values()].map(report) }),
  'studio.open': async () => { spawn(browser(), [`--app=${origin}/#${token}`, '--start-maximized'], { detached: true, stdio: 'ignore' }).unref(); return { opened: `${origin}/` }; },
  'host.stop': async () => { setTimeout(shutdown, 100); return { stopping: true }; },
  'scene.save': async ({ name }) => {
    const doc = (await ask('scene.get', {})) as SceneDocument;
    return { path: projects.save(name, doc).path };
  },
  'project.list': async () => projects.list(),
  'project.save': async ({ name, document, base }) => projects.save(name, document as unknown as SceneDocument, base),
  'project.versions': async ({ name }) => projects.versions(name),
  'project.read': async ({ name, version }) => projects.read(name, version),
  'project.remove': async ({ name }) => projects.remove(name),
  'source.list': async () => listSource(),
  'source.read': async ({ path }) => readSource(path),
  'source.check': async ({ path, text }) => checkSource(path, text),
  'source.trial': async ({ path, text }) => bundleTrial(path, text),
  'source.write': async ({ path, text, base }, person) => {
    // The real path counts, so another spelling does not get around the rule.
    const at = locate(path, 'write').path;
    if (!isSoundPath(at)) { const r = writeSource(path, text, base); say('source written', r.path); return r; }
    if (!person) throw fail('source.sound', `${at} is sound code, and a person may have paused the work or hold a value in it`, 'an agent uses sound.write. In the studio, wait until the window is connected again and save once more. The text in the editor is still there');
    return sound.saved(at, text, base);
  },
  'sound.list': async () => sound.list(),
  'sound.state': async ({ scene }) => sound.view(scene),
  'sound.begin': async ({ scene, task, goal }) => sound.begin(scene, task, goal),
  'sound.work': async ({ scene, part, says }) => sound.work(scene, part, says),
  'sound.set': async ({ scene, id, to, why }) => sound.set(scene, id, to, why),
  'sound.write': async ({ scene, path, text, base, why }) => sound.write(scene, path, text, base, why),
  'sound.undo': async ({ scene, step, why }) => sound.undo(scene, step, why),
  'sound.measure': async ({ scene }) => { const r = await sound.measure(scene); return { mix: r.mix, sounds: r.sounds }; },
  'sound.render': async ({ scene, sound: only, before, film, out }) => {
    const wav = await sound.render(scene, only, before, film), full = inside(out ?? `out/sound/${film ?? scene}-${stamp()}.wav`);
    writeFileSync(full, wav);
    return { path: shown(full), bytes: wav.length };
  },
  'sound.listen': async ({ scene, says }) => sound.listen(scene, says),
  'sound.wait': async ({ scene, since, seconds }) => sound.wait(scene, since, seconds),
  'sound.answer': async ({ scene, note, text }) => sound.answer(scene, note, text),
  'sound.before': async ({ scene }) => sound.before(scene),
  'sound.pause': async ({ scene, on }) => sound.pause(scene, on),
  'sound.hold': async ({ scene, id, from, to }) => sound.hold(scene, id, from, to),
  'sound.release': async ({ scene, id, back }) => sound.release(scene, id, back),
  'sound.note': async ({ scene, part, text }) => sound.note(scene, part, text),
  'sound.revert': async ({ scene, step }) => sound.revert(scene, step),
  'sound.decide': async ({ scene, keep }) => sound.decide(scene, keep),
  'render.frame': async (given) => {
    const i = { ...given, ...(await sizeOf(given, 960)) };
    const r = await pixels({ ...base(i), depth: i.depth, transparent: i.transparent, time: i.time }), screen = toScreen(r.rgba, i.depth);
    const out = inside(i.out ?? `out/frames/${i.scene ?? 'open'}-${stamp()}.png`);
    writeFileSync(out, encodePng(i.width, i.height, r.rgba, { Software: 'Genesis Studio', Genesis: JSON.stringify({ ...i, out: undefined }) }, { depth: i.depth, alpha: i.transparent }));
    return { path: relative(ROOT, out).replaceAll('\\', '/'), look: lookAt(out, i.width, i.height, i.transparent ? overBoard(i.width, i.height, screen) : screen, i.transparent), width: i.width, height: i.height, samples: r.samples, seconds: +(r.ms / 1000).toFixed(2) };
  },
  'render.sheet': async (given) => {
    const i = { ...given, ...(await sizeOf(given, 480)) };
    type Tile = { label: string; request: Omit<PageRender, 'upload'> };
    const b = { ...base(i), time: i.time };
    const tiles: Tile[] = [
      ...(i.times ?? []).map((time): Tile => ({ label: `t=${time}`, request: { ...b, time } })),
      ...(i.shots ?? []).map((shot): Tile => ({ label: shot, request: { ...b, shot } })),
      ...(i.variations?.seeds ?? []).map((seed): Tile => ({ label: `seed ${seed}`, request: { ...b, variation: clean({ seed, amount: i.variations!.amount, nodes: i.variations!.nodes }) as NonNullable<PageRender['variation']> } })),
      ...(i.sweep?.values ?? []).map((v): Tile => ({ label: `${i.sweep!.param}=${String(v)}`, request: { ...b, edits: [...(i.edits ?? []), { op: 'set-param', node: i.sweep!.node, param: i.sweep!.param, value: v }] } })),
    ];
    if (tiles.length === 0 || tiles.length > 64) throw fail('sheet.size', `a sheet needs 1 to 64 pictures, got ${tiles.length}`, 'give times, shots, variations or sweep');
    const images: Buffer[] = [], legend: object[] = [];
    for (const t of tiles) { const r = await pixels(t.request); images.push(r.rgba); legend.push({ index: legend.length, label: t.label, ...(r.variedParams ? { params: r.variedParams } : {}) }); }
    const sheet = composeSheet(images, i.width, i.height, i.columns ?? Math.ceil(Math.sqrt(tiles.length)));
    const out = inside(i.out ?? `out/sheets/${i.scene ?? 'open'}-${stamp()}.png`);
    writeFileSync(out, encodePng(sheet.width, sheet.height, sheet.rgba));
    return { path: relative(ROOT, out).replaceAll('\\', '/'), look: lookAt(out, sheet.width, sheet.height, sheet.rgba), width: sheet.width, height: sheet.height, order: 'left to right, top to bottom', tiles: legend };
  },
  'render.video': async (given) => {
    assertCodec(given.codec, given.transparent);
    const doc = (await ask('page.document', clean({ scene: given.scene, edits: given.edits }))) as SceneDocument, i = { ...given, ...(await sizeOf(given, 1280, doc)) };
    const fps = i.fps ?? doc.fps, first = Math.round(i.from * fps), last = Math.round((i.to ?? doc.duration) * fps);
    if (last <= first) throw fail('video.range', 'the range holds no frames');
    const out = inside(i.out ?? `out/video/${doc.name}-${stamp()}.${EXTENSION[i.codec]}`);
    const plan: FilmPlan = { document: doc, fps, width: i.width, height: i.height, samples: i.samples, denoise: i.denoise, bounces: i.bounces, mode: i.mode, ...(i.shot ? { shot: i.shot } : {}), ...(i.depth === 16 ? { depth: 16 } : {}), ...(i.transparent ? { transparent: true } : {}) };
    const film = Film.open(Film.folder(out), plan);
    try {
      const notes: string[] = [];
      if (i.redoFrom !== undefined) { const n = film.setAside(Math.round(i.redoFrom * fps), stamp()); if (n) notes.push(`${n} finished frames from ${i.redoFrom} s on were set aside and are rendered again`); }
      const have = film.finished(first, last).length, room = film.room(last - first - have);
      notes.push(`needs up to ${room.needed} for frames, ${room.free} are free`);
      const job: Job = { id: randomBytes(4).toString('hex'), state: 'running', done: have, total: last - first, out: shown(out), startedAt: Date.now(), msPerFrame: 0, stop: false, frames: shown(film.dir), reused: have, lostPages: 0, notes };
      jobs.set(job.id, job);
      void produce(job, i, film, first, last, out).catch((e: unknown) => { job.state = 'failed'; job.error = toDiagnostics(e); say('job failed', e); }).finally(() => film.close());
      return report(job);
    } catch (e) { film.close(); throw e; }
  },
  'film.reel': async (i) => {
    const file = `reels/${i.name}.reel.json`, reel = readReel(join(ROOT, file)), clips = i.draft ? reel.clips.filter((c) => existsSync(resolve(ROOT, c.film))) : reel.clips;
    if (clips.length === 0) throw fail('reel.empty', `none of the films of ${file} is there yet`);
    const made = await makeReel({ ...reel, clips, ...(i.sound === undefined ? {} : { sound: i.sound }) }, i.codec, inside(i.out ?? `out/reels/${i.name}.${EXTENSION[i.codec]}`), ROOT);
    const left = reel.clips.filter((c) => !clips.includes(c)).map((c) => `left out, because its film is not there yet: ${c.film}`);
    return { ...made, out: shown(made.out), cues: shown(made.cues), notes: [...left, ...made.notes] };
  },
  'job.status': async ({ id }) => report(jobOf(id)),
  'job.cancel': async ({ id }) => { jobOf(id).stop = true; return report(jobOf(id)); },
};
const jobOf = (id: string): Job => { const j = jobs.get(id); if (!j) throw fail('job.unknown', `there is no job ${id}`); return j; };
const report = (j: Job): object => ({ id: j.id, state: j.state, done: j.done, total: j.total, out: j.out, secondsPerFrame: +(j.msPerFrame / 1000).toFixed(2), secondsLeft: Math.round((j.msPerFrame * (j.total - j.done)) / 1000), frames: j.frames, ...(j.reused ? { reused: j.reused } : {}), ...(j.lostPages ? { lostPages: j.lostPages } : {}), notes: j.notes, ...(j.error ? { error: j.error } : {}) });

const codeOf = (e: unknown): string => (e instanceof GenesisError ? e.diagnostics[0]?.code ?? '' : '');
const machine = (): FilmMachine => {
  const g = (gpuInfo ?? {}) as { vendor?: string; architecture?: string; driver?: string; browser?: string };
  return { source: FROZEN ? frozenSource : sourceHash(ROOT), browser: g.browser ?? '', gpu: [g.vendor, g.architecture].filter(Boolean).join(' '), driver: g.driver ?? '' };
};
const LOST_IN_A_ROW = 3;

/**
 * Renders the frames that are missing and makes the video from all of them. Before it adds to frames of an earlier run,
 * or goes on in a new page, it renders finished ones again. They must come out the same to the last bit, so that a film
 * can never change its look or jump in the middle.
 */
async function produce(job: Job, i: CommandInput<'render.video'> & Size, film: Film, first: number, last: number, out: string): Promise<void> {
  const { plan } = film, doc = plan.document;
  const draw = async (frame: number): Promise<Buffer> => (await pixels({ ...base(i), depth: i.depth, transparent: i.transparent, scene: undefined, edits: undefined, document: doc, time: frame / plan.fps })).rgba;
  let entry = null as FilmRun | null, before = film.lastRun?.machine, inARow = 0;
  /** The page that has shown that it draws this film as before. Any other page has to show it first. */
  let proved: WebSocket | null = null;
  const prove = async (next: number): Promise<void> => {
    const stateful = await simulated(doc); // also starts the page, whose versions are needed next
    const all = film.finished(first, last), now = machine();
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
    job.msPerFrame = job.msPerFrame ? job.msPerFrame * 0.9 + ms * 0.1 : ms;
    touch();
  }
  await film.settled();
  let count = 0;
  while (first + count < last && film.has(first + count)) count++;
  if (count === 0) { job.state = 'cancelled'; job.notes.push('no frame was finished, so there is no video'); return; }
  await encodeFilm(film, first, count, i.codec, out);
  job.state = count === last - first ? 'done' : 'cancelled';
  if (job.state === 'cancelled') job.notes.push(`the video holds the first ${count} frames. Run the same command with --out ${job.out} to continue`);
}
const simulated = async (doc: SceneDocument): Promise<boolean> => {
  const list = (await ask('generators.list', {})) as { id: string; temporal?: string }[];
  return doc.nodes.some((n) => list.find((g) => g.id === n.generator.split('@')[0])?.temporal === 'stateful');
};

async function run(method: string, params: unknown, person: boolean): Promise<RpcResult> {
  try {
    if (!Object.hasOwn(commands, method)) throw fail('command.unknown', `there is no command "${method}"`, `commands: ${Object.keys(commands).join(', ')}`);
    const spec = commands[method as CommandName];
    if ('by' in spec && !person) throw fail('command.person', `${method} is for the person at the studio window`, 'agents read sound.state and wait with sound.wait');
    const parsed = spec.input.safeParse(params ?? {});
    if (!parsed.success) throw new GenesisError(parsed.error.issues.map((x) => ({ severity: 'error' as const, code: 'command.input', message: x.message, path: x.path.join('.') })));
    const result = spec.on === 'host' ? await (handlers as Record<string, (i: unknown, person: boolean) => Promise<unknown>>)[method](parsed.data, person) : await ask(method, parsed.data);
    return { ok: true, result };
  } catch (e) { return { ok: false, diagnostics: toDiagnostics(e) }; }
}

// ---------------------------------------------------------------- http
const sameToken = (given: string | null | undefined): boolean => sameSecret(given, token);
const read = async (q: IncomingMessage, limit: number): Promise<Buffer> => {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of q) { size += (c as Buffer).length; if (size > limit) throw fail('http.too-large', 'request body is too large'); parts.push(c as Buffer); }
  return Buffer.concat(parts);
};
async function handle(q: IncomingMessage, r: ServerResponse): Promise<void> {
  const send = (status: number, body: unknown): void => { r.writeHead(status, { 'content-type': 'application/json' }); r.end(JSON.stringify(body)); };
  try {
    // The origins of sketches come first and never fall through to anything below. A frozen host has no editor, so it has no sketches.
    if (isSketch(q.headers.host, port) && !FROZEN) { await serveSketch(q, r, origin); return; }
    if (q.headers.host !== `127.0.0.1:${port}` || (q.headers.origin !== undefined && q.headers.origin !== origin)) { send(403, { error: 'wrong host or origin' }); return; }
    const url = new URL(q.url ?? '/', origin);
    if (!url.pathname.startsWith('/genesis/')) {
      // A sketch must not send its frame to another site, and the address of the studio holds the token.
      r.setHeader('content-security-policy', `frame-src http://*.localhost:${port}`); r.setHeader('referrer-policy', 'no-referrer');
      servePage(q, r); return;
    }
    if (!sameToken(q.headers.authorization?.replace(/^Bearer /, ''))) { send(401, { error: 'missing or wrong token' }); return; }
    touch();
    if (url.pathname === '/genesis/ping') { send(200, { ok: true }); return; }
    if (q.method === 'POST' && url.pathname.startsWith('/genesis/upload/')) {
      const deliver = uploads.get(url.pathname.slice(16));
      const body = await read(q, 512 << 20);
      if (!deliver) { send(404, { error: 'nobody waits for this upload' }); return; }
      deliver(body); send(200, { ok: true }); return;
    }
    if (q.method === 'POST' && url.pathname === '/genesis/rpc' && q.headers['content-type'] === 'application/json') {
      const { method, params } = JSON.parse(String(await read(q, 16 << 20))) as { method: string; params: unknown };
      send(200, await run(method, params, windows.person(q.headers['x-genesis-window']))); touch(); return;
    }
    send(404, { error: 'not found' });
  } catch (e) { if (!r.headersSent) send(500, { ok: false, diagnostics: toDiagnostics(e) }); }
}

// ---------------------------------------------------------------- lifetime
let lastUse = Date.now();
function touch(): void { lastUse = Date.now(); }
function shutdown(): void {
  chrome?.kill();
  stopChecker();
  rmSync(STATE_FILE, { force: true });
  process.exit(0);
}
setInterval(() => { if (Date.now() - lastUse > IDLE_MS && ![...jobs.values()].some((j) => j.state === 'running')) { say('idle, stopping'); shutdown(); } }, 60_000);
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (e) => say('unhandled', e));

mkdirSync(STATE_DIR, { recursive: true });
writeFileSync(STATE_FILE, JSON.stringify({ port, token, pid: process.pid }), { mode: 0o600 });
say(`Genesis host ready at ${origin}/`);
ensureChrome();
