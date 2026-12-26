import { LiveFilter, needsTracing, type LiveInput, Settled, standsIn, type FrameView } from '@genesis/render';
import type { SceneValue } from '@genesis/sdk';
import type { CookedScene } from './cook.ts';
import type { Engine } from './engine.ts';

/** How much of the graphics card a window may use. */
export type LiveQuality = 'light' | 'balanced' | 'full';
export const LIVE_QUALITIES: Readonly<Record<LiveQuality, {
  /** The largest part of the size that a moving picture is traced at. */ readonly scale: number;
  /** Samples of a picture at rest at most. */ readonly samples: number;
  /** Pixels across at most. */ readonly width: number;
  /** Whether scenes that the raster preview can draw are traced in motion too. */ readonly traced: boolean;
}>> = {
  light: { scale: 0.5, samples: 64, width: 1280, traced: false },
  balanced: { scale: 0.7, samples: 256, width: 1920, traced: true },
  full: { scale: 1, samples: 1024, width: 2560, traced: true },
};

export interface LiveOptions {
  readonly playing: boolean;
  /** What `engine.advance` returned: the simulations changed. */
  readonly moved: boolean;
  /** Pictures per second that the scene asks for. */
  readonly fps: number;
  /** When work on this picture began, by `performance.now()`, so that the time of cooking and of the simulations counts too. */
  readonly began?: number;
  readonly quality?: LiveQuality;
  /** Goes on with a finer picture when nothing moves. Defaults to true. */
  readonly refine?: boolean;
  /** Samples of a picture at rest at most. Defaults to those of the quality. */
  readonly mostSamples?: number;
  /** Keeps a moving picture at one size, for people who would rather have that than an even speed. Defaults to true, which adapts. */
  readonly adapt?: boolean;
  /** Something else needs the card now, so a picture at rest waits. */
  readonly busy?: boolean;
  /** A number that a shader reads while a person drags it. The raster preview does not know it, so the scene is traced. */
  readonly knob?: number;
}
export interface LivePictureResult {
  /** What to show now, or null when the picture has not changed. Draw it over the whole window with a linear sampler. */
  readonly texture: GPUTexture | null;
  /** Whether another call without any change would make the picture better. */
  readonly more: boolean;
  readonly kind: 'preview' | 'trace';
  /** Samples of the picture at rest. A moving traced picture says 1, a preview 0. */
  readonly samples: number;
  readonly refining: boolean;
  /** The shaders of this scene are still being compiled. Until then the picture before stays, or a preview shows what moves. */
  readonly preparing: boolean;
  readonly ms: number;
  /** Size that the picture was drawn at, as a part of the full one. */
  readonly scale: number;
}

/**
 * Sizes of a traced picture in motion: that of its light, that of its outlines, and whether only half of the light paths are followed.
 * Outlines grow first, because an eye finds a soft shadow sooner right than a soft edge. A picture of nearly full size needs none.
 */
const STEPS = [
  ...[0.3, 0.4, 0.5, 0.6, 0.72, 0.86].map((edges) => ({ light: 0.22, edges, sparse: true, few: edges < 0.6 })),
  ...[0.22, 0.26, 0.3, 0.36, 0.43].map((light) => ({ light, edges: 1, sparse: true, few: false })),
  ...[0.43, 0.5, 0.6, 0.7].map((light) => ({ light, edges: 1, sparse: false, few: false })), ...[0.85, 1].map((light) => ({ light, edges: 0, sparse: false, few: false })),
], SHARES = [0.5, 0.625, 0.75, 1] as const;
/** Pixels across that the light of a moving picture is traced with at least. With fewer, nobody can tell what they see. Outlines cost far less than light, so they get more. */
const LEAST = 352, OUTLINE = 800;
/** After a cut there is nothing to go on, so the first picture gets more samples. */
const FIRST = 4;
/** Quiet time before a picture is refined, in ms. */
const REST = 300;
/** A picture is finished when fewer pixels than this change between two looks at it. */
const STILL = 0.001;
/** Shaders that the card knows are there within this time, in ms. New ones take seconds, and nobody waits for them. */
const KNOWN = 30;
const CHECKS = [32, 48, 64, 96, 128, 192, 256, 384, 512, 768];
const halton = (i: number, base: number): number => { let f = 1, r = 0; for (let k = i; k > 0; k = Math.floor(k / base)) { f /= base; r += f * (k % base); } return r; };

