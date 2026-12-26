import {
  frameCount, frameTime, GenesisError, varyParams, createRandom, resolveParams, type Diagnostic, type GeneratorRegistry, type ParamValue, type SceneDocument, type SceneEdit, type SceneValue,
} from '@genesis/sdk';
import { Gpu } from '@genesis/gpu';
import { Lane } from './lane.ts';
import { FEWEST, sizeWithin } from './look.ts';
import { closeUp, MapStore, needsTracing, notInPreview, PathTracer, PostChain, type Close, type FrameView } from '@genesis/render';
import type { RasterPreview } from '@genesis/render/raster';
import { checkLoop, Cooker, type CookedScene, type ModelSource } from './cook.ts';
import { applyEdit, describeEdits, History, validateDocument } from './document.ts';

export interface RenderOptions {
  readonly time?: number;
  readonly width: number;
  readonly height: number;
  readonly samples?: number;
  /** Shot id. Defaults to the shot that covers the time. */
  readonly shot?: string;
  /** Draws one part of the picture as large as the whole. */
  readonly close?: Close;
  readonly maxBounces?: number;
  /** 0 … 4. 0 is off. Defaults to 1.5. */
  readonly denoise?: number;
  /** `preview` draws one rasterised frame instead of path tracing. */
  readonly mode?: 'final' | 'preview';
  /** Bits per channel. 16 keeps smooth gradients smooth in 10-bit video and in later grading. */
  readonly depth?: 8 | 16;
  /** Leaves out the surroundings and gives every pixel an alpha. The colour is straight, not multiplied by it. */
  readonly transparent?: boolean;
  /** Time for the drawing, in ms. A picture that would take longer gets fewer samples, and becomes smaller where they would be too few. Its look then depends on the speed of the card. */
  readonly within?: number;
  /** With `within`: keeps the size, however few samples that leaves. */
  readonly keepSize?: boolean;
  readonly onProgress?: (done: number, total: number) => void;
  /** Return true to stop early. */
  readonly cancelled?: () => boolean;
}
/** RGBA in rows. With a depth of 16, every channel takes two bytes, low byte first. */
export interface RenderedFrame { readonly width: number; readonly height: number; readonly depth: 8 | 16; readonly pixels: Uint8Array<ArrayBuffer>; readonly ms: number; readonly samples: number; /** Where the time went, in ms: the scene, its shaders, and the picture. */ readonly spent?: { readonly building: number; readonly shaders: number; readonly drawing: number }; /** Time that the tracer drew, without the first sample, during which shaders may still be compiled. */ readonly drawing?: { readonly ms: number; readonly paths: number }; /** Said when the picture was made in another way than asked. */ readonly note?: string }

interface Small { readonly time: number; readonly width: number; readonly height: number; readonly shot?: string; readonly traced?: boolean }
/** For a look at a scene that only the tracer can show. */
const QUICK_SAMPLES = 24;

/** Owns one device, one open document and the renderers. The studio, the CLI and MCP all drive this class. */
export class Engine {
  readonly gpu: Gpu;
  readonly registry: GeneratorRegistry;
  readonly tracer: PathTracer;
  readonly post: PostChain;
  /** Images of imported models, on the card once for all renderers. */
  readonly maps: MapStore;
  private raster: Promise<RasterPreview> | null = null;
  private readonly cooker: Cooker;
  /** Cooks documents that are not open, such as thumbnails, without disturbing the cache of the open one. */
  private readonly aside: Cooker;
  private readonly smallPost: PostChain;
  private readonly models: ModelSource | undefined;
  private history: History | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly lane = new Lane();

  private constructor(gpu: Gpu, registry: GeneratorRegistry, models?: ModelSource) {
    this.gpu = gpu; this.registry = registry; this.models = models;
    this.maps = new MapStore(gpu); this.tracer = new PathTracer(gpu, this.maps); this.post = new PostChain(gpu);
    this.cooker = new Cooker(registry, gpu.device, models); this.aside = new Cooker(registry, gpu.device, models); this.smallPost = new PostChain(gpu);
  }
  static async create(registry: GeneratorRegistry, onLost?: (reason: string, message: string) => void, models?: ModelSource): Promise<Engine> {
    return new Engine(await Gpu.request(onLost), registry, models);
  }

