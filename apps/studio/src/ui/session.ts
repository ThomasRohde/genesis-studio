import { GenesisError, resolveParams, toDiagnostics, sampleTrack, type AnyGenerator, type Diagnostic, type ParamDef, type ParamTrack, type ParamValue, type SceneDocument, type SceneEdit, type SceneNode, type Shot } from '@genesis/sdk';
import type { CookedScene, Engine } from '@genesis/runtime';
import type { RpcResult } from '@genesis/agent';
import { LOOKS, type FrameView, type Look } from '@genesis/render';
import { findScene } from '../scenes.ts';
import { GuideLook, TRACED_LOOKS } from './guides.ts';
import { Profiler } from './profiler.ts';
import { fly, freeFrom, orbitParams, poseOf, type FreeCamera } from './view.ts';

export interface Frame { w: number; h: number }
export interface Readout { fps: number; ms: number; samples: number; refining: boolean }
export const FORMATS = { '16:9': 16 / 9, '2.39:1': 2.39, '1:1': 1, '4:5': 0.8, '9:16': 9 / 16 } as const;
const MAX_SAMPLES = 1024;
/** Enough for smooth edges in the looks that come from the path tracer. */
const GUIDE_SAMPLES = 12;
export type DockName = 'film' | 'curves' | 'source' | 'performance';

/** State of one studio window: what is selected, where time stands, and the loop that draws. The scene itself lives in the engine. */
export class Session {
  readonly engine: Engine;
  readonly token: string;
  time = 0;
  playing = false;
  refine = true;
  format: keyof typeof FORMATS = '16:9';
  /** Null follows the edit: the shot that covers the time. */
  shot: string | null = null;
  selected: string | null = null;
  presenting = false;
  dock: DockName = 'film';
  look: Look = 'picture';
  /** Set while the person looks around on their own. The shots stay as they are. */
  free: FreeCamera | null = null;
  guides = false;
  readonly profiler: Profiler;
  /** Keys held down to fly: w a s d q e. */
  readonly held = new Set<string>();
  problems: readonly Diagnostic[] = [];
  readout: Readout = { fps: 0, ms: 0, samples: 0, refining: false };
  cooked: CookedScene | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly tickers = new Set<() => void>();
  private context: GPUCanvasContext | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private blit: GPURenderPipeline | null = null;
  private guideLook: GuideLook | null = null;
  private drawn = '';
  private touched = 0;
  /** Share of the full resolution while playing. It follows the measured time per frame. */
  private speed = 1;
  private last = 0;
  private alive = true;

