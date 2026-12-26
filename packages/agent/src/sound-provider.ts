import { spawn } from 'node:child_process';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { cleanEnv } from './launch.ts';
import { recording } from './recording.ts';

/** A short-lived client for a single approved recording. There is no model turn,
 * no tool dispatch from the agent and no generation retry. Only the host sees the links. */
export async function generate(file: string, description: string, seconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const cwd = mkdtempSync(join(tmpdir(), 'genesis-sound-'));
  const settings = ['apps._default.enabled=false', 'apps.connector_openai_audiogen.enabled=true',
    'apps.connector_openai_audiogen.default_tools_enabled=false',
    ...['generate_audio', 'get_audio_result'].map((t) => 'apps.connector_openai_audiogen.tools.' + t + '.enabled=true')];
  const child = spawn(file, ['app-server', '--stdio', '--enable', 'apps', '--disable', 'plugins', '--disable', 'hooks',
    ...settings.flatMap((s) => ['-c', s])], { cwd, env: cleanEnv(process.env), windowsHide: true, signal, stdio: ['pipe', 'pipe', 'ignore'] });
  const failure = new Error('Sound did not return a recording. Check Codex and your Sound access. No automatic retry.');
  let id = 0, closed = false;
  const waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  const stop = (): void => { closed = true; for (const w of waiting.values()) w.reject(failure); waiting.clear(); };
  child.on('error', stop).on('close', () => { stop(); try { rmdirSync(cwd); } catch { /* never delete files made by another program */ } });
  child.stdin.on('error', stop);
  const send = (payload: object): void => { child.stdin.write(JSON.stringify(payload) + '\n'); };
  const ask = (method: string, params: object): Promise<any> => new Promise((resolve, reject) => {
    if (closed) return reject(failure);
    waiting.set(++id, { resolve, reject }); send({ id, method, params });
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      const m = JSON.parse(line);
      if (m.method) {
        if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'Unavailable' } });
        return;
      }
      const w = waiting.get(m.id); waiting.delete(m.id);
      if (m.error) w?.reject(failure); else w?.resolve(m.result);
    } catch { stop(); }
  });
  try {
    await ask('initialize', { clientInfo: { name: 'genesis', version: '1.0' }, capabilities: { experimentalApi: true } });
    send({ method: 'initialized' });
    const { thread } = await ask('thread/start', { ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', cwd });
    const use = (tool: string, args: object) => ask('mcpServer/tool/call', { threadId: thread.id, server: 'codex_apps', tool, arguments: args });
    signal.throwIfAborted();
    let result = await use('sound.generate_audio', { caption: { description }, seconds });
    for (;;) {
      if (result?.isError || !Array.isArray(result?.content)) throw failure;
      const links = result.content.filter((x: { type: string }) => x.type === 'resource_link');
      if (links.length) return recording.parse({ links }).links;
      const text = result.content.map((x: { text?: string }) => x.text ?? '').join(' ');
      const task = /audiogen_[a-z0-9_-]+/i.exec(text)?.[0];
      if (!task || !/\bpending\b/i.test(text) || /blocked|failed|error/i.test(text)) throw failure;
      await delay(Math.max(10, Number(/(\d+) seconds/i.exec(text)?.[1]) || 15) * 1000, undefined, { signal });
      result = await use('sound.get_audio_result', { task_id: task });
    }
  } catch { throw failure; } finally { child.kill(); }
}
