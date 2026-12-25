import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createLibrary } from '@genesis/library';
import { Engine } from '@genesis/runtime';
import { toDiagnostics, type SceneDocument, type SceneEdit } from '@genesis/sdk';
import { createExecutor, type StudioView } from '../../../apps/studio/src/bridge.ts';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { sandbox } from '../../../tools/lab.ts';
import { Kept } from '../src/kept.ts';
import { Windows } from '../src/windows.ts';

// Every test talks to a real host, which takes its time while the computer renders.
vi.setConfig({ testTimeout: 30_000 });

const library = createLibrary();
/** The document side of an engine, without a GPU. */
const engineOf = (): Engine => Object.assign(Object.create(Engine.prototype) as Engine, { registry: library, history: null, listeners: new Set(), lane: Promise.resolve() });
/** What Session does for agents, without its canvas. */
class View implements StudioView {
  clean: SceneDocument | null = null;
  problems = [];
  readonly engine: Engine;
  constructor(engine: Engine) { this.engine = engine; }
  get unsaved(): boolean { return this.engine.document !== this.clean; }
  hear(): void { /* nothing to do */ }
  subscribe(): () => void { return () => undefined; }
  async open(scene: string): Promise<boolean> { this.engine.open(findScene(scene)); this.clean = this.engine.document; return true; }
  take(d: SceneDocument, author: string): void { this.engine.open(d, author); this.clean = null; }
  saved(d: SceneDocument): void { this.clean = d; }
}
const exposure = (value: number): SceneEdit[] => [{ op: 'set-grade', value: { exposure: value } }];