  /** Holds the small pictures back for a while, or no longer with 0. */
  rest(ms: number): void { this.lane.rest(ms); }
  /** Runs GPU jobs one at a time. `later` is for small pictures beside the work, which wait until nothing else does. */
  exclusive<T>(job: () => Promise<T>, later = false): Promise<T> { return this.lane.run(job, later); }

  subscribe(f: () => void): () => void { this.listeners.add(f); return () => this.listeners.delete(f); }
  private emit(): void { for (const f of this.listeners) f(); }

  get document(): SceneDocument {
    if (!this.history) throw new GenesisError({ severity: 'error', code: 'scene.none', message: 'no scene is open', hint: 'open one with scene.open' });
    return this.history.current;
  }
  get timeline(): History['list'] { return this.history?.list ?? { entries: [], cursor: 0 }; }

  /** `author` is set when the document is somebody's new work and not a scene that exists elsewhere. */
  open(doc: SceneDocument, author?: string): void { this.assertValid(doc); this.history = new History(doc, undefined, author); this.emit(); }
  /** Puts another open scene with its steps in place of this one and returns this one. The render page holds one for each agent. Nobody is told. */
  hold(next: History | null): History | null { const now = this.history; this.history = next; return now; }

  /** All or nothing. An edit that would break the document is refused and leaves no trace. */
  edit(edits: readonly SceneEdit[], author = 'agent', label = describeEdits(edits), gesture?: number): SceneDocument {
    const next = edits.reduce(applyEdit, this.document);
    this.assertValid(next);
    this.history!.push(next, label, author, gesture);
    this.emit();
    return next;
  }
  undo(): boolean { const ok = this.history?.undo() ?? false; if (ok) this.emit(); return ok; }
  redo(): boolean { const ok = this.history?.redo() ?? false; if (ok) this.emit(); return ok; }
  private assertValid(doc: SceneDocument): void {
    const errors = validateDocument(doc, this.registry).filter((d) => d.severity === 'error');
    if (errors.length) throw new GenesisError(errors);
  }

  /** Moves simulations to `time`. True when their state changed. `onwards` lets a changed live value act from now on instead of replaying from zero. */
  advance(time: number, onwards = false, ahead = false): Promise<boolean> { return this.cooker.advance(time, undefined, onwards, ahead); }
  /** Time that the last steps of the simulations took, in ms. */
  get stepsMs(): number { return this.cooker.stepsMs; }
  cook(time = 0, doc = this.document): Promise<CookedScene> { return this.cooker.cook(doc, time); }

  view(cooked: CookedScene, o: { time: number; width: number; height: number; shot?: string; close?: Close }): FrameView {
    const d = cooked.document;
    const shot = o.shot ? d.shots.find((s) => s.id === o.shot) : cooked.shotAt(o.time);
    if (!shot) throw new GenesisError({ severity: 'error', code: 'shot.unknown', message: `there is no shot "${o.shot}"`, hint: `shots: ${d.shots.map((s) => s.id).join(', ')}` });
    return { scene: cooked.scene, camera: (t) => (o.close ? closeUp(cooked.pose(shot, t), o.close, o.width, o.height) : cooked.pose(shot, t)), time: o.time, shutter: d.shutter / d.fps, width: o.width, height: o.height, metresPerUnit: d.metresPerUnit, grade: d.grade };
  }

  /** Real-time picture through the same grade as the final. Looks that show data skip the grade. Three.js loads on first use. Call it inside `exclusive`. */
  async preview(view: FrameView, seed = 1, post = this.post): Promise<GPUTexture> {
    await this.rasterise(view, post);
    return this.shown(view, seed, post);
  }
  /** The same for somebody who waits for the first picture. While a sky is compiled that takes seconds, a simple one stands in, and `better` says when the full one is there. */
  async firstPreview(view: FrameView): Promise<{ readonly texture: GPUTexture; readonly better: Promise<unknown> | null }> {
    const { better } = await this.rasterise(view, this.post, false, false);
    return { texture: await this.shown(view, 1, this.post), better };
  }
  private async shown(view: FrameView, seed: number, post: PostChain): Promise<GPUTexture> {
    return view.look && view.look !== 'picture' ? post.hdr : post.finish(view.grade, seed);
  }

