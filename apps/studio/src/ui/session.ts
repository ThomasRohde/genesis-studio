import { carryDraft, savedState } from './continuity.ts';
import { limitsOf, partsOf, shiftKeys } from './tracks.ts';
import { GenesisError, resolveParams, toDiagnostics, sampleTrack, type AnyGenerator, type Diagnostic, type ParamDef, type ParamTrack, type ParamValue, type SceneDocument, type SceneEdit, type SceneNode, type SceneValue, type Shot } from '@genesis/sdk';
import type { ComponentChild } from 'preact';
import { blankScene } from './blank.ts';
import { LIVE_QUALITIES, LivePicture, type CookedScene, type Engine, type LiveQuality } from '@genesis/runtime';
import type { RpcResult, WindowNews, WindowReport } from '@genesis/agent';
import type { Start } from '@genesis/agent/work';
import { LOOKS, needsTracing, type FrameView, type Look } from '@genesis/render';
import { libraryChanged } from '../bridge.ts';
import { inPlainWords } from './bring-text.ts';
import { brokenScenes, findScene, isSaved, listScenes, onScenes } from '../scenes.ts';
import { formatOf, nextFormat, ratioOf } from './format.ts';
import { GuideLook, TRACED_LOOKS } from './guides.ts';
import { guidesPref, handlesPref, qualityPref, refinePref, samplesPref, smoothPref } from './prefs.ts';
import { Profiler } from './profiler.ts';
import { bringView, RateWatch, reportOf, WindowLog } from './report.ts';
import { capLoops } from '../code/loops.ts';
import { changedIn, checkShader, withPrograms, withValue } from './shader.ts';
import { ValueLook, type ValueReading } from './value.ts';
import type { CodeAt, Change, Place } from './place.ts';
import type { Problem } from './sandbox.ts';
import { Views } from './views.ts';
import { adding } from './wiring.ts';
import { fly, freeFrom, orbitParams, poseOf, type FreeCamera } from './view.ts';

export interface Frame { w: number; h: number }
/** The next turn of the browser, after the clicks and keys that wait. A timer would add 4 ms. */
const soon = (): Promise<number> => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(performance.now()); }; c.port2.postMessage(0); });
export interface Readout { fps: number; ms: number; samples: number; refining: boolean; /** The shaders of the scene are still being compiled. */ preparing?: boolean }
/** Enough for smooth edges in the looks that come from the path tracer. */
const GUIDE_SAMPLES = 12;
/** Enough to read a traced picture. A scene that only the tracer can draw gets this many even without path tracing at rest. */
export const QUICK_SAMPLES = 24;
/** A traced sample of a draft may take this long at the size of the window. More would freeze the whole computer. */
const DRAFT_LIMIT_MS = 2500;
/** Changed copies of shaders on top of the draft, for this window only. */
interface Overlay { /** Programs that read `frame.knob`. */ readonly programs: ReadonlyMap<string, string> | null; readonly shown: ReadonlyMap<string, string> | null; /** Numbers per point of the shown value. */ readonly parts: number; readonly revision: number }
export interface Project { readonly name: string; readonly hash: string }
/** What survives a reload of the page. */
interface Kept { document: SceneDocument | null; /** The document has no edits. */ whole: boolean; scene: string; project: Project | null; clean: SceneDocument | null; time: number; selected: string | null; look: Look; refine: boolean; format: string }
const KEPT = 'genesis.session', LOST = 'genesis.lost';

/** Pictures a second, pixels across, and the time that one picture may take, as pictures a second. Together about a fifth of the card. */
const CALM = { fps: 12, width: 960, pace: 60 } as const;

const LOOKED = 'The agent took the picture in the window.';
/** State of one studio window: what is selected, where time stands, and the loop that draws. The scene itself lives in the engine. */
export class Session {
  readonly engine: Engine;
  readonly token: string;
  time = 0;
  playing = false;
  refine = refinePref.get();
  /** How much of the graphics card the window may use. */
  quality: LiveQuality = qualityPref.get();
  private chosenSamples = samplesPref.get();
  /** Paths per pixel after which a resting picture is good enough. The quality says it until a person does. */
  get mostSamples(): number { return this.chosenSamples ?? LIVE_QUALITIES[this.quality].samples; }
  set mostSamples(n: number) { this.chosenSamples = n; }
  /** Lowers the resolution of a heavy scene while it plays. */
  smooth = smoothPref.get();
  /** Shape of the picture, such as 16:9. */
  format: string;
  get ratio(): number { return ratioOf(this.format); }
  /** Null follows the edit: the shot that covers the time. */
  shot: string | null = null;
  selected: string | null = null;
  presenting = false;
  readonly views: Views;
  look: Look = 'picture';
  /** Set while the person looks around on their own. The shots stay as they are. */
  free: FreeCamera | null = null;
  guides = guidesPref.get();
  /** Handles in the picture move lights, objects and the point the camera looks at. */
  handles = handlesPref.get();
  readonly profiler: Profiler;
  /** Keys held down to fly: w a s d q e. */
  readonly held = new Set<string>();
  /** The saved project behind the document, or null for a scene from source. */
  project: Project | null = null;
  /** The document as it was opened or last saved. */
  clean: SceneDocument | null = null;
  /** The GPU gave up during the last visit, so drafts stay out of the picture until the person asks for them. */
  readonly lostBefore: boolean;
  /** What the shared editor should show next. The editor takes it when it is there. */
  wanted: Place | null = null;
  /** The one way for any view to point the shared editor at code. */
  reveal(p: Place): void { this.wanted = p; if (p.focus) this.views.show('code'); this.changed(); }
  /** The line that a person chose in the editor. */
  codeAt: CodeAt | null = null;
  /** Marked changes by file. The editor shows them there and as a dot on the tab. */
  changes: ReadonlyMap<string, readonly Change[]> = new Map();
  /** Marks what changed in a file. An empty list takes the marks away. */
  mark(file: string, changes: readonly Change[]): void { const all = new Map(this.changes); if (changes.length) all.set(file, changes); else all.delete(file); this.changes = all; this.changed(); }
  /** Draws below the text of the file in front, or gives null for files that it has nothing to say about. */
  below: ((file: string) => ComponentChild) | null = null;
  /** Tells the time while something else must lead, such as sound that plays. It gets the seconds since the last picture, and null means that the studio counts. */
  clock: ((dt: number) => number | null) | null = null;
  /** The editor that was used last. The Explain view speaks about it. */
  writing: 'code' | 'sketch' = 'code';
  write(where: 'code' | 'sketch'): void { if (this.writing !== where) { this.writing = where; this.changed(); } }
  /** Said once about something that happened outside this window. */
  notice: { text: string; action?: { label: string; run: () => void }; /** It goes by itself, also with its button. */ brief?: boolean; /** It waits until the person closes it, because something did not work or takes longer to read. */ stays?: boolean } | null = null;
  /** Shader programs of a draft, already limited, that replace those of the scene in this window only. */
  private draft: { programs: ReadonlyMap<string, string>; revision: number } | null = null;
  private drafts = 0;
  /** The last draft changed no shader that the open scene uses. */
  untouched = false;
  private dressed: { from: SceneValue; draft: object | null; overlay: object | null; scene: SceneValue } | null = null;
  private overlay: Overlay | null = null;
  private knob = 0;
  /** Range and numbers of the value in the picture, while one is shown. `under` belongs to the point below the mouse. */
  reading: (ValueReading & { under: readonly number[] | null }) | null = null;
  /** Name and type of that value, and what ends it. The code view sets it. */
  valueShown: { readonly name: string; readonly type: string; readonly stop: () => void } | null = null;
  get valueParts(): number { return this.overlay?.parts ?? 1; }
  private pointer: { x: number; y: number } | null = null;
  private asked = false;
  private valueLook: ValueLook | null = null;
  /** Number of the press of the pointer that edits belong to. Keys and the wheel have none. It starts at random, because the history can outlive a page. */
  private gesture: number | undefined;
  private presses = Math.floor(Math.random() * 2 ** 48);
  private pressed = false;
  /** The person drags something. */
  get busyHand(): boolean { return this.pressed; }
  /** Files with changes in the editor. The editor counts them. */
  unsavedFiles = 0;
  problems: readonly Diagnostic[] = [];
  readout: Readout = { fps: 0, ms: 0, samples: 0, refining: false };
  cooked: CookedScene | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly tickers = new Set<() => void>();
  private context: GPUCanvasContext | null = null;
  private canvas: HTMLCanvasElement | null = null;
  /** The document the canvas got its context in. */
  private place: Document | null = null;
  private blit: GPURenderPipeline | null = null;
  private guideLook: GuideLook | null = null;
  private drawn = '';
  /** True until the first picture of a scene that was just opened. The picture of the scene before it stays hidden. */
  waiting = true;
  /** The film strip uses the tracer, so the large picture rests. */
  stripping = false;
  /** Until then nothing here is refined, and no small pictures are drawn, because the host measures the speed of a scene. The host says when it is over, and a lost word ends by itself. */
  private quietUntil = 0;
  /** The picture of the scene, in motion and at rest. The other looks are drawn here. */
  private readonly picture: LivePicture;
  /** The view that the guides in the tracer belong to. */
  private guided = '';
  /** Part of the full resolution that the last picture was drawn at. While playing it follows the measured time. */
  private speed = 1;
  get share(): number { return this.speed; }
  /** Size of the picture on the screen, or null while there is none. */
  get pictureSize(): { width: number; height: number } | null { const c = this.canvas; return c && c.clientWidth > 0 && this.paint ? { width: c.width, height: c.height } : null; }
  /** Draws the last picture once more, into any texture of the format of the window. */
  private paint: ((into: GPUTextureView) => void) | null = null;
  private readonly log = new WindowLog();
  private readonly rate = new RateWatch();
  private last = 0;
  private alive = true;