describe('kept scenes', () => {
  it('come back whole, newest first, and only under names of their own', () => {
    const dir = mkdtempSync(join(tmpdir(), 'genesis-kept-')), kept = new Kept(dir), d = findScene('calibration');
    try {
      kept.put('window-0a1b2c3d', d); kept.put('agent-mcp-1', { ...d, title: 'Second' });
      expect(kept.list().map((k) => [k.id, k.from, k.title]).sort()).toEqual([['agent-mcp-1', 'agent', 'Second'], ['window-0a1b2c3d', 'window', d.title]]);
      expect(kept.read('window-0a1b2c3d')).toEqual(JSON.parse(JSON.stringify(d)));
      for (const id of ['../host', 'window-', 'window-../x', 'other-1']) expect(() => kept.read(id)).toThrow(/no kept scene/);
      kept.drop('window-0a1b2c3d');
      expect(kept.list().map((k) => k.id)).toEqual(['agent-mcp-1']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('where an agent works', () => {
  const socket = () => ({ send: () => undefined }), agent = (name: string) => ({ person: false as const, agent: name });
  it('stays the window in which it began, also after a reload', async () => {
    const w = new Windows(), a = socket(), b = socket();
    const id = w.open(a);
    expect(await w.place(agent('one'), true)).toBe(a);
    w.open(b);
    expect(await w.place(agent('one'), true)).toBe(a);
    expect(await w.place(agent('two'), true)).toBe(b);
    w.toFront(a);
    expect(await w.place(agent('two'), true)).toBe(b);
    w.close(a);
    const again = socket(), waiting = w.place(agent('one'), true);
    expect(w.open(again, id)).toBe(id);
    expect(await waiting).toBe(again);
  });
  it('gives a copied tab an id of its own', () => { const w = new Windows(), id = w.open(socket()); expect(w.open(socket(), id)).not.toBe(id); expect(w.open(socket(), '../../x')).toMatch(/^[a-f0-9]{8}$/); });
  it('asks once when a window opens next to unsaved work', async () => {
    const w = new Windows(), a = socket();
    expect(await w.place(agent('one'), true)).toBeNull();
    w.working('one', true); w.open(a);
    await expect(w.place(agent('one'), false)).rejects.toThrow(/unsaved edits/);
    w.use('one', null);
    expect(await w.place(agent('one'), true)).toBeNull();
    expect(await w.place(agent('two'), true)).toBe(a);
  });
  it('does not move a change to another window when its own was closed', async () => {
    const w = new Windows(), a = socket(), b = socket();
    w.open(a); await w.place(agent('one'), true); w.open(b); w.close(a);
    await expect(w.place(agent('one'), true)).rejects.toThrow(/was closed/);
    expect(await w.place(agent('one'), true)).toBe(b);
  }, 15_000);
});

/** A real host in a disposable copy of the project. Its pages are played by this test, so nothing touches the GPU. */
describe('two windows and two agents at one host', () => {
  type Reply = { ok: boolean; result: never; diagnostics: { code: string }[] };
  interface Page { ws: WebSocket; engine: Engine; view: View | null; id: string; ticket: string; tell(): void }
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, log = '';
  const pages: Page[] = [];
  const page = async (role: 'studio' | 'render', scene?: string, id?: string): Promise<Page> => {
    const engine = engineOf(), view = role === 'studio' ? new View(engine) : null, p = { engine, view, id: '', ticket: '' } as Page;
    if (scene) await view!.open(scene);
    const run = createExecutor(engine, '', view ?? undefined);
    p.ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=${role}&token=${at.token}${id ? `&window=${id}` : ''}`, { origin: `http://127.0.0.1:${at.port}` });
    p.tell = () => { const d = engine.document, { unsaved } = view!; p.ws.send(JSON.stringify({ state: { scene: d.name, title: d.title, unsaved }, ...(unsaved ? { document: d } : {}) })); };
    await new Promise<void>((done, no) => {
      p.ws.on('error', no);
      p.ws.on('open', () => { p.ws.send(JSON.stringify({ ready: {} })); if (role === 'render') setTimeout(done, 100); });
      p.ws.on('message', (raw) => void (async () => {
        const m = JSON.parse(String(raw)) as { event?: string; data: string; id: string; method: string; params: never; notes: object };
        if (m.event === 'window') p.id = m.data; else if (m.event === 'ticket') { p.ticket = m.data; done(); }
        if (m.event) return;
        try { const { result, ...left } = await run(m.method, m.params, m.notes); p.ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result }, ...left })); } catch (e) { p.ws.send(JSON.stringify({ id: m.id, reply: { ok: false, diagnostics: toDiagnostics(e) } })); }
      })());
    });
    pages.push(p);
    return p;
  };
  const shut = async (p: Page): Promise<void> => { pages.splice(pages.indexOf(p), 1); p.ws.close(); await new Promise((r) => setTimeout(r, 150)); };
  const call = async (who: string | Page, method: string, params: object = {}): Promise<Reply> => (await (await fetch(`http://127.0.0.1:${at.port}/genesis/rpc`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${at.token}`, ...(typeof who === 'string' ? { 'x-genesis-agent': who } : { 'x-genesis-window': who.ticket }) }, body: JSON.stringify({ method, params }) })).json()) as Reply;
  const good = async <T = { kept?: string; path?: string; undone?: boolean }>(...a: Parameters<typeof call>): Promise<T> => { const r = await call(...a); if (!r.ok) throw new Error(JSON.stringify(r.diagnostics)); return r.result as T; };
  const code = async (...a: Parameters<typeof call>): Promise<string> => { const r = await call(...a); return r.ok ? 'accepted' : r.diagnostics[0].code; };
  const light = async (who: string): Promise<number | undefined> => (await good<SceneDocument>(who, 'scene.get')).grade?.exposure;

  beforeAll(async () => {
    box = sandbox();
    const file = join(box.dir, '.genesis/windows-test/host.json');
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'windows-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    await page('render');
  }, 120_000);
  afterEach(async () => { for (const p of pages.filter((x) => x.view)) await shut(p); });
  afterAll(async () => { for (const p of [...pages]) p.ws.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); }, 120_000);

  it('gives each agent without a window an open scene of its own', async () => {
    await good('a1', 'scene.open', { scene: 'calibration' }); await good('a2', 'scene.open', { scene: 'perpetual-machine' });
    await good('a1', 'scene.edit', { edits: exposure(0.31) }); await good('a2', 'scene.edit', { edits: exposure(0.72) });
    expect([await light('a1'), await light('a2')]).toEqual([0.31, 0.72]);
    await good('a1', 'scene.undo');
    expect([await light('a1') === 0.31, await light('a2')]).toEqual([false, 0.72]);
  });
  it('brings the scenes of agents back when the render page starts again', async () => {
    await good('b1', 'scene.open', { scene: 'calibration' }); await good('b1', 'scene.edit', { edits: exposure(0.44) });
    await shut(pages.find((p) => !p.view)!); await page('render');
    expect(await light('b1')).toBe(0.44);
    await good('b1', 'scene.edit', { edits: exposure(0.45) });
    expect(await light('b1')).toBe(0.45);
  });
  it('keeps what an agent leaves unsaved', async () => {
    await good('c1', 'scene.open', { scene: 'calibration' }); await good('c1', 'scene.edit', { edits: exposure(0.55) });
    const { kept } = await good('c1', 'scene.open', { scene: 'perpetual-machine' });
    expect((await good<SceneDocument>('c1', 'scene.kept', { id: kept })).grade?.exposure).toBe(0.55);
    expect((await good('c1', 'scene.open', { scene: 'calibration' })).kept).toBeUndefined();
  });
  it('leaves the second window alone while an agent works in the first', async () => {
    const one = await page('studio', 'calibration');
    await good('d1', 'scene.edit', { edits: exposure(0.61) });
    const two = await page('studio', 'perpetual-machine');
    await good('d1', 'scene.edit', { edits: exposure(0.62) });
    expect([one.engine.document.grade?.exposure, two.view!.unsaved]).toEqual([0.62, false]);
    await good('d1', 'scene.use', { window: two.id }); await good('d1', 'scene.edit', { edits: exposure(0.63) });
    expect([one.engine.document.grade?.exposure, two.engine.document.grade?.exposure]).toEqual([0.62, 0.63]);
  });
  it('keeps the work of a person where it is', async () => {
    const w = await page('studio', 'calibration');
    await good('e1', 'scene.get'); w.engine.edit(exposure(0.7), 'you');
    expect(await code('e1', 'scene.open', { scene: 'perpetual-machine' })).toBe('scene.unsaved');
    expect(await code('e1', 'scene.undo')).toBe('step.not-yours');
    await good('e1', 'scene.edit', { edits: exposure(0.8) });
    expect(await code('e2', 'scene.undo')).toBe('step.not-yours');
    expect((await good('e1', 'scene.undo')).undone).toBe(true);
    expect(w.engine.document.grade?.exposure).toBe(0.7);
    // The other way out: a scene of its own.
    await good('e1', 'scene.use', { window: 'beside' }); await good('e1', 'scene.open', { scene: 'perpetual-machine' });
    expect([w.engine.document.name, (await good<SceneDocument>('e1', 'scene.get')).name]).toEqual(['calibration', 'perpetual-machine']);
  });
  it('refuses a change that was meant for the scene before', async () => {
    const w = await page('studio', 'calibration');
    await good('f1', 'scene.get'); await w.view!.open('perpetual-machine');
    expect(await code('f1', 'scene.edit', { edits: exposure(0.2) })).toBe('scene.changed');
    await good('f1', 'scene.get');
    expect(await code('f1', 'scene.edit', { edits: exposure(0.2) })).toBe('accepted');
  });
  it('never writes a picture over source code', async () => { expect(await code('p1', 'render.frame', { scene: 'calibration', out: 'packages/agent/src/host.ts' })).toBe('path.kind'); });
  it('counts a scene as saved after an agent saved it', async () => {
    const w = await page('studio', 'calibration');
    await good('g1', 'scene.edit', { edits: exposure(0.9) }); await good('g1', 'scene.save', { name: 'windows-check' });
    expect(w.view!.unsaved).toBe(false);
    expect((await good('g1', 'scene.open', { scene: 'perpetual-machine' })).kept).toBeUndefined();
  });
  it('offers the unsaved edits of a closed window, and stays on while one is open', async () => {
    const w = await page('studio', 'calibration'), { id } = w;
    w.engine.edit(exposure(0.33), 'you'); w.tell(); await new Promise((r) => setTimeout(r, 150));
    const kept = async (): Promise<string[]> => (await good<{ id: string }[]>('h1', 'scene.kept')).map((k) => k.id);
    expect(await kept()).not.toContain(`window-${id}`); // it is still open
    expect(await code('h1', 'host.stop')).toBe('host.in-use');
    await shut(w);
    expect(await kept()).toContain(`window-${id}`);
    const next = await page('studio', 'calibration');
    expect((await good<SceneDocument>(next, 'scene.kept', { id: `window-${id}` })).grade?.exposure).toBe(0.33);
    expect(await code('h1', 'scene.forget', { id: `window-${id}` })).toBe('command.person');
    await good(next, 'scene.forget', { id: `window-${id}` });
    expect(await kept()).not.toContain(`window-${id}`);
  });
});