/** Which step of a row of sizes keeps up with the pictures: down when they keep coming late, and up again when there is ample room. */
export class Pace {
  at: number;
  /** Pictures in a row that came far too late at the smallest size. A little late is better than another look. */
  late = 0;
  private slow = 0;
  constructor(at: number) { this.at = at; }
  /** `fixed` is the part of `ms` that no smaller picture makes shorter, such as a simulation. The picture always gets a good part of the time. `least` is the smallest step that still shows something. */
  tick(ms: number, fps: number, top: number, fixed = 0, least = 0): void {
    const budget = Math.max(1000 / fps - fixed, 450 / fps); ms -= fixed;
    this.slow = ms > budget * 0.92 ? Math.max(0, this.slow) + (ms > budget * 1.6 ? 3 : 1) : ms < budget * 0.62 ? Math.min(0, this.slow) - 1 : 0;
    this.late = this.at <= least && ms > budget * 1.5 ? this.late + 1 : 0;
    if (this.slow > 5) { this.slow = 0; this.at = Math.max(least, this.at - 1); } else if (this.slow < -24) { this.slow = 0; this.at++; }
    this.at = Math.min(Math.max(this.at, least), Math.max(top, least));
  }
}
/** Late pictures in a row before the raster preview takes over, and for how long after the start it still may, in ms. Later on, the look of a scene must not jump. */
const PATIENCE = 12, EARLY = 4000;
/** Whether the raster preview shows much the same. It knows no beams, haze or clear glass. */
const alike = (scene: SceneValue): boolean => !scene.beams?.length && !scene.medium && !scene.instances.some((s) => (s.material.transmission ?? 0) > 0.5);

/** What the camera saw, as far as it matters for the next picture. */
export interface Sight { readonly document: string; readonly time: number; readonly position: readonly number[]; readonly ahead: readonly number[]; readonly reach: number }
export function sightOf(document: string, view: FrameView): Sight {
  const pose = view.camera(view.time + view.shutter * 0.5), d = [0, 1, 2].map((i) => pose.target[i] - pose.position[i]), reach = Math.hypot(...d) || 1;
  return { document, time: view.time, position: pose.position, ahead: d.map((x) => x / reach), reach };
}
/** Whether a picture goes on from the one before, and how many seconds lie between them. `round` is the length of a loop that plays, or 0. */
export function goesOn(old: Sight | null, now: Sight, round: number): { follows: boolean; dt: number } {
  if (!old || old.document !== now.document) return { follows: false, dt: 0 };
  let dt = now.time - old.time;
  if (dt < 0) dt += round;
  const turned = now.ahead.reduce((n, x, i) => n + x * old.ahead[i], 0), gone = Math.hypot(...now.position.map((x, i) => x - old.position[i]));
  return { follows: dt >= 0 && dt < 0.5 && turned > 0.94 && gone < 0.3 * Math.min(now.reach, old.reach), dt };
}

/**
 * The picture in a window: smooth while the scene plays or the camera turns, and finer and finer at rest. It decides how to draw, at which
 * size and when to stop. It knows nothing about windows, so the studio and a web page show the same. Call `draw` inside `engine.exclusive`.
 */
export class LivePicture {
  private readonly engine: Engine;
  private readonly filter: LiveFilter;
  private readonly settled: Settled;
  private key = '';
  private last: Sight | null = null;
  private index = 0;
  /** Samples since then. Going on in the same sequence, every place gets an even spread of directions over time. */
  private paths = 0;
  private touched = -Infinity;
  readonly scales = new Pace(8);
  /** Fixes the size of the outlines, as a part of the full one, for measurements. 0 takes them from the small picture. */
  edges: number | null = null;
  /** When the scene began to play. */
  private started = 0; private ran = false;
  readonly shares = new Pace(3);
  /** Scenes that this card traces too slowly in motion, by name. */
  private readonly tooSlow = new Set<string>();
  /** The picture that the card still draws, when the last one was ready, and how long it took. */
  private under: Promise<void> = Promise.resolve(); private ready = 0; private took = 0;
  /** The last scene whose shaders were asked for. */
  private wanted: { revision: unknown; ready: boolean } = { revision: null, ready: true };
  /** A preview with a simple sky is shown, and the full sky is still being compiled. */
  private waits: { ready: boolean } | null = null;
  /** Scene and moment that the window shows. */
  private shown = { scene: '', pose: '', revision: '' };
  private samples = 0; private done = false; private kind: 'preview' | 'trace' = 'preview';

