import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, type Plugin } from 'vite';
import { GenesisError, toDiagnostics, type Diagnostic, type SceneDocument } from '@genesis/sdk';
import { importsOf, neededBy } from './dependencies.ts';
import { ROOT } from './client.ts';
import { generatorsIn, idsIn } from './code-read.ts';

/**
 * Source access for the studio's editor. Source is code that the host's machine will run, so every rule here fails
 * closed: a fixed list of folders, resolved on disk, plain .ts files only, and nothing that starts with a dot.
 */
const WRITABLE = ['scenes', 'packages/library/src', 'packages/simulation/src'] as const;
const READABLE = [...WRITABLE, 'packages/sdk/src', 'packages/geometry/src', 'packages/gpu/src', 'packages/render/src', 'packages/runtime/src', 'packages/sound/src'] as const;
const MAX_BYTES = 512 << 10;
const TRIAL = 'apps/studio/src/trial';
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const HOME = realpathSync.native(ROOT);
const slashes = (p: string): string => p.replaceAll('\\', '/');
const within = (folders: readonly string[], path: string): boolean => folders.some((f) => path.startsWith(`${f}/`));
/** New generators live here, one file each. The host keeps the list of them, so nobody edits a shared file for a new one. */
export const MADE = 'packages/library/src/made';
const MADE_LIST = `${MADE}/index.ts`;
const isMade = (path: string): boolean => path.startsWith(`${MADE}/`) && path !== MADE_LIST;
/** The text of the list, for the files on disk and one more that is only a draft. */
export function madeList(...drafts: readonly string[]): string {
  const files = existsSync(join(HOME, MADE)) ? readdirSync(join(HOME, MADE)).filter((f) => f.endsWith('.ts') && isMade(`${MADE}/${f}`) && editable(`${MADE}/${f}`)) : [];
  const names = [...new Set([...files, ...drafts.map((d) => d.slice(MADE.length + 1))])].sort();
  return `// The studio writes this list when a file of this folder comes or goes. Do not edit it.\n${names.map((f) => `export * as ${f.slice(0, -3).replaceAll('-', '_')} from './${f}';\n`).join('') || 'export {};\n'}`;
}
const relist = (): void => { const full = join(HOME, MADE_LIST), text = madeList(); if (!existsSync(full) || readFileSync(full, 'utf8') !== text) writeFileSync(full, text); };
/** The generators that a file defines, with their titles. */
export const generatorsOf = (path: string): { readonly id: string; readonly title: string }[] => generatorsIn(readSource(path).text);
export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');
const plain = (path: string): boolean => /^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\.ts$/.test(path) && !path.includes('..');
const editable = (path: string): boolean => within(WRITABLE, path) && !/\.(test|config|d)\.ts$/.test(path);

/** Turns a path from a client into a path on disk. Links are followed first, so a link cannot lead out of the folders. */
export function locate(path: string, intent: 'read' | 'write'): { full: string; path: string; exists: boolean } {
  const outside = (): GenesisError => fail('source.outside', `${path} is not a source file that the studio may ${intent}`, `TypeScript files under ${(intent === 'read' ? READABLE : WRITABLE).join(', ')}`);
  if (!plain(path)) throw outside();
  const asked = join(HOME, path), exists = existsSync(asked);
  if (!exists && !existsSync(dirname(asked))) throw fail('source.missing', `there is no folder for ${path}`);
  const full = exists ? realpathSync.native(asked) : join(realpathSync.native(dirname(asked)), path.split('/').at(-1)!), real = slashes(relative(HOME, full));
  if (!plain(real) || !within(READABLE, real) || (intent === 'write' && !editable(real)) || (exists && !statSync(full).isFile())) throw outside();
  if (intent === 'write' && real === MADE_LIST) throw fail('source.list', `${MADE_LIST} is kept by the studio`, 'write the file of the generator. The list follows');
  if (intent === 'write' && isMade(real) && !/^[a-z][a-z0-9]*(-[a-z0-9]+)*\.ts$/.test(real.slice(MADE.length + 1))) throw fail('source.name', `${real.slice(MADE.length + 1)} is not a name for a file in ${MADE}`, 'small letters, digits and dashes, without folders, such as glass-jellyfish.ts');
  // Undo removes new files only in this folder, and a shared project takes its code only from there.
  if (intent === 'write' && !exists && real.startsWith('packages/') && !isMade(real)) throw fail('source.place', `${real} would be a new file outside ${MADE}`, `write it as ${MADE}/${real.split('/').at(-1)}, also when it holds no generator. Files there can import each other`);
  return { full, path: real, exists };
}

