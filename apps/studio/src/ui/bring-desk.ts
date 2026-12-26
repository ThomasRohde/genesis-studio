import type { ProductionView, TakeInfo } from '@genesis/agent/production';
import { unpackFiles } from '@genesis/agent/model-files';
import { readInfo } from '@genesis/geometry/model';
import { GenesisError, toDiagnostics, type Diagnostic } from '@genesis/sdk';
import type { WebPage } from '@genesis/agent';
import { isProjectFile, listed, shortName, slug } from './bring-text.ts';
import type { Saved } from './menus.ts';
import { asSentences } from './open-or-say.ts';
import type { Session } from './session.ts';

/** One file of code in a project from somebody else. `text` is only ever shown. */
export interface ForeignCode { readonly path: string; readonly text: string; readonly generators: readonly { readonly id: string; readonly title: string }[]; /** Why the studio will not run it. */ readonly notes: readonly string[] }
/** What the host found in the file. Nothing of it is in the project yet. */
export interface Offer { readonly recordings?: { id: string; title: string; bytes: number; kind: string; url?: string }[]; readonly production?: { scenes: number; takes: number; scores: number; brief: string; notes: TakeInfo[]; threads: number; decisions: number }; readonly id: string; readonly title: string; readonly models: number; readonly code: readonly ForeignCode[]; /** Parts that need the code. */ readonly without: readonly string[]; /** False when nothing can be shown without the code. */ readonly opens: boolean }
type Then = (then: () => void) => void;
/** A saved project on its way out, and all that the file holds, as it was read from the file itself. */
export interface Gift { readonly recordings?: number; readonly production?: { scenes: number; takes: number; notes: boolean }; readonly name: string; readonly title: string; readonly file: Blob; readonly models: readonly { readonly title: string; readonly source: string }[]; readonly code: readonly string[]; /** The scene has newer edits that are not saved. */ readonly behind: boolean; /** A web page shows the scene by itself. Its sound may go along. */ readonly page?: { readonly sound: boolean } }
/** One production, 32 models, 32 generators and up to 128 original recordings. */
const PARTS = 193;
export function contentsOf(bytes: Uint8Array): Pick<Gift, 'models' | 'code' | 'recordings'> {
  const parts = unpackFiles(bytes, PARTS);
  if (!parts) throw new GenesisError({ severity: 'error', code: 'project.pack', message: 'the file is not complete' });
  const under = (folder: string): typeof parts => parts.filter((p) => p.name.startsWith(folder));
  const recordings = under('audio/').length;
  return { ...(recordings ? { recordings } : {}), models: under('models/').map((p) => { const { title, source } = readInfo(p.bytes).info; return { title, source }; }), code: under('code/').map((p) => p.name.slice(5)) };
}

