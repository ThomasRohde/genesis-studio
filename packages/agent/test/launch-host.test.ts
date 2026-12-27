import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { LaunchState } from '../src/launch.ts';
import { sandbox } from '../../../tools/lab.ts';
import { cube, glb } from '../../geometry/test/files.ts';
import { packFiles } from '../src/model-files.ts';

/** The start button at a real host in a disposable copy. It looks for agents in this copy only, so nothing can start by accident. */
describe('who may start an agent', () => {
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, ws: WebSocket, ticket = '', log = '';
  let showing: string | null = null;
  const events: LaunchState[] = [];
  const url = (): string => `http://127.0.0.1:${at.port}`;
  const post = async (method: string, headers: Record<string, string>, params: object = {}): Promise<{ status: number; code: string | undefined; result: LaunchState | undefined }> => {
    const r = await fetch(`${url()}/genesis/rpc`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ method, params }) }), m = (await r.json()) as { result?: LaunchState; diagnostics?: { code: string }[] };
    return { status: r.status, code: m.diagnostics?.[0].code, result: m.result };
  };
  const token = (): Record<string, string> => ({ authorization: `Bearer ${at.token}` });
  beforeAll(async () => {
    box = sandbox();
    const file = join(box.dir, '.genesis/launch-test/host.json'), env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...env, PATH: box.dir, GENESIS_AGENT_PATH: box.dir, GENESIS_HOST: 'launch-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=studio&token=${at.token}`, { origin: url() });
    await new Promise<void>((done, no) => {
      ws.on('error', no).on('open', () => ws.send(JSON.stringify({ ready: {} })));
      ws.on('message', (raw) => {
        const m = JSON.parse(String(raw)) as { event?: string; data: unknown; method?: string; id?: string };
        if (m.event === 'ticket') { ticket = String(m.data); done(); }
        if (m.event === 'agents') events.push(m.data as LaunchState);
        if (m.method === 'page.standing' && showing !== null) {
          const document = { title: 'The other scene', nodes: showing ? [{ params: { model: showing } }] : [] };
          ws.send(JSON.stringify({ id: m.id, reply: { ok: true, result: { document, unsaved: true, project: null, clean: null } } }));
        }
      });
    });
  });
  afterAll(async () => { ws?.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); });

  it('is only a studio window', async () => {
    const start = { program: 'claude' };
    expect((await post('agent.start', {}, start)).status).toBe(401);
    expect((await post('agent.start', { ...token(), origin: 'https://example.com' }, start)).status).toBe(403);
    expect((await post('agent.start', { ...token(), 'x-genesis-agent': 'one' }, start)).code).toBe('command.person');
    expect((await post('agent.start', { ...token(), 'x-genesis-window': 'f'.repeat(64) }, start)).code).toBe('command.person');
    const me = { ...token(), 'x-genesis-window': ticket };
    expect((await post('agent.start', me, start)).code).toBe('agent.missing');
    expect((await post('agent.start', me, { program: 'cmd' })).code).toBe('command.input');
    expect((await post('agent.start', me, { program: 'claude', args: ['x'] })).code).toBe('command.input');
    expect((await post('agent.signed', me, start)).code).toBe('agent.missing');
    expect((await post('agent.look', { ...token(), 'x-genesis-agent': 'one' })).code).toBe('command.person');
    const { result } = await post('agent.list', me);
    expect(result).toMatchObject({ run: null, programs: [{ id: 'claude', installed: false }, { id: 'codex', installed: false }, { id: 'antigravity', installed: false }] });
    expect(events).toEqual([]);
  });
  it('takes a model only with the token, and never a path outside the project', async () => {
    const c = cube(), body = packFiles([{ name: 'cube.glb', bytes: glb(c.json, c.bin) }]), send = async (headers: Record<string, string>): Promise<{ status: number; id?: string }> => { const r = await fetch(`${url()}/genesis/models`, { method: 'POST', headers, body }), m = (await r.json()) as { result?: { id: string } }; return { status: r.status, ...(m.result ? { id: m.result.id } : {}) }; };
    const get = async (id: string, headers = token()): Promise<number> => (await fetch(`${url()}/genesis/models/${id}`, { headers })).status;
    expect((await send({})).status).toBe(401); expect((await send({ ...token(), origin: 'https://example.com' })).status).toBe(403);
    const { status, id } = await send(token());
    expect(status).toBe(200); expect(id).toMatch(/^cube-[0-9a-f]{12}$/);
    expect([await get(id!), await get(id!, {}), await get('cube-0123456789ab'), await get('..%2f..%2fpackage.json')]).toEqual([200, 401, 404, 404]);
    expect((await post('model.list', { ...token(), 'x-genesis-agent': 'one' })).result).toMatchObject({ models: [{ id, triangles: 12 }] });
    // An agent imports only what lies in the project folder, through no link that leads out, and cannot take a model away.
    const bring = (path: unknown) => post('model.bring', { ...token(), 'x-genesis-agent': 'one' }, { path }), own = cube();
    mkdirSync(join(box.dir, 'incoming')); writeFileSync(join(box.dir, 'incoming/stone.glb'), glb(own.json, own.bin)); writeFileSync(join(box.dir, 'incoming/secret.txt'), 'x');
    const brought = await bring('incoming/stone.glb');
    expect(brought.result).toMatchObject({ title: 'Stone', triangles: 12 }); expect(brought.result).not.toHaveProperty('step');
    // A folder of its own behind the link, so that nothing else can be lost if the copy is emptied through it.
    const strange = mkdtempSync(join(tmpdir(), 'genesis-model-')); writeFileSync(join(strange, 'x.glb'), glb(own.json, own.bin));
    symlinkSync(strange, join(box.dir, 'incoming/away'), 'junction');
    expect((await bring('incoming/away/x.glb')).code).toBe('path.outside');
    expect((await bring(join(strange, 'x.glb'))).code).toBe('path.outside');
    unlinkSync(join(box.dir, 'incoming/away')); rmSync(strange, { recursive: true });
    expect((await bring('incoming/secret.txt')).code).toBe('path.kind');
    expect((await bring(['incoming/stone.glb', '../x.png'])).code).toBe('path.outside');
    expect((await post('model.import', { ...token(), 'x-genesis-agent': 'one' }, { file: 'C:/x.glb' })).code).toBe('command.person');
    expect((await post('model.import', { ...token(), 'x-genesis-window': ticket }, { file: 'C:/x.glb' })).code).toBe('command.terminal');
    expect((await post('model.remove', { ...token(), 'x-genesis-agent': 'one' }, { id })).code).toBe('command.person');
    const remove = () => post('model.remove', { ...token(), 'x-genesis-window': ticket }, { id });
    expect((await remove()).code).toBe('window.silent');
    showing = id!;
    expect((await remove()).code).toBe('model.in-use');
    expect(await get(id!)).toBe(200);
    showing = '';
    expect((await remove()).code).toBeUndefined();
    expect(await get(id!)).toBe(404);
  });
  it('gets fewer tools from the MCP server when the studio started it', async () => {
    const tools = async (env: Record<string, string>): Promise<string[]> => {
      const mcp = spawn(process.execPath, ['packages/agent/src/mcp.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'launch-test', ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
      try {
        return await new Promise<string[]>((done) => {
          createInterface({ input: mcp.stdout }).on('line', (l) => { const m = JSON.parse(l) as { id?: number; result: { tools: { name: string }[] } }; if (m.id === 1) for (const x of [{ method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }]) mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...x })}\n`); if (m.id === 2) done(m.result.tools.map((t) => t.name)); });
          mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })}\n`);
        });
      } finally { mcp.kill(); }
    };
    const [usual, started] = await Promise.all([tools({}), tools({ GENESIS_STARTED: '1' })]);
    const left = usual.filter((t) => !started.includes(t)).sort();
    expect(left).toEqual(['host_stop', 'job_cancel', 'project_remove', 'studio_open']);
    expect(started.some((t) => t.startsWith('agent_'))).toBe(false);
    expect(started.filter((t) => t.startsWith('model_'))).toEqual(['model_list', 'model_bring']);
  });
});
