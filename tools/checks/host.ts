import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { commands } from '../../packages/agent/src/protocol.ts';
import { decodePng } from '../image.ts';
import { sandbox } from '../lab.ts';
import { report, type Report } from './report.ts';

/**
 * Uses the studio as an agent does: through the command line, against a host of its own, in a disposable copy of the
 * project. It always tests the files as they are now, because the command line cannot run from a git revision.
 */
export async function checkHost(): Promise<Report> {
  const r = report('host'), box = sandbox(), env = { ...process.env, GENESIS_HOST: 'quality', GENESIS_FROZEN: '1' }, { GENESIS_FROZEN: _, ...liveEnv } = env;
  const run = (e: NodeJS.ProcessEnv, args: string[]): Promise<{ code: number; out: string; err: string }> => new Promise((done) => {
    execFile(process.execPath, [join(box.dir, 'packages/agent/src/cli.ts'), ...args], { cwd: box.dir, env: e, timeout: 120_000, windowsHide: true, maxBuffer: 64 << 20 }, (x, out, err) => done({ code: x ? (typeof x.code === 'number' ? x.code : 1) : 0, out, err }));
  });
  const cli = (...args: string[]) => run(env, args);
  const expect = (what: string, ok: boolean, detail = ''): void => { (ok ? r.notes : r.failures).push(ok ? what : `${what}${detail ? `: ${detail.trim().slice(0, 500)}` : ''}`); };
  const ask = async <T = Record<string, unknown>>(...args: string[]): Promise<T> => {
    const x = await cli(...args);
    if (x.code !== 0) throw new Error(`genesis ${args.join(' ')} failed: ${x.err.slice(0, 500)}`);
    return JSON.parse(x.out) as T;
  };
  const picture = ['--scene', 'calibration', '--width', '96', '--height', '54', '--samples', '2'];
  r.notes.push(`a clean install from the lock file took ${(box.installMs / 1000).toFixed(0)} s`);
  try {
    const status = await ask<{ frozen: boolean; origin: string }>('host.status');
    expect('a frozen host starts', status.frozen);
    const { port, token } = JSON.parse(readFileSync(join(box.dir, '.genesis/quality-frozen/host.json'), 'utf8')) as { port: number; token: string };

    // Access: only this machine, this origin and this token.
    const http = (path: string, headers: Record<string, string>, method = 'GET'): Promise<number> => new Promise((done, no) => {
      const q = request({ host: '127.0.0.1', port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (a) => { a.resume(); done(a.statusCode ?? 0); });
      q.on('upgrade', (_a, socket) => { socket.destroy(); done(101); }); q.on('error', (e: NodeJS.ErrnoException) => (e.code === 'ECONNRESET' ? done(-1) : no(e))); q.end();
    });
    const good = { authorization: `Bearer ${token}` }, upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==' };
    const access = await Promise.all([
      http('/genesis/ping', good), http('/genesis/ping', {}), http('/genesis/ping', { authorization: `Bearer ${'0'.repeat(64)}` }), http('/genesis/ping', { ...good, origin: 'http://elsewhere.test' }), http('/genesis/ping', { ...good, host: `localhost:${port}` }),
      http(`/genesis/bridge?token=${token}`, { ...upgrade, origin: 'http://elsewhere.test' }), http('/genesis/bridge?token=wrong', { ...upgrade, origin: `http://127.0.0.1:${port}` }), http('/genesis/upload/unknown', good, 'POST'),
    ]);
    expect('strangers are refused', access.join() === '200,401,401,403,403,-1,-1,404', `got ${access.join()}, expected 200,401,401,403,403,-1,-1,404`);

    // Errors: each one names its code, and the exit code says that it failed.
    for (const [code, ...args] of [
      ['command.input', 'render.frame', ...picture, '--samples', '0'], ['path.outside', 'render.frame', ...picture, '--out', '../outside.png'], ['scene.unknown', 'render.frame', '--scene', 'nothing'], ['shot.unknown', 'render.frame', ...picture, '--shot', 'nothing'],
      ['param.out-of-range', 'render.frame', ...picture, '--edits', '[{"op":"set-param","node":"orb","param":"wall","value":9}]'], ['generator.unknown', 'generators.describe', '--id', 'mechanics.nothing'], ['scene.none', 'scene.get'],
    ]) { const x = await cli(...args); expect(`${args[0]} reports ${code}`, x.code === 1 && x.err.includes(`[${code}]`), `exit ${x.code}, ${x.err || x.out}`); }
    expect('nothing was written outside the project', !existsSync(join(box.dir, '../outside.png')));

    // Pictures: the same request gives the same bytes, in both modes.
    for (const mode of ['final', 'preview']) {
      const files = ['a', 'b'].map((n) => `out/${mode}-${n}.png`);
      for (const out of files) await ask('render.frame', ...picture, '--mode', mode, '--out', out);
      const [a, b] = files.map((f) => decodePng(readFileSync(join(box.dir, f))));
      expect(`${mode} pictures are bright, the right size and repeatable`, a.width === 96 && a.height === 54 && a.rgba.some((v, i) => i % 4 < 3 && v > 128) && Buffer.compare(a.rgba, b.rgba) === 0);
    }

    // Editing: undo, redo, a new branch after undo, and a scene saved and opened again.
    const param = async (): Promise<unknown> => (await ask<{ nodes: { id: string; params?: Record<string, unknown> }[] }>('scene.get')).nodes.find((n) => n.id === 'orb')?.params?.['cells'];
    const set = (v: number): Promise<unknown> => ask('scene.edit', '--edits', `[{"op":"set-param","node":"orb","param":"cells","value":${v}}]`);
    await ask('scene.open', '--scene', 'calibration');
    await set(2); await new Promise((f) => setTimeout(f, 1100)); await set(3); // edits closer than a second are one step
    const seen = [await param()];
    await ask('scene.undo'); seen.push(await param()); await ask('scene.redo'); seen.push(await param());
    await ask('scene.undo'); await new Promise((f) => setTimeout(f, 1100)); await set(4);
    const redo = await ask<{ redone: boolean }>('scene.redo'); seen.push(await param());
    expect('undo, redo and a new branch keep the right values', seen.join() === '3,2,3,4' && !redo.redone, `saw ${seen.join()}, redo after a branch said ${redo.redone}`);
    await ask('scene.save', '--name', 'quality-check');
    const saved = JSON.parse(readFileSync(join(box.dir, 'scenes/saved/quality-check.scene.json'), 'utf8')) as { name: string; nodes: { id: string; params?: Record<string, unknown> }[] };
    expect('scene.save writes the open scene', saved.name === 'quality-check' && saved.nodes.find((n) => n.id === 'orb')?.params?.['cells'] === 4);

    // Video: every frame arrives.
    const video = await ask<{ state: string; out: string }>('render.video', ...picture, '--from', '0', '--to', '0.25', '--codec', 'ffv1');
    const frames = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames,width,height', '-of', 'csv=p=0', join(box.dir, video.out)], { encoding: 'utf8', windowsHide: true }).trim();
    expect('a video holds all its frames', video.state === 'done' && statSync(join(box.dir, video.out)).size > 0 && frames === '96,54,6', `state ${video.state}, ffprobe says ${frames}`);

    if (process.platform === 'win32') {
      // A dead GPU process, found by the profile folder that only this host uses.
      const profile = join(box.dir, '.genesis').replaceAll("'", "''");
      const killed = execFileSync('powershell', ['-NoProfile', '-Command', `$p = Get-CimInstance Win32_Process -Filter "Name='chrome.exe' or Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${profile}') -and $_.CommandLine.Contains('--type=gpu-process') }; $p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; @($p).Count`], { encoding: 'utf8', windowsHide: true }).trim();
      let ok = false, tries = 0, last = '';
      for (; tries < 5 && !ok; tries++) { await new Promise((f) => setTimeout(f, 1500)); const x = await cli('render.frame', ...picture, '--out', 'out/after.png'); ok = x.code === 0; last = x.err; }
      expect('the host renders again after its GPU process died', killed === '1' && ok, `${killed} processes stopped, ${last}`);
      if (ok) r.notes.push(`  it took ${tries} ${tries === 1 ? 'try' : 'tries'}`);
    }

    // MCP offers an agent every command, but none of those that only a person may use, in the window or in a terminal.
    const mcp = spawn(process.execPath, [join(box.dir, 'packages/agent/src/mcp.ts')], { cwd: box.dir, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    try {
      const answers = createInterface({ input: mcp.stdout })[Symbol.asyncIterator](), send = (m: object): void => { mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); };
      send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'quality', version: '1' } } }); await answers.next();
      send({ method: 'notifications/initialized' }); send({ id: 2, method: 'tools/list', params: {} });
      const tools = (JSON.parse(String((await answers.next()).value)) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
      const names = Object.entries(commands).map(([c, x]) => ({ tool: c.replaceAll('.', '_'), person: 'by' in x }));
      const missing = names.filter((c) => !c.person && !tools.includes(c.tool)), given = names.filter((c) => c.person && tools.includes(c.tool)), said = (x: typeof names): string => x.map((c) => c.tool).join(', ') || 'none';
      expect(`MCP lists ${tools.length} tools, and none that only a person may use`, tools.length > 0 && missing.length + given.length === 0, `missing ${said(missing)}, given too much ${said(given)}`);
    } finally { mcp.kill(); }

    // A library file that does not compile when the page starts. This needs a host that follows its files, unlike the frozen one.
    await cli('host.stop'); await new Promise((f) => setTimeout(f, 1500));
    const path = 'packages/library/src/implicit/gyroid.ts', file = join(box.dir, path), source = readFileSync(file, 'utf8');
    const line = source.slice(0, source.search(/^export /m)).split('\n').length, validate = ['scene.validate', '--scene', 'calibration'];
    try {
      writeFileSync(file, source.replace(/^export /m, 'export export '));
      let start = performance.now();
      const broken = await run(liveEnv, validate), refused = (performance.now() - start) / 1000;
      expect('a broken source file is named with its line', broken.code === 1 && broken.err.includes('[page.broken]') && broken.err.includes(`${path}:${line}`), `exit ${broken.code}, wanted ${path}:${line}, ${broken.err || broken.out}`);
      // The page gives up after 60 s when it hears nothing. Anything near that is the old fault.
      expect('  and at once', refused < 30, `after ${refused.toFixed(0)} s`);
      writeFileSync(file, source);
      start = performance.now();
      const repaired = await run(liveEnv, validate), recovered = (performance.now() - start) / 1000;
      expect('the same host works again when the file is repaired', repaired.code === 0 && recovered < 30, `exit ${repaired.code} after ${recovered.toFixed(0)} s, ${repaired.err || repaired.out}`);
      r.notes.push(`  it refused after ${refused.toFixed(1)} s and recovered after ${recovered.toFixed(1)} s`);
    } finally { writeFileSync(file, source); await run(liveEnv, ['host.stop']); }
  } catch (e) {
    const log = join(box.dir, '.genesis/quality-frozen/host.log');
    r.failures.push(e instanceof Error ? e.message : String(e), ...(existsSync(log) ? [`host log: ${readFileSync(log, 'utf8').slice(-800)}`] : []));
  } finally {
    await cli('host.stop');
    await new Promise((f) => setTimeout(f, 1500));
    try { box.remove(); } catch (e) { r.notes.push(`could not remove ${box.dir}: ${String(e)}`); }
  }
  return r;
}