  constructor(engine: Engine) { this.engine = engine; this.filter = new LiveFilter(engine.gpu); this.settled = new Settled(engine.gpu); }
  /** The next picture does not follow on the last one. Cuts, loops and other scenes are found without this. */
  forget(): void { this.last = null; this.key = ''; }
  /** Whether the shaders of a scene are there. Compiling them can take half a minute, so it goes on beside the work and never holds the card. */
  private async prepared(cooked: CookedScene): Promise<boolean> {
    if (this.wanted.revision !== cooked.revision) {
      const want = { revision: cooked.revision, ready: false }, work = this.engine.tracer.compile(cooked.scene, false, true).catch(() => undefined).then(() => { want.ready = true; });   // a fault comes again when it is drawn
      this.wanted = want;
      await Promise.race([work, new Promise((r) => setTimeout(r, KNOWN))]);
    }
    return this.wanted.ready;
  }
  /** Scenes may be traced again that were too slow before. */
  retry(): void { this.tooSlow.clear(); }

  async draw(cooked: CookedScene, view: FrameView, o: LiveOptions): Promise<LivePictureResult> {
    const quality = LIVE_QUALITIES[o.quality ?? 'balanced'], { engine } = this, entered = performance.now(), began = o.began ?? entered, fixed = Math.max(entered - began, o.playing && o.moved ? engine.stepsMs : 0), { document, scene } = cooked, W = view.width, H = view.height;
    // The full sky is there. A traced picture has it already.
    if (this.waits?.ready) { this.waits = null; if (this.kind === 'preview') { this.key = ''; this.shown = { scene: '', pose: '', revision: '' }; } }
    const key = `${cooked.revision}|${view.time}|${JSON.stringify(view.camera(view.time))}|${W}x${H}|${o.quality}|${o.knob ?? ''}|${o.playing}`, fresh = o.playing || o.moved || key !== this.key;
    if (fresh) { this.touched = began; this.done = false; this.samples = 0; }
    this.key = key;
    if (o.playing && !this.ran) this.started = entered;
    this.ran = o.playing;
    const only = needsTracing(scene) || o.knob !== undefined, name = `${document.name}|${o.quality}`, trace = only || (quality.traced && !this.tooSlow.has(name));
    const ready = !trace || (await this.prepared(cooked)), pose = `${view.time}|${JSON.stringify(view.camera(view.time))}|${W}x${H}`;
    const result = (texture: GPUTexture | null, more: boolean, samples = Math.max(this.samples, this.kind === 'trace' ? 1 : 0), scale = 1): LivePictureResult => ({ texture, more, kind: this.kind, samples, refining: more, preparing: !ready, ms: performance.now() - began, scale });
    const finish = (): Promise<GPUTexture> => engine.post.finish(document.grade, 1), refine = (o.refine ?? true) || only, most = o.refine === false ? 32 : (o.mostSamples ?? quality.samples);

    const resting = !fresh && began - this.touched > REST;
    if (!ready) {
      this.key = '';   // drawn as soon as the shaders are there
      const { shown } = this;
      // An edit at rest keeps the picture before, because a preview for some seconds would only flicker. What moves or was just opened shows at once, and flat water stands in for waves.
      if ((only && (o.knob !== undefined || !standsIn(scene))) || (shown.scene === document.name && shown.pose === pose && (this.kind === 'trace' || shown.revision === cooked.revision))) return result(null, true);
    }
    if (!ready || fresh || (trace && !resting && this.kind === 'trace')) {
      this.shown = { scene: document.name, pose, revision: cooked.revision };
      if (!trace || !ready) {
        const s = o.playing ? SHARES[this.shares.at] : 1, small = s === 1 ? view : { ...view, width: Math.max(64, Math.round((W * s) / 8) * 8), height: Math.max(64, Math.round((H * s) / 8) * 8) };
        this.kind = 'preview'; this.last = null;
        const { texture, better } = await engine.firstPreview(small);
        if (!better) this.waits = null; else if (!this.waits) { const w: { ready: boolean } = { ready: false }; this.waits = w; void better.then(() => { w.ready = true; }); }
        await engine.gpu.device.queue.onSubmittedWorkDone();
        const r = result(texture, refine || !ready || this.waits !== null, 0, s);
        if (o.playing && (o.adapt ?? true)) this.shares.tick(r.ms, o.fps, SHARES.length - 1, fixed);
        return r;
      }
      const texture = await this.trace(cooked, view, o, quality.scale);
      this.kind = 'trace';
      const r = result(texture, true, 1, STEPS[this.scales.at].light), done = engine.gpu.device.queue.onSubmittedWorkDone();
      if (!o.playing) { await done; return { ...r, ms: performance.now() - began }; }
      // The card draws this picture while the next one is prepared. No more than one picture waits, or the hand would feel the delay.
      const before = this.under;
      this.under = done.then(() => {
        const now = performance.now(), ms = (this.took = now - Math.max(this.ready, began));
        this.ready = now;
        if (!(o.adapt ?? true)) return;
        this.scales.tick(ms, o.fps, STEPS.findLastIndex((x) => x.light <= quality.scale), fixed);
        // As coarse as it gets and still too slow.
        if (!only && this.scales.late > PATIENCE && alike(scene) && now - this.started < EARLY) { this.tooSlow.add(name); this.scales.late = 0; }
      });
      await before;
      return { ...r, ms: this.took };
    }
    if (!refine || this.done || this.samples >= most) return result(null, this.waits !== null);
    if (!resting || o.busy) return result(null, true);

    const { tracer, post } = engine;
    if (this.samples === 0 || engine.tracerOwner !== this) { await engine.check(cooked, false, true); tracer.reset(W, H); engine.tracerOwner = this; this.samples = 0; }
    await tracer.sample(view, { seed: 1, ...(o.knob !== undefined ? { knob: o.knob } : {}) });
    const n = (this.samples = tracer.samples), last = n >= most;
    // The picture before stays up until this one is better than it.
    if (n === 8 && (only || quality.traced)) tracer.warm();
    if (n < 8 || (n > 32 && n % 8 !== 0 && !last)) return result(null, true);
    await post.resolve(W, H, tracer.accum!, tracer.guide!, n, 2.5, false, tracer.lens);
    const texture = await finish();
    this.kind = 'trace';
    if (CHECKS.includes(n)) { const share = await this.settled.changed(texture); this.done = n > CHECKS[0] && share < STILL; }
    return result(texture, !this.done && !last);
  }

