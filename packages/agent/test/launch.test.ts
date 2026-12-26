import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { launchCommands } from '../src/launch-commands.ts';
import { answer, cleanEnv, find, forLog, forStarted, Launcher, programs, reasonOf, WINDOW_NAME, type LaunchState } from '../src/launch.ts';
import { commands } from '../src/protocol.ts';

const dir = mkdtempSync(join(tmpdir(), 'genesis-launch-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
const server = { command: 'C:/node.exe', args: ['C:/a b/mcp.ts'], env: { GENESIS_AGENT: 'x-1', GENESIS_STARTED: '1' } };
const byId = (id: string) => programs.find((p) => p.id === id)!;
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (f: () => boolean, ms = 60_000): Promise<void> => { const began = Date.now(); while (!f()) { if (Date.now() - began > ms) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 25)); } };

/** A launcher whose Claude is a small script run by node. */
function fake(script: string, acp = false, closeMs?: number) {
  const file = join(dir, `${Math.random().toString(36).slice(2)}.mjs`), said: LaunchState[] = [];
  writeFileSync(file, script);
  const { acp: _, ...claude } = byId('claude');
  const program = { ...claude, files: () => [process.execPath], args: () => [file], ...(acp ? { acp: true as const } : {}) };
  return { said, launcher: new Launcher(dir, (s) => said.push(s), { programs: [program], path: dir, ...(closeMs === undefined ? {} : { closeMs }) }) };
}

