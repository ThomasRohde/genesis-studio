import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createLibrary } from '@genesis/library';
import { Cooker, Engine } from '@genesis/runtime';
import { toDiagnostics, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { createExecutor, type StudioView } from '../../../apps/studio/src/bridge.ts';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { sandbox } from '../../../tools/lab.ts';
import { WindowLog } from '../../../apps/studio/src/ui/report.ts';
import { encodePng } from '../src/png.ts';
import type { WindowNews, WindowReport } from '../src/protocol.ts';
import type { ProjectRef, Start, WorkView } from '../src/work.ts';

const library = createLibrary();
const engineOf = (): Engine => Object.assign(Object.create(Engine.prototype) as Engine, { registry: library, newCooker: () => new Cooker(library), history: null, listeners: new Set(), lane: { run: (f: () => Promise<unknown>) => f() } });
/** What Session does for agents, without its canvas. */
class View implements StudioView {
  clean: SceneDocument | null = null; project: ProjectRef | null = null; problems = [];
  readonly engine: Engine;
  constructor(engine: Engine) { this.engine = engine; }
  get unsaved(): boolean { return this.engine.document !== this.clean; }
  hear(): void { /* nothing to do */ }
  subscribe(): () => void { return () => undefined; }
  async open(scene: string): Promise<boolean> { this.engine.open(findScene(scene)); this.clean = this.engine.document; return true; }
  take(d: SceneDocument, author: string): void { this.engine.open(d, author); this.clean = null; }
  saved(d: SceneDocument, name: string, hash: string): void { this.clean = d; this.project = { name, hash }; }
  readonly log = new WindowLog();
  said: string[] = [];
  report(): WindowReport { const d = this.engine.document; return { scene: d.name, title: d.title, unsaved: this.unsaved, layout: 'picture', views: { inFront: ['picture', 'film'], behind: ['curves'] }, time: 1.5, shot: d.shots[0].id, playing: false, presenting: false, selected: null, camera: 'shot', picture: null, speed: { rate: null, wanted: 60, msPerPicture: 4 }, problems: [], message: this.said.at(-1) ?? null, unsavedFiles: 0 }; }
  bring(view: string): { view: string; shown: boolean } { return { view, shown: true }; }
  meet(agent: string): void { this.log.meet(agent, []); }
  async news(agent: string): Promise<WindowNews> { return this.log.since(agent, []); }
  say(text: string): void { this.said.push(text); this.log.say(text); }
  restore(x: Start): void { this.engine.open(x.document); this.project = x.project; this.clean = x.unsaved ? x.clean : this.engine.document; }
}
const exposure = (value: number): SceneEdit[] => [{ op: 'set-grade', value: { exposure: value } }], CODE = 'packages/library/src/work-test.ts';

/** A real host in a disposable copy of the project. This test plays its pages, so nothing touches the GPU. */
describe('an agent works while a person watches', () => {
  type Reply = { ok: boolean; result: never; diagnostics: { code: string; message: string }[] };
  interface Page { ws: WebSocket; engine: Engine; view: View; id: string; ticket: string; events: string[] }
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, log = '', w: Page, render: Page;
  let libraries = 0;
  /** What a page without a graphics card cannot do itself: every draft passes, and new code is there at once. */
  const stand: Record<string, (p: { upload?: string; tell?: boolean }) => unknown> = { 'page.trial': () => ({ problems: [], alone: [], skipped: [] }), 'page.library': () => ++libraries };
  const window = async (id?: string, engine = engineOf(), view = new View(engine), role = 'studio'): Promise<Page> => {
    const p = { engine, view, id: '', ticket: '', events: [] as string[] } as unknown as Page, run = createExecutor(engine, '', view);
    p.ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=${role}&token=${at.token}${id ? `&window=${id}` : ''}`, { origin: `http://127.0.0.1:${at.port}` });
    await new Promise<void>((done, no) => {
      p.ws.on('error', no); p.ws.on('open', () => { p.ws.send(JSON.stringify({ ready: {} })); if (role === 'render') setTimeout(done, 100); });
      p.ws.on('message', (raw) => void (async () => {
        const m = JSON.parse(String(raw)) as { event?: string; data: string; id: string; method: string; params: never; notes: object };
        if (m.event === 'window') p.id = m.data; else if (m.event === 'ticket') { p.ticket = m.data; done(); } else if (m.event) p.events.push(m.event);
        if (m.event) return;
        try { const { result, ...left } = stand[m.method] ? { result: await stand[m.method](m.params) } : await run(m.method, m.params, m.notes); p.ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result }, ...left })); } catch (e) { p.ws.send(JSON.stringify({ id: m.id, reply: { ok: false, diagnostics: toDiagnostics(e) } })); }
      })());
    });
    return p;
  };
  const call = async (who: string | Page, method: string, params: object = {}): Promise<Reply> => (await (await fetch(`http://127.0.0.1:${at.port}/genesis/rpc`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${at.token}`, ...(typeof who === 'string' ? { 'x-genesis-agent': who } : { 'x-genesis-window': who.ticket }) }, body: JSON.stringify({ method, params }),
  })).json()) as Reply;
  const good = async <T = Record<string, never>>(...a: Parameters<typeof call>): Promise<T> => { const r = await call(...a); if (!r.ok) throw new Error(JSON.stringify(r.diagnostics)); return r.result as T; };
  const code = async (...a: Parameters<typeof call>): Promise<string> => { const r = await call(...a); return r.ok ? 'accepted' : r.diagnostics[0].code; };
  const state = (): Promise<WorkView> => good<WorkView>(w, 'work.state'), light = (): number | undefined => w.engine.document.grade.exposure;

  beforeAll(async () => {
    box = sandbox();
    const file = join(box.dir, '.genesis/work-test/host.json'), bin = join(box.dir, 'bin'), codex = join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex'), still = join(bin, 'still.cjs');
    // A program with the name of Codex that starts and then does nothing, so that a test can stop it.
    mkdirSync(bin); try { linkSync(process.execPath, codex); } catch { copyFileSync(process.execPath, codex); }
    writeFileSync(still, "if (/[\\\\/]exec$/.test(process.argv[1] ?? '')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);");
    // Intercept only the disposable host. Neither Sound nor any download can reach the network.
    writeFileSync(still, String.raw`
if (process.argv[1]?.endsWith('host.ts')) {
  const cp = require('node:child_process'), spawn = cp.spawn;
  const fixture = require('node:path').join(__dirname, 'fixture.cjs');
  const exec = cp.execFile;
  cp.execFile = (file, args, opts, callback) => {
    if (args[0] !== 'debug' || args[1] !== 'models' || !require('node:fs').existsSync('.genesis/discover')) return exec(file, args, opts, callback);
    require('node:fs').writeFileSync('.genesis/started', 'yes');
    opts.signal?.addEventListener('abort', () => callback(new Error('cancelled')));
    const ready = () => opts.signal?.aborted ? undefined : require('node:fs').existsSync('.genesis/discover') ? setTimeout(ready, 10)
      : callback(null, JSON.stringify({ models: [{ slug: 'fixture', display_name: 'fixture', visibility: 'list', input_modalities: ['audio'] }] }));
    ready();
  };
  cp.spawn = (file, args, opts) => {
    if (args[0] === 'app-server' || file === 'ffmpeg' || file === 'ffprobe')
      return spawn(process.execPath, [fixture, args[0] === 'app-server' ? 'sound' : file, ...args], opts);
    return spawn(file, args, opts);
  };
  require('node:module').syncBuiltinESMExports();
  global.fetch = async (url) => {
    if (String(url) !== 'https://sdmnt1.oaiusercontent.com/test') throw Error('unexpected download');
    return new Response('RIFF0000WAVE');
  };
}`, { flag: 'a' });
    writeFileSync(join(bin, 'fixture.cjs'), String.raw`
const fs = require('node:fs'), path = require('node:path');
const log = (name) => path.join(__dirname, name);
if (process.argv[2] === 'sound') {
  require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    if (!id) return;
    let result = { thread: { id: 'fake' } };
    if (method === 'mcpServer/tool/call') {
      fs.appendFileSync(log('calls'), params.tool);
      result = { content: [{ type: 'resource_link', name: 'music-2s-123456789abc.wav', uri: 'sediment://mock',
        mimeType: 'audio/wav', size: 12, _meta: { 'openai/downloadUrl': 'https://sdmnt1.oaiusercontent.com/test' } }] };
    }
    console.log(JSON.stringify({ id, result }));
  });
} else if (process.argv[2] === 'ffprobe') {
  console.log(JSON.stringify({ streams: [{codec_type:'video',width:320,height:200},{codec_type:'audio'}], format:{duration:'2'} }));
} else if (process.argv.at(-1) === '-') {
  if (process.argv.includes('s16le') && fs.existsSync(log('waitReview'))) {
    fs.writeFileSync(log('atReview'), 'yes');
    const timer = setInterval(() => { if (!fs.existsSync(log('waitReview'))) { clearInterval(timer); process.stdout.write(Buffer.alloc(24000)); } }, 20);
  } else process.stdout.write(Buffer.alloc(process.argv.includes('s16le') ? 24000 : 18));
} else {
  fs.writeFileSync(process.argv.at(-1), 'mix');
  if (fs.existsSync(log('hold'))) {
    fs.writeFileSync(log('pid'), String(process.pid));
    setInterval(() => {}, 1000);
  }
}`);
    const own = process.env['GENESIS_LIVE_CODEX'] === '1' ? {} : { GENESIS_AGENT_PATH: bin, NODE_OPTIONS: `--require "${still.replaceAll('\\', '/')}"` };
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'work-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '', ...own } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    render = await window(undefined, undefined, undefined, 'render'); w = await window(); await w.view.open('calibration');
  });
  afterEach(async () => { await call(w, 'work.pause', { on: false }); if ((await state()).round) await good(w, 'work.decide', { keep: false }); await w.view.open('calibration'); });
  afterAll(async () => { w?.ws.close(); render?.ws.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); });

  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('only imports from a Studio window, keeps a mix and reports unsafe Undo', async () => {
    const upload = (headers: Record<string, string>) => fetch('http://127.0.0.1:' + at.port + '/genesis/recording', {
      method: 'POST', headers: { authorization: 'Bearer ' + at.token, ...headers }, body: 'RIFF0000WAVE',
    });
    expect((await upload({ 'x-genesis-agent': 'a' })).ok).toBe(false);
    const { result: { take } } = await (await upload({ 'x-genesis-window': w.ticket })).json();
    // An agent brings in a WAV of the project itself, but nothing from outside and nothing that is no WAV.
    writeFileSync(join(box.dir, 'out/own.wav'), 'RIFF0000WAVE'); writeFileSync(join(box.dir, 'out/false.wav'), 'something');
    const own = (await good<{ take: string }>('a', 'sound.import', { path: 'out/own.wav' })).take;
    expect((await good<{ takes: string[] }>('a', 'sound.takes')).takes).toContain(own);
    expect(await code('a', 'sound.import', { path: '../own.wav' })).toBe('path.outside');
    expect((await call('a', 'sound.import', { path: 'out/false.wav' })).ok).toBe(false);
    await good(w, 'settings.set', { agents: { bring: false } });
    expect(await code('a', 'sound.import', { path: 'out/own.wav' })).toBe('agent.permission');
    await good(w, 'settings.set', { agents: { bring: true } });
    const path = 'out/untouched.mp4', film = join(box.dir, path);
    writeFileSync(film, 'original');
    await good('a', 'work.begin', { words: 'Keep this mix' });
    const first = await good<{ path: string }>('a', 'sound.remix', { path, take });
    await good(w, 'work.decide', { keep: true });
    const kept = join(box.dir, first.path);
    expect(readFileSync(kept, 'utf8')).toBe('mix');
    await good('a', 'work.begin', { words: 'Try a change' });
    const second = await good<{ path: string }>('a', 'sound.remix', { path: first.path, bassDb: 2 });
    const changed = join(box.dir, second.path);
    writeFileSync(changed, 'edited later');
    expect((await good<{ left: string[] }>(w, 'work.decide', { keep: false })).left).toContain(second.path);
    expect(readFileSync(changed, 'utf8')).toBe('edited later');
    expect(readFileSync(film, 'utf8')).toBe('original');
    writeFileSync(join(box.dir, 'out/sound/takes', take), 'changed');
    expect((await call('a', 'sound.remix', { path, take })).ok).toBe(false);
    for (const file of [changed, kept]) { rmSync(file); rmSync(file + '.mix.json'); }
  });


  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('pauses agent exports with the work, preserves a person’s film and stops a waiting ticket at exit', async () => {
    type Cut = { id: string; base: string; scenes: { id: string }[] };
    type Ticket = { id: string; phase: string; state: string; out: string };
    const f = await good<Cut>(w, 'production.create', { title: 'Winter sun', scenes: ['calibration'] });
    const v = await good<Cut>(w, 'sequence.edit', { id: f.id, base: f.base, changes: [{ op: 'insert', scene: f.scenes[0].id, shot: 'main', frames: 4 }] });
    const args = { id: v.id, base: v.base, width: 128, sound: false };
    const status = (j: Ticket) => good<Ticket>(w, 'job.status', { id: j.id });
    const hold = Promise.withResolvers<void>();
    stand['page.render'] = async () => { await hold.promise; throw Error('Stopped the test camera'); };
    const first = await good<Ticket>(w, 'sequence.render', args);
    try {
      const { run } = await good<{ run: { agent: string } }>(w, 'agent.start', { program: 'codex' });
      await good(run.agent, 'work.begin', { words: 'Export a screening copy' });
      const second = await good<Ticket>(run.agent, 'sequence.render', args);
      expect(second.phase).toBe('queued');
      expect(await code('other', 'job.pause', { id: second.id })).toBe('job.owner');
      await good(w, 'work.pause', { on: true });
      expect((await status(first)).state).toBe('running');
      expect((await status(second)).state).toBe('paused');
      expect(await code(run.agent, 'job.resume', { id: second.id })).toBe('work.paused');
      await good(w, 'work.pause', { on: false });
      const next = await good<Ticket>(run.agent, 'job.resume', { id: second.id });
      expect(next.phase).toBe('queued');
      expect(await code(run.agent, 'job.resume', { id: second.id })).toBe('job.continue');
      await awaitStop();
      expect((await status(next)).state).toBe('cancelled');
      for (const j of [second, next]) expect(existsSync(join(box.dir, j.out))).toBe(false);
    } finally {
      hold.resolve(); delete stand['page.render'];
      await awaitStop();
      await expect.poll(async () => (await status(first)).state).toBe('failed');
    }
  });

  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('generates without a question by default, asks when the person wants it, and stops an unfinished mix', async () => {
    type Status = { run: import('../src/launch.ts').Run };
    const { agent } = (await good<Status>(w, 'agent.start', { program: 'codex' })).run;
    const brief = { description: 'A quiet pulse', seconds: 2 };
    const bin = (name: string) => join(box.dir, 'bin', name);
    const pending = () => good<{ id: string } | null>(w, 'sound.pending');
    const decide = async (allow: boolean) => {
      await expect.poll(pending, { timeout: 15000 }).toBeTruthy();
      const request = await pending(), input = { id: request!.id, allow };
      expect(request).toMatchObject(brief);
      expect(await code(agent, 'sound.approve', input)).toBe('command.person');
      await good(w, 'sound.approve', input);
      expect((await call(w, 'sound.approve', input)).ok).toBe(false);
    };
    try {
      await good(agent, 'work.begin', { words: 'Compare audio' });
      // Nothing is asked by default. The switch takes it away, and the choice "ask me" brings the question.
      expect(await good(agent, 'settings.get')).toMatchObject({ ask: false, agents: { record: true, bring: true, review: true } });
      const free = await good<{ take: string }>(agent, 'sound.store', brief);
      expect(free.take).toBe('music-2s-123456789abc.wav');
      expect(await pending()).toBeNull();
      for (const x of [free.take, free.take + '.json']) rmSync(join(box.dir, 'out/sound/takes', x));
      rmSync(bin('calls'));
      await good(w, 'settings.set', { agents: { record: false } });
      expect(await code(agent, 'sound.store', brief)).toBe('agent.permission');
      await good(w, 'settings.set', { agents: { record: true }, ask: true });
      expect(await code(agent, 'settings.set', { ask: false })).toBe('command.person');
      const refused = call(agent, 'sound.store', brief);
      await decide(false);
      expect((await refused).ok).toBe(false);
      expect(existsSync(bin('calls'))).toBe(false);
      const accepted = good<{ take: string }>(agent, 'sound.store', brief);
      await decide(true);
      const { take } = await accepted;
      expect(take).toBe('music-2s-123456789abc.wav');
      const path = 'out/mock.mp4', film = join(box.dir, path);
      writeFileSync(film, 'original');
      const mix = await good<{ path: string; recording: string }>(agent, 'sound.remix', { path, take });
      expect(mix.recording).toBe('Generated audio');
      type List = { items: { recording?: string; files: { path: string }[] }[] };
      const list = await good<List>(w, 'renders.list');
      expect(list.items.find((x) => x.files.some((f) => f.path === mix.path))?.recording).toBe(mix.recording);
      await good(w, 'settings.set', { agents: { review: false, picture: true } });
      expect((await call(agent, 'sound.review', { path })).ok).toBe(false);
      await good(w, 'settings.set', { agents: { review: true } });
      expect((await state()).round?.comparison?.recording).toBe(mix.recording);
      await good(w, 'work.decide', { keep: false });
      expect(existsSync(join(box.dir, mix.path))).toBe(false);
      expect(readFileSync(film, 'utf8')).toBe('original');
      await good(agent, 'work.begin', { words: 'Another task' });
      const again = call(agent, 'sound.store', brief);
      await expect.poll(pending, { timeout: 15000 }).toBeTruthy();
      await good(w, 'work.pause', { on: true });
      expect((await again).ok).toBe(false);
      expect(await pending()).toBeNull();
      expect((await call(agent, 'sound.remix', { path })).ok).toBe(false);
      expect(readFileSync(bin('calls'), 'utf8')).toBe('sound.generate_audio');
      await good(w, 'work.pause', { on: false });
      writeFileSync(bin('hold'), '');
      const mixing = call(agent, 'sound.remix', { path });
      await expect.poll(() => existsSync(bin('pid')), { timeout: 15000 }).toBe(true);
      await good(w, 'agent.stop');
      expect((await mixing).ok).toBe(false);
      expect(() => process.kill(Number(readFileSync(bin('pid'), 'utf8')), 0)).toThrow();
      for (const dir of ['scratch', 'versions']) expect(readdirSync(join(box.dir, 'out/sound', dir))).toEqual([]);
      expect(await code(agent, 'sound.store', brief)).toBe('agent.over');
    } finally {
      rmSync(bin('hold'), { force: true });
      await good(w, 'agent.stop');
      await expect.poll(async () => (await good<Status>(w, 'agent.list')).run.state, { timeout: 15000 }).toBe('stopped');
      await good(w, 'settings.set', { agents: { change: true } });
    }
  });

  it('shows what an agent saves as a step, keeps the version before, and leaves it there after Undo', async () => {
    await good('a', 'work.begin', { words: 'Save it' });
    await good('a', 'scene.edit', { edits: exposure(0.7) });
    const saved = await good('a', 'scene.save', { name: 'by-an-agent' });
    expect(saved).toEqual({ path: 'scenes/saved/by-an-agent.scene.json' });
    const { document, hash } = await good<{ document: SceneDocument; hash: string }>('a', 'project.read', { name: 'by-an-agent' });
    expect(await code('a', 'project.save', { name: 'by-an-agent', document, base: null })).toBe('project.conflict');
    await good('a', 'work.show', { says: 'Saved.' });
    await good('a', 'project.save', { name: 'by-an-agent', document: { ...document, title: 'Second' }, base: hash });
    const v = await state();
    expect(v.status).toBe('review'); // a save alone does not take the question away
    expect(v.steps.filter((x) => x.kind === 'file')).toMatchObject([{ what: 'project', name: 'by-an-agent', before: false }, { what: 'project', name: 'by-an-agent', before: true }]);
    expect(await good<unknown[]>('a', 'project.versions', { name: 'by-an-agent' })).toHaveLength(1);
    await good(w, 'work.pause', { on: true });
    expect(await code('a', 'project.save', { name: 'new-one', document, base: null })).toBe('work.paused');
    await good(w, 'work.pause', { on: false });
    await good(w, 'work.decide', { keep: false });
    expect(existsSync(join(box.dir, 'scenes/saved/by-an-agent.scene.json'))).toBe(true);
  });
  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('limits one decision to one waiting invocation in the launching window', async () => {
    type Status = { run: import('../src/launch.ts').Run };
    const { agent } = (await good<Status>(w, 'agent.start', { program: 'codex' })).run;
    const ask = async (method = 'scene.edit', params: object = { edits: exposure(0.5) }) => (await fetch('http://127.0.0.1:' + at.port + '/genesis/rpc', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + at.token, 'x-genesis-agent': agent },
      body: JSON.stringify({ method, params, interactive: true }),
    })).json() as Promise<Reply>;
    const pending = () => good<{ id: string }[]>(w, 'settings.pending');
    const wait = async () => { await expect.poll(pending, { timeout: 10000 }).toHaveLength(1); return (await pending())[0].id; };
    try {
      await good(w, 'settings.set', { agents: { change: false } });
      expect((await good<{ permissions: string }>(agent, 'work.begin', { words: 'Change exposure' })).permissions).toContain('change');
      // An agent in a terminal gets its answer at once, and what no started agent has is refused without a question.
      expect(await code('a-terminal', 'scene.edit', { edits: exposure(0.5) })).toBe('agent.permission');
      expect((await ask('project.remove', { name: 'x' })).ok).toBe(false); expect(await pending()).toEqual([]);
      const first = ask(), id = await wait();
      expect(await code(agent, 'settings.answer', { id, allow: true })).toBe('command.person');
      const other = await window();
      try { expect((await call(other, 'settings.answer', { id, allow: true })).ok).toBe(false); } finally { other.ws.close(); }
      await new Promise<void>((done) => { w.ws.once('close', () => done()); w.ws.close(); });
      w = await window(w.id, w.engine, w.view);
      await good(w, 'settings.answer', { id, allow: true });
      expect((await first).ok).toBe(true);
      expect(light()).toBe(0.5);
      expect((await call(w, 'settings.answer', { id, allow: true })).ok).toBe(false);
      const second = ask();
      await good(w, 'settings.answer', { id: await wait(), allow: false });
      expect((await second).ok).toBe(false);
      const persistent = ask(); await wait();
      await good(w, 'settings.set', { agents: { change: true } });
      expect((await persistent).ok).toBe(true);
      await good(w, 'settings.set', { agents: { change: false } });
      const third = ask(); await wait();
      await good(w, 'work.pause', { on: true });
      expect((await third).ok).toBe(false);
      await good(w, 'work.pause', { on: false });
      const fourth = ask(); await wait();
      await good(w, 'agent.stop');
      expect((await fourth).ok).toBe(false);
      expect(await pending()).toEqual([]);
      expect((await good<{ agents: { change: boolean } }>(w, 'settings.get')).agents.change).toBe(false);
    } finally {
      await good(w, 'settings.set', { agents: { change: true } });
      await good(w, 'agent.stop');
      await expect.poll(async () => (await good<Status>(w, 'agent.list')).run.state, { timeout: 15000 }).toBe('stopped');
    }
  });

  it('drops just the disconnected listener without waiting for a timeout', async () => {
    const controller = new AbortController();
    const pending = fetch('http://127.0.0.1:' + at.port + '/genesis/rpc', {
      method: 'POST', signal: controller.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + at.token, 'x-genesis-agent': 'codex-gone' },
      body: JSON.stringify({ method: 'work.wait', params: { since: (await state()).news, seconds: 50 } }),
    }).catch((e: Error) => e.name);
    await expect.poll(async () => (await state()).listening, { timeout: 5000 }).toBe(1);
    controller.abort();
    expect(await pending).toBe('AbortError');
    await expect.poll(async () => (await state()).listening, { timeout: 5000 }).toBe(0);
  });

  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('takes nothing more from a stopped agent, also when its change was on its way', async () => {
    type Status = { run: import('../src/launch.ts').Run | null };
    const stopped = () => expect.poll(async () => (await good<Status>(w, 'agent.list')).run?.state, { timeout: 15000 }).toBe('stopped');
    const { agent, state: first } = (await good<Status>(w, 'agent.start', { program: 'codex' })).run!, bright = light(), late = 'packages/library/src/made/late.ts';
    expect(first).toBe('running');
    expect(await code(agent, 'work.begin', { words: 'Make it brighter' })).toBe('accepted');
    let tried = (): void => undefined, goOn = (): void => undefined;
    const atTrial = new Promise<void>((done) => { tried = done; }), usual = stand['page.trial'];
    stand['page.trial'] = async (p) => { tried(); await new Promise<void>((done) => { goOn = done; }); return usual(p); };
    try {
      // The code is on trial, and the edit waits behind it.
      const written = code(agent, 'source.write', { path: late, text: 'export const late = 1;\n', base: null }), edited = code(agent, 'scene.edit', { edits: exposure(2) });
      await Promise.race([atTrial, written.then((x) => { throw new Error(`the code was not tried: ${x}`); })]);
      await good(w, 'agent.stop'); await stopped();
      goOn();
      expect([await written, await edited]).toEqual(['agent.over', 'agent.over']);
    } finally { stand['page.trial'] = usual; }
    expect(existsSync(join(box.dir, late))).toBe(false); expect(light()).toBe(bright);
    expect((await state()).steps).toEqual([]);
    for (const [m, p] of [['work.say', { text: 'Still here' }], ['sound.begin', { scene: 'perpetual-machine', task: 'Softer teeth' }], ['scene.get', {}], ['work.wait', { since: 0, seconds: 0 }]] as const) expect(await code(agent, m, p), m).toBe('agent.over');
    // An agent that a person started, and the next one of the studio, still work.
    expect(await code('codex', 'scene.edit', { edits: exposure(0.4) })).toBe('accepted');
    const next = (await good<Status>(w, 'agent.start', { program: 'codex' })).run!.agent;
    expect(next).not.toBe(agent); expect(await code(next, 'scene.edit', { edits: exposure(0.5) })).toBe('accepted');
    await good(w, 'agent.stop'); await stopped();
  });

  const awaitStop = async () => {
    await good(w, 'agent.stop');
    await expect.poll(async () => (await good<{ run: { state: string } | null }>(w, 'agent.list')).run?.state,
      { timeout: 15000 }).not.toBe('stopping');
  };
  it('does not start a provider after the person cancels or drops the task during model discovery', async () => {
    if (process.env['GENESIS_LIVE_CODEX'] === '1') return;
    const pending = join(box.dir, '.genesis/discover'), ready = join(box.dir, '.genesis/started');
    for (const drop of [true, false]) {
      const { n } = await good<{ n: number }>(w, 'work.ask', { text: 'Read this picture', about: { scene: 'calibration' } });
      writeFileSync(pending, 'hold');
      try {
        const run = code(w, 'agent.start', { program: 'codex', model: 'fixture' });
        await expect.poll(() => existsSync(ready), { timeout: 5000 }).toBe(true);
        if (drop) await good(w, 'work.drop', { task: n }); else await good(w, 'agent.stop');
        if (drop) rmSync(pending);
        const result = await Promise.race([run, new Promise((ok) => setTimeout(() => ok('still checking'), 1200))]);
        expect(result).toBe('agent.cancelled');
      } finally {
        rmSync(pending, { force: true }); rmSync(ready, { force: true });
        if (!drop) await good(w, 'work.drop', { task: n });
        await awaitStop();
      }
    }
  });

  it('keeps waiting tasks while another arrives during discovery', async () => {
    if (process.env['GENESIS_LIVE_CODEX'] === '1') return;
    const pending = join(box.dir, '.genesis/discover'), ready = join(box.dir, '.genesis/started');
    const ask = (text: string) => good<{ n: number }>(w, 'work.ask', { text, about: { scene: 'calibration' } });
    const first = await ask('First task');
    writeFileSync(pending, 'hold');
    try {
      const run = code(w, 'agent.start', { program: 'codex', model: 'fixture' });
      await expect.poll(() => existsSync(ready), { timeout: 5000 }).toBe(true);
      const next = await ask('Another task');
      rmSync(pending);
      expect(await run).toBe('accepted');
      expect((await state()).tasks.map((v) => v.n)).toEqual([first.n, next.n]);
    } finally {
      rmSync(pending, { force: true }); rmSync(ready, { force: true });
      for (const task of (await state()).tasks) await good(w, 'work.drop', { task: task.n });
      await awaitStop();
    }
  });

  it('records the full picture interval and checks review permission again when extraction completes', async () => {
    if (process.env['GENESIS_LIVE_CODEX'] === '1') return;
    const bin = (name: string) => join(box.dir, 'bin', name), path = 'out/shorter.mp4';
    const { run } = await good<{ run: { agent: string } }>(w, 'agent.start', { program: 'codex' });
    mkdirSync(join(box.dir, 'out'), { recursive: true });
    writeFileSync(join(box.dir, path), 'film');
    try {
      await good(run.agent, 'work.begin', { words: 'Review a film' });
      await good(run.agent, 'sound.review', { path, seconds: 2 });
      expect((await state()).round?.reviews?.[0]).toMatchObject({ frames: true, seconds: 2, soundSeconds: 0.5, audio: false, levels: true });
      await good(w, 'work.pause', { on: true });
      expect(await code(run.agent, 'sound.review', { path, seconds: 2 })).toBe('accepted');
      await good(w, 'work.pause', { on: false });
      writeFileSync(bin('waitReview'), 'hold');
      const pending = code(run.agent, 'sound.review', { path, seconds: 2 });
      await expect.poll(() => existsSync(bin('atReview')), { timeout: 5000 }).toBe(true);
      await good(w, 'settings.set', { agents: { review: false } });
      rmSync(bin('waitReview'));
      expect(await pending).toBe('agent.permission');
      expect((await state()).round?.reviews).toHaveLength(2);
    } finally {
      rmSync(bin('waitReview'), { force: true }); rmSync(bin('atReview'), { force: true });
      await good(w, 'settings.set', { agents: { review: true } });
      await awaitStop();
    }
  });

  // Explicit opt-in only. Uses the signed-in Codex account with the production launcher and MCP server.
  it.runIf(process.env['GENESIS_LIVE_CODEX'] === '1')('live Codex resumes an interrupted round and answers a new note', async () => {
    type Status = { run: import('../src/launch.ts').Run | null };
    const current = async () => (await good<Status>(w, 'agent.list')).run;
    const start = async () => (await good<Status>(w, 'agent.start', { program: 'codex' })).run!;
    const stop = async () => {
      if ((await current())?.state === 'running') await good(w, 'agent.stop');
      await expect.poll(async () => (await current())?.state ?? 'idle', { timeout: 15000 }).not.toMatch(/^(running|stopping)$/);
    };
    const observe = async (check: (v: WorkView) => boolean) => {
      const end = Date.now() + 100000;
      while (Date.now() < end) {
        const run = await current(), v = await state();
        if (check(v)) return v;
        if (run?.state !== 'running') throw new Error(run?.reason ?? 'Codex exited before the checkpoint');
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      throw new Error('Timed out waiting for Codex');
    };
    try {
      expect(await good(w, 'agent.signed', { program: 'codex' })).toMatchObject({ signed: true });
      const models = await good<{ models: unknown[] }>(w, 'agent.models', { program: 'codex' });
      expect(models.models.length).toBeGreaterThan(0);
      await good(w, 'work.ask', { about: { scene: 'calibration' }, text: 'Read-only handoff check. The reference word is ORCHID. Begin this task, call work_say with ORCHID ready, then wait using work_wait with current news and 40 seconds. On restart answer the outstanding note with work_answer, then wait again. No scene changes, rendering or work_show are needed.' });
      const first = await start();
      const before = await observe((v) => v.agent === first.agent && !!v.round && !!v.says?.includes('ORCHID') && v.listening > 0);
      await stop();
      expect((await current())?.state).toBe('stopped');
      await expect.poll(async () => (await state()).listening, { timeout: 5000 }).toBe(0);
      await good(w, 'work.note', { about: { scene: 'calibration' }, text: 'What was the reference word in the original task? Include it and the number 731 in your answer.' });
      const second = await start();
      expect(second.agent).not.toBe(first.agent);
      const after = await observe((v) => v.agent === second.agent && v.notes.some((n) => !!n.answer?.includes('731') && n.answer.includes('ORCHID')));
      expect(after.round).toEqual(before.round);
      expect(after.tasks).toHaveLength(0);
      expect(after.steps).toEqual(before.steps);
    } finally { await stop(); }
  }, 250000);

  it('hears a client that was busy for a while', async () => {
    const r = await fetch(`http://127.0.0.1:${at.port}/genesis/ping`, { headers: { authorization: `Bearer ${at.token}` } });
    expect(r.ok).toBe(true); expect(r.headers.get('keep-alive')).toBeNull(); await r.text();
  });
  it('takes a task, shows its steps with reasons, and the person takes it all back', async () => {
    const before = light(), waits = good<{ tasks: { task: number }[] }>('codex-1', 'work.wait', { since: (await state()).news, seconds: 20 });
    await expect.poll(async () => (await state()).listening, { timeout: 15_000 }).toBe(1);
    await good(w, 'work.ask', { text: 'Brighter, please', about: { scene: 'calibration' } });
    const { tasks } = await waits;
    await good('codex-1', 'work.begin', { task: tasks[0].task });
    await good('codex-1', 'scene.edit', { edits: exposure(0.5), why: 'One step brighter' });
    expect(await state()).toMatchObject({ agent: 'codex-1', status: 'working', round: { words: 'Brighter, please', window: w.id }, steps: [{ why: 'One step brighter', agent: 'codex-1', changes: [{ place: '~grade.exposure' }] }] });
    expect(w.events).toContain('work');
    const original = (await state()).round;
    expect(original?.about).toEqual({ scene: 'calibration' });
    await good(w, 'work.note', { about: { scene: 'calibration' }, text: 'Please check the light' });
    const resume = await good('codex-replacement', 'work.wait', { seconds: 0 });
    expect(resume).toMatchObject({ round: original, tasks: [], openNotes: [{ text: 'Please check the light' }] });
    expect(await good('codex-replacement', 'work.state')).toMatchObject({ round: original, steps: [{ why: 'One step brighter' }] });
    expect((await good<SceneDocument>(w, 'work.before')).grade.exposure).toBe(before);
    await good('codex-1', 'work.show', { says: 'Please look' });
    await good(w, 'work.decide', { keep: false });
    expect([light(), (await state()).past.at(-1)?.verdict]).toEqual([before, 'undone']);
    expect(w.engine.timeline.entries.at(-1)?.author).toBe('you');
  });
  it('gives the pictures of a person to each agent once, and to one that starts again', async () => {
    const bytes = encodePng(2, 2, new Uint8Array(16).fill(90)), by = (who: string | Page): Record<string, string> => ({ authorization: `Bearer ${at.token}`, ...(typeof who === 'string' ? { 'x-genesis-agent': who } : { 'x-genesis-window': who.ticket }) });
    const add = async (who: string | Page): Promise<{ ok: boolean; result: { id: string } }> => (await (await fetch(`http://127.0.0.1:${at.port}/genesis/shown`, { method: 'POST', headers: by(who), body: new Uint8Array(bytes) })).json()) as never;
    expect((await add('a')).ok).toBe(false);
    const one = (await add(w)).result.id, two = (await add(w)).result.id, mark = { kind: 'arrow', at: [0.1, 0.1, 0.5, 0.5], on: [{ node: 'ring', label: 'Ring' }] };
    type Given = { show?: { picture: string; file: string }[]; pictures?: { id: string; marks?: object[] }[]; tasks: { task: number; pictures?: object[] }[] };
    expect(await code(w, 'work.ask', { text: 'Make this gold', about: null, pictures: [{ id: '0123456789abcdef', from: 'paste' }] })).toBe('shown.gone');
    const { n } = await good<{ n: number }>(w, 'work.ask', { text: 'Make this gold', about: null, pictures: [{ id: one, from: 'studio', time: 1, marks: [mark] }] });
    await good('a', 'scene.use', { window: w.id });
    const waiting = await good<Given>('a', 'work.wait', { seconds: 0 }); expect(waiting.show).toBeUndefined(); expect(waiting.tasks[0].pictures).toHaveLength(1);
    const begun = await good<Given>('a', 'work.begin', { task: n });
    expect(begun.show!.map((x) => x.picture)).toEqual([one]); expect(readFileSync(begun.show![0].file)).toEqual(bytes); expect(begun.pictures![0].marks).toEqual([mark]);
    expect((await good<Given>('a', 'work.wait', { seconds: 0 })).show).toBeUndefined();
    await good(w, 'work.note', { text: 'And this', about: null, pictures: [{ id: two, from: 'paste' }] });
    expect((await good<Given>('a', 'work.wait', { seconds: 0 })).show!.map((x) => x.picture)).toEqual([two]);
    expect((await good<Given>('again', 'work.wait', { seconds: 0 })).show!.map((x) => x.picture)).toEqual([one, two]);
    expect((await good<Given>('a', 'work.picture', { picture: one })).show).toHaveLength(1);
    // With the decision they go, from the list and from the disk.
    await good(w, 'work.decide', { keep: true });
    expect(existsSync(begun.show![0].file)).toBe(false); expect(await code('a', 'work.picture', { picture: one })).toBe('work.picture');
  });
  it('stops at a pause, for every agent in a window, and only a person can lift it', async () => {
    await good('a', 'scene.get'); await good(w, 'work.pause', { on: true });
    expect([await code('a', 'scene.edit', { edits: exposure(1) }), await code('b', 'scene.edit', { edits: exposure(1) }), await code('a', 'source.write', { path: CODE, text: 'export {};\n', base: null })]).toEqual(['work.paused', 'work.paused', 'work.paused']);
    expect([await code('a', 'work.pause', { on: false }), await code('a', 'scene.get'), await code(w, 'scene.edit', { edits: exposure(0.1) })]).toEqual(['command.person', 'accepted', 'accepted']);
  });
  it('leaves alone what the person changed', async () => {
    await good('a', 'work.begin', { words: 'Try a few things' });
    await good(w, 'work.mine', { places: [{ place: '~grade.exposure', name: 'Exposure', now: '0 to 2' }], settled: true });
    expect([await code('a', 'scene.edit', { edits: exposure(1) }), await code('a', 'scene.edit', { edits: [{ op: 'set-grade', value: { contrast: 1.2 } }] })]).toEqual(['work.held', 'accepted']);
  });
  it('takes one step of code back', async () => {
    // A new file goes into the folder for them, because only there the studio takes it away again.
    expect(await code('a', 'source.write', { path: CODE, text: 'export const a = 1;\n', base: null, why: 'New file' })).toBe('source.place');
    const made = 'packages/library/src/made/work-test.ts', list = (): string => readFileSync(join(box.dir, 'packages/library/src/made/index.ts'), 'utf8');
    const one = await good<{ hash: string }>('a', 'source.write', { path: made, text: 'export const a = 1;\n', base: null, why: 'New file' }); expect(list()).toContain('./work-test.ts');
    await good('a', 'source.write', { path: made, text: 'export const a = 2;\n', base: one.hash, why: 'Two is better' });
    await good(w, 'work.revert', { step: 2 });
    expect(readFileSync(join(box.dir, made), 'utf8')).toBe('export const a = 1;\n');
    await good(w, 'work.revert', { step: 1 });
    expect([existsSync(join(box.dir, made)), list().includes('./work-test.ts')]).toEqual([false, false]);
  }); // the type checker reads the whole project first
  it('goes back to the first scene after another one was opened', async () => {
    await good('a', 'work.begin', { words: 'Look at the machine' }); await good('a', 'scene.open', { scene: 'perpetual-machine' });
    expect((await state()).steps).toMatchObject([{ kind: 'scene', scene: 'perpetual-machine' }]);
    await good(w, 'work.decide', { keep: false });
    expect([w.engine.document.name, w.view.unsaved]).toEqual(['calibration', false]);
  });
  it('opens another scene over unsaved changes of the person, and loses nothing', async () => {
    const aside = async () => { const x = (await state()).steps.find((y) => y.kind === 'scene'); return x?.kind === 'scene' ? x.aside : undefined; }, open = () => [w.engine.document.name, light(), w.view.unsaved];
    const start = async (): Promise<void> => { await w.view.open('calibration'); w.engine.edit(exposure(0.77), 'you'); await good('u1', 'scene.use', { window: w.id }); await good('u1', 'work.begin', { words: 'Another scene' }); await good('u1', 'scene.open', { scene: 'perpetual-machine' }); };
    await start();
    expect(open()[0]).toBe('perpetual-machine'); expect(await aside()).toMatchObject({ title: 'Calibration', whose: 'person' }); expect(w.events).toContain('aside');
    // Taking back the round brings the unsaved scene, still unsaved.
    await good(w, 'work.decide', { keep: false }); expect(open()).toEqual(['calibration', 0.77, true]);
    // The button changes the two scenes, there and back, and the agent waits meanwhile.
    await start(); await good('u1', 'scene.edit', { edits: exposure(0.2) });
    await good(w, 'work.swap', { id: (await aside())!.id });
    expect(open()).toEqual(['calibration', 0.77, true]); expect(await aside()).toMatchObject({ whose: 'agent' }); expect(await code('u1', 'scene.edit', { edits: exposure(0.1) })).toBe('work.paused');
    await good(w, 'work.swap', { id: (await aside())!.id }); expect(open().slice(0, 2)).toEqual(['perpetual-machine', 0.2]);
    await good(w, 'work.swap', { id: (await aside())!.id });
    // What the person did after that stays, also when the round goes.
    w.engine.edit([{ op: 'set-grade', value: { contrast: 1.2 } }], 'you'); await good(w, 'work.mine', { places: [{ place: '~grade.contrast', name: 'Contrast', now: '1.2' }], settled: true });
    await good(w, 'work.decide', { keep: false }); expect(open()).toEqual(['calibration', 0.77, true]); expect(w.engine.document.grade.contrast).toBe(1.2);
    // A change of the person in the middle of a round stays as well, and it stays theirs.
    await w.view.open('calibration'); await good('u1', 'work.begin', { words: 'Another scene' }); await good('u1', 'scene.edit', { edits: exposure(0.3) });
    w.engine.edit([{ op: 'set-grade', value: { contrast: 1.3 } }], 'you'); await good(w, 'work.mine', { places: [{ place: '~grade.contrast', name: 'Contrast', now: '1.3' }], settled: true });
    await good('u1', 'scene.open', { scene: 'perpetual-machine' });
    await good(w, 'work.mine', { places: [{ place: '~grade.bloom', name: 'Bloom', now: '1' }], settled: true, scene: 'calibration' }); expect((await state()).held).toEqual({});
    await good(w, 'work.swap', { id: (await aside())!.id }); expect(Object.keys((await state()).held)).toEqual(['~grade.contrast', '~grade.bloom']);
    await good(w, 'work.swap', { id: (await aside())!.id });
    await good(w, 'work.decide', { keep: false }); expect([open()[0], w.engine.document.grade.contrast, light() === 0.3]).toEqual(['calibration', 1.3, false]);
    // Kept work leaves the button in the list of earlier work.
    await start(); await good(w, 'work.decide', { keep: true });
    const last = (await state()).past.at(-1)!; expect(last.aside).toMatchObject({ whose: 'person' }); await good(w, 'work.swap', { id: last.aside!.id }); expect(open()).toEqual(['calibration', 0.77, true]);
  });
  it('survives a reload of the window', async () => {
    await good('a', 'work.begin', { words: 'Go on' });
    const { id, engine, view } = w;
    w.ws.close(); await new Promise((r) => setTimeout(r, 100)); const edit = code('a', 'scene.edit', { edits: exposure(0.4) });
    await new Promise((r) => setTimeout(r, 400)); w = await window(id, engine, view);
    expect(await edit).toBe('accepted'); expect((await state()).steps).toHaveLength(1);
  });
  it('goes on in a new window after its own was closed', async () => {
    const before = light();
    await good('a', 'work.begin', { words: 'Go on' }); await good('a', 'scene.edit', { edits: exposure(0.7) });
    const { engine, view } = w; w.ws.close(); await new Promise((r) => setTimeout(r, 200));
    w = await window(undefined, engine, view);
    await good(w, 'work.decide', { keep: false }); expect([light(), (await state()).round]).toEqual([before, null]);
  });
  it('one pause holds picture and sound, and a scene without sound is no error', async () => {
    const sound = async (): Promise<boolean> => (await good<{ paused: number | null }>('a', 'sound.state', { scene: 'perpetual-machine' })).paused !== null;
    expect([await code(w, 'work.pause', { on: true }), await code(w, 'work.pause', { on: false })]).toEqual(['accepted', 'accepted']);
    expect((await state()).round).toBeNull();
    await w.view.open('perpetual-machine');
    await good('a', 'sound.begin', { scene: 'perpetual-machine', task: 'Softer teeth' });
    await good(w, 'work.pause', { on: true }); expect(await sound()).toBe(true);
    await good(w, 'work.pause', { on: false }); expect(await sound()).toBe(false);
    await good(w, 'sound.pause', { scene: 'perpetual-machine', on: true }); expect((await state()).paused).not.toBeNull();
    await good(w, 'sound.pause', { scene: 'perpetual-machine', on: false }); expect((await state()).paused).toBeNull();
    expect(await code('a', 'sound.pause', { scene: 'perpetual-machine', on: true })).toBe('command.person');
  });

  it('composes the first score of a silent project, refuses overwrite and restores silence on Undo', async () => {
    const a = await good<import('../src/production.ts').ProductionView>(w, 'production.create', { title: 'A new sound', scenes: ['calibration'] });
    const scene = a.scenes[0].name, draft = { scene, instrument: 'glass', why: 'Catch the gleam' };
    await good('a', 'work.begin', { words: 'Add a bell' });
    await good(w, 'settings.set', { agents: { code: false } });
    expect(await code('a', 'sound.compose', draft)).toBe('agent.permission');
    await good(w, 'settings.set', { agents: { code: true } });
    expect(await code('a', 'sound.compose', draft)).toBe('accepted');
    expect(await code('a', 'sound.compose', draft)).toBe('sound.exists');
    const before = await good<{ files: unknown[] }>('a', 'sound.state', { scene });
    expect(before.files).toHaveLength(1);
    await good(w, 'work.decide', { keep: false });
    expect((await good<import('../src/production.ts').ProductionView>(w, 'production.read', { id: a.id })).scenes[0].score).toEqual([]);
  });
  it('offers the same optional first cut to a person and to a working agent', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const input = { title: 'First pass', scenes: ['calibration'], firstCut: true };
    const made = await good<Film>(w, 'production.create', input);
    expect(made.timing.total).toBeGreaterThan(0);
    expect(made.sequence.clips[0].scene).toBe(made.scenes[0].id);
    await good('a', 'work.begin', { words: 'Start a film from the shots' });
    const copy = await good<Film>('a', 'production.create', input);
    expect(copy.directionBy).toBe('agent');
    expect(copy.timing.total).toEqual(made.timing.total);
    expect(copy.id).not.toBe(made.id);
    expect(copy.sequence.clips[0].id).not.toBe(made.sequence.clips[0].id);
  });
  it('reserves film review decisions to a person, checks permissions and keeps an agent experiment separate', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const a = await good<Film>(w, 'production.create', { title: 'Alternatives', scenes: ['calibration'] });
    const scene = a.scenes[0].id, name = a.scenes[0].name, next = { id: a.id, base: a.base, title: 'Cool glass', note: 'A lower exposure.',
      picture: [{ scene, edits: [{ op: 'set-grade', value: { exposure: -0.75 } }] }] };
    await good('a', 'work.begin', { words: 'Make a separate take' });
    await good(w, 'settings.set', { agents: { change: false } });
    expect(await code('a', 'production.propose', next)).toBe('agent.permission');
    await good(w, 'settings.set', { agents: { change: true } });
    await good(w, 'work.pause', { on: true });
    expect(await code('a', 'production.propose', next)).toBe('work.paused');
    await good(w, 'work.pause', { on: false });
    const b = await good<Film>('a', 'production.propose', next);
    const take = b.takes[0].id;
    const select = { id: b.id, base: b.base, picks: [{ take, key: scene + '/~grade.exposure' }], why: 'Keep the glow' };
    expect(b.scenes[0].name).toBe(name);
    expect(await code('a', 'production.adopt', select)).toBe('command.person');
    expect(await code('a', 'production.decide', { id: b.id, base: b.base, decision: { op: 'decline', take } })).toBe('command.person');
    expect(await code('a', 'production.compare', { id: b.id, base: b.base, takes: [take] })).toBe('accepted');
    await good(w, 'work.decide', { keep: false });
    const selected = await good<Film>(w, 'production.adopt', select);
    expect(selected.scenes[0].name).not.toBe(name);
    expect(selected.review.decisions).toHaveLength(1);
    const old = await good<{ hash: string; document: SceneDocument }>(w, 'project.read', { name });
    const data = { document: { ...old.document, title: 'From another window' }, base: old.hash, name };
    expect(await code(w, 'project.save', data)).toBe('production.edition');
    expect(await code('b', 'scene.save', { name })).toBe('production.edition');
    expect(await code(w, 'sound.compose', { scene: name, instrument: 'glass', why: 'Old bell' })).toBe('production.edition');
    expect(await good(w, 'project.read', { name })).toEqual(old);
    expect(await code(w, 'project.save', { ...data, name: 'other-version', base: null })).toBe('accepted');
  });
  it('refuses a broken camera path before a take is saved', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const a = await good<Film>(w, 'production.create', { title: 'Transit', scenes: ['calibration'] });
    const picture = [{ scene: a.scenes[0].id, edits: [
      { op: 'add-node', value: { id: 'rail', generator: 'camera.path@1', params: { count: 3, p1: [1, 0, 0], p2: [2, 0, 0], p3: [2, 0, 0], closed: false } } },
      { op: 'set-shots', value: [{ id: 'main', camera: { node: 'rail', output: 'camera' }, start: 0, end: 4 }] },
    ] }];
    expect(await code(w, 'production.propose', { id: a.id, base: a.base, title: 'Slide', note: 'Frame', picture })).toBe('camera.path-points');
    expect((await good<Film>(w, 'production.read', { id: a.id })).takes).toHaveLength(0);
  });
  it.runIf(process.env['GENESIS_LIVE_CODEX'] !== '1')('keeps film edits in the round while its agent works beside the window', async () => {
    type Film = import('../src/production.ts').ProductionView;
    type View = { steps: { kind: string; film?: { id: string }; production?: string }[]; past: { productions?: string[] }[] };
    const { run } = await good<{ run: { agent: string } }>(w, 'agent.start', { program: 'codex' });
    const agent = run.agent, view = () => good<View>(w, 'work.state');
    try {
      await good(agent, 'work.begin', { words: 'Make a private first cut' });
      const f = await good<Film>(agent, 'production.create', { title: 'The almanac', scenes: ['calibration'] });
      const original = w.engine.document;
      await good(agent, 'scene.use', { window: 'beside' });
      await good('separate', 'scene.use', { window: 'beside' });
      const other = await good<Film>('separate', 'production.create', { title: 'Another film', scenes: ['calibration'], firstCut: true });
      const edit = { id: f.id, base: f.base, changes: [{ op: 'insert', scene: f.scenes[0].id, shot: 'main', frames: 22 }] };
      await good(w, 'work.pause', { on: true });
      expect(await code(agent, 'sequence.edit', edit)).toBe('work.paused');
      await good(w, 'work.pause', { on: false });
      const cut = await good<Film>(agent, 'sequence.edit', edit);
      const mixed = await good<Film>(agent, 'mix.edit', { id: f.id, base: cut.base, changes: [{ op: 'master', gain: -3 }] });
      expect(mixed.mix.master).toBe(-3);
      await good(agent, 'production.checkpoint', { id: f.id, base: mixed.base, title: 'A lower voice', note: 'Less gain' });
      expect(w.engine.document).toBe(original);
      const steps = (await view()).steps;
      expect(steps.flatMap((x) => x.film ? [x.film.id] : [])).toEqual([f.id, f.id]);
      expect(steps.map((x) => x.production)).toEqual([f.id, f.id, f.id, f.id]);
      await good(agent, 'scene.use', { window: w.id });
      expect(await good(w, 'work.decide', { keep: false })).toMatchObject({ left: [] });
      const back = await good<Film>(w, 'production.read', { id: f.id });
      expect(back.sequence).toEqual(f.sequence);
      expect(back.mix).toEqual(f.mix);
      expect(back.takes[0].title).toBe('A lower voice');
      expect((await view()).past.at(-1)?.productions).toEqual([f.id]);
      await good(agent, 'scene.create', { document: (await good<{ document: SceneDocument }>(w, 'project.read', { name: back.scenes[0].name })).document });
      expect((await good<View>(agent, 'work.state')).past.at(-1)?.productions).toEqual([f.id]);
      await good(agent, 'scene.create', { document: (await good<{ document: SceneDocument }>(w, 'project.read', { name: other.scenes[0].name })).document });
      expect((await good<View>(agent, 'work.state')).past).toEqual([]);
      expect((await good<Film>(w, 'production.read', { id: other.id })).base).toBe(other.base);
    } finally { await awaitStop(); }
  });
  it('gates film sound, respects Pause, and undoes a mix edit through the picture round', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const a = await good<Film>(w, 'production.create', { title: 'The clock', scenes: ['calibration'] });
    const data = { id: a.id, base: a.base }, edit = { ...data, changes: [{ op: 'master', gain: -3 }] };
    await good(w, 'settings.set', { agents: { change: false, film: false } });
    expect(await code('a', 'mix.edit', edit)).toBe('agent.permission');
    expect(await code('a', 'mix.render', data)).toBe('agent.permission');
    expect(await code('a', 'project.accept', { id: 'a'.repeat(64), code: true, recordings: ['import-' + 'b'.repeat(64)] })).toBe('command.person');
    await good(w, 'settings.set', { agents: { change: true, film: true } });
    await good('a', 'work.begin', { words: 'Leave room for the bells' });
    await good(w, 'work.pause', { on: true });
    expect(await code('a', 'mix.edit', edit)).toBe('work.paused');
    expect(await code('a', 'mix.render', data)).toBe('work.paused');
    await good(w, 'work.pause', { on: false });
    expect((await good<Film>('a', 'mix.edit', edit)).mix.master).toEqual(-3);
    await good(w, 'work.decide', { keep: false });
    expect((await good<Film>(w, 'production.read', { id: a.id })).mix.master).toEqual(0);
  });
  it('checks the sequence permissions, applies a batch once and protects the next manual edit', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const a = await good<Film>(w, 'production.create', { title: 'The clock', scenes: ['calibration'] });
    const insert = { id: a.id, base: a.base, changes: [{ op: 'insert', scene: a.scenes[0].id, shot: 'main', frames: 22 }, { op: 'mark', title: 'Impact', frame: 9 }] };
    await good(w, 'settings.set', { agents: { change: false, film: false } });
    expect(await code('a', 'sequence.edit', insert)).toBe('agent.permission');
    expect(await code('a', 'sequence.render', { id: a.id, base: a.base })).toBe('agent.permission');
    await good(w, 'settings.set', { agents: { change: true, film: true } });
    await good('a', 'work.begin', { words: 'Shorten this cut' });
    await good(w, 'work.pause', { on: true });
    expect(await code('a', 'sequence.edit', insert)).toBe('work.paused');
    await good(w, 'work.pause', { on: false });
    const b = await good<Film>('a', 'sequence.edit', insert);
    expect(b.timing.total).toBe(22);
    await good(w, 'work.decide', { keep: false });
    const old = await good<Film>(w, 'production.read', { id: a.id });
    expect(old.sequence).toEqual(a.sequence);
    await good('a', 'work.begin', { words: 'Try again' });
    const again = await good<Film>('a', 'sequence.edit', { ...insert, base: old.base });
    await good(w, 'sequence.edit', { id: a.id, base: again.base, changes: [{ op: 'fade', frames: 3 }] });
    await good(w, 'work.decide', { keep: false });
    expect((await good<Film>(w, 'production.read', { id: a.id })).sequence.fade).toBe(3);
  });
  it('shares the film edit with the person, checks permissions and honours Pause and Undo', async () => {
    type Film = import('../src/production.ts').ProductionView;
    const a = await good<Film>(w, 'production.create', { title: 'The clock', scenes: ['calibration', 'perpetual-machine'] });
    expect(a.scenes.length).toBe(2);
    expect(await code('a', 'project.remove', { name: a.scenes[0].name })).toBe('project.film');
    const next = { id: a.id, base: a.base, change: { op: 'title', title: 'One day' }, why: 'Use the length of one revolution.' };
    await good(w, 'settings.set', { agents: { change: false } });
    expect(await code('a', 'production.edit', next)).toBe('agent.permission');
    expect(await code('a', 'production.history', { id: a.id, base: a.base, op: 'undo' })).toBe('command.person');
    expect(await code('a', 'production.read', { id: a.id })).toBe('accepted');
    await good(w, 'settings.set', { agents: { change: true } });
    await good('a', 'work.begin', { words: 'Name this film' });
    await good(w, 'work.pause', { on: true });
    expect(await code('a', 'production.edit', next)).toBe('work.paused');
    await good(w, 'work.pause', { on: false });
    expect((await good<Film>('a', 'production.edit', next)).title).toBe('One day');
    expect((await state()).steps.at(-1)).toMatchObject({ kind: 'file', what: 'film', why: next.why });
    await good(w, 'work.decide', { keep: false });
    expect((await good<Film>(w, 'production.read', { id: a.id })).title).toBe(a.title);
  });

  describe('an agent looks into the window', () => {
    const allow = (agents: object): Promise<unknown> => good(w, 'settings.set', { agents }), file = (): string => join(box.dir, '.genesis/settings.json');
    afterEach(() => { rmSync(file(), { force: true }); delete stand['page.look']; delete stand['page.measure']; });
    it('reads what the person sees, also with the state of the work', async () => {
      expect(await good('l', 'studio.look')).toMatchObject({ window: w.id, scene: 'calibration', views: { inFront: ['picture', 'film'], behind: ['curves'] }, time: 1.5 });
      expect(await good('l', 'work.state')).toMatchObject({ sees: { scene: 'calibration', time: 1.5, views: ['picture', 'film'] } });
      expect(await good(w, 'work.state')).not.toHaveProperty('sees');
      expect([await code('l', 'studio.look', { window: 'nobody' }), await code('l', 'studio.show', { view: 'curves' })]).toEqual(['window.unknown', 'accepted']);
    });
    it('gets the messages of the window with the answer to a change, without the folders of this computer', async () => {
      expect(await good('n', 'scene.edit', { edits: exposure(0.2) })).not.toHaveProperty('window');
      w.view.say(`${join(box.dir, 'scenes', 'x.ts')} is broken, token ${at.token}`);
      const { window: news } = await good<{ window: { said: string[] } }>('n', 'scene.edit', { edits: exposure(0.3) });
      expect(news.said).toHaveLength(1); expect(news.said[0]).toMatch(/^scenes.x\.ts is broken, token …$/);
      expect(await good('n', 'scene.edit', { edits: exposure(0.2) })).not.toHaveProperty('window');
    });
    it('takes the picture, and the person sees that it did', async () => {
      const told: unknown[] = [];
      stand['page.look'] = async ({ upload, tell }) => {
        told.push(tell);
        if (upload) await fetch(`http://127.0.0.1:${at.port}/genesis/upload/${upload}`, { method: 'POST', headers: { authorization: `Bearer ${at.token}` }, body: new Uint8Array(4 * 4 * 4).fill(200) });
        return { ...w.view.report(), ...(upload ? { drawn: { width: 4, height: 4 } } : {}) };
      };
      await good('p', 'studio.look', { picture: true }); // no round, so the window has to say it
      await good('p', 'work.begin', { words: 'Look at it' });
      const r = await good<{ look: string }>('p', 'studio.look', { picture: true });
      expect(readFileSync(join(box.dir, r.look)).subarray(1, 4).toString()).toBe('PNG');
      await good('p', 'studio.look');
      expect(told).toEqual([true, false, undefined]);
      expect((await state()).steps).toMatchObject([{ kind: 'look', what: 'window', copy: true, width: 4 }]);
    });
    it('may do only what the person allows, whoever it says it is', async () => {
      const all = await good<{ agents: Record<string, boolean> }>('s', 'settings.get');
      expect(Object.values(all.agents).every(Boolean)).toBe(true);
      expect(await code('s', 'settings.set', { agents: { code: true } })).toBe('command.person');
      await allow({ change: false, code: false, look: false, show: false, measure: false, film: false });
      const tries: [string, object][] = [['scene.edit', { edits: exposure(1) }], ['scene.use', { window: 'beside', bring: true }], ['source.write', { path: CODE, text: 'export {};\n', base: null }], ['studio.look', {}], ['studio.show', { view: 'curves' }], ['studio.measure', {}], ['render.video', {}]];
      for (const [m, p] of tries) for (const who of ['s', 'you', 'person']) expect(await code(who, m, p), `${who} ${m}`).toBe('agent.permission');
      expect(await good('s', 'work.state')).not.toHaveProperty('sees');
      const model = await fetch(`http://127.0.0.1:${at.port}/genesis/models`, { method: 'POST', headers: { authorization: `Bearer ${at.token}` }, body: 'x' });
      expect(JSON.stringify(await model.json())).toContain('agent.permission');
      expect([await code('s', 'scene.get'), await code(w, 'scene.edit', { edits: exposure(0.1) })]).toEqual(['accepted', 'accepted']);
      expect(w.events).toContain('settings');
      await allow({ change: true }); expect([await code('s', 'scene.edit', { edits: exposure(0.2) }), await code('s', 'studio.look')]).toEqual(['accepted', 'agent.permission']);
      await allow({ bring: false }); expect(await code('s', 'model.bring', { path: 'x.glb' })).toBe('agent.permission');
      await allow({ bring: true }); expect(await code('s', 'model.bring', { path: 'x.glb' })).toBe('path.missing');
      await allow({ look: true, picture: false }); expect([await code('s', 'studio.look'), await code('s', 'studio.look', { picture: true })]).toEqual(['accepted', 'agent.permission']);
    });
    it('gains nothing from a damaged file, and has no way to write it', async () => {
      await allow({ code: false }); writeFileSync(file(), '{"agents":{"code":"yes"}}');
      expect([await code('d', 'source.write', { path: CODE, text: 'export {};\n', base: null }), await code('d', 'scene.edit', { edits: exposure(0.2) })]).toEqual(['agent.permission', 'accepted']);
      expect((await good<{ problem: string }>(w, 'settings.get')).problem).toContain('damaged');
      await allow({ code: true });
      const before = readFileSync(file(), 'utf8'), open = '{"agents":{}}';
      for (const path of ['.genesis/settings.json', 'scenes/../.genesis/settings.json', 'scenes\\..\\.genesis\\settings.json', join(box.dir, '.genesis/settings.json')]) expect(await code('d', 'source.write', { path, text: open, base: null }), path).not.toBe('accepted');
      for (const name of ['../../.genesis/settings', '..', 'settings.json']) { expect(await code('d', 'project.save', { name, document: { agents: {} }, base: null })).toBe('command.input'); expect(await code('d', 'scene.save', { name })).toBe('command.input'); }
      for (const out of ['.genesis/settings.json', '.genesis/settings.json:x.png']) expect(await code('d', 'render.frame', { out })).toBe('path.kind');
      expect(readFileSync(file(), 'utf8')).toBe(before);
    });
    it('measures in the render page with the scene of the window', async () => {
      let given: unknown; stand['page.measure'] = (p) => { given = p; return { verdict: 'fast enough' }; };
      expect(await good('m', 'studio.measure', { edits: exposure(1), seconds: 1 })).toEqual({ verdict: 'fast enough' });
      expect(given).toMatchObject({ document: { name: 'calibration' }, edits: exposure(1), seconds: 1, width: 1280 });
      for (const edit of [{ op: 'make-it-fast' }, { op: 'set-param', node: 'x' }, {}]) expect(await code('m', 'studio.measure', { edits: [edit] })).toBe('command.input');
    });
  });
});