  private quick(): Promise<RasterPreview> { return (this.raster ??= import('@genesis/render/raster').then((m) => m.RasterPreview.create(this.gpu, this.maps))); }
  private async rasterise(view: FrameView, post: PostChain, transparent = false, patient = true): Promise<{ readonly better: Promise<unknown> | null }> {
    return (await this.quick()).render(view, post.target(view.width, view.height), transparent, patient);
  }

  /** Whoever accumulates samples over several calls checks this first, because the tracer holds one picture. */
  tracerOwner: unknown = null;
  /** Compiles shaders and builds acceleration structures without drawing. Reports what the GPU objects to. */
  async check(cooked: CookedScene, transparent = false, live = false): Promise<void> { this.tracerOwner = null; await this.tracer.prepare(cooked.scene, transparent, live); }

  /** Small preview of the open document, or of another one that stays closed. `traced` gives it the light of the picture in the window, whose shaders are there already. `from` builds that one, for a caller that runs its simulation. */
  async thumbnail(o: Small, doc?: SceneDocument, from = this.aside): Promise<Uint8Array<ArrayBuffer>> {
    // Building a scene and compiling its shaders can take seconds. The card is free for others meanwhile, and only one small picture is under way.
    const before = this.small; let done = (): void => {}; this.small = new Promise((r) => { done = r; });
    await before;
    try {
      const { scene } = await this.exclusive(() => (doc ? from.cook(doc, o.time) : this.cook(o.time)), true); await (needsTracing(scene) || o.traced ? this.tracer.compile(scene, false, !doc || o.traced) : (await this.quick()).compile(scene)).catch(() => undefined);   // a fault comes again when it is drawn
      return await this.shoot(o, doc, from);
    } finally { done(); }
  }
  private small: Promise<void> = Promise.resolve();
  private shoot(o: Small, doc: SceneDocument | undefined, from: Cooker): Promise<Uint8Array<ArrayBuffer>> {
    return this.exclusive(async () => {
      const cooked = doc ? await from.cook(doc, o.time) : await this.cook(o.time);
      if (needsTracing(cooked.scene) || o.traced) {
        await this.check(cooked, false, !doc || o.traced);   // the open scene has its kernel for motion already
        this.tracer.reset(o.width, o.height);
        const view = this.view(cooked, o);
        for (let i = 0; i < QUICK_SAMPLES; i++) await this.tracer.sample(view, { seed: 1 });
        await this.smallPost.resolve(o.width, o.height, this.tracer.accum!, this.tracer.guide!, QUICK_SAMPLES, 2.5, false, this.tracer.lens);
        return this.gpu.readRgba8(await this.smallPost.finish(cooked.document.grade, 1));
      }
      return this.gpu.readRgba8(await this.preview(this.view(cooked, o), 1, this.smallPost));
    }, true);
  }
  /** Runs the simulations of a document that stays closed on to `time`. A thumbnail at that time then shows them. Short steps let other work in between. */
  runAside(doc: SceneDocument, time: number): Promise<void> { return this.exclusive(async () => { await this.aside.cook(doc, time); await this.aside.advance(time, undefined, true); }, true); }
  /** A builder with a memory and simulations of its own, for two versions of a scene side by side. Whoever takes one disposes of it. */
  newCooker(): Cooker { return new Cooker(this.registry, this.gpu.device, this.models); }
  /** Cooks a document that stays closed. */
  cookAside(doc: SceneDocument, time = 0): Promise<CookedScene> { return this.aside.cook(doc, time); }
  async notDrawnInPreview(scene: SceneValue): Promise<readonly string[]> { return (await this.raster)?.skipped(scene) ?? []; }

