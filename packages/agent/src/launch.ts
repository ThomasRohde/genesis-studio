import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { GenesisError } from '@genesis/sdk';
import { ROOT } from './client.ts';
import type { ProgramId } from './launch-commands.ts';

/**
 * Starts Claude, Codex or Antigravity when a person presses the button, and stops what it started.
 *
 * An agent that nobody sits beside gets less than one in a terminal: only the MCP server of the studio, no shell, no files,
 * an empty folder to stand in, and of the commands that a client asks a person about first only those with an undo in the studio (`forStarted`). Each program
 * keeps its own permission checks. They allow this one server, and what they would ask about is refused.
 */
export interface ProgramInfo { readonly id: ProgramId; readonly name: string; readonly installed: boolean; /** Why it cannot be started. */ readonly why?: string }
export interface Run { readonly program: ProgramId; readonly name: string; /** Signs its steps with this name. */ readonly agent: string; readonly since: number; readonly state: 'running' | 'ended' | 'stopped' | 'failed'; /** In words, when it failed. */ readonly reason?: string }
export interface LaunchState { readonly programs: readonly ProgramInfo[]; readonly run: Run | null }

/** They end the work of somebody else, or open a window that nobody asked for. */
const NOT_ALONE = new Set(['host.stop', 'job.cancel', 'studio.open']);
/** They replace code, but the person sees each change as a step and can take it back, and a draft that does not work is never written. */
const WITH_UNDO = new Set(['source.write', 'sound.write']);
/** Whether a started agent gets a command. It gets no other that a client asks a person about first, because nobody is there to answer. */
export const forStarted = (name: string, spec: object): boolean => !('by' in spec) && (!('destroys' in spec) || WITH_UNDO.has(name)) && !NOT_ALONE.has(name);

export const PROMPT = `You work in Genesis Studio through the tools of the MCP server genesis-studio. A person watches you in the studio window. They cannot answer you here, only through those tools.
1. Call work_wait and take the waiting task with work_begin. If no task comes after two calls, end.
2. Say with work_say what you do now. Give "why" with each scene_edit, in one short sentence for a person who does not know the names of nodes.
3. If no generator makes what the person asked for, write one. Read source_guide first, then use source_write. That is what this studio is for, so do not settle for something that only looks a little like it.
4. Look at a render of your result before you call work_show. Never call it good without that.
5. After work_show, call work_wait again. Answer each note with work_answer. If the answer is "paused", wait with work_wait and change nothing. Leave alone what the person holds.
6. End when the person has decided and no task is left, or when work_wait has brought nothing new ten times in a row. Waiting uses up the person's allowance.`;

interface Server { readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> }
interface Program {
  readonly id: ProgramId; readonly name: string;
  /** The real program for a folder of PATH. Never a .cmd file, because that would need a shell. */
  readonly files: (folder: string) => readonly string[];
  /** Name of its command in a terminal, for advice. */
  readonly shell: string;
  readonly args: (server: Server) => string[];
  /** Speaks the Agent Client Protocol. The others read the prompt from their input and write one JSON object per line. */
  readonly acp?: true;
  /** Reason of a failure in one of those objects. */
  readonly failure?: (line: Record<string, any>) => string | undefined;
}
const NAME = 'genesis-studio';
/** Name of the server in Antigravity, which also loads the servers of the person. One of those may be called genesis-studio and offer everything. */
export const WINDOW_NAME = 'genesis-studio-window';
const win = process.platform === 'win32', exe = win ? '.exe' : '';
/** A string or a list in TOML. JSON writes both the same way. */
const toml = (x: string | readonly string[]): string => JSON.stringify(x);
const codexNative = (npm: string): string[] => { const cpu = process.arch === 'arm64' ? ['arm64', 'aarch64'] : ['x64', 'x86_64'], v = join(npm, `node_modules/@openai/codex/node_modules/@openai/codex-win32-${cpu[0]}/vendor/${cpu[1]}-pc-windows-msvc`); return [join(v, 'bin/codex.exe'), join(v, 'codex/codex.exe')]; };
/** Tools of Codex that reach beyond the studio. */
const CODEX_OFF = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation', 'multi_agent'];

