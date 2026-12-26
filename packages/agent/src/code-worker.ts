import { generatorsIn, outside } from './code-read.ts';

/** Reads code in a process that has no other files, no network and no programs. When a text ends it, nothing but this process is gone. */
const parts: Buffer[] = [];
for await (const c of process.stdin) parts.push(c as Buffer);
const files = JSON.parse(Buffer.concat(parts).toString('utf8')) as import('./code-apart.ts').CodeFile[];
process.stdout.write(JSON.stringify(files.map((f) => ({ generators: generatorsIn(f.text), notes: outside(f.path, f.text, f.score) }))));