  /** Final-quality still. Deterministic for equal document, options and GPU driver. */
  render(options: RenderOptions, doc?: SceneDocument): Promise<RenderedFrame> {
    const { time = 0, width, height, samples = 64, denoise = 2.5, depth = 8, transparent = false } = options;
    return this.exclusive(async () => {
      const began = performance.now(), compiled = this.gpu.compilingMs;
      const cooked = await this.cook(time, doc ?? this.document);
      await this.cooker.advance(time);
      let size = { width, height };
      const seen = (): FrameView => this.view(cooked, { time, ...size, ...(options.shot ? { shot: options.shot } : {}), ...(options.close ? { close: options.close } : {}) });
      let view = seen();
      const seed = 1 + Math.round(time * cooked.document.fps);
      const developed = async (): Promise<Uint8Array<ArrayBuffer>> => (depth === 16 ? new Uint8Array(await this.gpu.readBytes(await this.post.finishDeep(view.grade, seed, transparent))) : this.gpu.readRgba8(await this.post.finish(view.grade, seed, transparent)));
      // Clouds, water and other traced shapes have no quick form. Leaving them out would show a different scene, so the picture is traced as the studio window does it.
      const quick = options.mode === 'preview', traced = quick && needsTracing(cooked.scene), rays = traced ? QUICK_SAMPLES : samples;
      if (quick && !traced) {
        await this.rasterise(view, this.post, transparent);
        const without = notInPreview(cooked.scene);
        return { width, height, depth, pixels: await developed(), ms: performance.now() - began, samples: 0, ...(without ? { note: `the quick preview leaves out ${without}. mode final shows them` } : {}) };
      }
      await this.check(cooked, transparent);
      this.tracer.reset(width, height);
      const { within } = options, hold = within ? 1 : Math.min(8, Math.max(1, Math.floor(rays / 16))); // at least 16 moments of the shutter
      const building = performance.now() - began - (this.gpu.compilingMs - compiled);
      let from = 0, end = 0, fitted = options.keepSize ?? false;
      for (let i = 0; i < rays && !options.cancelled?.(); i++) {
        const now = performance.now();
        if (i === 1) { from = now; if (within) end ||= now + within; }
        if (within && i > 1) {
          // The first sample may still compile something, so the second one tells how fast the scene is.
          const pace = (now - from) / (i - 1), fit = fitted ? size : sizeWithin({ width, height, samples: rays }, pace, within);
          fitted = true;
          if (fit.width < size.width) { size = fit; view = seen(); this.tracer.reset(size.width, size.height); i = 0; } else if (i >= FEWEST && now + pace > end) break;
        }
        await this.tracer.sample(view, { seed, hold, ...(options.maxBounces !== undefined ? { maxBounces: options.maxBounces } : {}) });
        options.onProgress?.(within && i > 1 ? Math.max(i + 1, Math.min(rays, (rays * (performance.now() - end + within)) / within)) : i + 1, rays);
      }
      const drawing = { ms: performance.now() - from, paths: size.width * size.height * (this.tracer.samples - 1) };
      await this.post.resolve(size.width, size.height, this.tracer.accum!, this.tracer.guide!, this.tracer.samples, denoise, transparent, this.tracer.lens);
      const pixels = await developed(), ms = performance.now() - began, shaders = this.gpu.compilingMs - compiled;
      return { ...size, depth, pixels, ms, spent: { building, shaders, drawing: Math.max(0, ms - building - shaders) }, samples: this.tracer.samples, ...(from ? { drawing } : {}), ...(traced ? { note: `the quick preview cannot show this scene, so the picture was traced with ${QUICK_SAMPLES} samples, with shadows and reflections` } : {}) };
    });
  }

  frames(doc = this.document): { count: number; timeOf: (i: number) => number } {
    return { count: frameCount(doc.duration, doc.fps), timeOf: (i) => frameTime(i, doc.fps) };
  }

  /** A sibling of the current document in which unlocked parameters moved. Same seed, same sibling. */
  variation(seed: number, amount: number, nodes?: readonly string[], doc = this.document): SceneDocument {
    const random = createRandom(`variation/${seed}`);
    return {
      ...doc,
      nodes: doc.nodes.map((n) => {
        if (nodes ? !nodes.includes(n.id) : false) return n;
        const g = this.registry.resolve(n.generator);
        if (!nodes && g.category === 'camera') return n;
        const now = resolveParams(g.params, n.params ?? {}).values;
        return { ...n, params: varyParams(g.params, now, random.stream(n.id), amount) as Record<string, ParamValue> };
      }),
    };
  }

  async validate(): Promise<Diagnostic[]> {
    const cooked = await this.cook(0);
    return [...cooked.diagnostics, ...checkLoop(cooked), ...this.maps.notes(cooked.scene), ...this.gpu.errors];
  }
  stats(): object { return { tracer: this.tracer.stats, memory: this.gpu.memory, gpu: this.gpu.info, errors: this.gpu.errors }; }
  dispose(): void { this.cooker.dispose(); this.aside.dispose(); this.smallPost.dispose(); this.tracer.dispose(); this.maps.dispose(); this.post.dispose(); this.gpu.device.destroy(); }
}