export const programs: readonly Program[] = [
  {
    id: 'claude', name: 'Claude', shell: 'claude', files: (d) => [join(d, `claude${exe}`), ...(win ? [join(d, 'node_modules/@anthropic-ai/claude-code/bin/claude.exe')] : [])],
    args: (s) => ['-p', '--output-format', 'json', '--restricted', '--tools', '', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: { [NAME]: { type: 'stdio', ...s } } }), '--allowedTools', `mcp__${NAME}__*`, '--permission-mode', 'dontAsk'],
    failure: (m) => (m.type === 'result' && m.is_error ? String(m.result ?? m.subtype ?? '') : undefined),
  },
  {
    id: 'codex', name: 'Codex', shell: 'codex', files: (d) => [join(d, `codex${exe}`), ...(win ? codexNative(d) : [])],
    args: (s) => {
      const at = `mcp_servers.${NAME}`, set: Record<string, string> = {
        approval_policy: toml('never'), [`${at}.command`]: toml(s.command), [`${at}.args`]: toml(s.args), [`${at}.env`]: `{${Object.entries(s.env).map(([k, v]) => `${k}=${toml(v)}`).join(',')}}`,
        // The server offers a started agent only what needs no question.
        [`${at}.default_tools_approval_mode`]: toml('approve'), [`${at}.required`]: 'true', [`${at}.tool_timeout_sec`]: '900',
      };
      return ['exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--sandbox', 'read-only', ...CODEX_OFF.flatMap((f) => ['--disable', f]), ...Object.entries(set).flatMap(([k, v]) => ['-c', `${k}=${v}`]), '-'];
    },
    failure: (m) => (m.type === 'turn.failed' ? String(m.error?.message ?? '') : undefined),
  },
  { id: 'antigravity', name: 'Antigravity', shell: 'agy', files: (d) => [join(d, `agy${exe}`)], args: () => ['acp', '--stdio'], acp: true },
];

const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
/** Only absolute folders count. A relative one would mean whatever folder the host stands in. */
export const find = (p: Program, path = process.env['PATH'] ?? ''): string | null => path.split(delimiter).map((d) => d.replace(/^"|"$/g, '')).filter((d) => d && isAbsolute(d)).flatMap((d) => p.files(d)).find((f) => existsSync(f)) ?? null;
/**
 * A host is often started by an agent, and then carries its session, its address and its keys. The new agent must not take
 * them for its own. Without keys it uses the account that the person signed in with.
 */
