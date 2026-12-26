import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenesisError, type Diagnostic } from '@genesis/sdk';
import { ROOT } from './client.ts';
import { readCode } from './code-apart.ts';
import { bundleTrial, checkSource, generatorsOf, listSource, locate, MADE, readSource, removeMade, writeSource, type SourceProblem, type TrialBundle } from './source.ts';

/**
 * Code that an agent writes. A person has an editor that tries each draft before the save. An agent gets the same trial
 * here: what the code may name, types, then a run in the sandbox, then the shader compiler. Only a draft that passes reaches the disk, so the open
 * scene never meets one that does not compile. What the sandbox cannot try, such as a simulation, is tried right after the
 * write, and the write is taken back when the open scene has new errors.
 */
export interface Pages {
  /** Runs a draft in the sandbox of the render page, and compiles its shaders. */
  trial(bundle: TrialBundle, text: string): Promise<{ readonly problems: readonly TrialProblem[]; readonly alone: readonly string[]; readonly skipped: readonly string[] }>;
  /** A number for each page that uses the library. It changes when the page has the new code. */
  libraries(): Promise<readonly number[]>;
  /** Errors in the scene where the agent works. */
  errors(): Promise<readonly Diagnostic[]>;
}
type TrialProblem = Partial<SourceProblem> & { readonly severity: 'error' | 'warning'; readonly message: string; readonly hint?: string; readonly say?: string; readonly where?: string };
export interface Written { readonly path: string; readonly hash: string; readonly generators: readonly { readonly id: string; readonly title: string; readonly new: boolean }[]; readonly notes: readonly string[] }

const RELOAD_MS = 8000;
const fail = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
const placed = (path: string, p: TrialProblem): Diagnostic => ({
  severity: p.severity, code: p.code ?? 'source.run', message: p.message, path: p.line === undefined ? p.where ?? path : `${path}:${p.line}:${p.column ?? 1}`, ...(p.say ?? p.hint ? { hint: [p.say, p.hint].filter(Boolean).join('. ') } : {}),
});
const errorsIn = (list: readonly Diagnostic[]): Diagnostic[] => list.filter((d) => d.severity === 'error');
/** The first errors usually cause the others. */
const refuse = (list: readonly Diagnostic[]): GenesisError => new GenesisError([{ severity: 'error', code: 'source.trial', message: `the code does not work yet, so nothing was written${list.length > 12 ? `. These are the first 12 of ${list.length} errors` : ''}`, hint: 'correct the text and send it again' }, ...list.slice(0, 12)]);

let lane: Promise<unknown> = Promise.resolve();
/** One at a time, because each write changes what the next one is tried against. */
export function writeTried(path: string, text: string, base: string | null, pages: Pages, step: (note: string) => void = () => undefined, /** Throws when the change is no longer wanted. */ still: () => void = () => undefined): Promise<Written> { step('waits for its turn'); const r = lane.then(() => { still(); return tried(path, text, base, pages, step, still); }); lane = r.catch(() => undefined); return r; }

async function tried(path: string, text: string, base: string | null, pages: Pages, step: (note: string) => void, still: () => void): Promise<Written> {
  const at = locate(path, 'write'), old = at.exists ? readSource(at.path) : null;
  if ((old?.hash ?? null) !== base) throw fail('source.conflict', old === null ? `there is no file ${at.path}` : base === null ? `${at.path} exists already` : `${at.path} changed on disk after you read it`, old === null ? 'use base null for a new file' : 'read it again and repeat the change');
  if (old?.text === text) return { path: at.path, hash: old.hash, generators: [], notes: ['The text is the same as before, so nothing changed.'] };
  step('checks the types');
  const [{ notes: out }] = await readCode([{ path: at.path, text }]);
  if (out.length) throw refuse(out);
  const types = errorsIn((await checkSource(at.path, text)).map((p) => placed(at.path, p)));
  if (types.length) throw refuse(types);
  step('runs it on its own');
  const bundle = await bundleTrial(at.path, text);
  if ('diagnostics' in bundle) throw refuse(bundle.diagnostics);
  const trial = await pages.trial(bundle, text), found = trial.problems.map((p) => placed(at.path, p));
  if (errorsIn(found).length) throw refuse(errorsIn(found));

  step('brings it into the studio');
  const known = new Set(listSource().flatMap((f) => f.generators)), inLibrary = at.path.startsWith('packages/'), before = await pages.libraries(), had = await pages.errors();
  // The trial took a while. From here on the change happens, and it is written down.
  still();
  const made = writeSource(at.path, text, base), notes = found.map((d) => `${d.path ? `${d.path}: ` : ''}${d.message}${d.hint ? `. ${d.hint}` : ''}`);
  const back = async (why: readonly Diagnostic[]): Promise<never> => {
    const now = await pages.libraries().catch(() => []);
    if (old) writeSource(at.path, old.text, made.hash); else if (at.path.startsWith(`${MADE}/`)) removeMade(at.path, made.hash); else throw new GenesisError([...why, { severity: 'error', code: 'source.new-file', message: `${at.path} was written and stays`, hint: 'correct it. The studio removes new files only in packages/library/src/made' }]);
    if (inLibrary) await arrived(pages, now);
    throw refuse(why);
  };
  try { if (inLibrary && !(await arrived(pages, before))) notes.push('The pages have not taken over the new code yet. If a picture still shows the old one, wait a moment and render again.'); } catch (e) { return back(e instanceof GenesisError ? e.diagnostics : [{ severity: 'error', code: 'page.broken', message: String(e) }]); }
  step('looks at the open scene with it');
  const now = errorsIn(await pages.errors()).filter((d) => !had.some((h) => h.message === d.message));
  if (now.length) return back(now);
  if (trial.skipped.length) notes.push(`Not tried yet, because it needs the graphics card: ${trial.skipped.join(', ')}. Use it in the scene and call scene.validate.`);
  return { path: made.path, hash: made.hash, generators: inLibrary ? generatorsOf(made.path).map((g) => ({ ...g, new: !known.has(g.id) })) : [], notes };
}
/** Waits until every page has the new library. False when that takes too long, such as after a change that the library does not use. */
async function arrived(pages: Pages, before: readonly number[]): Promise<boolean> {
  for (const end = Date.now() + RELOAD_MS; Date.now() < end; await new Promise((r) => setTimeout(r, 120))) {
    // A page that reloads right now does not answer. One that cannot start says why, and that is an error.
    let now: readonly number[] = [];
    try { now = await pages.libraries(); } catch (e) { if (e instanceof GenesisError && e.diagnostics[0].code === 'page.broken') throw e; }
    if (now.length > 0 && now.every((n) => !before.includes(n))) return true;
  }
  return false;
}
/** A page of advice for agents. The packaged app has them too. */
const page = (name: string, without: string): { text: string } => { const file = join(ROOT, 'docs', name); return { text: existsSync(file) ? readFileSync(file, 'utf8') : without }; };
export const guide = (): { text: string } => page('writing-generators.md', 'The guide is missing. Read a generator with source.read instead.');
export const sceneGuide = (): { text: string } => page('making-good-scenes.md', 'The guide is missing. Build a rough version from the plain shapes first, then make it better piece by piece.');