describe('what may be started', () => {
  it('knows three programs and takes nothing else from the page', () => {
    expect(programs.map((p) => p.id)).toEqual(['claude', 'codex', 'antigravity']);
    const start = launchCommands['agent.start'].input;
    expect(start.safeParse({ program: 'codex' }).success).toBe(true);
    expect(start.safeParse({ program: 'claude', model: 'opus', effort: 'high' }).success).toBe(true);
    for (const bad of [{ program: 'cmd' }, { program: 'claude', model: '--dangerously-skip-permissions' }, { program: 'claude', model: 'a b' }, { program: 'claude', effort: 'all' }, { program: 'claude', args: ['--dangerously-skip-permissions'] }, { program: 'claude', prompt: 'hi' }, {}]) expect(start.safeParse(bad).success).toBe(false);
    for (const c of Object.values(launchCommands)) expect(c.by).toBe('person');
  });
  it('finds programs by absolute path, and never a command file', () => {
    const bin = join(dir, 'bin'), claude = byId('claude'), name = process.platform === 'win32' ? 'claude.exe' : 'claude';
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'claude.cmd'), '');
    expect(find(claude, bin)).toBeNull();
    writeFileSync(join(bin, name), '');
    expect(find(claude, ['', '.', 'bin', bin].join(delimiter))).toBe(join(bin, name));
    expect(find(claude, ['', '.', 'bin'].join(delimiter))).toBeNull();
  });
  it('also looks where the installers put them, and gives the whole address when a terminal would not find one', () => {
    const bin = join(dir, 'own'), claude = byId('claude'), file = join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude');
    mkdirSync(bin, { recursive: true }); writeFileSync(file, '');
    expect(find(claude, '', [bin])).toBe(file);
    expect(find(claude, '', ['own'])).toBeNull();
    const info = (path?: string) => new Launcher(dir, () => undefined, { programs: [{ ...claude, places: () => [bin] }], ...(path === undefined ? {} : { path }) }).state().programs[0];
    expect(info(bin)).toMatchObject({ installed: true, signin: 'claude auth login' });
    // A folder that a test names is the only one that counts.
    expect(info(dir)).toMatchObject({ installed: false, install: expect.stringContaining('https://claude.ai/install') as string });
    for (const p of programs) { expect(p.places().every((d) => d.length > 3)).toBe(true); expect(p.install).toMatch(/https:\/\/(claude\.ai|chatgpt\.com|antigravity\.google)\//); }
  });
  it('asks the program whether somebody is signed in', async () => {
    const as = (code: number) => new Launcher(dir, () => undefined, { programs: [{ ...byId('claude'), files: () => [process.execPath], signed: ['-e', `process.exit(${code})`] }], path: dir }).signed('claude');
    expect(await as(0)).toBe(true); expect(await as(1)).toBe(false);
  });
  it('leaves the permission checks of every program on', () => {
    for (const p of programs) for (const pick of [{}, { model: 'm-1', effort: 'high' as const }]) expect(p.args(server, pick).join(' ')).not.toMatch(/dangerously|bypass|full-access|always-proceed|--yolo/i);
    const claude = byId('claude').args(server), codex = byId('codex').args(server);
    expect(claude[claude.indexOf('--tools') + 1]).toBe('');
    expect(claude[claude.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(claude).toContain('--strict-mcp-config');
    expect(codex[codex.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(codex).toContain('--ignore-user-config');
    expect(codex).toContain('mcp_servers.genesis-studio.args=["C:/a b/mcp.ts"]');
    expect(codex).toContain('mcp_servers.genesis-studio.env={GENESIS_AGENT="x-1",GENESIS_STARTED="1"}');
  });
  it('hands over the model and the effort that a person chose, and otherwise none', () => {
    const pick = { model: 'm-1', effort: 'high' as const }, has = (id: string, p = {}): string => byId(id).args(server, p).join(' ');
    expect(has('claude', pick)).toContain('--model m-1 --effort high'); expect(has('claude')).not.toMatch(/--model|--effort/);
    expect(has('codex', pick)).toContain('--model m-1'); expect(has('codex', pick)).toContain('model_reasoning_effort="high"'); expect(has('codex')).not.toMatch(/--model|effort/);
  });
  it('takes input types from the model catalogue, never from a model name', async () => {
    const models = [
      { slug: 'f', display_name: 'Frames', visibility: 'list', input_modalities: ['text', 'image'] },
      { slug: 'a', display_name: 'Voice', visibility: 'list', input_modalities: ['text', 'audio', 'image'] },
      { slug: 't', display_name: 'Audio input', visibility: 'list', input_modalities: ['text'] },
    ];
    const result = await byId('codex').models(async () => JSON.stringify({ models }));
    expect(result.models.map((m) => [m.id, m.images, m.audio])).toEqual([['f', true, false], ['a', true, true], ['t', false, false]]);
  });
  it('tells the person which review inputs a new provider run supports', async () => {
    const program = { ...byId('codex'), files: () => [process.execPath], models: async () => ({ models: [{ id: 'listening', name: 'Sound', audio: true, images: true }], efforts: [] }) };
    const studio = new Launcher(dir, () => undefined, { programs: [program], path: dir });
    expect(await studio.inputs('codex')).toEqual({ audio: false, images: true });
    expect(await studio.inputs('codex', 'listening')).toEqual({ audio: true, images: true });
    expect(await studio.inputs('claude', 'listening')).toEqual({ audio: false, images: true });
    expect(await studio.inputs('antigravity')).toEqual({ audio: false, images: true });
    await expect(studio.inputs('codex', 'missing')).rejects.toThrow(/available model|no longer/);
  });
  it('reads which models a program has', async () => {
    const models = (id: string, out: string) => byId(id).models(async () => out);
    expect((await models('codex', JSON.stringify({ models: [{ slug: 'a', display_name: 'A', visibility: 'list' }, { slug: 'b', display_name: 'B', visibility: 'hide' }] }))).models).toEqual([{ id: 'a', name: 'A' }]);
    expect(await models('antigravity', 'Fetching available models...\nx-high\tX (High)\r\n')).toEqual({ models: [{ id: 'x-high', name: 'X (High)' }], efforts: [] });
  });
  it('gives a started agent the commands with an undo in the studio, and no other that a client would ask about', () => {
    const given = Object.entries(commands).filter(([n, c]) => forStarted(n, c)).map(([n]) => n);
    expect(given).toEqual(expect.arrayContaining(['scene.edit', 'render.frame', 'source.read', 'source.guide', 'source.write', 'sound.write', 'project.save', 'scene.save', 'model.bring', 'sound.import']));
    for (const no of ['host.stop', 'job.cancel', 'studio.open', 'project.remove', 'model.remove', 'model.import', 'sound.pause']) expect(given).not.toContain(no);
  });
  it('does not hand over the session, the keys or the address of another agent', () => {
    const env = cleanEnv({ Path: 'p', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 's', ANTHROPIC_BASE_URL: 'u', OPENAI_API_KEY: 'k', GEMINI_API_KEY: 'k', GENESIS_HOST: 'h', CODEX_HOME: 'c', CLAUDE_CONFIG_DIR: 'd' });
    expect(env).toEqual({ Path: 'p', CODEX_HOME: 'c', CLAUDE_CONFIG_DIR: 'd' });
  });
});

describe('questions of Antigravity', () => {
  const options = [{ optionId: 'a', kind: 'allow_once' }, { optionId: 'aa', kind: 'allow_always' }, { optionId: 'r', kind: 'reject_once' }];
  const call = (name: string, rawInput: object) => ({ options, toolCall: { name, rawInput } });
  it('allows one call of the studio server', () => expect(answer(call('call_mcp_tool', { ServerName: WINDOW_NAME, ToolName: 'work_wait' }))).toEqual({ ours: true, outcome: { outcome: 'selected', optionId: 'a' } }));
  it('refuses everything else', () => {
    const no = { ours: false, outcome: { outcome: 'selected', optionId: 'r' } };
    expect(answer(call('call_mcp_tool', { ServerName: 'genesis-studio', ToolName: 'source_write' }))).toEqual(no);
    expect(answer(call('run_command', { CommandLine: 'del', ServerName: WINDOW_NAME, ToolName: 'work_wait' }))).toEqual(no);
    expect(answer({ options, toolCall: { title: 'MCP Tool work_wait' } })).toEqual(no);
    expect(answer({ toolCall: {} })).toEqual({ ours: false, outcome: { outcome: 'cancelled' } });
  });
});

describe('a run', () => {
  it('gets the prompt on its input, works in an empty folder outside the project, and ends', async () => {
    const out = join(dir, 'seen.json');
    const { launcher, said } = fake(`import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
      writeFileSync(${JSON.stringify(out)}, JSON.stringify({ input: readFileSync(0, 'utf8'), files: readdirSync('.'), cwd: process.cwd() }));`);
    const { run } = launcher.start('claude');
    expect(run).toMatchObject({ program: 'claude', state: 'running' });
    expect(run!.agent).toMatch(/^claude-[a-f0-9]{6}$/);
    expect(() => launcher.start('claude')).toThrow(/works already/);
    await until(() => !launcher.running);
    expect(launcher.state().run).toMatchObject({ state: 'ended', agent: run!.agent });
    const seen = JSON.parse(readFileSync(out, 'utf8')) as { input: string; files: string[]; cwd: string };
    expect(seen.input).toContain('work_wait');
    expect(seen.files).toEqual([]);
    expect(seen.cwd).not.toContain('genesis-studio');
    expect(said.map((s) => s.run!.state)).toEqual(['running', 'ended']);
  });
  it('tells what the agent does while it runs, and nothing afterwards', async () => {
    const heard: string[] = [], file = join(dir, 'live.mjs'), line = (x: object): string => `console.log(${JSON.stringify(JSON.stringify(x))});`;
    writeFileSync(file, `${line({ type: 'system', subtype: 'init' })}${line({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'a', name: 'mcp__genesis-studio__scene_get' } } })} console.log('{"type":"user","message":7}'); setTimeout(() => {}, 1500);`);
    const launcher = new Launcher(dir, () => undefined, { programs: [{ ...byId('claude'), files: () => [process.execPath], args: () => [file] }], path: dir, live: (l) => heard.push(l.acts.at(-1)!.text) });
    expect(launcher.start('claude').live!.acts[0].text).toBe('Starting Claude');
    await until(() => !launcher.running);
    expect(heard.at(-1)).toBe('Reading the scene');
    expect(launcher.state()).toMatchObject({ live: null, run: { state: 'ended' } });
    expect(launcher.state().run!.until).toBeGreaterThan(launcher.state().run!.since);
  });
  it('says why it failed', async () => {
    const { launcher } = fake(`console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }));`);
    launcher.start('claude');
    await until(() => !launcher.running);
    expect(launcher.state().run).toMatchObject({ state: 'failed', reason: 'Claude is not signed in. Open a terminal, run claude, sign in there and start it again.' });
    expect(reasonOf(programs[1], 'You have hit your usage limit')).toBe('The usage limit of your Codex account is reached.');
    expect(reasonOf(programs[1], 'You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Dec 26th, 2026 10:58 PM.')).toBe('The usage limit of your Codex account is reached. You can try again at Dec 26th, 2026 10:58 PM.');
  });
  it('queries the current account whenever the model picker opens', async () => {
    let id = 'first';
    const program = { ...byId('codex'), files: () => [process.execPath], models: async () => ({ models: [{ id, name: id }], efforts: [] }) };
    const launcher = new Launcher(dir, () => undefined, { programs: [program], path: dir });
    expect((await launcher.models('codex')).models[0].id).toBe('first');
    id = 'second';
    await launcher.look();
    expect((await launcher.models('codex')).models[0].id).toBe('second');
    id = 'third';
    expect((await launcher.models('codex')).models[0].id).toBe('third');
  });
  it('stops with everything that it started, and a late exit changes nothing', async () => {
    const out = join(dir, 'pids.json');
    const { launcher, said } = fake(`import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      writeFileSync(${JSON.stringify(out)}, JSON.stringify([process.pid, c.pid])); setInterval(() => {}, 1000);`);
    launcher.start('claude');
    await until(() => existsSync(out) && readFileSync(out, 'utf8').endsWith(']'));
    const pids = JSON.parse(readFileSync(out, 'utf8')) as number[];
    expect(pids.every(alive)).toBe(true);
    expect(launcher.stop().run!.state).toBe('stopping');
    expect(launcher.running).toBe(true);
    expect(() => launcher.start('claude')).toThrow(/works already/);
    expect(launcher.stop().run!.state).toBe('stopping');
    await until(() => !pids.some(alive));
    await until(() => !launcher.running);
    expect(launcher.state().run!.state).toBe('stopped');
    expect(said.map((s) => s.run!.state)).toEqual(['running', 'stopping', 'stopped']);
  });
  it('frees the place when something that it started keeps its pipes open', async () => {
    const out = join(dir, 'left.json');
    const { launcher } = fake(`import { spawn } from 'node:child_process'; import { writeFileSync } from 'node:fs';
      const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true }); c.unref();
      writeFileSync(${JSON.stringify(out)}, String(c.pid)); process.exit(0);`, false, 1000);
    const { agent } = launcher.start('claude').run!, began = Date.now();
    launcher.still(agent); launcher.still('claude');
    await until(() => !launcher.running);
    try {
      expect(alive(Number(readFileSync(out, 'utf8')))).toBe(true); expect(Date.now() - began).toBeLessThan(15_000);
      expect(launcher.state().run).toMatchObject({ agent, state: 'ended' });
      expect(() => { launcher.still(agent); }).toThrow(/is over/); launcher.still('claude');
    } finally { process.kill(Number(readFileSync(out, 'utf8'))); }
  });
  it('says so when a program does not close, and lets the person start another one', async () => {
    const { launcher, said } = fake('setInterval(() => {}, 1000);', false, 0);
    launcher.start('claude'); launcher.stop();
    await until(() => !launcher.running);
    // It was given no time at all, so it is certainly still there.
    expect(launcher.state().run).toMatchObject({ state: 'failed', reason: expect.stringMatching(/^Claude did not close\. .*start an agent again/) as string });
    expect(said.map((s) => s.run!.state)).toEqual(['running', 'stopping', 'failed']);
    const next = launcher.start('claude').run!; await new Promise((r) => setTimeout(r, 300));
    // The late end of the first one does not touch the second.
    expect(launcher.state().run!.agent).toBe(next.agent);
    launcher.stop(); await until(() => !launcher.running);
  });
  it('fails in words when the program is gone or broken', async () => {
    const broken = join(dir, 'broken.exe'), start = (file: string) => { const l = new Launcher(dir, () => undefined, { programs: [{ ...byId('claude'), files: () => [file] }], path: dir }); return l; };
    writeFileSync(broken, 'no program');
    const l = start(broken); let thrown = '';
    try { l.start('claude'); await until(() => !l.running); thrown = l.state().run!.reason!; } catch (e) { thrown = (e as Error).message; }
    expect(thrown).toMatch(/Claude could not start: /); expect(l.running).toBe(false);
    const folder = join(dir, process.platform === 'win32' ? 'claude.exe' : 'claude'); mkdirSync(folder, { recursive: true });
    const g = start(folder); g.start('claude'); await until(() => !g.running);
    expect(g.state().run).toMatchObject({ state: 'failed', reason: expect.stringMatching(/^Claude could not start: /) as string });
  });
  it('holds a conversation over the Agent Client Protocol', async () => {
    const out = join(dir, 'acp.json');
    const { launcher } = fake(`import { createInterface } from 'node:readline'; import { writeFileSync } from 'node:fs';
      let turns = 0; const got = [], say = (m) => console.log(JSON.stringify({ jsonrpc: '2.0', ...m })); let server, prompt;
      createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); got.push(m);
        if (m.method === 'initialize') say({ id: m.id, result: {} });
        if (m.method === 'session/new') { server = m.params.mcpServers[0].name; say({ id: m.id, result: { sessionId: 's', modes: { currentModeId: 'auto', availableModes: [{ id: 'auto' }, { id: 'default' }] } } }); }
        if (m.method === 'session/set_mode') say({ id: m.id, result: {} });
        if (m.method === 'session/prompt' && ++turns === 1) { prompt = m.id; say({ id: 800, method: 'session/request_permission', params: { options: [{ optionId: 'n', kind: 'reject_once' }], toolCall: { name: 'run_command', rawInput: {} } } }); }
        if (m.id === 800) say({ id: prompt, result: { stopReason: 'end_turn' } });
        if (m.method === 'session/prompt' && turns === 2) { prompt = m.id; say({ id: 900, method: 'session/request_permission', params: { options: [{ optionId: 'y', kind: 'allow_once' }], toolCall: { name: 'call_mcp_tool', rawInput: { ServerName: server, ToolName: 'work_wait' } } } }); }
        if (m.id === 900) { writeFileSync(${JSON.stringify(out)}, JSON.stringify(got)); say({ id: prompt, result: { stopReason: 'end_turn' } }); } });`, true);
    launcher.start('claude');
    await until(() => !launcher.running);
    expect(launcher.state().run!.state).toBe('ended');
    const got = JSON.parse(readFileSync(out, 'utf8')) as { method?: string; params?: any; result?: any }[];
    expect(got.map((m) => m.method)).toEqual(['initialize', 'session/new', 'session/set_mode', 'session/prompt', undefined, 'session/prompt', undefined]);
    expect(got[1].params.mcpServers[0].name).toBe(WINDOW_NAME);
    expect(got[3].params.prompt[0].text).toContain(`MCP server ${WINDOW_NAME}`);
    expect([got[4], got[6]].map((m) => m.result.outcome.optionId)).toEqual(['n', 'y']);
    expect(got[5].params.prompt[0].text).toContain('go on with the task');
  });
});

it('keeps the whole round in the log: no text that is still being typed, and no pictures', () => {
  expect(forLog('{"type":"stream_event","event":{"type":"content_block_delta","delta":{"text":"The l"}}}')).toBe('');
  expect(forLog(`{"type":"user","note":"3 times slower","data":"${'iVBORw0KGgo'.repeat(400)}=="}`)).toBe('{"type":"user","note":"3 times slower","data":"(4402 letters of a picture)"}');
  const said = '{"type":"assistant","message":{"content":[{"type":"text","text":"The light turns."}]}}';
  expect(forLog(said)).toBe(said);
});
