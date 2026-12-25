#!/usr/bin/env node
import * as z from 'zod';
import type { HostState } from './client.ts';
import { commands, type CommandName } from './protocol.ts';

const [, , name, ...rest] = process.argv;
const usage = (): string => ['Usage: genesis <command> [--name value …] [--json {…}]', '', ...Object.entries(commands).map(([k, c]) => `  ${k.padEnd(20)} ${'by' in c && c.by === 'person' ? '(studio window only) ' : ''}${c.about}`), '', 'genesis <command> --help shows its arguments. Values may be JSON.', 'render.video waits for the job unless --detach is given. The same command with the same --out continues a film that stopped.',
  '--frozen uses a second host that works from a snapshot of the source, so edits cannot disturb it. host.stop --frozen ends it, and the next start takes a new snapshot.'].join('\n');

if (!name || name === '--help' || name === 'help') { console.log(usage()); process.exit(0); }
if (!Object.hasOwn(commands, name)) { console.error(`unknown command "${name}"\n\n${usage()}`); process.exit(2); }
const command = name as CommandName;
if (rest.includes('--help')) { console.log(`${name}: ${commands[command].about}\n${JSON.stringify(z.toJSONSchema(commands[command].input, { io: 'input' }), null, 2)}`); process.exit(0); }

const params: Record<string, unknown> = {};
let detach = false, frozen = process.env['GENESIS_FROZEN'] === '1';
for (let i = 0; i < rest.length; i++) {
  const m = /^--([a-zA-Z]+)(?:=(.*))?$/s.exec(rest[i]);
  if (!m) { console.error(`expected --name value, got "${rest[i]}"`); process.exit(2); }
  if (m[1] === 'detach') { detach = true; continue; }
  if (m[1] === 'frozen') { frozen = true; continue; }
  const next = rest[i + 1], text = m[2] ?? (next === undefined || next.startsWith('--') ? 'true' : rest[++i]); // a name on its own is a switch
  let v: unknown = text;
  try { v = JSON.parse(text); } catch { /* plain text */ }
  if (m[1] === 'json') Object.assign(params, v); else params[m[1]] = v;
}

if (frozen) process.env['GENESIS_FROZEN'] = '1';
const { call, connect, sendModel } = await import('./client.ts'); // reads the environment when it loads
const show = (v: unknown): void => console.log(JSON.stringify(v, null, 2));
try {
  const state: HostState = await connect(command !== 'host.stop');
  let r = command === 'model.import' ? await sendModel(state, params['file']) : await call(state, command, params);
  if (r.ok && command === 'render.video' && !detach) {
    let job = r.result as { id: string; state: string; done: number; total: number; secondsLeft: number };
    while (job.state === 'running') {
      await new Promise((f) => setTimeout(f, 2000));
      r = await call(state, 'job.status', { id: job.id });
      if (!r.ok) break;
      job = r.result as typeof job;
      process.stderr.write(`\r${job.done}/${job.total} frames, about ${job.secondsLeft} s left   `);
    }
    process.stderr.write('\n');
    if (job.state !== 'done') process.exitCode = 1; // a script must not take half a film for a whole one
  }
  if (r.ok) show(r.result);
  else { for (const d of r.diagnostics) console.error(`${d.severity} [${d.code}]${d.path ? ` ${d.path}:` : ''} ${d.message}${d.hint ? `\n  hint: ${d.hint}` : ''}${d.details ? `\n${d.details}` : ''}`); process.exitCode = 1; }
} catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