/** Nothing for a file that somebody removed a moment ago. */
const there = <T>(f: () => T): T | null => { try { return f(); } catch (e) { if ((e as { code?: string }).code === 'ENOENT') return null; throw e; } };
function* walk(folder: string): Generator<string> {
  for (const e of there(() => readdirSync(join(HOME, folder), { withFileTypes: true })) ?? []) {
    const path = `${folder}/${e.name}`;
    if (e.isDirectory() && !e.name.startsWith('.')) yield* walk(path); else if (e.isFile() && plain(path)) yield path;
  }
}
export interface SourceFile { readonly path: string; readonly writable: boolean; readonly bytes: number; readonly generators: readonly string[] }
export function listSource(): SourceFile[] {
  return READABLE.flatMap((f) => (existsSync(join(HOME, f)) ? [...walk(f)] : [])).flatMap((path) => {
    const text = there(() => readFileSync(join(HOME, path), 'utf8'));
    return text === null ? [] : { path, writable: editable(path), bytes: Buffer.byteLength(text), generators: path.startsWith('packages/') ? idsIn(text) : [] };
  });
}
export function readSource(path: string): { path: string; text: string; hash: string; writable: boolean } {
  const at = locate(path, 'read');
  if (!at.exists) throw fail('source.missing', `there is no file ${path}`);
  const text = readFileSync(at.full, 'utf8');
  return { path: at.path, text, hash: hashOf(text), writable: editable(at.path) };
}
const sized = (text: string): string => { if (Buffer.byteLength(text) > MAX_BYTES) throw fail('source.size', `the text is larger than ${MAX_BYTES >> 10} kB`); return text; };
/** `base` is the hash of the text that the edit started from, or null for a new file. */
export function writeSource(path: string, text: string, base: string | null): { path: string; hash: string } {
  const at = locate(path, 'write');
  const now = at.exists ? hashOf(readFileSync(at.full, 'utf8')) : null;
  if (now !== base) throw fail('source.conflict', now === null ? `${path} was removed in the meantime` : `${path} changed on disk after you opened it`, 'open it again and repeat the edit');
  // The studio's editor sets this number while somebody drags. Every other render sees 0.
  if (/\bframe\s*\.\s*knob\b/.test(text)) throw fail('source.knob', `${path} reads frame.knob, which only the studio's editor sets`, 'write the number into the code');
  sized(text);
  // The last one with an id wins in the library, so a new file could silently take the place of a generator that films use.
  if (isMade(at.path)) for (const f of listSource()) { const id = f.path === at.path ? undefined : idsIn(text).find((x) => f.generators.includes(x)); if (id) throw fail('source.id', `${f.path} defines a generator "${id}" already`, 'give the new one another id, or change that file'); }
  writeFileSync(at.full, text);
  if (isMade(at.path)) relist();
  return { path: at.path, hash: hashOf(text) };
}
/** Removes a file that somebody made in the folder for new generators, if it still has the text with this hash. The caller keeps the text. */
export function removeMade(path: string, hash: string): void {
  const at = locate(path, 'write');
  if (!isMade(at.path)) throw fail('source.keep', `${path} is not in ${MADE}, and the studio removes files only there`);
  if (!at.exists) return;
  if (hashOf(readFileSync(at.full, 'utf8')) !== hash) throw fail('source.conflict', `${path} changed on disk in the meantime`, 'look at it first');
  // The list goes first, because a page that reads it must find every file in it.
  const full = join(HOME, MADE_LIST), left = readFileSync(full, 'utf8').split('\n').filter((l) => !l.endsWith(`from './${at.path.slice(MADE.length + 1)}';`)).join('\n');
  writeFileSync(full, left.includes('\nexport') ? left : `${left}export {};\n`);
  unlinkSync(at.full);
}


