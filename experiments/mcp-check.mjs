// Talks to the MCP server over stdio as a client would. Prints what each call returns.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
const p = spawn(process.execPath, ['packages/agent/src/mcp.ts'], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = new Map(); let id = 0;
createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); });
const ask = (method, params) => new Promise((ok) => { const n = ++id; waiting.set(n, ok); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); });
const init = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } });
console.log('init', init.result?.protocolVersion, init.result?.serverInfo, 'instructions', init.result?.instructions?.length);
p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
const tools = await ask('tools/list', {});
console.log('tools', tools.result?.tools.map((t) => t.name).join(' ') ?? tools.error);
for (const [name, args] of [['scene_list', {}], ['render_frame', { mode: 'preview', scene: 'perpetual-machine', time: 3, width: 1920, height: 1080 }], ['scene_edit', { edits: [{ op: 'set-param', node: 'wave', param: 'lobes', value: 900 }] }], ['generators_describe', { id: 'mechanics.nothing' }]]) {
  const r = await ask('tools/call', { name, arguments: args });
  console.log(name, r.error ?? { isError: r.result.isError, content: r.result.content.map((c) => (c.type === 'image' ? `${c.mimeType} ${c.data.length} chars` : c.text.slice(0, 260))) });
}
p.stdin.end();