  constructor(engine: Engine, token: string) {
    this.engine = engine; this.token = token; this.profiler = new Profiler(engine.gpu.device);
    this.selected = this.document.nodes[0]?.id ?? null;
    engine.subscribe(() => {
      this.touched = performance.now();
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
  set(patch: Partial<Pick<Session, 'playing' | 'refine' | 'format' | 'shot' | 'selected' | 'presenting' | 'dock' | 'look' | 'free' | 'guides'>>): void {
    Object.assign(this, patch);
    if (this.dock === 'performance') this.profiler.start(); else this.profiler.stop();
    if (!this.free) this.held.clear();
    this.touched = performance.now(); this.changed();
  }

  // ---------------------------------------------------------------- document
  edit(edits: SceneEdit[], label?: string): boolean {
    try { this.engine.edit(edits, 'you', label); this.problems = []; return true; } catch (e) { this.problems = toDiagnostics(e); this.changed(); return false; }
  }
  open(name: string): void { this.engine.open(findScene(name)); localStorage.setItem('genesis.scene', name); this.set({ selected: this.document.nodes[0]?.id ?? null, shot: null, playing: false, free: null }); this.seek(0); }
  generatorOf(n: SceneNode): AnyGenerator { return this.engine.registry.resolve(n.generator); }
  valueOf(n: SceneNode, param: string): ParamValue {
    const track = this.document.tracks?.find((t) => t.node === n.id && t.param === param);
    return track ? sampleTrack(track, this.time) : (resolveParams(this.generatorOf(n).params, n.params ?? {}).values as Record<string, ParamValue>)[param];
  }
  /** Sets a value, or the key at the playhead when the parameter is animated. */
  setParam(n: SceneNode, param: string, value: ParamValue): boolean { return this.setParams(n, { [param]: value }); }
  /** Several values as one step in the history. */
  setParams(n: SceneNode, values: Readonly<Record<string, ParamValue>>, label?: string): boolean {
    return this.edit(Object.entries(values).map(([param, value]): SceneEdit => {
      const track = this.document.tracks?.find((t) => t.node === n.id && t.param === param);
      return track ? { op: 'set-track', value: { ...track, keys: this.withKey(track.keys, value) } } : { op: 'set-param', node: n.id, param, value };
    }), label);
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
    const base = g.id.split('.').at(-1)!, taken = new Set(this.document.nodes.map((n) => n.id));
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
    const scene = Object.entries(g.outputs).find(([, o]) => o.type === 'scene');
    const edits: SceneEdit[] = [{ op: 'add-node', value: { id, generator: `${g.id}@${g.version.split('.')[0]}`, label: g.title } }];
    if (scene) edits.push({ op: 'set-output', value: [...this.document.output, { node: id, output: scene[0] }] });
    if (this.edit(edits, `Add ${g.title}`)) this.set({ selected: id });
  }

  // ---------------------------------------------------------------- time
  seek(t: number): void { const d = this.document.duration; this.time = this.document.loop ? ((t % d) + d) % d : Math.min(d - this.frameStep, Math.max(0, t)); this.touched = performance.now(); if (!this.playing) this.changed(); }
  step(frames: number): void { this.set({ playing: false }); this.seek(this.snapped + frames * this.frameStep); }
  get activeShot(): Shot { const d = this.document; return d.shots.find((s) => s.id === this.shot) ?? d.shots.find((s) => this.time >= s.start && this.time < s.end) ?? d.shots[0]; }
  /** The camera node behind the picture, when it is an orbit camera that the pointer can drive. */
  get orbit(): SceneNode | null { const n = this.document.nodes.find((x) => x.id === this.activeShot?.camera.node); return n && n.generator.startsWith('camera.orbit') ? n : null; }

  // ---------------------------------------------------------------- looking around
  /** Changes many times a second, so it redraws the picture and leaves the panels alone. */
  steer(f: (c: FreeCamera) => FreeCamera): void {
    if (!this.free) { this.lookAround(); if (!this.free) return; }
    this.free = f(this.free!); this.touched = performance.now();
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
  get looks(): readonly Look[] { return this.tracedOnly ? TRACED_LOOKS : LOOKS; }

  // ---------------------------------------------------------------- picture
  attach(canvas: HTMLCanvasElement): () => void {
    this.canvas = canvas;
    this.context = canvas.getContext('webgpu')!;
    const device = this.engine.gpu.device, format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ label: 'present', code: `
@group(0) @binding(0) var picture: texture_2d<f32>; @group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(picture, smp, v.uv); }` });
    this.blit = device.createRenderPipeline({ label: 'present', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    const guideLook = this.guideLook = new GuideLook(device, format);
    this.alive = true;
    void this.loop();
    return () => { this.alive = false; this.profiler.stop(); guideLook.dispose(); };
  }
  private present(texture: GPUTexture): void {
    if (!this.context || !this.blit) return;
    const device = this.engine.gpu.device, e = device.createCommandEncoder();
    const p = e.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(this.blit);
    p.setBindGroup(0, device.createBindGroup({ layout: this.blit.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }) }] }));
    p.draw(3); p.end();
    device.queue.submit([e.finish()]);
  }
  private async loop(): Promise<void> {
    while (this.alive) {
      const now = await new Promise<number>((r) => requestAnimationFrame(r));
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.playing) this.time = (this.time + dt) % this.document.duration;
      if (this.free && this.held.size) {
        const h = this.held, way = (plus: string, minus: string): number => (Number(h.has(plus)) - Number(h.has(minus))) * dt * 0.6;
        this.steer((c) => fly(c, way('d', 'a'), way('e', 'q'), way('w', 's')));
      }
      try { await this.engine.exclusive(() => this.draw(dt)); } catch (e) {
        const found = toDiagnostics(e);
        if (JSON.stringify(found) !== JSON.stringify(this.problems)) { this.problems = found; this.changed(); }
        await new Promise((r) => setTimeout(r, 250));
      }
      for (const f of this.tickers) f();
    }
  }
  private slow = 0;
  /** Steps the resolution down when frames keep missing the scene's rate, and up again when there is ample room. */
  private pace(ms: number): void {
    const budget = 1000 / this.document.fps, steps = [0.5, 0.625, 0.75, 1], at = steps.indexOf(this.speed);
    this.slow = ms > budget * 0.75 ? Math.max(1, this.slow + 1) : ms < budget * 0.3 ? Math.min(-1, this.slow - 1) : 0;
    if (this.slow > 6 && at > 0) { this.speed = steps[at - 1]; this.slow = 0; } else if (this.slow < -48 && at < steps.length - 1) { this.speed = steps[at + 1]; this.slow = 0; }
  }
  private async draw(dt: number): Promise<void> {
    const c = this.canvas!;
    // A multiple of 8 fits the compute workgroups, and 1920 is plenty for a window.
    const scale = Math.min(devicePixelRatio, 1920 / Math.max(1, c.clientWidth)) * (this.playing ? this.speed : 1), w = Math.max(64, Math.round((c.clientWidth * scale) / 8) * 8), h = Math.max(64, Math.round((c.clientHeight * scale) / 8) * 8);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const time = this.playing ? this.time : this.snapped, began = performance.now();
    this.profiler.begin();
    const cooked = await this.engine.cook(time);
    if (cooked !== this.cooked) {
      this.cooked = cooked;
      const notes = [...cooked.diagnostics];
      if (!this.looks.includes(this.look)) this.look = 'picture';
      if (JSON.stringify(notes) !== JSON.stringify(this.problems)) { this.problems = notes; this.changed(); }
    }
    const afterCook = performance.now(), moved = await this.engine.advance(time), afterSteps = performance.now();
    const { free, look } = this, shot = this.engine.view(cooked, { time, width: w, height: h, shot: this.activeShot.id });
    const view: FrameView = { ...shot, look, ...(free ? { camera: () => poseOf(free) } : {}) };
    const cost = (kind: 'preview' | 'trace'): void => this.profiler.end({ kind, cook: afterCook - began, simulate: afterSteps - afterCook, draw: performance.now() - afterSteps });
    const key = `${cooked.revision}|${time}|${this.activeShot.id}|${w}x${h}|${this.refine}|${look}|${free ? JSON.stringify(free) : ''}`;
    const fresh = key !== this.drawn || moved || this.playing;
    if (look !== 'picture' && this.tracedOnly) { if (await this.drawGuides(view, cooked, fresh)) { this.drawn = key; cost('trace'); } return; }
    if (fresh) {
      this.present(await this.engine.preview(view));
      await this.engine.gpu.device.queue.onSubmittedWorkDone();
      const ms = performance.now() - began;
      this.readout = { fps: this.playing ? this.readout.fps * 0.9 + 0.1 / Math.max(dt, 1e-3) : 0, ms, samples: 0, refining: false };
      this.drawn = key;
      cost('preview');
      if (this.playing) this.pace(ms);
      return;
    }
    const resting = !this.playing && performance.now() - this.touched > 300;
    if (!this.refine || look !== 'picture' || !resting || this.readout.samples >= MAX_SAMPLES) return;
    const { tracer, post } = this.engine;
    if (this.readout.samples === 0 || this.engine.tracerOwner !== this) { await this.engine.check(cooked); tracer.reset(w, h); this.engine.tracerOwner = this; }
    const traced = performance.now();
    await tracer.sample(view, { seed: 1 });
    const n = tracer.samples;
    // The preview stays up until the traced picture is better than it.
    if (n >= 6 && (n < 32 || n % 4 === 0)) { await post.resolve(w, h, tracer.accum!, tracer.guide!, n, 2.5); this.present(await post.finish(cooked.document.grade, 1)); }
    this.readout = { fps: 0, ms: performance.now() - traced, samples: n, refining: true };
    cost('trace');
  }
  /** Returns false when there was nothing left to do. */
  private async drawGuides(view: FrameView, cooked: CookedScene, fresh: boolean): Promise<boolean> {
    const { tracer } = this.engine;
    if (!fresh && this.engine.tracerOwner === this && tracer.samples >= GUIDE_SAMPLES) return false;
    if (fresh || this.engine.tracerOwner !== this) { await this.engine.check(cooked); tracer.reset(view.width, view.height); this.engine.tracerOwner = this; }
    const began = performance.now(), pose = view.camera(view.time), d = [0, 1, 2].map((i) => pose.position[i] - pose.target[i]), focus = Math.hypot(...d);
    // The guides belong to the first surface, so deeper paths would be wasted.
    await tracer.sample(view, { seed: 1, maxBounces: 1 });
    if (this.context && this.guideLook) this.guideLook.draw({ guide: tracer.guide!, width: view.width, height: view.height, samples: tracer.samples, look: LOOKS.indexOf(view.look ?? 'picture'), focus, eye: d.map((x) => x / focus) as [number, number, number] }, this.context.getCurrentTexture().createView());
    this.readout = { fps: 0, ms: performance.now() - began, samples: 0, refining: false };
    return true;
  }

  // ---------------------------------------------------------------- host
  async call<T>(method: string, params: unknown): Promise<T> {
    if (!this.token) throw new GenesisError({ severity: 'error', code: 'host.none', message: 'this window has no render host', hint: 'open the studio with: pnpm genesis studio.open' });
    const r = await fetch('/genesis/rpc', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}` }, body: JSON.stringify({ method, params }) });
    const reply = (await r.json()) as RpcResult;
    if (!reply.ok) throw new GenesisError(reply.diagnostics as never);
    return reply.result as T;
  }
}

export const labelOf = (name: string, d: ParamDef): string => d.label ?? name.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c: string) => ` ${c.toLowerCase()}`);