/** Undo may remove a whole module, or remove new generators from an existing one. */
export function checkSourceUse(path: string, ids: readonly string[], remove: boolean, open: readonly SceneDocument[]): void {
  const name = path.split('/').at(-1);
  const used = (by: string): never => { throw fail('source.in-use', `${by} needs ${name}`, 'take it out of there first'); };
  // Some older rounds have no generator list. Read the actual file too.
  if (remove) ids = [...new Set([...ids, ...idsIn(readSource(path).text)])];
  const scene = neededBy(join(HOME, 'scenes'), ids, open);
  if (scene) used(scene);
  for (const folder of WRITABLE) for (const file of walk(folder)) {
    if (file === path || file === MADE_LIST) continue;
    const text = readFileSync(join(HOME, file), 'utf8');
    if (remove && importsOf(file, text).some((p) => p === path || p + '.ts' === path)) used(file);
    if (ids.some((id) => ["'", '"', '`'].some((q) => text.includes(q + id + q) || text.includes(q + id + '@')))) used(file);
  }
}

/** Outside of the sources, so that nothing lists or loads it. */
const ASIDE = 'packages/library/.removed';
/** Takes the code of a generator out of the studio for the person. The text stays, under a name that nothing loads. */
export function putAside(path: string, anyway: boolean, open: readonly SceneDocument[] = []): { readonly movedTo: string } {
  const { path: real, text, hash } = readSource(path);
  if (!isMade(real)) throw fail('source.keep', `${path} is not in ${MADE}, and the studio removes files only there`);
  if (!anyway) checkSourceUse(real, idsIn(text), true, open);
  const name = real.slice(MADE.length + 1);
  const folder = join(HOME, ASIDE), kept = `${name}.${new Date().toISOString().replace(/[-:.TZ]/g, '')}.txt`;
  mkdirSync(folder, { recursive: true }); writeFileSync(join(folder, kept), text, { flag: 'wx' });
  removeMade(real, hash);
  return { movedTo: `${ASIDE}/${kept}` };
}

// ---------------------------------------------------------------- types
export interface SourceProblem { readonly severity: 'error' | 'warning'; readonly message: string; readonly code: string; readonly line: number; readonly column: number; readonly endLine: number; readonly endColumn: number }
interface Position { line: number; character: number }
type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

/** The TypeScript language server, kept warm, asked about drafts that are not on disk. */
class Checker {
  private child: ChildProcess | null = null;
  private inbox = Buffer.alloc(0);
  private next = 1;
  private readonly pending = new Map<number, Pending>();
  private seen = new Map<string, number>();
  private open: { uri: string; version: number } | null = null;
  private lane: Promise<unknown> = Promise.resolve();

  check(path: string, text: string): Promise<SourceProblem[]> {
    const run = this.lane.then(() => this.run(path, text));
    this.lane = run.catch(() => undefined);
    return run;
  }
  stop(): void { this.child?.kill(); this.gone(fail('source.checker', 'the type checker stopped')); }
  private gone(why: unknown): void { this.child = null; this.open = null; this.inbox = Buffer.alloc(0); for (const p of this.pending.values()) p.reject(why); this.pending.clear(); }