const base64 = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const MOST_BYTES = 256 * 2 ** 20, LOAD_MS = 20_000;
export const inWords = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.replace(/^./, (x) => x.toUpperCase())}.${d.hint ? ` ${d.hint.replace(/^./, (x) => x.toUpperCase())}.` : ''}`).join(' ');

/** Projects that come from a file and go into one. Foreign code waits here for the answer of the person. */
export class BringDesk {
  /** The project that waits for an answer. */
  offer: Offer | null = null;
  /** The project that the person is about to save as a file. */
  gift: Gift | null = null;
  busy: 'reading' | 'opening' | 'trying' | 'page' | null = null;
  error = '';
  /** Asks about unsaved changes before another scene opens. The app sets it. */
  leave: Then = (then) => then();
  /** The person closed the question while the project was opening. */
  private closed = false;
  private readonly s: Session;
  private readonly hear = new Set<() => void>();
  constructor(s: Session) { this.s = s; }
  subscribe(f: () => void): () => void { this.hear.add(f); return () => { this.hear.delete(f); }; }
  private set(x: Partial<Pick<BringDesk, 'offer' | 'gift' | 'busy' | 'error'>>): void { Object.assign(this, x); for (const f of this.hear) f(); }

  async bringIn(files: readonly File[]): Promise<void> {
    const file = files.find((f) => isProjectFile(f.name)), { s } = this;
    if (!file) { s.tell({ stays: true, text: 'This is not a project. The file of a project ends with .genesis.' }); return; }
    if (this.busy || this.offer) { s.tell({ text: 'Another project waits for your answer. Try again after that.' }); return; }
    if (files.length > 1) { s.tell({ text: 'Bring in one project at a time.' }); return; }
    if (file.size > MOST_BYTES) { s.tell({ stays: true, text: `${shortName(file.name)} is too large for a project.` }); return; }
    this.set({ busy: 'reading', error: '' });
    try {
      const answer = (await (await s.bytes('/genesis/projects', file)).json()) as { ok?: boolean; result: Offer; diagnostics?: Diagnostic[] };
      if (!answer.ok) throw new GenesisError(answer.diagnostics ?? { severity: 'error', code: 'project.upload', message: 'the host refused the file' });
      if (answer.result.recordings?.length) {
        const parts = unpackFiles(new Uint8Array(await file.arrayBuffer()), PARTS);
        for (const r of answer.result.recordings) {
          const data = parts?.find((f) => f.name === `audio/${r.id}.wav`)?.bytes;
          if (data) r.url = URL.createObjectURL(new Blob([data.slice()], { type: 'audio/wav' }));
        }
      }
      this.set({ busy: null, offer: answer.result });
      if (!answer.result.production && answer.result.code.length === 0) await this.accept(false);
    } catch (e) { this.set({ busy: null }); s.tell({ stays: true, text: `${shortName(file.name)} did not come in. ${inWords(e)}` }); }
  }
  private release(): void {
    for (const r of this.offer?.recordings ?? []) if (r.url) URL.revokeObjectURL(r.url);
  }
  /** The answer of the person. Only a press of the button in the question gives `code: true`. */
  async accept(code: boolean, recordings?: string[]): Promise<void> {
    const { offer, s } = this;
    if (!offer || this.busy) return;
    this.closed = false; this.set({ busy: code ? 'trying' : 'opening', error: '' });
    try {
      const r = await s.call<{ name: string; title: string; production?: string; left: readonly string[] }>('project.accept', { id: offer.id, code, recordings }), { name, left } = r, title = shortName(r.title);
      // The library loads new code by itself, a moment after the files are there.
      const missing = code ? await this.loaded(offer.code.flatMap((c) => c.generators.map((g) => g.id))) : [];
      this.release();
      this.set({ busy: null, offer: null });
      if (missing.length) { s.tell({ text: `${title} is in your projects, but its code did not load: ${listed(missing)}.`, action: { label: 'Open the editor', run: () => s.views.show('code') } }); return; }
      if (r.production) {
        this.leave(() => void s.open(name).then((ok) => {
          if (ok) { s.views.use('cut'); s.views.show('production'); }
          s.tell({ text: ok ? `Opened an independent copy of ${title}.` : `The film ${title} is in Films. Check the first scene there.` });
        }));
        return;
      }
      this.leave(() => void s.open(name).then((ok) => s.tell({ stays: !ok, text: !ok ? `${title} is in your projects, but it does not open. ${asSentences(s.problems[0])}` : left.length ? `${title} is open without its code. ${left.length === 1 ? 'This part is' : 'These parts are'} missing: ${listed(left)}.` : `${title} is in your projects.${code ? ' From now on its code runs in your studio, with every scene. You can take it out in the Library.' : ''}`, ...(ok && code ? { action: { label: 'Open the Library', run: () => s.views.show('library') } } : {}) })));
    } catch (e) {
      this.set({ busy: null, error: inWords(e) });
      // Without a question on the screen the answer has to stand in the notice.
      if ((!offer.production && offer.code.length === 0) || this.closed || toDiagnostics(e).some((d) => d.code === 'share.gone')) { s.tell({ stays: true, text: `${shortName(offer.title)} did not come in. ${inWords(e)}` }); this.refuse(); }
    }
  }
  /** No answer is a no. The host forgets the file. */
  refuse(): void {
    const { offer } = this;
    if (this.busy) { this.closed = true; return; }
    if (!offer) return;
    this.release();
    this.set({ offer: null, error: '' });
    this.s.call('project.refuse', { id: offer.id }).catch(() => undefined);
  }
  private async loaded(ids: readonly string[]): Promise<readonly string[]> {
    const missing = (): string[] => ids.filter((id) => { try { this.s.engine.registry.resolve(id.split('@')[0]); return false; } catch { return true; } });
    for (const until = performance.now() + LOAD_MS; missing().length && performance.now() < until;) await new Promise((r) => setTimeout(r, 200));
    return missing();
  }
  /** Packs a saved project and shows what is in it. Nothing is written before the person has seen that. */
  async give(name: string, title: string): Promise<void> {
    const { s } = this;
    try {
      const file = await (await s.bytes(`/genesis/projects/${encodeURIComponent(name)}`)).blob();
      this.set({ gift: { name, title, file, ...contentsOf(new Uint8Array(await file.arrayBuffer())), behind: s.project?.name === name && s.unsaved } });
    } catch (e) { s.tell({ stays: true, text: `${title} could not become a file. ${inWords(e)}` }); }
  }
  async giveFilm(f: ProductionView, selected: readonly string[], notes: boolean): Promise<void> {
    const { id, title, base } = f;
    const file = await (await this.s.bytes(`/genesis/productions/${encodeURIComponent(id)}`, new Blob([JSON.stringify({ takes: selected, review: notes, base })]))).blob();
    this.set({ gift: { name: slug(title) || 'film', title, file, ...contentsOf(new Uint8Array(await file.arrayBuffer())), behind: false, production: { scenes: f.scenes.length, takes: selected.length, notes } } });
  }
  /** Makes a web page of the open scene, as it stands on the screen, saved or not. */
  async givePage(): Promise<void> {
    const { s } = this, scene = s.document, { title } = scene;
    if (this.busy) return;
    this.set({ busy: 'page' }); s.tell({ text: 'The studio makes a web page of this scene.', brief: true });
    try {
      // A simulation would have to run up to the moment before the page shows anything, so such a page begins at the start.
      const start = s.onlyTraced ? 0 : s.snapped, [x, y] = scene.aspect ?? [16, 9], long = 960 / Math.max(x, y), size = { width: Math.round((x * long) / 8) * 8, height: Math.round((y * long) / 8) * 8 };
      const { pixels } = await s.engine.render({ time: start, ...size, samples: 32 }, scene), canvas = new OffscreenCanvas(size.width, size.height);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), size.width, size.height), 0, 0);
      const still = `data:image/webp;base64,${base64(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer()))}`;
      const { result } = (await (await s.bytes('/genesis/web', new Blob([JSON.stringify({ scene, start, still })]))).json()) as { result: WebPage };
      this.set({ busy: null, gift: { name: slug(title) || 'scene', title, file: new Blob([result.page], { type: 'text/html' }), models: result.models, code: result.code, behind: false, page: { sound: result.sound } } });
    } catch (e) { this.set({ busy: null }); s.tell({ stays: true, text: `${title} could not become a web page. ${inWords(e)}` }); }
  }
  /** Files on their way to the disk, in the app. Only the app hears when one is there. */
  private readonly leaving = new Map<string, boolean>();
  private listens = false;
  private saved(x: Saved): void {
    const page = this.leaving.get(x.url), { s } = this;
    if (page === undefined) return; // a scene saved something of its own
    this.leaving.delete(x.url); URL.revokeObjectURL(x.url);
    if (x.state === 'saved') s.tell({ brief: true, text: `${x.name} is ${x.downloads ? 'in your downloads' : 'saved'}.${page ? ' Open it with a double click, or send it to somebody.' : ''}`, action: { label: 'Show the file', run: () => window.genesisApp?.do('download.show') } });
    else if (x.state === 'cancelled') s.tell({ text: 'Nothing was saved.' });
    else s.tell({ stays: true, text: `${x.name} could not be saved. Look whether the disk is full, then try again.` });
  }
  /** Writes the file, as the browser writes any download. A browser does not tell the page what became of it. */
  download(): void {
    const { gift } = this;
    if (!gift) return;
    const file = `${gift.name}.${gift.page ? 'html' : 'genesis'}`, url = URL.createObjectURL(gift.file), a = Object.assign(document.createElement('a'), { href: url, download: file });
    const app = window.genesisApp, page = gift.page !== undefined;
    if (app && !this.listens) { this.listens = true; app.onSaved((x) => this.saved(x)); }
    if (app) this.leaving.set(url, page);
    this.set({ gift: null });
    a.click();
    if (app) return;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.s.tell({ text: `Your browser saves ${file} now, or asks you where.${page ? ' Then open it with a double click, or send it to somebody.' : ''}` });
  }
  keepHere(): void { if (this.gift) this.set({ gift: null }); }
}
const desks = new WeakMap<Session, BringDesk>();
export const bringing = (s: Session): BringDesk => { let d = desks.get(s); if (!d) desks.set(s, (d = new BringDesk(s))); return d; };