  /** One picture that goes on from the ones before. */
  private async trace(cooked: CookedScene, view: FrameView, o: LiveOptions, limit: number): Promise<GPUTexture> {
    const { engine, filter } = this, { tracer, post } = engine, step = STEPS[this.scales.at], scale = Math.min(Math.max(step.light, LEAST / view.width), Math.max(limit, LEAST / view.width), 1), w = Math.max(32, Math.round(view.width * scale)), h = Math.ceil((w * view.height) / view.width);
    const now = sightOf(cooked.document.name, view), { follows, dt } = goesOn(this.last, now, cooked.document.loop && o.playing ? cooked.document.duration : 0);
    this.last = now;
    if (!follows) { filter.forget(); tracer.forget(); this.index = 0; this.paths = 0; }
    await engine.check(cooked, false, true);
    const has = tracer.begin(w, h), i = this.index++, turn = (i % Math.min(64, Math.ceil(8 / (scale * scale)))) + 1, jitter = [halton(turn, 2) - 0.5, halton(turn, 3) - 0.5] as const;
    const small = { ...view, width: w, height: h }, count = follows ? 1 : FIRST;
    for (let k = 0; k < count; k++) await tracer.sample(small, { seed: 1, live: { jitter, index: this.paths++, dt, sparse: step.sparse && follows, few: step.few }, ...(o.knob !== undefined ? { knob: o.knob } : {}) });
    // Outlines and patterns come at the full size of their own. Only the light is traced small.
    let edges: LiveInput['edges'];
    const size = this.edges ?? (step.edges && Math.min(1, Math.max(step.edges, OUTLINE / view.width)));
    if (size > scale) {
      const k = (i % 16) + 1, place = [halton(k, 2) - 0.5, halton(k, 3) - 0.5] as const, ew = Math.round(view.width * size), eh = Math.ceil((ew * view.height) / view.width);
      edges = { buffer: tracer.outline({ ...view, width: ew, height: eh }, place, dt, o.knob), width: ew, height: eh, jitter: place };
    }
    await filter.draw({ accum: tracer.accum!, guide: tracer.guide!, width: w, height: h, samples: count, jitter, camera: tracer.camera!, ...has, ...(edges ? { edges } : {}) }, post.target(view.width, view.height));
    return post.finish(cooked.document.grade, 1);
  }

  dispose(): void { this.filter.dispose(); this.settled.dispose(); }
}