  private async run(path: string, text: string): Promise<SourceProblem[]> {
    if (!this.child) await this.start();
    this.follow();
    const uri = pathToFileURL(join(HOME, path)).href;
    if (this.open && this.open.uri !== uri) { this.tell('textDocument/didClose', { textDocument: { uri: this.open.uri } }); this.open = null; }
    if (this.open) this.tell('textDocument/didChange', { textDocument: { uri, version: ++this.open.version }, contentChanges: [{ text }] });
    else { this.open = { uri, version: 1 }; this.tell('textDocument/didOpen', { textDocument: { uri, languageId: 'typescript', version: 1, text } }); }
    const r = (await this.ask('textDocument/diagnostic', { textDocument: { uri } })) as { items?: { severity?: number; message: string; code?: string | number; range: { start: Position; end: Position } }[] } | null;
    return (r?.items ?? []).filter((d) => (d.severity ?? 1) <= 2).map((d) => ({
      severity: (d.severity ?? 1) === 1 ? 'error' : 'warning', message: d.message, code: `TS${d.code ?? ''}`,
      line: d.range.start.line + 1, column: d.range.start.character + 1, endLine: d.range.end.line + 1, endColumn: d.range.end.character + 1,
    }));
  }
  private async start(): Promise<void> {
    const child = (this.child = spawn(process.execPath, [join(HOME, 'node_modules/typescript/bin/tsc'), '--lsp', '--stdio'], { cwd: HOME, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }));
    child.stdout!.on('data', (d: Buffer) => { if (this.child === child) this.receive(d); });
    child.stdin!.on('error', () => undefined);
    child.on('error', (e) => { if (this.child === child) this.gone(e); });
    child.on('exit', () => { if (this.child === child) this.gone(fail('source.checker', 'the type checker stopped', 'try again, it starts anew')); });
    this.seen = this.stamps();
    const uri = pathToFileURL(HOME).href;
    await this.ask('initialize', { processId: process.pid, rootUri: uri, workspaceFolders: [{ uri, name: 'genesis' }], capabilities: { textDocument: { diagnostic: {} }, workspace: { didChangeWatchedFiles: { dynamicRegistration: true } } } });
    this.tell('initialized', {});
  }
  private stamps(): Map<string, number> { return new Map(READABLE.flatMap((f) => (existsSync(join(HOME, f)) ? [...walk(f)] : [])).map((p) => [p, statSync(join(HOME, p)).mtimeMs])); }
  /** Other programs edit files too, and the server only knows what it is told. */
  private follow(): void {
    const now = this.stamps(), changes: { uri: string; type: 1 | 2 | 3 }[] = [], uri = (p: string): string => pathToFileURL(join(HOME, p)).href;
    for (const [p, t] of now) if (this.seen.get(p) !== t) changes.push({ uri: uri(p), type: this.seen.has(p) ? 2 : 1 });
    for (const p of this.seen.keys()) if (!now.has(p)) changes.push({ uri: uri(p), type: 3 });
    this.seen = now;
    if (changes.length) this.tell('workspace/didChangeWatchedFiles', { changes });
  }
  private send(m: object): void { const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...m })); this.child?.stdin?.write(`Content-Length: ${body.length}\r\n\r\n`); this.child?.stdin?.write(body); }
  private tell(method: string, params: unknown): void { this.send({ method, params }); }
  private ask(method: string, params: unknown): Promise<unknown> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(fail('source.checker', 'the type checker did not answer within a minute')); this.child?.kill(); }, 60_000);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.send({ id, method, params });
    });
  }
  private receive(d: Buffer): void {
    this.inbox = Buffer.concat([this.inbox, d]);
    for (;;) {
      const head = this.inbox.indexOf('\r\n\r\n');
      if (head < 0) return;
      const size = Number(/Content-Length: (\d+)/i.exec(this.inbox.toString('latin1', 0, head))?.[1] ?? 0), end = head + 4 + size;
      if (this.inbox.length < end) return;
      const m = JSON.parse(this.inbox.toString('utf8', head + 4, end)) as { id?: number; method?: string; params?: { items?: unknown[] }; result?: unknown; error?: { message: string } };
      this.inbox = this.inbox.subarray(end);
      if (m.method !== undefined) { if (m.id !== undefined) this.send({ id: m.id, result: m.method === 'workspace/configuration' ? (m.params?.items ?? []).map(() => null) : null }); continue; }
      const p = this.pending.get(m.id!);
      this.pending.delete(m.id!);
      if (m.error) p?.reject(fail('source.checker', m.error.message)); else p?.resolve(m.result);
    }
  }
}
const checker = new Checker();
export const checkSource = (path: string, text: string): Promise<SourceProblem[]> => checker.check(locate(path, 'read').path, sized(text));
export const stopChecker = (): void => checker.stop();

