import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { removeCopy, wipe } from './layout.ts';

/** The uninstaller runs this with the Node of the program. It removes the working copy, and never what its links lead to. */
if (!process.argv[2]) process.exit(2);
const data = resolve(process.argv[2]), cli = join(data, 'studio/packages/agent/src/cli.ts');
// An agent may have left a host behind, and Windows removes no file that is in use.
if (existsSync(join(data, 'state/app/host.json')) && existsSync(cli)) try { execFileSync(process.execPath, ['--no-warnings', cli, 'host.stop', '--force'], { env: { ...process.env, GENESIS_HOST: 'app' }, timeout: 20_000, stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 1500)); } catch { /* none was running */ }
for (const name of ['studio', 'studio.new', 'studio.old']) if (existsSync(join(data, name))) removeCopy(join(data, name));
// What the app can make again. An agent that still runs keeps its Node, and that is no reason to stop.
for (const f of [() => wipe(join(data, 'node')), () => wipe(join(data, 'download')), () => rmSync(join(data, 'mcp.mjs'), { force: true })]) try { f(); } catch { /* in use */ }