  constructor(engine: Engine, token: string) {
    this.engine = engine; this.token = token; this.picture = new LivePicture(engine); this.profiler = new Profiler(engine.gpu.device);
    this.views = new Views(() => { if (this.views.shown.has('performance')) this.profiler.start(); else this.profiler.stop(); this.changed(); });
    this.lostBefore = !!token && sessionStorage.getItem(LOST) !== null;
    if (token) sessionStorage.removeItem(LOST);
    this.selected = this.document.nodes[0]?.id ?? null;
    this.clean = this.document; this.format = formatOf(this.document);
    onScenes(() => this.sceneFilesChanged());
    this.tellBroken();
    if (token) addEventListener('pagehide', () => this.keep());
    addEventListener('pointerdown', () => { this.gesture = ++this.presses; this.pressed = true; }, true);
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { this.pressed = false; }, true);
    // Shift in the middle of a drag belongs to the drag.
    for (const other of ['keydown', 'wheel']) addEventListener(other, () => { if (!this.pressed) this.gesture = undefined; }, { capture: true, passive: true });
    engine.subscribe(() => {
     
      this.time = Math.min(this.time, this.document.duration - 1e-6);
      if (this.selected && !this.document.nodes.some((n) => n.id === this.selected)) this.selected = null;
      if (this.shot && !this.document.shots.some((s) => s.id === this.shot)) this.shot = null;
      this.changed();
    });
  }
  get document(): SceneDocument { return this.engine.document; }
  subscribe(f: () => void): () => void { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  /** Called for every drawn frame. Keep it to direct DOM writes. */
  onTick(f: () => void): () => void { this.tickers.add(f); return () => { this.tickers.delete(f); }; }
  changed(): void { for (const f of this.listeners) f(); }
  set(patch: Partial<Pick<Session, 'playing' | 'refine' | 'format' | 'shot' | 'selected' | 'presenting' | 'look' | 'free' | 'guides' | 'handles' | 'mostSamples' | 'smooth' | 'quality'>>): void {
    Object.assign(this, patch);
    // The next window begins the same way.
    if (patch.refine !== undefined) refinePref.set(patch.refine);
    if (patch.handles !== undefined) handlesPref.set(patch.handles);
    if (patch.guides !== undefined) guidesPref.set(patch.guides);
    if (patch.mostSamples !== undefined) samplesPref.set(patch.mostSamples);
    if (patch.quality !== undefined) qualityPref.set(patch.quality);
    if (patch.smooth !== undefined) { smoothPref.set(patch.smooth); if (!patch.smooth) this.speed = 1; }
    if (!this.free) this.held.clear();
    this.changed();
  }

  // ---------------------------------------------------------------- document
  /** Hears what the person changes, also with undo. The view of the agent's work sets it. */
  onEdit: ((before: SceneDocument, after: SceneDocument) => void) | null = null;
  undo(): void { this.stale(); const before = this.document; if (this.engine.undo()) this.onEdit?.(before, this.document); }
  /** A word about the last change is wrong as soon as that change is taken back. */
  private stale(): void { if (this.notice?.brief) this.tell(null); }
  redo(): void { this.stale(); const before = this.document; if (this.engine.redo()) this.onEdit?.(before, this.document); }
  /** An earlier state of the open scene that the picture shows instead. Nothing else changes. */
  comparing: SceneDocument | null = null;
  compare(d: SceneDocument | null): void { this.comparing = d; this.drawn = ''; this.changed(); }
  edit(edits: SceneEdit[], label?: string): boolean {
    const before = this.document;
    try { this.engine.edit(edits, 'you', label, this.gesture); this.problems = []; this.onEdit?.(before, this.document); return true; } catch (e) { this.problems = toDiagnostics(e); this.changed(); return false; }
  }
  /** Opens a scene from source or a saved project. The caller has asked about unsaved changes. */
  async open(name: string, version?: string): Promise<boolean> {
    try {
      // A project that was saved a moment ago may not be in the list yet.
      if (this.token && (isSaved(name) || !listScenes().some((x) => x.name === name))) {
        const now = await this.call<{ document: SceneDocument; hash: string }>('project.read', { name });
        const old = version ? await this.call<{ document: SceneDocument }>('project.read', { name, version }) : null;
        this.show(now.document, { name, hash: now.hash });
        // An earlier version counts as unsaved until the person saves it over the current one.
        if (old) { this.engine.open(old.document); this.clean = now.document; this.changed(); }
      } else this.show(findScene(name), null);
      localStorage.setItem('genesis.scene', name);
      return true;
    } catch (e) { this.problems = toDiagnostics(e).map(inPlainWords); this.changed(); return false; }
  }
  /** Shows a document from its start. */
  private show(d: SceneDocument, project: Project | null): void {
    const format = nextFormat(this.format, this.document, d);
    this.engine.open(d); this.comparing = null; this.waiting = true; this.drawn = ''; this.clean = d; this.project = project; this.notice = null; this.problems = [];
    this.set({ selected: d.nodes[0]?.id ?? null, shot: null, playing: false, free: null, format }); this.seek(0);
  }
  /** Shows a document that is the new work of `author`. It counts as unsaved, because no file stands behind it. */
  take(d: SceneDocument, author: string): void { this.show(d, null); this.engine.open(d, author); this.clean = null; this.changed(); }
  /** An agent saved `d` under this name. The window goes on with that project, so that a later save lands there too. */
  saved(d: SceneDocument, name: string, hash: string): void {
    const whole = this.document === d;
    carryDraft(d.name, name);
    if (this.document.name !== name) this.engine.edit([{ op: 'set-scene', value: { name } }], 'agent', 'Name the project');
    this.project = { name, hash }; this.clean = whole ? this.document : { ...d, name };
    localStorage.setItem('genesis.scene', name);
    this.changed();
  }
  /** Puts a scene back as it stood before an agent opened another one. */
  restore(x: Start): void { this.show(x.document, x.project); this.clean = x.unsaved ? x.clean : this.document; this.changed(); }
  /** Offers unsaved edits of a window that was closed or stopped. They stay on the disk until somebody takes or drops them. */
  async offerKept(): Promise<void> {
    type Info = { id: string; title: string; at: string; from: string };
    const lost = (await this.call<Info[]>('scene.kept', {}).catch(() => [])).filter((k) => k.from === 'window')[0];
    if (!lost || this.unsaved || (this.notice && !this.notice.stays)) return;
    const when = new Date(lost.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    this.tell({ text: `"${lost.title}" from ${when} has edits that were not saved.`, action: { label: 'Open it', run: () => {
      if (this.unsaved) { this.tell({ text: 'Save this scene first. The other one waits.' }); return; }
      void this.call('scene.recover', { id: lost.id }).catch((e: unknown) => { this.problems = toDiagnostics(e); this.changed(); });
    } } });
  }
  private readonly isSaved = savedState();
  get unsaved(): boolean { return !this.isSaved(this.document, this.clean); }
  blank(): void { this.show(blankScene(), null); }
  /** Saves under the project's own name, or as a new project when a name is given. */
  async save(name?: string, title?: string): Promise<void> {
    const to = name ?? this.project?.name;
    if (!to) throw new GenesisError({ severity: 'error', code: 'project.name', message: 'this scene needs a name first' });
    const d = this.document, titled = title ?? d.title;
    const { hash } = await this.call<{ hash: string }>('project.save', { name: to, document: { ...d, title: titled }, base: this.project?.name === to ? this.project.hash : null });
    // Edits made while the file was written are not in it.
    const whole = this.document === d;
    carryDraft(d.name, to);
    if (this.document.name !== to || this.document.title !== titled) this.edit([{ op: 'set-scene', value: { name: to, title: titled } }], 'Name the project');
    this.project = { name: to, hash }; this.clean = whole ? this.document : { ...d, name: to, title: titled };
    localStorage.setItem('genesis.scene', to);
    this.changed();
  }
  tell(notice: Session['notice']): void {
    if (notice && notice.text !== this.notice?.text && notice.text !== LOOKED) this.log.say(notice.text); // an agent knows what it did itself
    this.notice = notice; this.changed();
    if (notice && !notice.stays && (!notice.action || notice.brief)) setTimeout(() => { if (this.notice === notice) this.tell(null); }, notice.action ? 12_000 : 5000);
  }
  private told = '';
  private tellBroken(): void {
    const b = brokenScenes()[0], text = b ? `${b.path} cannot be read, so its scene is missing from the list. The others are not affected.` : '';
    if (text === this.told) return;
    if (this.notice?.text === this.told) this.notice = null;
    this.told = text;
    if (text) this.tell({ text, action: { label: 'Open the editor', run: () => this.views.show('code') } });
  }
  /** The file of the open scene changed on disk. An untouched scene follows it, an edited one asks. */
  private sceneFilesChanged(): void {
    this.tellBroken();
    if (this.project || this.document.name === 'untitled') { this.changed(); return; }
    let next: SceneDocument;
    try { next = findScene(this.document.name); } catch { this.changed(); return; }
    if (JSON.stringify(next) === JSON.stringify(this.clean)) { this.changed(); return; }
    const take = (): void => { const { time, selected } = this; try { this.show(next, null); } catch (e) { this.problems = toDiagnostics(e); } this.time = Math.min(time, this.document.duration - 1e-6); this.set({ selected: this.document.nodes.some((n) => n.id === selected) ? selected : null }); };
    if (this.unsaved) this.tell({ text: 'The source of this scene changed.', action: { label: 'Load it and drop my edits', run: take } }); else take();
  }
  /** New code for the generators. It waits for the picture that is being drawn, so that no picture mixes two versions. */
  async reloadLibrary(generators: readonly AnyGenerator[]): Promise<void> {
    await this.engine.exclusive(async () => { this.engine.registry.register(...generators); this.draft = null; this.engine.gpu.errors.length = 0; });
    libraryChanged();
    this.problems = []; this.changed();
  }

  // ---------------------------------------------------------------- reload
  private keep(): void {
    // A new scene has no file yet, so only its document can bring it back.
    const loose = !this.project && !listScenes().some((x) => x.name === this.document.name);
    const kept: Kept = { document: this.unsaved || loose ? this.document : null, whole: !this.unsaved, scene: this.document.name, project: this.project, clean: this.unsaved ? this.clean : null, time: this.time, selected: this.selected, look: this.look, refine: this.refine, format: this.format };
    sessionStorage.setItem(KEPT, JSON.stringify(kept));
  }
  static lost(): void { sessionStorage.setItem(LOST, '1'); }
  /** Goes back to where this window was before the page reloaded. */
  async resume(): Promise<void> {
    const text = sessionStorage.getItem(KEPT);
    sessionStorage.removeItem(KEPT);
    if (!text) { const last = localStorage.getItem('genesis.scene'); if (last && isSaved(last)) await this.open(last); return; }
    const k = JSON.parse(text) as Kept;
    if (k.document) {
      try { this.show(k.document, k.project); if (!k.whole) this.clean = k.clean; if (this.lostBefore) this.notice = { text: 'The GPU stopped and the page started again. Your edits are still here, the undo steps are not.' }; } catch (e) {
        // The code may have changed so much that the document no longer fits. It waits until the code is right again.
        this.problems = toDiagnostics(e);
        const again = (): void => { try { this.show(k.document!, k.project); if (!k.whole) this.clean = k.clean; this.changed(); } catch (x) { this.problems = toDiagnostics(x); this.changed(); } };
        this.notice = { text: 'Your edited scene does not fit the current code.', action: { label: 'Try again', run: again } };
      }
    } else if (this.document.name !== k.scene || k.project) await this.open(k.scene);
    this.time = Math.min(k.time, this.document.duration - 1e-6);
    this.set({ look: k.look, refine: k.refine, format: k.format, selected: this.document.nodes.some((n) => n.id === k.selected) ? k.selected : null });
  }

  // ---------------------------------------------------------------- drafts of shaders
  /** The document that a trial of a draft runs with. */
  get drafted(): boolean { return this.draft !== null; }
  dropDraft(): void { this.settleKnob(); if (this.draft) { this.draft = null; this.changed(); } }
  /** The code holds the number now, so the copy that reads the knob is not needed. */
  private settleKnob(): void { if (this.overlay?.programs) { this.overlay = this.overlay.shown ? { ...this.overlay, programs: null } : null; } }
  /** Compiles the programs of a draft, tries them on a small picture and then shows them. Returns what is wrong with them. */
  tryDraft(programs: ReadonlyMap<string, string>, file: string, show: boolean): Promise<readonly Problem[]> {
    this.untouched = false;
    return this.engine.exclusive(async () => {
      const cooked = this.cooked, { engine } = this;
      if (!cooked) return [];
      const changed = changedIn(cooked.scene, programs);
      if (changed.size === 0) { this.untouched = true; this.dropDraft(); return []; }
      const wrong = await checkShader(engine.gpu.device, cooked.scene, changed, file);
      if (wrong.length || !show) { if (!show) this.dropDraft(); return wrong; }
      const limited = new Map([...changed].map(([id, w]) => [id, capLoops(w, id)])), scene = withPrograms(cooked.scene, limited), c = this.canvas?.width ? this.canvas : { width: 960, height: 540 };
      /** Milliseconds for one sample at the size of the window, from the fastest of three at a smaller size. Other programs on the GPU can only make a sample slower. */
      const cost = async (of: SceneValue, part: number): Promise<number> => {
        const w = Math.max(16, Math.round((c.width * part) / 8) * 8), h = Math.max(16, Math.round((c.height * part) / 8) * 8);
        const view = { ...engine.view(cooked, { time: this.snapped, width: w, height: h, shot: this.activeShot.id }), scene: of };
        await engine.check({ ...cooked, scene: of });
        engine.tracer.reset(w, h);
        let best = Infinity;
        for (let i = 0; i < 3; i++) { const began = performance.now(); await engine.tracer.sample(view, { seed: 1 }); await engine.gpu.device.queue.onSubmittedWorkDone(); best = Math.min(best, performance.now() - began); if (best > 400) break; }
        return (best * c.width * c.height) / (w * h);
      };
      try {
        // A tiny picture first, so that even a hopeless shader holds the GPU only for a moment.
        let ms = await cost(scene, 0.04);
        if (ms < 100 * DRAFT_LIMIT_MS) ms = await cost(scene, 0.15);
        // A small picture exaggerates the fixed cost of a sample, so a larger one decides, next to the scene without the draft.
        if (ms > DRAFT_LIMIT_MS && ms < 12 * DRAFT_LIMIT_MS) ms = await cost(scene, 0.4);
        if (ms > DRAFT_LIMIT_MS && ms > 2 * (await cost(cooked.scene, 0.4))) { this.dropDraft(); return [{ severity: 'warning', message: `This shader would need about ${(ms / 1000).toFixed(0)} seconds for one sample of the picture, so it is not shown.`, hint: 'use fewer steps' }]; }
      } catch (e) { this.dropDraft(); return toDiagnostics(e).map((d): Problem => ({ severity: 'error', message: d.message, hint: 'the draft compiles, but not with a limit on its loops' })); }
      this.draft = { programs: limited, revision: ++this.drafts }; this.settleKnob();
      this.changed();
      return [];
    });
  }
  private dress(cooked: CookedScene): CookedScene {
    const { draft, overlay } = this;
    if (!draft && !overlay) return cooked;
    if (this.dressed?.from !== cooked.scene || this.dressed.draft !== draft || this.dressed.overlay !== overlay) this.dressed = { from: cooked.scene, draft, overlay, scene: this.overlaid(cooked.scene, overlay) };
    return { ...cooked, scene: this.dressed.scene };
  }
  private overlaid(scene: SceneValue, o: Pick<Overlay, 'programs' | 'shown'> | null): SceneValue {
    const next = withPrograms(scene, new Map([...(this.draft?.programs ?? []), ...(o?.programs ?? [])]));
    return o?.shown ? withValue(next, o.shown) : next;
  }
  /** Puts changed copies of shaders into the picture: `programs` read the knob, `shown` report a value. Returns what is wrong with them. */
  lay(o: { programs?: ReadonlyMap<string, string> | null; shown?: ReadonlyMap<string, string> | null; parts?: number }, knob = 0, stale: () => boolean = () => false): Promise<string | null> {
    return this.engine.exclusive(async () => {
      const { cooked, engine } = this;
      if (!cooked || stale()) return null;
      const limited = (m: ReadonlyMap<string, string> | null | undefined): ReadonlyMap<string, string> | null => (m ? new Map([...m].map(([id, w]) => [id, capLoops(w, id)])) : null);
      const next: Overlay = { programs: limited(o.programs), shown: limited(o.shown), parts: o.parts ?? 1, revision: ++this.drafts };
      try {
        // A tiny picture first, so that a shader that cannot be shown harms nothing.
        const scene = this.overlaid(cooked.scene, next), w = 64, h = 40, c = this.canvas?.width ? this.canvas : { width: 960, height: 540 };
        await engine.check({ ...cooked, scene });
        if (stale()) return null;
        engine.tracer.reset(w, h);
        const view = { ...engine.view(cooked, { time: this.snapped, width: w, height: h, shot: this.activeShot.id }), scene }, options = { seed: 1, knob, ...(next.shown ? { maxBounces: 0 } : {}) };
        let ms = Infinity;
        for (let i = 0; i < 3; i++) { const began = performance.now(); await engine.tracer.sample(view, options); ms = Math.min(ms, performance.now() - began); if (ms > 400) break; }
        // The fixed cost of a sample counts for much in a picture this small, so only a hopeless shader fails here.
        if ((ms * c.width * c.height) / (w * h) > 100 * DRAFT_LIMIT_MS) return 'This would take too long to draw.';
      } catch (e) { return toDiagnostics(e)[0].message.split('\n')[0]; }
      this.overlay = next; this.turn(knob); if (!next.shown) this.reading = null; this.changed();
      return null;
    });
  }
  /** The number that the knob stands for. The picture starts again with it. */
  turn(value: number): void { this.knob = value; }
  get turning(): boolean { return !!this.overlay?.programs; }
  hideValue(): void { if (!this.overlay?.shown) return; this.overlay = this.overlay.programs ? { ...this.overlay, shown: null } : null; this.reading = null; this.valueShown = null; this.changed(); }
  /** Where the mouse is over the picture, from 0 to 1, or null. */
  pointAt(at: { x: number; y: number } | null): void { this.pointer = at; this.asked = true; }
  generatorOf(n: SceneNode): AnyGenerator { return this.engine.registry.resolve(n.generator); }
  valueOf(n: SceneNode, param: string): ParamValue {
    const track = this.document.tracks?.find((t) => t.node === n.id && t.param === param);
    return track ? sampleTrack(track, this.time) : (resolveParams(this.generatorOf(n).params, n.params ?? {}).values as Record<string, ParamValue>)[param];
  }
  /** Sets a value, or the key at the playhead when the parameter is animated. */
  setParam(n: SceneNode, param: string, value: ParamValue): boolean { return this.setParams(n, { [param]: value }); }
  /** Several values as one step in the history. */
  setParams(n: SceneNode, values: Readonly<Record<string, ParamValue>>, label?: string): boolean {
    const { params } = this.generatorOf(n), animated = Object.keys(values).filter((param) => this.document.tracks?.some((t) => t.node === n.id && t.param === param));
    const moves = (param: string): boolean => this.whole.has(`${n.id}.${param}`) && partsOf(values[param]).length > 0;
    // While the film runs, every step of a slider would leave a key behind.
    if (animated.length && this.playing) this.set({ playing: false });
    const done = this.edit(Object.entries(values).map(([param, value]): SceneEdit => {
      const track = this.document.tracks?.find((t) => t.node === n.id && t.param === param);
      if (!track) return { op: 'set-param', node: n.id, param, value };
      return { op: 'set-track', value: { ...track, keys: moves(param) ? shiftKeys(track.keys, this.valueOf(n, param), value, this.document, limitsOf(params[param])) : this.withKey(track.keys, value) } };
    }), label);
    if (done && animated.length) this.tellAnimated(n, animated, moves(animated[0]));
    return done;
  }
  /** Animated values, as `node.param`, that the person wants to move with their whole animation. */
  private readonly whole = new Set<string>();
  /** An animated value changes only at this moment, or everywhere. The person has to know which, and can have the other. */
  private tellAnimated(n: SceneNode, animated: readonly string[], all: boolean): void {
    // A question that waits for an answer stays.
    if (this.notice?.action && !this.notice.brief) return;
    const { params } = this.generatorOf(n), name = `${n.label ?? n.id}: ${animated.map((k) => labelOf(k, params[k])).join(', ')}`, after = this.document, can = animated.every((k) => partsOf(this.valueOf(n, k)).length > 0);
    const other = (): void => {
      const want = Object.fromEntries(animated.map((k) => [k, this.valueOf(n, k)]));
      for (const k of animated) if (all) this.whole.delete(`${n.id}.${k}`); else this.whole.add(`${n.id}.${k}`);
      // The step that was just made gives way to the other one. After more steps the choice counts from the next change on.
      if (this.document === after) { this.undo(); const now = this.document.nodes.find((x) => x.id === n.id); if (now) this.setParams(now, want); }
    };
    this.tell({ brief: true, text: all ? `${name} is animated. The whole animation moved.` : `${name} is animated. It changed only at ${+this.snapped.toFixed(2)} s.`, ...(can ? { action: { label: all ? 'Change only this moment' : 'Move the whole animation', run: other } } : {}) });
  }
  private get frameStep(): number { return 1 / this.document.fps; }
  private withKey<K extends { t: number; value: ParamValue }>(keys: readonly K[], value: ParamValue): K[] {
    const at = this.snapped, near = keys.find((k) => Math.abs(k.t - at) < this.frameStep / 2);
    return near ? keys.map((k) => (k === near ? { ...k, value } : k)) : [...keys, { t: at, value, ease: 'smooth' } as unknown as K].sort((a, b) => a.t - b.t);
  }
  get snapped(): number { return Math.round(this.time * this.document.fps) / this.document.fps; }
  keyAt(node: string, param: string): 'none' | 'track' | 'here' {
    const t = this.document.tracks?.find((x) => x.node === node && x.param === param);
    return !t ? 'none' : t.keys.some((k) => Math.abs(k.t - this.snapped) < this.frameStep / 2) ? 'here' : 'track';
  }
  toggleKey(n: SceneNode, param: string): void {
    const t = this.document.tracks?.find((x) => x.node === n.id && x.param === param), state = this.keyAt(n.id, param);
    if (!t) { this.edit([{ op: 'set-track', value: { node: n.id, param, keys: [{ t: this.snapped, value: this.valueOf(n, param), ease: 'smooth' }] } }]); return; }
    const keys = state === 'here' ? t.keys.filter((k) => Math.abs(k.t - this.snapped) >= this.frameStep / 2) : this.withKey(t.keys, this.valueOf(n, param));
    this.edit(keys.length ? [{ op: 'set-track', value: { ...t, keys } }] : [{ op: 'remove-track', node: n.id, param }, { op: 'set-param', node: n.id, param, value: this.valueOf(n, param) }]);
  }
  addGenerator(g: AnyGenerator): void {
    const { edits, id, also } = adding(this.document, this.engine.registry, g, this.selected, this.activeShot.id);
    if (!this.edit(edits, `Add ${g.title}`)) return;
    this.set({ selected: id });
    if (also.length) this.tell({ text: `${g.title} needs ${also.join(' and ')}, so the studio added that too.` });
  }

  // ---------------------------------------------------------------- time
  seek(t: number): void { const d = this.document.duration; this.time = this.document.loop ? ((t % d) + d) % d : Math.min(d - this.frameStep, Math.max(0, t)); if (!this.playing) this.changed(); }
  step(frames: number): void { this.set({ playing: false }); this.seek(this.snapped + frames * this.frameStep); }
  get activeShot(): Shot { const d = this.document; return d.shots.find((s) => s.id === this.shot) ?? d.shots.find((s) => this.time >= s.start && this.time < s.end) ?? d.shots[0]; }
  /** The camera node behind the picture, when it is an orbit camera that the pointer can drive. */
  get orbit(): SceneNode | null { const n = this.document.nodes.find((x) => x.id === this.activeShot?.camera.node); return n && n.generator.startsWith('camera.orbit') ? n : null; }

  // ---------------------------------------------------------------- looking around
  /** Changes many times a second, so it redraws the picture and leaves the panels alone. */
  steer(f: (c: FreeCamera) => FreeCamera): void {
    if (!this.free) { this.lookAround(); if (!this.free) return; }
    this.free = f(this.free!);
  }
  lookAround(): void { const shot = this.activeShot; if (this.cooked && shot) this.set({ free: freeFrom(this.cooked.pose(shot, this.snapped)) }); }
  /** Tracks in the order of the nodes and their parameters. In the document an edited track moves to the end. */
  get tracks(): readonly ParamTrack[] {
    const d = this.document, rank = new Map(d.nodes.flatMap((n) => Object.keys(this.generatorOf(n).params).map((p) => `${n.id}.${p}`)).map((k, i) => [k, i]));
    return [...(d.tracks ?? [])].sort((a, b) => (rank.get(`${a.node}.${a.param}`) ?? 0) - (rank.get(`${b.node}.${b.param}`) ?? 0));
  }
  /** A new shot with its own camera, from the playhead to the end of the shot that runs there. */
  shotFromView(): void {
    const d = this.document, at = this.snapped, now = d.shots.find((s) => at >= s.start && at < s.end) ?? d.shots[d.shots.length - 1];
    if (!this.cooked || !now) return;
    const pose = this.cooked.pose(now, at), taken = new Set([...d.nodes.map((n) => n.id), ...d.shots.map((s) => `cam-${s.id}`)]);
    let i = 1;
    while (taken.has(`cam-view-${i}`)) i++;
    const camera: SceneNode = { id: `cam-view-${i}`, label: `View ${i} camera`, generator: 'camera.orbit@1', params: orbitParams(this.free ?? freeFrom(pose), Math.min(64, Math.max(0.7, pose.fStop))) };
    const shot: Shot = { id: `view-${i}`, label: `View ${i}`, start: at, end: now.end, camera: { node: camera.id, output: 'camera' } }, atStart = at - now.start < this.frameStep / 2;
    const shots = d.shots.flatMap((s) => (s !== now ? [s] : atStart ? [{ ...shot, start: now.start }] : [{ ...s, end: at }, shot]));
    if (this.edit([{ op: 'add-node', value: camera }, { op: 'set-shots', value: shots }], `New shot ${shot.label}`)) this.set({ free: null, shot: null, selected: camera.id });
  }
  /** Moves the camera of the shot to where the person looks from. */
  placeShotCamera(): void {
    const n = this.orbit;
    if (!n || !this.free) return;
    if (this.setParams(n, orbitParams(this.free, this.valueOf(n, 'fStop') as number), `Place ${n.label ?? n.id}`)) this.set({ free: null });
  }
  /** Implicit and traced shapes are drawn by the path tracer only. */
  get tracedOnly(): boolean { return this.cooked?.scene.instances.some((s) => s.shape.kind === 'implicit' || s.shape.kind === 'traced') ?? false; }
  /** Such a scene is traced even while it moves, at a lower resolution. */
  get onlyTraced(): boolean { return !!this.cooked && needsTracing(this.cooked.scene); }
  get looks(): readonly Look[] { return this.tracedOnly ? TRACED_LOOKS : LOOKS; }

  // ---------------------------------------------------------------- picture
  /** The window that shows the picture. */
  get window(): Window { return this.canvas?.ownerDocument.defaultView ?? window; }
  /** Gives the picture a place. Time goes on without one, because the other views follow it too. */
  attach(canvas: HTMLCanvasElement): () => void {
    this.canvas = canvas; this.place = canvas.ownerDocument; this.drawn = '';
    this.context = canvas.getContext('webgpu')!;
    const device = this.engine.gpu.device, format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format, alphaMode: 'opaque' });
    this.start(device, format);
    return () => { if (this.canvas === canvas) { this.canvas = null; this.context = null; } };
  }
  private start(device: GPUDevice, format: GPUTextureFormat): void {
    if (this.blit) return;
    const module = device.createShaderModule({ label: 'present', code: `
@group(0) @binding(0) var picture: texture_2d<f32>; @group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(picture, smp, v.uv); }` });
    this.blit = device.createRenderPipeline({ label: 'present', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    this.guideLook = new GuideLook(device, format); this.valueLook = new ValueLook(this.engine.gpu, format);
  }
  /** Starts the clock and the drawing. Returns what stops them. */
  run(): () => void {
    this.alive = true;
    void this.loop();
    return () => { this.alive = false; this.profiler.stop(); };
  }
  private put(paint: (into: GPUTextureView) => void): void { if (!this.context) return; this.paint = paint; paint(this.context.getCurrentTexture().createView()); }
  private present(texture: GPUTexture): void { const { blit } = this; if (blit) this.put((into) => this.copy(blit, texture, into)); }
  private copy(blit: GPURenderPipeline, texture: GPUTexture, into: GPUTextureView): void {
    const device = this.engine.gpu.device, e = device.createCommandEncoder();
    const p = e.beginRenderPass({ colorAttachments: [{ view: into, loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(blit);
    p.setBindGroup(0, device.createBindGroup({ layout: blit.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) }] }));
    p.draw(3); p.end();
    device.queue.submit([e.finish()]);
  }
  /** Behind the start page the scene is only an ornament, and somebody may leave that page open all day. It gets few and small pictures, and none get finer at rest. */
  calm = false;
  private async loop(): Promise<void> {
    while (this.alive) {
      if (this.calm) await new Promise((r) => setTimeout(r, Math.max(0, 1000 / CALM.fps - 8 - (performance.now() - this.last))));
      // A heavy picture that has just missed the screen would wait up to 17 ms for the next one, so it goes on at once.
      const now = this.playing && !this.calm && performance.now() - this.last > 20 && !document.hidden ? await soon() : await new Promise<number>((r) => requestAnimationFrame(r));
      // A simulation that takes longer than the time it simulates cannot catch up. The scene then plays slower, one frame for each picture.
      const dt = Math.min(this.heavy && this.playing ? this.frameStep : this.calm ? 0.2 : 0.1, (now - this.last) / 1000), since = (now - this.last) / 1000;
      this.last = now;
      if (this.playing) this.time = Math.max(0, this.clock?.(dt) ?? this.time + dt) % this.document.duration;
      if (this.free && this.held.size) {
        const h = this.held, way = (plus: string, minus: string): number => (Number(h.has(plus)) - Number(h.has(minus))) * dt * 0.6;
        this.steer((c) => fly(c, way('d', 'a'), way('e', 'q'), way('w', 's')));
      }
      try { await this.engine.exclusive(() => this.draw(since)); } catch (e) {
        const found = toDiagnostics(e);
        if (JSON.stringify(found) !== JSON.stringify(this.problems)) { this.problems = found; this.changed(); }
        await new Promise((r) => setTimeout(r, 250));
      }
      const slower = this.rate.tick(now, this.document, this.playing, this.readout.fps, this.speed, this.document.fps);
      if (slower) this.log.say(slower);
      for (const f of this.tickers) f();
    }
  }
  private slow = 0;
  /** The simulations of this scene run slower than its clock. */
  private heavy = false;
  /** The scene plays slower than real time, so no sound can go along with it. */
  get behind(): boolean { return this.playing && this.heavy; }
  private simulated = 0;
  /** Scene time in the last picture, in ms, which the known time of its steps belongs to. */
  private passed = Infinity;
  /** Share of the scene time that the simulations need, over the last pictures. */
  private load = 0;
  /** Images that the browser could not unpack, as many as the notes know of. */
  private unreadable = 0;
  /** Steps the resolution down when frames keep missing the scene's rate, and up again when there is ample room. */
  private pace(ms: number): void {
    if (!this.smooth) return;
    const budget = 1000 / this.document.fps, steps = [0.5, 0.625, 0.75, 1], at = steps.indexOf(this.speed);
    this.slow = ms > budget * 0.75 ? Math.max(1, this.slow + 1) : ms < budget * 0.3 ? Math.min(-1, this.slow - 1) : 0;
    if (this.slow > 6 && at > 0) { this.speed = steps[at - 1]; this.slow = 0; } else if (this.slow < -48 && at < steps.length - 1) { this.speed = steps[at + 1]; this.slow = 0; }
  }
  private async draw(since: number): Promise<void> {
    const c = this.canvas;
    if (!c || c.clientWidth === 0 || c.ownerDocument !== this.place) {
      // Closed or behind another tab. The scene is still built, because the other views read from it.
      const cooked = await this.engine.cook(this.playing ? this.time : this.snapped);
      if (cooked !== this.cooked) { this.cooked = cooked; this.problems = cooked.diagnostics; this.changed(); }
      this.drawn = '';
      return;
    }
    // A multiple of 8 fits the compute workgroups. The picture keeps its size while it plays, and the other looks get smaller when they are slow.
    const drawsPicture = (this.look === 'picture' || (this.overlay?.programs && !TRACED_LOOKS.includes(this.look))) && !this.overlay?.shown, most = this.calm ? CALM.width : LIVE_QUALITIES[this.quality].width;
    const scale = Math.min(devicePixelRatio, most / Math.max(1, c.clientWidth)) * (this.playing && !drawsPicture ? this.speed : 1), w = Math.max(64, Math.round((c.clientWidth * scale) / 8) * 8), h = Math.max(64, Math.round((c.clientHeight * scale) / 8) * 8);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const time = this.playing ? this.time : this.snapped, began = performance.now();
    this.profiler.begin();
    const { comparing } = this, plain = await this.engine.cook(time, comparing ?? undefined), cooked = this.dress(plain);
    if (plain !== this.cooked || this.unreadable !== this.engine.maps.failures) {
      this.cooked = plain; this.unreadable = this.engine.maps.failures;
      const notes = [...plain.diagnostics, ...this.engine.maps.notes(plain.scene)];
      if (!this.looks.includes(this.look)) this.look = 'picture';
      if (JSON.stringify(notes) !== JSON.stringify(this.problems)) { this.problems = notes; this.changed(); }
    }
    const afterCook = performance.now(), moved = await this.engine.advance(time, true, this.playing), afterSteps = performance.now();
    if (this.playing) { const passed = (time - this.simulated) * 1000; if (moved && passed > 0) { this.load += (this.engine.stepsMs / this.passed - this.load) * 0.1; this.heavy = this.load > (this.heavy ? 0.75 : 0.9); this.passed = passed; } else if (!moved) { this.heavy = false; this.load = 0; } this.simulated = time; }
    const { free, overlay, knob } = this, look = overlay?.programs && !TRACED_LOOKS.includes(this.look) ? 'picture' : this.look, shot = this.engine.view(cooked, { time, width: w, height: h, shot: (comparing?.shots.find((x) => x.id === this.activeShot.id || (time >= x.start && time < x.end)) ?? comparing?.shots[0] ?? this.activeShot).id });
    const view: FrameView = { ...shot, look, ...(free ? { camera: () => poseOf(free) } : {}) };
    const cost = (kind: 'preview' | 'trace', ms?: number): void => this.profiler.end({ kind, cook: afterCook - began, simulate: Math.max(afterSteps - afterCook, this.playing ? this.engine.stepsMs : 0), draw: ms === undefined ? performance.now() - afterSteps : Math.max(0, ms - this.engine.stepsMs) });
    const key = `${cooked.revision}|${time}|${this.activeShot.id}|${w}x${h}|${this.refine}|${this.draft?.revision ?? 0}|${overlay ? `${overlay.revision} ${knob} ${overlay.programs !== null} ${overlay.shown !== null}` : ''}|${look}|${free ? JSON.stringify(free) : ''}`;
    const fresh = key !== this.drawn || moved || this.playing;
    if (overlay?.shown) { if (await this.drawValue(view, cooked, overlay.parts, fresh)) { this.drawn = key; this.arrived(plain); cost('trace'); } return; }
    if (look !== 'picture' && (this.tracedOnly || overlay?.programs)) { if (await this.drawGuides(view, cooked, key.replace(`|${look}|`, '|'), fresh)) { this.drawn = key; this.arrived(plain); cost('trace'); } return; }
    if (look === 'picture') {
      // The quick preview knows no knob, so a number that is being dragged is always traced.
      const r = await this.picture.draw(cooked, view, { playing: this.playing, moved: fresh, began, fps: this.calm ? CALM.pace : this.document.fps, quality: this.quality, refine: this.refine && !this.calm, mostSamples: this.mostSamples, adapt: this.smooth, busy: this.stripping || performance.now() < this.quietUntil, ...(overlay?.programs ? { knob } : {}) });
      if (r.texture) { this.present(r.texture); this.arrived(plain); }
      this.drawn = key; this.speed = r.scale;
      if (!r.texture && r.samples === this.readout.samples) { if (this.readout.refining !== r.more || this.readout.preparing !== r.preparing) this.readout = { ...this.readout, refining: r.more, preparing: r.preparing }; return; }
      this.readout = { fps: this.playing ? this.readout.fps * 0.9 + 0.1 / Math.max(since, 1e-3) : 0, ms: r.ms, samples: r.samples, refining: r.refining, preparing: r.preparing };
      if (this.playing && !c.closest('.living')) this.engine.rest(500);   // small pictures beside the work wait until the scene stands still, but not behind the start page
      if (this.playing && r.kind === 'trace') cost(r.kind, r.ms); else cost(r.kind);
      return;
    }
    if (!fresh) return;
    this.present(await this.engine.preview(view));
    await this.engine.gpu.device.queue.onSubmittedWorkDone();
    const ms = performance.now() - began;
    this.readout = { fps: this.playing ? this.readout.fps * 0.9 + 0.1 / Math.max(since, 1e-3) : 0, ms, samples: 0, refining: false };
    this.drawn = key;
    this.arrived(plain);
    cost('preview');
    if (this.playing) this.pace(ms);
  }
  /** A picture that was still under way when another scene opened does not count. */
  private arrived(cooked: CookedScene): void { if (this.waiting && cooked.document === this.document) { this.waiting = false; this.changed(); } }
  /** Returns false when there was nothing left to do. */
  private async drawGuides(view: FrameView, cooked: CookedScene, seen: string, fresh: boolean): Promise<boolean> {
    const { tracer } = this.engine, same = this.engine.tracerOwner === this && this.guided === seen && !this.playing;
    if (!fresh && same && tracer.samples >= GUIDE_SAMPLES) return false;
    // Another look at the same picture needs no new tracing, which can take seconds in a large implicit scene.
    if (same && fresh && tracer.samples > 0) { this.drawLook(view); return true; }
    if (!same) { await this.engine.check(cooked, false, true); tracer.reset(view.width, view.height); this.engine.tracerOwner = this; this.guided = seen; }
    const began = performance.now();
    // The guides belong to the first surface, so deeper paths would be wasted.
    await tracer.sample(view, { seed: 1, maxBounces: 1, knob: this.knob });
    this.drawLook(view);
    this.readout = { fps: 0, ms: performance.now() - began, samples: 0, refining: false };
    return true;
  }
  /** One sample per pixel, because the mean of several points is a value that no point has. */
  private async drawValue(view: FrameView, cooked: CookedScene, parts: number, fresh: boolean): Promise<boolean> {
    const { tracer } = this.engine, { width: w, height: h } = view, began = performance.now(), again = fresh || (this.asked && this.engine.tracerOwner !== this);
    if (again) {
      await this.engine.check(cooked, false, true); tracer.reset(w, h); this.engine.tracerOwner = this; this.guided = '';
      // Values are no light, so nothing may be scattered: the tracer would drop the path.
      await tracer.sample(view, { seed: 1, maxBounces: 0, knob: this.knob });
    }
    if (fresh) {
      // The scale stands still during a drag. Otherwise the colours would hide what the number does.
      const range = this.reading && !this.reading.empty && (this.overlay?.programs || this.playing) ? this.reading : await this.valueLook!.range(tracer.guide!, w, h, parts);
      this.reading = { lo: range.lo, hi: range.hi, empty: range.empty, under: null };
      const { guide } = tracer, shown = this.reading; this.put((into) => this.valueLook!.draw(guide!, w, h, shown, parts, into));
      this.readout = { fps: 0, ms: performance.now() - began, samples: 0, refining: false }; this.asked = this.pointer !== null;
    }
    if (this.asked && this.reading) {
      const { pointer: at } = this; this.asked = false;
      const under = at && (await this.valueLook!.read(tracer.guide!, w, Math.min(w - 1, Math.floor(at.x * w)), Math.min(h - 1, Math.floor(at.y * h)), parts));
      this.reading = { ...this.reading, under };
    }
    return again;
  }
  private drawLook(view: FrameView): void {
    const { tracer } = this.engine, pose = view.camera(view.time), d = [0, 1, 2].map((i) => pose.position[i] - pose.target[i]), focus = Math.hypot(...d);
    const { guideLook } = this, now = { guide: tracer.guide!, width: view.width, height: view.height, samples: tracer.samples, look: LOOKS.indexOf(view.look ?? 'picture'), focus, eye: d.map((x) => x / focus) as [number, number, number] };
    if (guideLook) this.put((into) => guideLook.draw(now, into));
  }

  // ---------------------------------------------------------------- what an agent sees
  report(): WindowReport { return reportOf(this); }
  bring(view: string): { view: string; shown: boolean; note?: string } { return bringView(this, view); }
  /** Says that an agent took the picture. A question to the person comes first, so it waits for the answer. */
  looked(): void { if (this.notice?.action) { setTimeout(() => this.looked(), 1000); return; } this.tell({ text: LOOKED, brief: true }); }
  meet(agent: string): void { this.log.meet(agent, this.problems); }
  /** What the window said since the agent asked last. It waits a moment for the picture of the last change, because problems come with it. */
  async news(agent: string): Promise<WindowNews> {
    const began = performance.now(), { document: d, problems } = this;
    while (!document.hidden && this.document === d && this.cooked?.document !== d && this.problems === problems && !this.comparing && performance.now() - began < 1000) await new Promise((r) => setTimeout(r, 40));
    return this.log.since(agent, this.problems);
  }
  /** The picture as it stands in the window, or null when there is none. It draws nothing new, so the person notices nothing. */
  snapshot(): Promise<{ width: number; height: number; pixels: Uint8Array<ArrayBuffer> } | null> {
    return this.engine.exclusive(async () => {
      const size = this.pictureSize, { paint } = this, { gpu } = this.engine;
      if (!size || !paint || this.waiting) return null;
      // The looks that show data come from the tracer, and a small picture elsewhere may have used it since.
      if ((this.reading || (this.look !== 'picture' && this.tracedOnly)) && this.engine.tracerOwner !== this) return null;
      const format = navigator.gpu.getPreferredCanvasFormat(), copy = gpu.texture('window picture', size.width, size.height, format, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC);
      gpu.device.pushErrorScope('validation');
      let pixels: Uint8Array<ArrayBuffer>, wrong: GPUError | null = null;
      try {
        paint(copy.createView());
        pixels = await gpu.readRgba8(copy);
        if (format === 'bgra8unorm') for (let i = 0; i < pixels.length; i += 4) { const b = pixels[i]; pixels[i] = pixels[i + 2]; pixels[i + 2] = b; }
      } finally { wrong = await gpu.device.popErrorScope().catch(() => null); gpu.free(copy); }
      return wrong ? null : { ...size, pixels };
    });
  }

  // ---------------------------------------------------------------- host
  /** Shows the host that a call comes from this window, for what only a person may do. It lives here and nowhere else. */
  private ticket: string | null = null;
  private readonly hostListeners = new Set<(event: string, data: unknown) => void>();
  onHost(f: (event: string, data: unknown) => void): () => void { this.hostListeners.add(f); return () => { this.hostListeners.delete(f); }; }
  /** Takes what the host says over the bridge. Null means that the connection ended, and the ticket with it. */
  readonly hear = (event: string | null, data?: unknown): void => {
    if (event === 'measuring') { const ms = Math.min(120_000, Number(data) || 0); this.quietUntil = performance.now() + ms; this.engine.rest(ms); return; }
    if (event === null) this.ticket = null; else if (event === 'ticket') { this.ticket = String(data); for (const f of this.hostListeners) f('ready', null); void this.offerKept(); } else for (const f of this.hostListeners) f(event, data);
  };
  async call<T>(method: string, params: unknown, signal?: AbortSignal): Promise<T> {
    if (!this.token) throw new GenesisError({ severity: 'error', code: 'host.none', message: 'this window has no render host', hint: 'open the studio with: pnpm genesis studio.open' });
    const r = await fetch('/genesis/rpc', { signal, method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}`, ...(this.ticket ? { 'x-genesis-window': this.ticket } : {}) }, body: JSON.stringify({ method, params }) });
    const reply = (await r.json()) as RpcResult;
    if (!reply.ok) throw new GenesisError(reply.diagnostics as never);
    return reply.result as T;
  }
  /** Gives bytes to the host, or takes some from it, with the same proof as a call. `path` is a fixed address of the host. */
  async bytes(path: `/genesis/${string}`, body?: Blob): Promise<Response> {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'content-type': 'application/octet-stream' } : {}), authorization: `Bearer ${this.token}`, ...(this.ticket ? { 'x-genesis-window': this.ticket } : {}) }, ...(body ? { body } : {}) });
    if (r.ok) return r;
    const reply = (await r.json().catch(() => null)) as { diagnostics?: Diagnostic[] } | null;
    throw new GenesisError(reply?.diagnostics ?? { severity: 'error', code: 'host.bytes', message: `the host answered with ${r.status}` });
  }
}

export const labelOf = (name: string, d: ParamDef): string => d.label ?? name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`);
