import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loosen, READY } from '../src/ready.ts';

/** Lets the real host prepare the packages of the page once, so that nobody waits for that at the first start. It draws nothing. */
export async function ready(project: string): Promise<number> {
  const links = join(project, 'node_modules/@genesis'), state = join(project, '.genesis'), log = join(state, 'settings.json'), names = readdirSync(join(project, 'packages')), spy = join(state, 'spy.mjs');
  rmSync(join(project, READY), { recursive: true, force: true });
  mkdirSync(links, { recursive: true }); mkdirSync(state, { recursive: true });
  for (const n of names) symlinkSync(join(project, 'packages', n), join(links, n), 'junction');
  // Vite keeps only the hash of its settings. The text behind it passes through here.
  writeFileSync(spy, `import { appendFileSync } from 'node:fs';\nconst real = JSON.stringify;\nJSON.stringify = (v, ...more) => { const text = real(v, ...more); if (v && typeof v === 'object' && 'optimizeDepsPluginNames' in v) appendFileSync(${JSON.stringify(log)}, real(text) + '\\n'); return text; };\n`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GENESIS_|NODE_ENV$|NODE_OPTIONS$|VITE)/i.test(k)));
  const host = spawn(process.execPath, ['--import', `file:///${spy.replaceAll('\\', '/')}`, join(project, 'packages/agent/src/host.ts')], { cwd: project, env: { ...env, GENESIS_HOST: 'ready', GENESIS_PREPARE_ONLY: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let said = ''; for (const s of [host.stdout, host.stderr]) s.on('data', (b: Buffer) => { said += b; });
  const ended = new Promise<void>((r) => host.once('exit', () => r()));
  try {
    const until = Date.now() + 120_000, wait = async <T>(f: () => T | undefined): Promise<T> => { for (;;) { const x = f(); if (x !== undefined) return x; if (host.exitCode !== null || Date.now() > until) throw new Error(`the packages could not be prepared:\n${said}`); await new Promise((r) => setTimeout(r, 100)); } };
    const origin = await wait(() => /http:\/\/127\.0\.0\.1:\d+/.exec(said)?.[0]);
    // Vite writes them only after a page has asked for all of its code.
    const seen = new Set<string>(), next = ['/', '/headless.html', '/popout.html'];
    const load = async (): Promise<void> => {
      for (let at = next.pop(); at !== undefined; at = next.pop()) {
        if (seen.has(at)) continue;
        seen.add(at);
        const r = await fetch(origin + at, { headers: { accept: /\.html$|^\/$/.test(at) ? 'text/html' : '*/*' } }), text = await r.text();
        if (!r.ok) { if (/\.html$/.test(at)) continue; throw new Error(`${at}: ${r.status} ${text.slice(0, 300)}`); }
        for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*|src=)"(\/[^"\n]+)"/g)) if (!m[1].startsWith('/@vite/')) next.push(m[1]);
      }
    };
    await load();
    await wait(() => (existsSync(join(project, READY, 'deps/_metadata.json')) ? true : undefined));
    const { configHash } = JSON.parse(readFileSync(join(project, READY, 'deps/_metadata.json'), 'utf8')) as { configHash: string }, { viteHash } = await import('../src/ready.ts');
    const settings = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string).find((t) => viteHash(t) === configHash);
    if (!settings) throw new Error('Vite makes its hash in another way now, see src/ready.ts');
    host.kill(); await ended;
    for (const f of readdirSync(join(project, READY, 'deps'))) if (f.endsWith('.map')) rmSync(join(project, READY, 'deps', f));
    loosen(project, settings);
    return seen.size;
  } finally {
    host.kill(); await ended;
    for (const n of names) unlinkSync(join(links, n));
    rmdirSync(links); rmSync(state, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }); // a virus scanner may still look into it
  }
}
