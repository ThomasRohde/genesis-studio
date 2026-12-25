import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * The project and its packages in one file. An installer copies files one by one, and thousands of small ones take many minutes
 * on Windows. The app unpacks this at its first start instead, see unpack.ts.
 * The file has a mark, the length of the list, the list of names and sizes as JSON, and then the files one after the other.
 */
const MARK = 'GENPACK1', HEAD = MARK.length + 4;
/** Files that the studio can start without are marked with a 1 behind their size and stand at the end. */
export function pack(folder: string, file: string, later: (path: string) => boolean = () => false): number {
  const list: [path: string, size: number, later?: 1][] = [];
  const walk = (under: string): void => { for (const e of readdirSync(join(folder, under), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = under ? `${under}/${e.name}` : e.name; if (e.isDirectory()) walk(p); else list.push([p, statSync(join(folder, p)).size]); } };
  walk('');
  const rest = list.filter(([p]) => later(p)).map(([p, size]) => [p, size, 1] as [string, number, 1]);
  list.splice(0, list.length, ...list.filter(([p]) => !later(p)), ...rest);
  const names = Buffer.from(JSON.stringify(list)), head = Buffer.alloc(HEAD), out = openSync(file, 'w');
  head.write(MARK, 'latin1'); head.writeUInt32LE(names.length, MARK.length);
  try { for (const b of [head, names]) writeSync(out, b); for (const [p, size] of list) { const b = readFileSync(join(folder, p)); if (b.length !== size) throw new Error(`${p} changed meanwhile`); for (let at = 0; at < size;) at += writeSync(out, b, at); } } finally { closeSync(out); }
  return list.length;
}
type Entry = readonly [path: string, at: number, size: number, later: boolean];
interface Open { readonly list: readonly Entry[]; readonly read: (at: number, size: number) => Buffer; readonly close: () => void }
function open(file: string): Open {
  const f = openSync(file, 'r'), close = (): void => closeSync(f);
  try {
    const read = (at: number, size: number): Buffer => { const b = Buffer.allocUnsafe(size); for (let n = 0; n < size;) { const got = readSync(f, b, n, size - n, at + n); if (!got) throw new Error(`${file} is not complete. Install the program again`); n += got; } return b; };
    const head = read(0, HEAD);
    if (head.toString('latin1', 0, MARK.length) !== MARK) throw new Error(`${file} is damaged. Install the program again`);
    let at = HEAD + head.readUInt32LE(MARK.length);
    return { read, close, list: (JSON.parse(read(HEAD, at - HEAD).toString()) as [string, number, 1?][]).map(([p, size, later]) => { const x = [p, at, size, later === 1] as const; at += size; return x; }) };
  } catch (e) { close(); throw e; }
}
/** Several files at once, because Windows looks into each new file before it lets go. One by one takes six times as long. */
export async function unpack(file: string, to: string, said?: (done: number, all: number) => void, rest = false): Promise<void> {
  const { list: whole, read, close } = open(file), list = whole.filter((x) => x[3] === rest);
  try {
    for (const d of new Set(list.map(([p]) => dirname(p)))) mkdirSync(join(to, d), { recursive: true });
    let next = 0, ready = 0;
    const done = await Promise.allSettled(Array.from({ length: 4 }, async () => { while (next < list.length) { const [p, at, size] = list[next++]; await writeFile(join(to, p), read(at, size)); said?.(++ready, list.length); } }));
    for (const d of done) if (d.status === 'rejected') throw d.reason;
  } finally { close(); }
}
export function unpackOne(file: string, path: string): Buffer {
  const { list, read, close } = open(file);
  try { const x = list.find(([p]) => p === path); if (!x) throw new Error(`${path} did not come with the program`); return read(x[1], x[2]); } finally { close(); }
}
