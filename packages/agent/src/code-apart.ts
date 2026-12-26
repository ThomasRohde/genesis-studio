import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GenesisError, type Diagnostic } from '@genesis/sdk';
import { closedOff } from './client.ts';

export interface CodeFile { readonly path: string; readonly text: string; /** Siblings of an incoming score file. */ readonly score?: readonly string[] }
export interface CodeRead { readonly generators: readonly { readonly id: string; readonly title: string }[]; /** What in it leads out of a picture. */ readonly notes: readonly Diagnostic[] }
const WORKER = fileURLToPath(new URL('./code-worker.ts', import.meta.url));
const LIMIT_MS = 30_000, MOST_OUT = 4 << 20;

/** What stands in code from an agent or from somebody else, read in a process of its own. Code that the reader cannot take is refused. */
export function readCode(files: readonly CodeFile[], limit = LIMIT_MS): Promise<CodeRead[]> {
  if (files.length === 0) return Promise.resolve([]);
  return new Promise((resolve, reject) => {
    // The parser is a native part of Vite.
    const child = spawn(process.execPath, [...closedOff('packages', 'node_modules', 'package.json'), '--allow-addons', '--max-old-space-size=1024', '--no-warnings', WORKER], { cwd: dirname(WORKER), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {} });
    const out: Buffer[] = [], timer = setTimeout(() => child.kill(), limit);
    let size = 0, err = '';
    child.stdout.on('data', (d: Buffer) => { size += d.length; if (size > MOST_OUT) child.kill(); else out.push(d); });
    child.stderr.on('data', (d: Buffer) => { if (err.length < 2000) err += String(d); });
    child.stdin.on('error', () => undefined); child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) try { const read = JSON.parse(Buffer.concat(out).toString('utf8')) as CodeRead[]; if (read.length === files.length) { resolve(read); return; } } catch { /* cut off */ }
      console.error('code reader ended without an answer:', code, err.slice(0, 600));
      reject(new GenesisError({ severity: 'error', code: 'source.unreadable', message: `the studio cannot read ${files.length === 1 ? files[0].path.split('/').at(-1) : 'this code'}, because it is nested too deeply or too large`, hint: 'ask for the file again, because code like this is damaged or not honest' }));
    });
    child.stdin.end(JSON.stringify(files));
  });
}
