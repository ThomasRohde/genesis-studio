import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_ID, MODEL_LIMITS, readInfo, type ModelInfo } from '@genesis/geometry/model';
import { GenesisError, toDiagnostics, type Diagnostic } from '@genesis/sdk';
import { closedOff, ROOT } from './client.ts';
import { unpackFiles } from './model-files.ts';

/**
 * Models that came in from files. Each is one file under models/, in the studio's own format, named after its title and its
 * content, so a scene that names it always shows the same shape. The files belong to the project and go to Git with the scenes.
 */
export interface ModelEntry extends ModelInfo { readonly id: string; readonly bytes: number; readonly addedAt: string; /** Saved scenes and scenes in source that show it. */ readonly scenes: readonly string[] }
export interface ModelList { readonly models: readonly ModelEntry[]; /** Files in the folder that cannot be read. */ readonly broken: readonly { readonly id: string; readonly why: string }[]; readonly how: string }
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const hashOf = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex').slice(0, 12);
const HOW = 'Use one with scene.edit: {"op":"add-node","value":{"id":"model","generator":"model.imported","params":{"model":"<id>","size":100}}}, then add {"node":"model","output":"scene"} to the output with set-output. model.bring imports a file that lies in the project folder. The person can also bring one in, in the Library view of the studio window.';
const LIMIT_MS = 120_000, END = '.model';

export class Models {
  /** The list of names comes on top of the files. */
  static readonly LIMIT = MODEL_LIMITS.bytes + (64 << 10);
  static roomFor(bytes: number): void { if (bytes > Models.LIMIT) throw fail('model.size', `the files have ${Math.ceil(bytes / 2 ** 20)} MB, and the studio takes up to ${MODEL_LIMITS.bytes >> 20} MB`, 'export the model with smaller images, or with fewer triangles'); }
  private readonly root: string;
  private readonly scenes: string;
  private readonly known = new Map<string, { at: number; info: ModelInfo }>();
  private busy: Promise<unknown> = Promise.resolve();
  constructor(root = join(ROOT, 'models'), scenes = join(ROOT, 'scenes')) { this.root = root; this.scenes = scenes; }
  private file(id: string): string { if (!MODEL_ID.test(id)) throw fail('model.name', `"${id.slice(0, 80)}" is not the name of a model`, 'model.list gives the names'); return join(this.root, id + END); }

  list(): ModelList {
    const names = existsSync(this.root) ? readdirSync(this.root).filter((f) => f.endsWith(END)).map((f) => f.slice(0, -END.length)).filter((id) => MODEL_ID.test(id)) : [], texts = this.texts(), broken: { id: string; why: string }[] = [];
    const models = names.flatMap((id) => { try { return [this.entry(id, texts)]; } catch (e) { broken.push({ id, why: toDiagnostics(e)[0].message }); return []; } });
    return { models: models.sort((a, b) => b.addedAt.localeCompare(a.addedAt)), broken, how: HOW };
  }
  private entry(id: string, texts = this.texts()): ModelEntry {
    const file = this.file(id), s = statSync(file), old = this.known.get(id), info = old?.at === s.mtimeMs ? old.info : Models.head(file);
    this.known.set(id, { at: s.mtimeMs, info });
    return { id, ...info, bytes: s.size, addedAt: s.mtime.toISOString(), scenes: texts.filter((t) => t.text.includes(id)).map((t) => t.name) };
  }
  /** Only the start of the file, because the numbers may take megabytes. */
  private static head(file: string): ModelInfo {
    const b = Buffer.alloc((1 << 20) + 16), f = openSync(file, 'r');
    try { return readInfo(b.subarray(0, readSync(f, b, 0, b.length, 0))).info; } finally { closeSync(f); }
  }
  private texts(): { name: string; text: string }[] {
    return ['', 'saved'].flatMap((d) => { const dir = join(this.scenes, d); return existsSync(dir) ? readdirSync(dir).filter((f) => /\.scene\.(ts|json)$/.test(f)).map((f) => ({ name: f.replace(/\.scene\.(ts|json)$/, ''), text: readFileSync(join(dir, f), 'utf8') })) : []; });
  }

