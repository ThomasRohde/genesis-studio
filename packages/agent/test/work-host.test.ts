import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { toDiagnostics, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { createExecutor, type StudioView } from '../../../apps/studio/src/bridge.ts';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { sandbox } from '../../../tools/lab.ts';
import type { ProjectRef, Start, WorkView } from '../src/work.ts';

const library = createLibrary();
const engineOf = (): Engine => Object.assign(Object.create(Engine.prototype) as Engine, { registry: library, history: null, listeners: new Set(), lane: Promise.resolve() });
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
  const stand: Record<string, () => unknown> = { 'page.trial': () => ({ problems: [], alone: [], skipped: [] }), 'page.library': () => ++libraries };
  const window = async (id?: string, engine = engineOf(), view = new View(engine), role = 'studio'): Promise<Page> => {
    const p = { engine, view, id: '', ticket: '', events: [] as string[] } as unknown as Page, run = createExecutor(engine, '', view);
    p.ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=${role}&token=${at.token}${id ? `&window=${id}` : ''}`, { origin: `http://127.0.0.1:${at.port}` });
    await new Promise<void>((done, no) => {
      p.ws.on('error', no); p.ws.on('open', () => { p.ws.send(JSON.stringify({ ready: {} })); if (role === 'render') setTimeout(done, 100); });
      p.ws.on('message', (raw) => void (async () => {
        const m = JSON.parse(String(raw)) as { event?: string; data: string; id: string; method: string; params: never; notes: object };
        if (m.event === 'window') p.id = m.data; else if (m.event === 'ticket') { p.ticket = m.data; done(); } else if (m.event) p.events.push(m.event);
        if (m.event) return;
        try { const { result, ...left } = stand[m.method] ? { result: stand[m.method]() } : await run(m.method, m.params, m.notes); p.ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result }, ...left })); } catch (e) { p.ws.send(JSON.stringify({ id: m.id, reply: { ok: false, diagnostics: toDiagnostics(e) } })); }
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
    const file = join(box.dir, '.genesis/work-test/host.json');
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'work-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    render = await window(undefined, undefined, undefined, 'render'); w = await window(); await w.view.open('calibration');
  });
  afterEach(async () => { await call(w, 'work.pause', { on: false }); if ((await state()).round) await good(w, 'work.decide', { keep: false }); await w.view.open('calibration'); });
  afterAll(async () => { w?.ws.close(); render?.ws.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); });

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
    expect((await good<SceneDocument>(w, 'work.before')).grade.exposure).toBe(before);
    await good('codex-1', 'work.show', { says: 'Please look' });
    await good(w, 'work.decide', { keep: false });
    expect([light(), (await state()).past.at(-1)?.verdict]).toEqual([before, 'undone']);
    expect(w.engine.timeline.entries.at(-1)?.author).toBe('you');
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
    const one = await good<{ hash: string }>('a', 'source.write', { path: CODE, text: 'export const a = 1;\n', base: null, why: 'New file' });
    await good('a', 'source.write', { path: CODE, text: 'export const a = 2;\n', base: one.hash, why: 'Two is better' });
    await good(w, 'work.revert', { step: 2 });
    expect(readFileSync(join(box.dir, CODE), 'utf8')).toBe('export const a = 1;\n');
    expect(await code(w, 'work.revert', { step: 1 })).toBe('source.keep');
    // A new generator has a folder of its own, and there the file goes again.
    const made = 'packages/library/src/made/work-test.ts', list = (): string => readFileSync(join(box.dir, 'packages/library/src/made/index.ts'), 'utf8');
    await good('a', 'source.write', { path: made, text: 'export const b = 1;\n', base: null, why: 'New generator' }); expect(list()).toContain('./work-test.ts');
    await good(w, 'work.revert', { step: 3 });
    expect([existsSync(join(box.dir, made)), list().includes('./work-test.ts')]).toEqual([false, false]);
  }); // the type checker reads the whole project first
  it('goes back to the first scene after another one was opened', async () => {
    await good('a', 'work.begin', { words: 'Look at the machine' }); await good('a', 'scene.open', { scene: 'perpetual-machine' });
    expect((await state()).steps).toMatchObject([{ kind: 'scene', scene: 'perpetual-machine' }]);
    await good(w, 'work.decide', { keep: false });
    expect([w.engine.document.name, w.view.unsaved]).toEqual(['calibration', false]);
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
});
