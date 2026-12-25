import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanEnv } from '../src/launch.ts';

// Each test starts programs or asks many questions, and the other tests keep the computer busy meanwhile.
vi.setConfig({ testTimeout: 60_000 });
const ROOT = resolve(import.meta.dirname, '../../..'), NAME = `strangers-${process.pid}`, STATE = join(ROOT, '.genesis', NAME);

/** A real host, and what somebody without its token can get from it. In the place of Chrome it starts Node, which ends at once, so nothing touches the GPU. */
describe('a stranger asks the host', () => {
  let host: ChildProcess, port = 0, token = '';
  const get = (path: string, headers: Record<string, string> = {}): Promise<{ status: number; policy: string; body: string }> => new Promise((ok, no) => {
    // Not fetch, which sets some of these headers itself.
    request({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}`, ...headers } }, (r) => { let body = ''; r.on('data', (d) => (body += String(d))).on('end', () => ok({ status: r.statusCode!, policy: String(r.headers['content-security-policy']), body })); }).on('error', no).end();
  });
  const opens = (path: string, origin: string, protocol?: string): Promise<boolean> => new Promise((ok) => { const w = new WebSocket(`ws://127.0.0.1:${port}${path}`, protocol, { origin }); w.on('open', () => { w.close(); ok(true); }).on('error', () => ok(false)); });
  beforeAll(async () => {
    host = spawn(process.execPath, [join(ROOT, 'packages/agent/src/host.ts')], { cwd: ROOT, stdio: 'ignore', windowsHide: true, env: { ...process.env, GENESIS_HOST: NAME, GENESIS_FROZEN: '', GENESIS_PORT: '', GENESIS_CHROME: process.execPath } });
    for (let i = 0; i < 240 && !existsSync(join(STATE, 'host.json')); i++) await new Promise((r) => setTimeout(r, 250));
    ({ port, token } = JSON.parse(readFileSync(join(STATE, 'host.json'), 'utf8')) as { port: number; token: string });
  }, 70_000);
  afterAll(async () => { const gone = new Promise((r) => host.once('exit', r)); host.kill(); await gone; rmSync(STATE, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  it('never gets the token or other files of the project', async () => {
    const root = ROOT.replaceAll('\\', '/').replace(/^\/?/, '/');
    for (const file of [`.genesis/${NAME}/host.json`, `.genesis/${NAME}/port`, 'package.json', '.git/HEAD', 'packages/../package.json']) for (const query of ['', '?raw', '?url', '?import', '?import&raw', '?inline']) {
      const r = await get(`/@fs${root}/${file}${query}`);
      expect([file, query, r.status]).toEqual([file, query, 403]); expect(r.body).not.toContain(token);
    }
  });
  it('finds no other spelling of the way to the token', async () => {
    const root = ROOT.replaceAll('\\', '/').replace(/^\/?/, '/'), state = `.genesis/${NAME}/host.json`, file = `${root}/${state}`;
    const ways = [file.toUpperCase(), file.toLowerCase(), file.replaceAll('/', '\\'), file.replaceAll('/', '%5c'), `${root}/packages/../${state}`, `${root}/packages/%2e%2e/${state}`, `${root}/packages/..%2f${state}`, `${root}/packages/%252e%252e/${state}`, `${root}/packages\\..\\${state}`, `${root}/GENESI~1/${NAME}/host.json`, `${file}::$DATA`, `${file}.`, `${file}%20`, `${file}%00.ts`, `/${file}`, `//?/${file.slice(1)}`];
    for (const way of ways) for (const start of ['/@fs', '/@fs/', '']) for (const query of ['', '?raw', '?import&raw', '?url', '?inline', '?raw??', '?import&url&inline', '?.svg?import']) {
      const r = await get(encodeURI(`${start}${way}`).replaceAll('%25', '%') + query);
      expect(r.body, `${start}${way}${query}`).not.toContain(token);
    }
  });
  it('gets the page, and the page may talk to this host only', async () => {
    const r = await get('/');
    expect(r.status).toBe(200); expect(r.body).not.toContain(token);
    const rules = Object.fromEntries(r.policy.split('; ').map((x) => [x.split(' ')[0], x.split(' ').slice(1)]));
    for (const [name, sources] of Object.entries(rules)) for (const s of sources) expect(["'self'", "'none'", "'unsafe-inline'", "'unsafe-eval'", 'data:', 'blob:', `ws://127.0.0.1:${port}`, `http://*.localhost:${port}`], `${name} ${s}`).toContain(s);
    for (const name of ['connect-src', 'script-src', 'worker-src', 'img-src', 'media-src', 'font-src', 'frame-src']) expect(rules[name], name).toBeDefined();
    for (const name of ['object-src', 'base-uri', 'form-action', 'frame-ancestors']) expect(rules[name], name).toEqual(["'none'"]);
  });
  it('gets nothing for another web site', async () => {
    for (const path of ['/', '/src/start.ts', '/@vite/client', '/__open-in-editor?file=package.json']) for (const site of ['cross-site', 'same-site']) for (const [mode, dest] of [['no-cors', 'image'], ['no-cors', 'script'], ['navigate', 'iframe']])
      expect((await get(path, { 'sec-fetch-site': site, 'sec-fetch-mode': mode, 'sec-fetch-dest': dest })).status, `${path} ${site} ${dest}`).toBe(403);
    const opened = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
    for (const path of ['/src/start.ts', '/genesis/ping', '/@fs/x', '/headless.html']) expect((await get(path, opened)).status, path).toBe(403);
    // A person may follow a link to the studio.
    expect((await get('/', opened)).status).toBe(200);
    expect((await get('/', { origin: 'http://example.com' })).status).toBe(403); expect((await get('/', { host: `example.com:${port}` })).status).toBe(403);
  });
  it('starts no editor', async () => { for (const path of ['/__open-in-editor', '/%5f_open-in-editor', '//__open-in-editor', '/__open-in-editor/x']) expect((await get(path)).status, path).toBe(404); });
  it('opens no socket from another web site', async () => {
    expect(await opens(`/genesis/bridge?role=studio&token=${token}`, 'http://example.com')).toBe(false);
    // The socket of Vite can fetch modules. Its own page must show Vite's token.
    for (const from of ['http://example.com', `http://127.0.0.1:${port}`]) for (const protocol of ['vite-hmr', 'vite-ping']) if (from !== `http://127.0.0.1:${port}` || protocol === 'vite-hmr') expect(await opens('/', from, protocol), `${from} ${protocol}`).toBe(false);
    expect((await get('/')).status).toBe(200); // it lives on
    expect(await opens('/genesis/bridge?role=studio&token=wrong', `http://127.0.0.1:${port}`)).toBe(false);
  });
});

/** Models and sound code of strangers are read in such a process. */
it('a process with --permission has no network, no programs and no other files', () => {
  const tries = `const t = async (n, f) => { try { await f(); console.log(n, 'open'); } catch (e) { console.log(n, e.cause?.code ?? e.code ?? e.message); } };
    await t('net', () => new Promise((ok, no) => { import('node:net').then((n) => { const s = n.connect(9, '127.0.0.1'); s.on('error', no).on('connect', ok); }).catch(no); }));
    await t('programs', async () => (await import('node:child_process')).spawnSync('node')); await t('files', async () => (await import('node:fs')).readFileSync('package.json')); await t('threads', async () => new (await import('node:worker_threads')).Worker('0', { eval: true }));`;
  const r = spawnSync(process.execPath, ['--permission', '--no-warnings', '--input-type=module', '-e', tries], { cwd: ROOT, encoding: 'utf8' });
  expect(r.stdout.trim().split('\n')).toEqual(['net', 'programs', 'files', 'threads'].map((n) => `${n} ERR_ACCESS_DENIED`));
});

it.runIf(process.platform === 'win32')('starts no program from the current folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'genesis-cwd-'));
  try {
    copyFileSync(process.execPath, join(dir, 'genesis-planted.exe'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^NoDefaultCurrentDirectoryInExePath$/i.test(k)));
    const run = (first: string): string => spawnSync(process.execPath, ['--input-type=module', '-e', `${first}; const { spawnSync } = await import('node:child_process'); console.log(spawnSync('genesis-planted', ['--version']).error?.code ?? 'started');`], { cwd: dir, env, encoding: 'utf8' }).stdout.trim();
    expect(run('0')).toBe('started'); // otherwise the next line proves nothing
    // An agent that the studio starts keeps the rule.
    expect(cleanEnv({ NoDefaultCurrentDirectoryInExePath: '1' })).toEqual({ NoDefaultCurrentDirectoryInExePath: '1' });
    expect(run(`await import(${JSON.stringify(pathToFileURL(join(ROOT, 'packages/agent/src/client.ts')).href)})`)).toBe('ENOENT');
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});
