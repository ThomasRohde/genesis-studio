import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CommandName, RpcResult } from './protocol.ts';
import { packFiles } from './model-files.ts';

// Windows looks for a program in the current folder first. An ffmpeg.exe that came with somebody's project must not be started for the real one.
process.env['NoDefaultCurrentDirectoryInExePath'] = '1';
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
/**
 * Arguments for a process that runs what somebody else wrote: it may read these parts of the project, and it has no other files, no network and no
 * programs. Node 24 leaves the network open in this mode without a word, so it is refused. Node itself calls this a seat belt and no wall.
 */
export function closedOff(...parts: string[]): string[] {
  if (!process.allowedNodeEnvironmentFlags.has('--allow-net')) throw new Error(`Node ${process.versions.node} cannot keep the code of others away from the network. Install Node 25 or newer`);
  return ['--permission', ...parts.map((p) => `--allow-fs-read=${join(ROOT, p)}`)];
}
/** A frozen host renders from a snapshot of the source taken when it starts, so edits cannot disturb long renders. */
export const FROZEN = process.env['GENESIS_FROZEN'] === '1';
/** Threads that work side by side set GENESIS_HOST, so that each one has its own browser and render queue. */
export const STATE_DIR = join(ROOT, '.genesis', `${process.env['GENESIS_HOST'] ?? 'dev'}${FROZEN ? '-frozen' : ''}`);
export const STATE_FILE = join(STATE_DIR, 'host.json');
/** Agents that share a host have names, so that each one keeps its own open scene and signs its steps. The MCP server makes one up when it starts. */
let agent = process.env['GENESIS_AGENT'] || 'agent';
export const nameAgent = (fallback: string): void => { agent = process.env['GENESIS_AGENT'] || fallback; };
export interface HostState { readonly port: number; readonly token: string; readonly pid: number }

export function readState(): HostState | null {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) as HostState; } catch { return null; }
}
async function alive(s: HostState | null): Promise<HostState | null> {
  if (!s) return null;
  // A host that is busy answers late. Taking it for dead would start a second one next to it.
  for (let i = 0; i < 4; i++) try {
    const r = await fetch(`http://127.0.0.1:${s.port}/genesis/ping`, { headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(2000) });
    return r.ok ? s : null;
  } catch (e) { if (!(e instanceof DOMException && e.name === 'TimeoutError')) return null; }
  return null;
}
/** Only one of several programs that need a host at the same moment starts it. A lock that is left over from a crash ends by its age. */
function lock(file: string): boolean {
  try { if (Date.now() - statSync(file).mtimeMs > 45_000) rmSync(file, { force: true }); } catch { /* there is none */ }
  try { closeSync(openSync(file, 'wx')); return true; } catch { return false; }
}

/** Finds the running host or starts one that outlives this process. */
export async function connect(start = true): Promise<HostState> {
  const found = await alive(readState());
  if (found) return found;
  if (!start) throw new Error('the render host is not running');
  mkdirSync(STATE_DIR, { recursive: true });
  const starting = join(STATE_DIR, 'starting'), mine = lock(starting);
  try {
    // Another program may have started one since the first look.
    const other = await alive(readState());
    if (other) return other;
    if (mine) {
      rmSync(STATE_FILE, { force: true });
      const log = openSync(join(STATE_DIR, 'host.log'), 'w');
      spawn(process.execPath, [join(ROOT, 'packages/agent/src/host.ts')], { cwd: ROOT, detached: true, stdio: ['ignore', log, log], windowsHide: true }).unref();
    }
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const s = await alive(readState());
      if (s) return s;
    }
  } finally { if (mine) rmSync(starting, { force: true }); }
  throw new Error(`the render host did not start, see ${join(STATE_DIR, 'host.log')}`);
}

export async function call(state: HostState, method: CommandName, params: unknown): Promise<RpcResult> {
  return post(state, '/genesis/rpc', 'application/json', JSON.stringify({ method, params, interactive: process.env['GENESIS_STARTED'] === '1' }));
}
async function post(state: HostState, path: string, type: string, body: string | Uint8Array): Promise<RpcResult> {
  // Not fetch, which gives up when an answer takes more than five minutes. A long reel in 4K takes more.
  const text = await new Promise<string>((resolve, reject) => {
    const q = request({ host: '127.0.0.1', port: state.port, path, method: 'POST', headers: { 'content-type': type, 'content-length': Buffer.byteLength(body), authorization: `Bearer ${state.token}`, 'x-genesis-agent': agent } }, (r) => {
      const parts: Buffer[] = [];
      r.on('data', (b: Buffer) => parts.push(b)).on('end', () => resolve(Buffer.concat(parts).toString('utf8'))).on('error', reject);
    });
    q.on('error', reject).end(body);
  });
  return JSON.parse(text) as RpcResult;
}
/** The usual second file of a model has the same name and lies next to it. */
export function withSecond(paths: readonly string[]): string[] {
  const [one] = paths, second = one === undefined ? undefined : { '.gltf': '.bin', '.obj': '.mtl' }[extname(one).toLowerCase()], beside = second && one.slice(0, -extname(one).length) + second;
  return paths.length === 1 && beside && existsSync(beside) ? [one, beside] : [...paths];
}
/** Reads the files of a model here, with the rights of the one who types the command, and gives their bytes to the host. */
export async function sendModel(state: HostState, given: unknown): Promise<RpcResult> {
  const paths = withSecond((Array.isArray(given) ? given : [given]).filter((x): x is string => typeof x === 'string' && x !== 'true').map((x) => resolve(x)));
  if (paths.length === 0) throw new Error('give the file of the model: genesis model.import --file <path>. For several files: --file \'["a.gltf","a.bin"]\'');
  return post(state, '/genesis/models', 'application/octet-stream', packFiles(paths.map((p) => ({ name: basename(p), bytes: readFileSync(p) }))));
}
