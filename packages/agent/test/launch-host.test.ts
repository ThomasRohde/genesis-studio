import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { LaunchState } from '../src/launch.ts';
import { sandbox } from '../../../tools/lab.ts';

/** The start button at a real host in a disposable copy. No agent is on its PATH, so nothing can start by accident. */
describe('who may start an agent', () => {
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, ws: WebSocket, ticket = '', log = '';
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
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...env, PATH: box.dir, GENESIS_HOST: 'launch-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=studio&token=${at.token}`, { origin: url() });
    await new Promise<void>((done, no) => {
      ws.on('error', no).on('open', () => ws.send(JSON.stringify({ ready: {} })));
      ws.on('message', (raw) => { const m = JSON.parse(String(raw)) as { event?: string; data: unknown }; if (m.event === 'ticket') { ticket = String(m.data); done(); } if (m.event === 'agents') events.push(m.data as LaunchState); });
    });
  }, 120_000);
  afterAll(async () => { ws?.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); }, 30_000);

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
    const { result } = await post('agent.list', me);
    expect(result).toMatchObject({ run: null, programs: [{ id: 'claude', installed: false }, { id: 'codex', installed: false }, { id: 'antigravity', installed: false }] });
    expect(events).toEqual([]);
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
    expect(left).toEqual(['host_stop', 'job_cancel', 'project_remove', 'project_save', 'sound_write', 'source_write', 'studio_open']);
    expect(started.some((t) => t.startsWith('agent_'))).toBe(false);
  }, 60_000);
});