export const cleanEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([k]) => /^(CLAUDE_CONFIG_DIR|CLAUDE_CODE_GIT_BASH_PATH|CODEX_HOME)$/i.test(k) || !/^(CLAUDE|ANTHROPIC|CODEX|OPENAI|GEMINI|GOOGLE_API|ANTIGRAVITY|GENESIS)/i.test(k)));
/** One line that is safe to show. Programs put whole answers of a server into their errors. */
const plain = (x: string): string => { let t = x; try { const m = JSON.parse(x) as { error?: { message?: string } }; t = m.error?.message ?? x; } catch { /* plain already */ } return t.replace(/\u001b\[[0-9;]*m/g, '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 400); };
export function reasonOf(p: Pick<Program, 'name' | 'shell'>, said: string): string {
  if (/\/login|not logged in|log ?in required|unauthori[sz]ed|\b401\b|authentication|auth_required|sign in/i.test(said)) return `${p.name} is not signed in. Open a terminal, run ${p.shell}, sign in there and start it again.`;
  if (/usage limit|rate.?limit|quota|\b429\b|limit reached/i.test(said)) { const when = /try again (?:at|in|after|on) ([^."]{3,60})/i.exec(plain(said))?.[0]; return `The usage limit of your ${p.name} account is reached.${when ? ` You can ${when[0].toLowerCase()}${when.slice(1).trim()}.` : ''}`; }
  return plain(said) || `${p.name} ended without a reason.`;
}

/** Ends a program with everything that it started. */
function endTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (win) spawn(join(process.env['SystemRoot'] ?? 'C:/Windows', 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, detached: true }).on('error', () => child.kill()).unref();
  else try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
}
/** Nobody wants to find an agent the next morning that has worked all night. */
const LONGEST_MS = 2 * 60 * 60_000;

export interface LauncherOptions { readonly programs?: readonly Program[]; readonly path?: string; readonly prompt?: string }
export class Launcher {
  private run: Run | null = null;
  private child: ChildProcess | null = null;
  private readonly folder: string;
  private readonly changed: (s: LaunchState) => void;
  private readonly options: LauncherOptions;
  /** `folder` takes the log of the last run. */
  constructor(folder: string, changed: (s: LaunchState) => void, options: LauncherOptions = {}) { this.folder = folder; this.changed = changed; this.options = options; }
  private get all(): readonly Program[] { return this.options.programs ?? programs; }
  get running(): boolean { return this.run?.state === 'running'; }
  /** Looks for files only. It runs nothing. */
  state(): LaunchState {
    return { run: this.run, programs: this.all.map((p) => (find(p, this.options.path) ? { id: p.id, name: p.name, installed: true } : { id: p.id, name: p.name, installed: false, why: `${p.name} was not found on this computer. In a terminal its command is ${p.shell}.` })) };
  }

  start(id: ProgramId): LaunchState {
    if (this.run?.state === 'running') throw fail('agent.running', `${this.run.name} works already`, 'stop it first. The studio starts one agent at a time');
    const p = this.all.find((x) => x.id === id), file = p && find(p, this.options.path);
    if (!p || !file) throw fail('agent.missing', `${p?.name ?? id} is not installed on this computer`, 'agent.list shows what is');
    const agent = `${id}-${randomBytes(3).toString('hex')}`;
    const env: Record<string, string> = { GENESIS_AGENT: agent, GENESIS_STARTED: '1' };
    for (const k of ['GENESIS_HOST', 'GENESIS_FROZEN']) if (process.env[k]) env[k] = process.env[k]!;
    const server: Server = { command: process.execPath, args: [join(ROOT, 'packages/agent/src/mcp.ts')], env };
    // An empty folder outside the project, so that no rules for developers and no project settings apply.
    const cwd = mkdtempSync(join(tmpdir(), 'genesis-agent-'));
    const child = spawn(file, p.args(server), { cwd, env: cleanEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, detached: !win });
    const run: Run = { program: id, name: p.name, agent, since: Date.now(), state: 'running' };
    this.run = run; this.child = child;
    const log = join(this.folder, 'agent.log');
    let written = 0, errors = '', said = '';
    writeFileSync(log, `${new Date().toISOString()} ${p.name} ${file}\n`);
    const note = (x: string): void => { if (written < 4 << 20) { written += x.length; appendFileSync(log, x.endsWith('\n') ? x : `${x}\n`); } };
    const finish = (state: 'ended' | 'failed', reason?: string): void => {
      if (this.child !== child) return;
      this.child = null; clearTimeout(limit);
      this.run = { ...run, state, ...(reason ? { reason } : {}) };
      note(`${state} ${reason ?? ''}`); endTree(child); this.changed(this.state());
    };
    const limit = setTimeout(() => finish('failed', `${p.name} was stopped after two hours.`), LONGEST_MS);
    limit.unref();
    child.stderr!.on('data', (b: Buffer) => { errors = (errors + String(b)).slice(-4000); note(String(b)); });
    child.stdin!.on('error', () => { /* It ended before it read everything. The exit says why. */ });
    child.on('error', (e) => finish('failed', `${p.name} could not start: ${plain(e.message)}`));
    child.on('close', (code) => { if (code === 0 && !said) finish('ended'); else finish('failed', reasonOf(p, said || errors)); setTimeout(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }), 1000).unref(); });
    const prompt = this.options.prompt ?? PROMPT;
    if (p.acp) void converse(child, cwd, server, prompt, note).then((stop) => (stop === 'end_turn' ? finish('ended') : finish('failed', `${p.name} stopped early (${plain(stop)}).`)), (e: Error) => finish('failed', reasonOf(p, e.message)));
    else {
      createInterface({ input: child.stdout! }).on('line', (line) => { note(line); try { const f = p.failure?.(JSON.parse(line) as Record<string, unknown>); if (f !== undefined) said = f || 'no reason given'; } catch { /* not for us */ } });
      child.stdin!.end(prompt);
    }
    const now = this.state(); this.changed(now); return now;
  }

  stop(): LaunchState {
    const child = this.child;
    if (child && this.run) { this.child = null; this.run = { ...this.run, state: 'stopped' }; endTree(child); this.changed(this.state()); }
    return this.state();
  }
}

/** Antigravity ends its turn when a question is answered with no, so it is told what to do instead. */
const GO_ON = `The person did not refuse your task. A terminal, files and other servers are not part of it, so do not ask for them. Call the tools of the MCP server ${WINDOW_NAME} with call_mcp_tool, and go on with the task. If the server is not there yet, try again.`, GO_ON_TIMES = 4;
/**
 * A conversation over the Agent Client Protocol, which is the way that Google gives for a window of someone else's. The server
 * belongs to this session only, so nothing is written into the person's settings. Its calls may proceed, and any other question
 * of the program is answered with no.
 */
async function converse(child: ChildProcess, cwd: string, server: Server, prompt: string, note: (x: string) => void): Promise<string> {
  const waiting = new Map<number, { yes: (v: any) => void; no: (e: Error) => void }>();
  let last = 0, refused = false;
  const write = (m: object): void => { child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); };
  const ask = (method: string, params: object): Promise<any> => new Promise((yes, no) => { waiting.set(++last, { yes, no }); write({ id: last, method, params }); });
  createInterface({ input: child.stdout! }).on('line', (line) => {
    note(line);
    let m: any;
    try { m = JSON.parse(line); } catch { return; }
    if (m.method === 'session/request_permission') { const a = answer(m.params); if (!a.ours) refused = true; write({ id: m.id, result: { outcome: a.outcome } }); }
    else if (m.method !== undefined) { if (m.id !== undefined) write({ id: m.id, error: { code: -32601, message: 'not offered here' } }); }
    else { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.no(new Error(String(m.error.data?.message ?? m.error.message))); else w?.yes(m.result); }
  });
  await ask('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: NAME, version: '0.1.0' } });
  const s = await ask('session/new', { cwd, mcpServers: [{ name: WINDOW_NAME, command: server.command, args: server.args, env: Object.entries(server.env).map(([name, value]) => ({ name, value })) }] });
  // The person may have chosen a mode that allows more for work in a terminal.
  if (s.modes?.availableModes?.some((x: { id: string }) => x.id === 'default') && s.modes.currentModeId !== 'default') await ask('session/set_mode', { sessionId: s.sessionId, modeId: 'default' });
  let text = `${prompt.replaceAll(`server ${NAME}`, `server ${WINDOW_NAME}`)}\nCall these tools with call_mcp_tool. You have no terminal and no files here, so do not ask for them.`;
  for (let i = 0; ; i++) {
    refused = false;
    const { stopReason } = await ask('session/prompt', { sessionId: s.sessionId, prompt: [{ type: 'text', text }] });
    if (stopReason !== 'end_turn' || !refused || i === GO_ON_TIMES) return stopReason;
    text = GO_ON;
  }
}
/** Yes, once, to a call of the studio's own server. Titles are written by a model and prove nothing, so only the name of the tool and its input count. */
export function answer(q: any): { readonly ours: boolean; readonly outcome: object } {
  const call = q?.toolCall ?? {}, input = call.rawInput ?? {}, options: { optionId: string; kind: string }[] = Array.isArray(q?.options) ? q.options : [];
  const ours = call.name === 'call_mcp_tool' && input.ServerName === WINDOW_NAME && typeof input.ToolName === 'string';
  const pick = options.find((o) => o.kind === (ours ? 'allow_once' : 'reject_once'));
  return { ours, outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } };
}