  /** Null when the project does not have it. */
  read(id: string): Buffer | null {
    if (!MODEL_ID.test(id) || !existsSync(this.file(id))) return null;
    const b = readFileSync(this.file(id));
    if (hashOf(b) !== id.slice(-12)) throw fail('model.damaged', `the file of the model "${id}" changed since it was brought in`, 'bring in the original file again, or take the file under models/ back from Git');
    return b;
  }
  /** One at a time, because a large model takes much memory while it is read. The same files give the same model. */
  add(body: Uint8Array): Promise<ModelEntry & { readonly known: boolean }> {
    const next = this.busy.then(async () => {
      if (!unpackFiles(body)) throw fail('model.upload', 'the files did not arrive as they should', 'try it again');
      const bytes = await convert(body), { info } = readInfo(bytes);
      const slug = info.title.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'model', id = `${slug}-${hashOf(bytes)}`, file = this.file(id), known = existsSync(file) && hashOf(readFileSync(file)) === id.slice(-12);
      if (!known) { mkdirSync(this.root, { recursive: true }); const half = join(this.root, `.${randomBytes(6).toString('hex')}.part`); writeFileSync(half, bytes); renameSync(half, file); }
      return { ...this.entry(id), known };
    });
    this.busy = next.catch(() => undefined);
    return next;
  }
  /** Puts in a file that is a model already, from a project that somebody shared. Its content was checked. */
  keep(id: string, bytes: Uint8Array): () => void {
    if (hashOf(bytes) !== id.slice(-12)) throw fail('model.damaged', `the file of the model "${id}" is not the one that it says`);
    const file = this.file(id), there = existsSync(file), half = join(this.root, `.${randomBytes(6).toString('hex')}.part`);
    if (there && hashOf(readFileSync(file)) === id.slice(-12)) return () => undefined;
    mkdirSync(this.root, { recursive: true }); writeFileSync(half, bytes); renameSync(half, file);
    return () => { if (!there) rmSync(file, { force: true }); };
  }
  /** Moves the file aside. */
  remove(id: string, anyway: boolean): { readonly movedTo: string } {
    const file = this.file(id);
    if (!existsSync(file)) throw fail('model.missing', `the project has no model "${id}"`);
    const users = this.texts().filter((t) => t.text.includes(id)).map((t) => t.name);
    if (users.length && !anyway) throw fail('model.in-use', `${users.length === 1 ? 'the scene' : 'the scenes'} ${users.slice(0, 8).join(', ')}${users.length > 8 ? ` and ${users.length - 8} more` : ''} ${users.length === 1 ? 'shows' : 'show'} this model`, 'take it out of there first');
    const folder = join(this.root, '.removed'), kept = `${id}-${new Date().toISOString().replace(/[-:.TZ]/g, '')}${END}`;
    mkdirSync(folder, { recursive: true }); renameSync(file, join(folder, kept));
    return { movedTo: `models/.removed/${kept}` };
  }
}

/** The process may read the code and nothing else: no files to write, no network, no programs, no environment. */
function convert(body: Uint8Array): Promise<Buffer<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...closedOff('packages', 'node_modules', 'package.json'), '--max-old-space-size=2048', '--no-warnings', join(ROOT, 'packages/agent/src/model-worker.ts')], { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {} });
    const out: Buffer[] = [], err: Buffer[] = [], timer = setTimeout(() => { child.kill(); reject(fail('model.slow', `the file could not be read within ${LIMIT_MS / 1000} s`, 'reduce it in the program that it comes from, then bring it in again')); }, LIMIT_MS);
    child.stdout.on('data', (d: Buffer) => out.push(d)); child.stderr.on('data', (d: Buffer) => { if (err.length < 64) err.push(d); });
    child.stdin.on('error', () => undefined); child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      const all = Buffer.concat(out), size = all.length >= 4 ? all.readUInt32LE(0) : 0;
      let answer: { ok?: true; diagnostics?: Diagnostic[] } = {};
      try { answer = JSON.parse(all.toString('utf8', 4, 4 + size)) as typeof answer; } catch { /* it died */ }
      if (answer.ok) resolve(Buffer.from(all.subarray(4 + size)));
      else reject(answer.diagnostics ? new GenesisError(answer.diagnostics) : fail('model.crash', 'the file is too much for the studio to read', 'reduce it in the program that it comes from, then bring it in again'));
      if (!answer.ok && !answer.diagnostics) console.error('model reader ended without an answer:', Buffer.concat(err).toString('utf8').slice(0, 600));
    });
    child.stdin.end(body);
  });
}