// ---------------------------------------------------------------- trial
const GAP = String.raw`(?:\s|/\*[\s\S]*?\*/|//[^\n]*\n)*`;
/** Vite reads files for these on its own, past the check of each import. */
const META = new RegExp(String.raw`\bimport${GAP}\.${GAP}meta\b`);
/** Only workspace source, the trial's own entry and installed packages may end up in a trial. */
function admit(id: string, from?: string): string {
  const refuse = (): GenesisError => fail('source.import', `${from ? `${slashes(relative(HOME, from))} imports` : 'the draft loads'} ${id.startsWith('\0') ? id.slice(1) : slashes(id).replace(`${slashes(HOME)}/`, '')}, which a draft may not use`, 'import from the @genesis packages or from files next to this one');
  if (/[?#\0]/.test(id) || !existsSync(id)) throw refuse();
  const real = slashes(relative(HOME, realpathSync.native(id)));
  const ours = plain(real) && within([...READABLE, TRIAL], real), theirs = real.startsWith('node_modules/') && ['.js', '.mjs', '.cjs'].includes(extname(real));
  if (!ours && !theirs) throw refuse();
  return real;
}
function guard(path: string, text: string): Plugin {
  // Vite names modules with slashes on every system. Another spelling would load the file a second time, from disk.
  const draft = slashes(join(HOME, path));
  const INTERNAL = /^\0(rolldown\/|vite\/|@oxc-project)/;
  return {
    name: 'genesis-trial', enforce: 'pre',
    async resolveId(source, importer) {
      if (!importer) return null;
      if (importer.startsWith('\0') || INTERNAL.test(source)) return null;
      if (source === 'virtual:draft') return draft;
      // A new file is not on disk yet.
      if (source.startsWith('.') && slashes(join(dirname(importer), source)) === draft) return draft;
      const found = await this.resolve(source, importer, { skipSelf: true });
      if (!found || found.external) throw fail('source.import', `cannot find "${source}"`, `imported from ${slashes(relative(HOME, importer))}`);
      admit(found.id, importer);
      return found;
    },
    load(id) {
      if (INTERNAL.test(id)) return null;
      const real = id === draft ? path : admit(id);
      const code = real === path ? text : real === MADE_LIST && isMade(path) ? madeList(path) : real.startsWith('node_modules/') ? null : readFileSync(id, 'utf8');
      if (code !== null && META.test(code)) throw fail('source.import-meta', `${real} uses import.meta, which a draft may not use`);
      return code;
    },
  };
}
export interface TrialBundle { readonly path: string; readonly code: string; readonly map: { readonly sources: readonly string[]; readonly mappings: string } }
/** Bundles the library with a draft in the place of one file. The host never runs the result: the studio does, in a sandbox. */
export async function bundleTrial(path: string, text: string): Promise<TrialBundle | { readonly path: string; readonly diagnostics: readonly Diagnostic[] }> {
  const at = locate(path, 'write'), folder = join(HOME, TRIAL);
  sized(text);
  try {
    const built = await build({
      configFile: false, root: folder, publicDir: false, envDir: false, logLevel: 'silent', css: { postcss: {} }, plugins: [guard(at.path, text)],
      build: { write: false, minify: false, target: 'esnext', sourcemap: 'hidden', modulePreload: false, copyPublicDir: false, rolldownOptions: { input: join(folder, 'worker.ts'), output: { format: 'iife', codeSplitting: false } } },
    });
    const chunk = [built].flat().flatMap((b) => ('output' in b ? b.output : [])).find((o) => o.type === 'chunk');
    if (!chunk || chunk.type !== 'chunk') throw fail('source.trial', 'the bundler made nothing');
    return { path: at.path, code: chunk.code, map: { sources: (chunk.map?.sources ?? []).map((s) => slashes(s ?? '').replace(/^(\.\.\/)+/, '')), mappings: chunk.map?.mappings ?? '' } };
  } catch (e) { return { path: at.path, diagnostics: explain(e) }; }
}
/** The bundler wraps errors that plugins throw, one inside the other. */
function explain(e: unknown): readonly Diagnostic[] {
  const inner = (e as { errors?: { cause?: unknown; message?: string; loc?: { line: number; column: number } }[] }).errors;
  if (e instanceof GenesisError || !inner?.length) return toDiagnostics(e);
  return inner.flatMap((x) => {
    const own = [x, x.cause].find((y) => y instanceof GenesisError || Array.isArray((y as { diagnostics?: unknown } | undefined)?.diagnostics));
    return own ? ((own as GenesisError).diagnostics as readonly Diagnostic[]) : [{ severity: 'error' as const, code: 'source.build', message: (x.message ?? String(x)).split('\n')[0] }];
  });
}
