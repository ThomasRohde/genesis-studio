import { GenesisError, invertAffine, type AreaLight, type ImplicitShape, type InstanceSet, type Material, type Medium, type SceneValue, type SurfaceProgram, type TracedShape } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { buildBlas, BvhBuilder, graft, joinRoots, NODE_FLOATS, type Blas, type Bvh } from './bvh.ts';
import { cameraBasis, lightFrame, surroundingsAt, type CameraBasis, type FrameView } from './frame.ts';
import { mapFlags, mapped, MapStore, trianglePlaces, type Atlas } from './maps.ts';
import { LightTracer } from './lighttracer.ts';
export { lightFrame };
import { DEFAULT_ENVIRONMENT, FROSTED, INST_ROWS, matRows, edgesWgsl, pathTracerWgsl, tracedBuffers } from './pathtracer.wgsl.ts';
import { unlitOf } from './unlit.ts';

export interface PathTracerStats {
  readonly triangles: number; readonly uniqueMeshes: number; readonly instances: number; readonly lights: number;
  readonly samples: number; readonly topLevelMs: number; /** Depth of the tree over the instances. */ readonly topLevels: number; readonly msPerSample: number; readonly blasMs: number;
}
export interface TraceOptions { readonly maxBounces?: number; readonly clampIndirect?: number; readonly seed?: number;
  /** Samples that share one moment of the shutter. More is faster, and fewer moments blur motion less smoothly. */
  readonly hold?: number;
  /** Value of `frame.knob`, for the studio's editor alone. Reset the picture when it changes. */
  readonly knob?: number;
  /** One sample of a moving picture. Only after `prepare(scene, live)` and `begin`. */
  readonly live?: LiveSample }
export interface LiveSample {
  /** Where all pixels are sampled, from the middle of the pixel. */ readonly jitter: readonly [number, number];
  /** Number of the sample since the scene began to move. */ readonly index: number;
  /** Seconds since the picture before. */ readonly dt: number;
  /** Follows light beyond the first surface in half of the pixels, and in the other half in the next picture. */ readonly sparse?: boolean;
  /** Together with `sparse`: only half of the paths for mirrors and glass too. */ readonly few?: boolean;
}

const UNIFORM_STRIDE = 256;
const MAX_TILES = 64;
const FRAME_BYTES = 144, LIVE_BYTES = 176;
/** Storage buffers that the kernel binds for itself, out of the limit per shader stage. */
const OWN_STORAGE_BUFFERS = 5, MAP_STORAGE_BUFFERS = 2;
const radicalInverse = (i: number): number => { let r = 0, f = 0.5, n = i; while (n > 0) { r += f * (n & 1); n >>= 1; f /= 2; } return r; };

/** Collects the distinct surface programs of a scene, in a stable order. */
export function programsOf(scene: SceneValue): SurfaceProgram[] {
  const found = new Map<string, SurfaceProgram>();
  for (const set of scene.instances) {
    const q = set.material.finish?.program;
    if (!q) continue;
    const before = found.get(q.id);
    if (before && before.wgsl !== q.wgsl) throw new Error(`two different surface programs share the id "${q.id}"`);
    found.set(q.id, q);
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Distinct implicit shapes of a scene, in a stable order. */
export function implicitsOf(scene: SceneValue): SurfaceProgram[] {
  const found = new Map<string, SurfaceProgram>();
  for (const { shape } of scene.instances) {
    if (shape.kind !== 'implicit') continue;
    const before = found.get(shape.program.id);
    if (before && before.wgsl !== shape.program.wgsl) throw new Error(`two different implicit shapes share the id "${shape.program.id}"`);
    found.set(shape.program.id, shape.program);
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

/**
 * One traced shape for each program of a scene, in a stable order. Buffers are named after the program, so shapes with buffers need an id each.
 * Shapes without any may share a program: their box, `a` and `b` lie in the table of the kernel, one row for each shape.
 */
export function tracedOf(scene: SceneValue): TracedShape[] {
  const found = new Map<string, TracedShape>();
  for (const { shape } of scene.instances) {
    if (shape.kind !== 'traced') continue;
    const before = found.get(shape.program.id);
    const shares = before && before.storage.length + shape.storage.length === 0 && before.program.wgsl === shape.program.wgsl && before.volume === shape.volume && before.moves === shape.moves;
    if (before && before !== shape && !shares) throw new GenesisError({ severity: 'error', code: 'shape.traced-id', message: `two different traced shapes share the id "${shape.program.id}"`, hint: 'their buffers are named after the id, so derive it from context.random.seed' });
    if (!before) found.set(shape.program.id, shape);
  }
  return [...found.values()].sort((a, b) => (a.program.id < b.program.id ? -1 : 1));
}

/** A crowd is a fixed set of at least this many instances. Scenes with enough of them in crowds sort these only once. */
const CROWD = 64, CROWDED = 1024;
/** Entries that the shader keeps for the top level, see trace(). It would drop a branch without a word when they run out. */
const TOP_LEVELS = 32;

/** Progressive WGSL path tracer. The scene is posed anew for every sample, so motion blur is exact for any motion. */
export class PathTracer {
  private readonly gpu: Gpu;
  private readonly plainLayout: GPUBindGroupLayout;
  private layout: GPUBindGroupLayout;
  /** Images of materials, for scenes that have any. */
  private readonly maps: MapStore;
  private mapLayout: GPUBindGroupLayout | null = null;
  private atlas: Atlas | null = null;
  private tracedLayout: GPUBindGroupLayout | null = null;
  private traced: TracedShape[] = [];
  private tracedBind: GPUBindGroup | null = null;
  private tracedBuffers: readonly GPUBuffer[] = [];
  private readonly uniforms: GPUBuffer;
  private pipeline: GPUComputePipeline | null = null;
  private static readonly blasCache = new WeakMap<object, Blas>();
  private readonly tlasBuilder = new BvhBuilder();

  private scene: SceneValue | null = null;
  private static_: { live: boolean; /** The tree over the instances, then those of the meshes. */ nodes: GPUBuffer; tris: GPUBuffer; /** Instances, materials and lights. */ table: GPUBuffer; places?: GPUBuffer } | null = null;
  /** Rows of the table where materials and lights begin. */
  private matsAt = 0;
  private lightsAt = 0;
  private sets: { set: InstanceSet; first: number; root: number; box: Float32Array; material: number; flags: number }[] = [];
  private count = 0;
  /** The meshes on the GPU, in their order there. */
  private models: Blas[] = [];
  private world = new Float32Array(0);
  private boxes = new Float32Array(0);
  private instData = new Float32Array(0);
  private instBits = new Uint32Array(0);
  private bind: GPUBindGroup | null = null;
  /** Finds the first surfaces at the full size of a moving picture. */
  private outlines: GPUComputePipeline | null = null;
  private edges: { width: number; height: number; buffer: GPUBuffer } | null = null;

  /** Follows the light of beams. Made for the first scene that has any. */
  private photons: LightTracer | null = null;
  private lit = false;
  private transparent = false;
  private live = false;
  /** Compiles the kernel for moving pictures of this scene while the picture stands still. It can take many seconds, and whoever presses play should not wait for it. */
  warm: () => void = () => undefined;
  /** A live scene has shapes that rays meet by chance. */
  private volumes = false;
  private glowLayout: GPUBindGroupLayout | null = null;
  private glowBind: GPUBindGroup | null = null;
  private glowUniform: GPUBuffer | null = null;

  accum: GPUBuffer | null = null;
  guide: GPUBuffer | null = null;
  width = 0;
  height = 0;
  samples = 0;
  private rowsPerTile = 0;
  private stats_ = { triangles: 0, uniqueMeshes: 0, topLevelMs: 0, topLevels: 0, msPerSample: 0, blasMs: 0 };

  constructor(gpu: Gpu, maps = new MapStore(gpu)) {
    this.gpu = gpu; this.maps = maps;
    this.layout = this.plainLayout = this.ownLayout([]);
    this.uniforms = gpu.buffer('pt uniforms', UNIFORM_STRIDE * MAX_TILES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  }

  private ownLayout(more: readonly number[]): GPUBindGroupLayout {
    const entry = (binding: number, type: GPUBufferBindingType, dynamic = false): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type, hasDynamicOffset: dynamic } });
    return this.gpu.device.createBindGroupLayout({ label: 'pathtracer', entries: [entry(0, 'uniform', true), ...[1, 2, 3].map((b) => entry(b, 'read-only-storage')), entry(4, 'storage'), entry(5, 'storage'), ...more.map((b) => entry(b, 'read-only-storage'))] });
  }

  get stats(): PathTracerStats { return { ...this.stats_, instances: this.count, lights: this.scene?.lights.length ?? 0, samples: this.samples }; }

  /**
   * Compiles shaders and uploads everything that does not move. Unchanged scenes return at once. `transparent` leaves out what camera
   * rays see of the environment and records how much of each pixel is covered. `live` can also draw moving pictures, see `begin`.
   */
  async prepare(scene: SceneValue, transparent = false, live = false): Promise<void> {
    if (scene === this.scene && this.static_ && transparent === this.transparent && live === this.live) return;
    // Old and new images do not always fit together. Without the old ones nothing can be drawn until a scene is prepared, which also holds if this one fails.
    const next = this.atlas && this.maps.plan(scene);
    if (this.atlas && next && next.key !== this.atlas.key && this.atlas.buffer.size + next.bytes > this.maps.room) { this.releaseScene(); this.atlas.release(); this.atlas = null; this.scene = null; this.bind = null; }
    const atlas = await this.maps.take(scene);
    try { await this.build(scene, transparent, atlas, live); } catch (e) { atlas?.release(); throw e; }
    this.atlas?.release(); this.atlas = atlas;
  }
  /** Compiles what `prepare` will need, while something else draws. A scene with images waits for its turn, because its kernel depends on them. */
  async compile(scene: SceneValue, transparent = false, live = false): Promise<void> {
    if (this.maps.plan(scene)) return;
    const k = this.kernels(scene, transparent, null);
    await Promise.all([k.kernel(live), live ? k.outlines() : null, k.lit ? (this.photons ??= new LightTracer(this.gpu)).compile(scene, k.own, k.tracedLayout, k.parts) : null]);
  }
  /** The kernels of a scene and how they are bound. */
  private kernels(scene: SceneValue, transparent: boolean, atlas: Atlas | null) {
    const programs = programsOf(scene), implicits = implicitsOf(scene), traced = tracedOf(scene);
    const external = tracedBuffers(traced).length, limit = this.gpu.device.limits.maxStorageBuffersPerShaderStage, OWN = OWN_STORAGE_BUFFERS + (atlas ? MAP_STORAGE_BUFFERS : 0);
    const own = atlas ? (this.mapLayout ??= this.ownLayout([6, 7])) : this.plainLayout, flagsOf = (s: InstanceSet): number => (mapped(s) ? mapFlags(s.material, atlas) : 0), holes = scene.instances.some((s) => (flagsOf(s) & 64) !== 0);
    const environment = scene.environment ?? DEFAULT_ENVIRONMENT, lit = (scene.beams?.length ?? 0) > 0, glow = lit && scene.medium !== undefined && scene.beamRegion !== undefined;
    // The photon pass binds two buffers beside those of the scene.
    const need = OWN + external + (lit ? 2 : 0);
    if (need > limit) throw new GenesisError({ severity: 'error', code: 'gpu.limit', message: `this scene needs ${need} storage buffers at once${external ? ` (${external} for its traced shapes)` : ''}, and this graphics card allows ${limit}`, hint: external ? 'it needs a stronger card, or fewer traced shapes' : 'it needs a stronger card, or a scene without images and beams' });
    let layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own] }), tracedLayout: GPUBindGroupLayout | null = null;
    if (external > 0) {
      tracedLayout = this.gpu.device.createBindGroupLayout({ label: 'traced shapes', entries: Array.from({ length: external }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' as const } })) });
      layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own, tracedLayout] });
    }
    let glowLayout: GPUBindGroupLayout | null = null;
    if (glow) {
      const at = (binding: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
      glowLayout = this.gpu.device.createBindGroupLayout({ label: 'beam region', entries: [at(0, 'uniform'), at(1, 'read-only-storage')] });
      layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own, tracedLayout ?? this.gpu.device.createBindGroupLayout({ label: 'no traced shapes', entries: [] }), glowLayout] });
    }
    const sheets = scene.instances.some((s) => sheetOf(s.material) !== 0);
    const optics = scene.instances.some((s) => opticOf(s.material) !== 0), frosted = !optics && scene.instances.some((s) => (s.material.transmission ?? 0) > 0.5 && s.material.roughness >= FROSTED);
    const kernel = (live: boolean): Promise<GPUComputePipeline> => this.gpu.compute('pathtracer', pathTracerWgsl(programs, environment, implicits, traced, scene.medium, { optics, frosted, glow, beams: lit, transparent, unlit: scene.instances.some((s) => unlitOf(s.material)), sheets, mirrors: scene.instances.some((s) => s.material.mirrors), maps: atlas !== null, holes, live, volumes: live && traced.some((s) => s.volume) }), layout);
    // It binds nothing of the beams.
    const edges = this.gpu.device.createPipelineLayout({ bindGroupLayouts: tracedLayout ? [own, tracedLayout] : [own] });
    const outlines = (): Promise<GPUComputePipeline> => this.gpu.compute('outlines', edgesWgsl(programs, environment, implicits, traced, scene.medium, { optics, unlit: scene.instances.some((s) => unlitOf(s.material)), sheets, mirrors: scene.instances.some((s) => s.material.mirrors), maps: atlas !== null, holes, volumes: traced.some((s) => s.volume) }), edges);
    return { programs, implicits, traced, flagsOf, own, tracedLayout, glowLayout, lit, kernel, outlines, parts: { programs, environment, implicits, traced, maps: atlas !== null, holes } };
  }
  private async build(scene: SceneValue, transparent: boolean, atlas: Atlas | null, live: boolean): Promise<void> {
    const { programs, implicits, traced, flagsOf, own, tracedLayout, glowLayout, lit, kernel, outlines, parts } = this.kernels(scene, transparent, atlas);
    if (lit) await (this.photons ??= new LightTracer(this.gpu)).prepare(scene, own, tracedLayout, parts);
    this.glowLayout = glowLayout; this.glowBind = null;
    [this.pipeline, this.outlines] = await Promise.all([kernel(live), live ? outlines() : null]);
    this.warm = () => void Promise.all([kernel(true), outlines()]).catch(() => undefined);   // whoever needs it hears of the fault
    this.layout = own;
    this.lit = lit; this.transparent = transparent; this.live = live; this.volumes = live && traced.some((s) => s.volume); this.posedAt = NaN;
    this.tracedLayout = tracedLayout; this.traced = traced; this.tracedBind = null;
    const began = performance.now();

    const was = { sets: this.sets, count: this.count, live: this.static_?.live === live };
    const meshes = new Map<string, { blas: Blas; root: number; triBase: number }>(), pictured = scene.instances.filter((s) => flagsOf(s) !== 0), places: Float32Array<ArrayBuffer>[] = [];
    // The tree over the instances goes in front of those of the meshes and gets its place here. It is filled when the instances are placed.
    const top = scene.instances.reduce((n, s) => n + s.count, 0) + 2;
    let nodes = top, tris = 0;
    // Meshes that show images come first. The kernel finds the places of a triangle by its number.
    for (const { shape } of pictured.length ? [...pictured, ...scene.instances] : scene.instances) {
      if (shape.kind !== 'mesh' || meshes.has(shape.key)) continue;
      let blas = PathTracer.blasCache.get(shape);
      if (!blas) {   // a lamp whose brightness follows a track is made again for every picture, with the same model, and the key follows the content
        const old = live ? was.sets.find(({ set }) => set.shape.kind === 'mesh' && set.shape.key === shape.key)?.set.shape : undefined;
        PathTracer.blasCache.set(shape, (blas = (old && PathTracer.blasCache.get(old)) || buildBlas(shape)));
      }
      meshes.set(shape.key, { blas, root: nodes, triBase: tris });
      if (shape.uvs && pictured.some((s) => s.shape === shape)) places.push(trianglePlaces(shape.uvs, shape.indices, blas.order!));
      nodes += blas.nodeCount; tris += blas.triangleCount;
    }
    if (tris >= 1 << 24) throw new Error(`${tris} unique triangles exceed the 16.7 million that a leaf can address`);
    // A clock that turns the sun makes a new scene for every picture. The models in it are the same, and they can be tens of megabytes.
    const models = [...meshes.values()].map((m) => m.blas), same = this.static_ !== null && !atlas && !this.static_.places && models.length === this.models.length && was.count + 2 === top && models.every((m, i) => m === this.models[i]);

    const slots = new Map(programs.map((q, i) => [q.id, i + 1]));
    const materials: Material[] = [];
    this.sets = [];
    this.count = 0;
    for (const { material } of scene.instances) if (!materials.includes(material)) materials.push(material);
    const shapes = scene.instances.map((s) => s.shape).filter((s, i, all): s is ImplicitShape | TracedShape => (s.kind === 'implicit' || s.kind === 'traced') && all.indexOf(s) === i);
    for (const set of scene.instances) {
      if (set.count === 0) continue;
      const material = materials.indexOf(set.material), { shape } = set;
      const mesh = set.shape.kind === 'mesh' ? meshes.get(set.shape.key) : undefined;
      const boxed = shape.kind === 'implicit' || shape.kind === 'traced';
      this.sets.push({ set, first: this.count, root: boxed ? materials.length + shapes.indexOf(shape) : (mesh?.root ?? 0), box: boxed ? new Float32Array([...shape.min, ...shape.max]) : (mesh?.blas.box ?? new Float32Array([-1, -1, -1, 1, 1, 1])), material, flags: (shape.kind === 'sphere' ? 1 : shape.kind === 'implicit' ? 4 : shape.kind === 'traced' ? 8 : 0) | ((set.material.transmission ?? 0) > 0.5 ? 2 : 0) | (unlitOf(set.material) ? 16 : 0) | (set.material.mirrors ? 2048 : 0) | (shape.kind === 'mesh' ? sheetOf(set.material) : sheetOf(set.material) & 1024) | (shape.kind === 'traced' && shape.volume ? 128 : 0) | flagsOf(set) });
      this.count += set.count;
    }
    const g = this.gpu, mats = packMaterials(materials, slots, shapes, implicits, traced, scene.medium, atlas), lights = packLights(scene.lights), kept = this.static_;
    const crowds = this.sets.filter((s) => !s.set.dynamic && s.set.count >= CROWD), many = crowds.reduce((n, s) => n + s.set.count, 0);
    const crowded = many >= CROWDED && (this.count - many) * (live ? 2 : 8) <= many ? crowds : [];   // placing a picture must be quick when it plays
    const own4 = Math.max(1, this.count) * (live ? 8 : 4), lightRoom = Math.max(16 * 20, lights.length), rows = own4 + mats.length / 4 + lightRoom / 4;
    const settled = same && was.live && this.placed && crowded.length > 0 && was.sets.length === this.sets.length && kept!.table.size === rows * 16 && this.matsAt === own4 && this.lightsAt === own4 + mats.length / 4
      && this.sets.every((s, k) => { const o = was.sets[k]; return o.first === s.first && o.set.count === s.set.count && o.root === s.root && o.material === s.material && o.flags === s.flags && (o.set === s.set || !crowded.includes(s)); });
    this.crowds = crowded;
    if (settled) {   // the crowds stand where they stood
      for (const s of this.sets) if (!s.set.dynamic && !crowded.includes(s)) { s.set.sample(0, this.world, s.first * 12); this.enclose(s); }
      g.device.queue.writeBuffer(kept!.table, own4 * 16, joined([mats, lights]));
    } else {
      this.world = new Float32Array(this.count * 12);
      this.boxes = new Float32Array(this.count * 6);
      this.instData = new Float32Array(Math.max(1, this.count) * 16);
      this.instBits = new Uint32Array(this.instData.buffer);
      for (const s of this.sets) if (!s.set.dynamic) s.set.sample(0, this.world, s.first * 12);
      this.placed = false;
      if (crowded.length === 0) { this.crowdTree = null; this.topNodes = new Float32Array(0); }   // lets go of the last forest
      let trees = kept?.nodes, triangles = kept?.tris;
      if (same) g.free(kept!.table);
      else {
        const nodeData = new Float32Array(nodes * NODE_FLOATS), triData = new Float32Array(Math.max(1, tris) * 12);
        for (const m of meshes.values()) { graft(nodeData, m.root, m.blas, m.triBase); triData.set(m.blas.triangles, m.triBase * 12); }
        this.releaseScene();
        trees = g.storage('pt trees', nodeData); triangles = g.storage('pt triangles', triData);
      }
      // A live kernel also reads where each instance was before, which lies behind the instances.
      const table = new Float32Array(rows * 4); table.set(mats, own4 * 4); table.set(lights, own4 * 4 + mats.length);
      this.matsAt = own4; this.lightsAt = own4 + mats.length / 4; this.models = models;
      this.static_ = { live, nodes: trees!, tris: triangles!, table: g.storage('pt table', table), ...(atlas ? { places: g.storage('pt places on images', joined(places)) } : {}) };
    }
    this.scene = scene;
    this.bind = null;
    this.stats_ = { ...this.stats_, triangles: tris, uniqueMeshes: meshes.size, blasMs: performance.now() - began };
  }

  /** Focus distance, and the lens radius over the angle of a pixel. The denoiser derives the blur of each pixel from them. */
  lens: readonly [number, number] = [1, 0];
  /** The camera of the last sample. */
  camera: CameraBasis | null = null;
  /** Clears the picture. Call it whenever anything visible changes. */
  reset(width: number, height: number): void {
    const g = this.gpu;
    this.posedAt = NaN;
    const guideBytes = width * height * (this.lit ? 80 : this.scene?.medium ? 48 : 32);   // a medium adds one plane for the light it scatters, and beams two more
    if (width !== this.width || height !== this.height || !this.accum || this.guide?.size !== guideBytes) {
      g.free(this.accum, this.guide);
      this.accum = this.guide = null;   // the card may refuse the next ones
      this.accum = g.storage('pt accumulation', width * height * 16, GPUBufferUsage.COPY_SRC);
      this.guide = g.storage('pt guides', guideBytes, GPUBufferUsage.COPY_SRC);
      this.width = width; this.height = height;
      this.bind = null;
      this.rowsPerTile = Math.min(height, Math.max(8, Math.floor(65536 / width / 8) * 8)); // small probe, tuned from timing
    } else {
      const e = g.device.createCommandEncoder();
      e.clearBuffer(this.accum); e.clearBuffer(this.guide);
      g.device.queue.submit([e.finish()]);
    }
    this.samples = 0;
    if (this.lit) this.photons!.reset(width, height);
    this.glowBind = null;
  }
  /** Planes of the guides in front of those of a moving picture. */
  get planes(): number { return this.lit ? 5 : this.scene?.medium ? 3 : 2; }
  /** Like `reset`, for one picture of a scene in motion: the guides also hold where every surface was in the picture before. */
  begin(width: number, height: number): { planes: number; volumes: boolean } {
    if (!this.live) throw new Error('prepare the scene for moving pictures first');
    const g = this.gpu, px = width * height, planes = this.planes, bytes = px * 16 * (planes + (this.volumes ? 3 : 2));
    if (width !== this.width || height !== this.height || !this.accum || this.guide?.size !== bytes) {
      g.free(this.accum, this.guide); this.accum = this.guide = null;   // the card may refuse the next ones
      this.accum = g.storage('pt accumulation', px * 16, GPUBufferUsage.COPY_SRC); this.guide = g.storage('pt guides', bytes, GPUBufferUsage.COPY_SRC);
      this.width = width; this.height = height; this.bind = null;
    } else { const e = g.device.createCommandEncoder(); e.clearBuffer(this.accum); e.clearBuffer(this.guide); g.device.queue.submit([e.finish()]); }
    this.samples = 0;
    if (this.lit) this.photons!.reset(width, height);
    this.glowBind = null;
    return { planes, volumes: this.volumes };
  }

  /** Adds one sample per pixel. Work is cut into submissions short enough to stay clear of the Windows GPU timeout. */
  private posedAt = NaN;
  async sample(view: FrameView, options: TraceOptions = {}): Promise<void> {
    const { static_: s, pipeline, accum, guide, scene } = this;
    if (!s || !pipeline || !accum || !guide || !scene) throw new Error('prepare() and reset() must run before sample()');
    const device = this.gpu.device;
    // Golden-ratio-free stratification: any prefix of samples covers the shutter evenly.
    const { live } = options, t = view.time + view.shutter * (live ? 0.5 : radicalInverse(Math.floor(this.samples / Math.max(1, options.hold ?? 1)) + 1));
    // Placing thousands of parts costs as much as a small picture, so it happens only when they moved.
    const at = this.sets.some((x) => x.set.dynamic) ? t : 0;
    if (at !== this.posedAt || (live && this.moving && this.samples === 0)) {
      const began = performance.now();
      this.pose(t, live !== undefined);
      this.posedAt = at;
      this.stats_.topLevelMs = performance.now() - began;
    }

    this.bind ??= device.createBindGroup({ label: 'pathtracer', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.uniforms, size: this.live ? LIVE_BYTES : FRAME_BYTES } }, ...[s.nodes, s.tris, s.table, accum, guide, ...(this.atlas && s.places ? [this.atlas.buffer, s.places] : [])].map((buffer, i) => ({ binding: i + 1, resource: { buffer } }))] });
    this.bindTraced();
    const cam = cameraBasis(view.camera(t), this.width, view.metresPerUnit);
    this.lens = [cam.focus, cam.lensRadius / cam.pixelAngle]; this.camera = cam;
    // A moving picture is small, and its cost is known from the one before. Waiting for each part would take longer than drawing it.
    const rows = live ? Math.ceil(this.height / 16) * 8 : Math.max(this.rowsPerTile, Math.ceil(this.height / MAX_TILES / 8) * 8);
    const tiles = Math.ceil(this.height / rows);
    const around = surroundingsAt(scene, t).flat(), data = new ArrayBuffer(UNIFORM_STRIDE * tiles), f = new Float32Array(data), u = new Uint32Array(data);
    for (let i = 0; i < tiles; i++) {
      const o = (i * UNIFORM_STRIDE) / 4;
      f.set(cam.position, o); u[o + 3] = this.samples;
      f.set(cam.right, o + 4); u[o + 7] = scene.lights.length;
      f.set(cam.up, o + 8); u[o + 11] = options.maxBounces ?? 7;
      f.set(cam.forward, o + 12); u[o + 15] = options.seed ?? 1;
      u.set([this.width, this.height, i * rows, Math.min(rows, this.height - i * rows)], o + 16);
      f.set([cam.lensRadius, cam.focus, options.clampIndirect ?? 6, cam.pixelAngle, t, options.knob ?? 0], o + 20);
      u[o + 26] = this.matsAt; u[o + 27] = this.lightsAt;
      f.set(around, o + 28);
      if (live) { u[o + 3] = live.index; f.set([...live.jitter, 1, live.sparse ? 1 + (live.few ? 1 : 0) : 0, live.dt, this.samples + 1], o + 36); }
    }
    device.queue.writeBuffer(this.uniforms, 0, data);
    // Photons go first, so that the path tracer finds their light in the grid. Pictures of data (one or no bounce) have none.
    if (this.lit && (options.maxBounces ?? 7) > 1) await this.photons!.sample({ bind: this.bind, traced: this.tracedBind, guide, width: this.width, height: this.height });
    this.bindGlow();
    const start = performance.now();
    for (let i = 0; i < tiles; i++) {
      const e = device.createCommandEncoder({ label: `pt tile ${i}` });
      const pass = e.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, this.bind, [i * UNIFORM_STRIDE]);
      if (this.tracedBind) pass.setBindGroup(1, this.tracedBind);
      if (this.glowBind) { if (!this.tracedBind) pass.setBindGroup(1, this.emptyBind()); pass.setBindGroup(2, this.glowBind); }
      pass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(Math.min(rows, this.height - i * rows) / 8));
      pass.end();
      device.queue.submit([e.finish()]);
    }
    if (live) { this.samples++; return; }
    await device.queue.onSubmittedWorkDone();
    const ms = performance.now() - start;
    this.stats_.msPerSample = this.samples === 0 ? ms : this.stats_.msPerSample * 0.8 + ms * 0.2;
    // Aim for about 100 ms per submission, and never more than double a step.
    const next = (rows * 100 * tiles) / Math.max(ms, 1);
    this.rowsPerTile = Math.min(this.height, Math.max(8, Math.floor(Math.min(next, rows * 2) / 8) * 8));
    this.samples++;
  }

  /** First surfaces of the picture that `sample` just placed, at a size of its own. `dt` is the time since the picture before. */
  outline(view: FrameView, jitter: readonly [number, number], dt: number, knob = 0): GPUBuffer {
    const { static_: s, outlines, scene, gpu: g } = this, { width, height } = view;
    if (!s || !outlines || !scene || !this.accum) throw new Error('sample() must run before outline()');
    if (this.edges?.width !== width || this.edges.height !== height) { g.free(this.edges?.buffer); this.edges = { width, height, buffer: g.storage('pt outlines', width * height * 32) }; }
    const { buffer } = this.edges, t = view.time + view.shutter * 0.5, cam = cameraBasis(view.camera(t), width, view.metresPerUnit), data = new ArrayBuffer(LIVE_BYTES), f = new Float32Array(data), u = new Uint32Array(data);
    const bind = g.device.createBindGroup({ label: 'outlines', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.uniforms, size: LIVE_BYTES } }, ...[s.nodes, s.tris, s.table, this.accum, buffer, ...(this.atlas && s.places ? [this.atlas.buffer, s.places] : [])].map((b, i) => ({ binding: i + 1, resource: { buffer: b } }))] });
    f.set(cam.position); f.set(cam.right, 4); u[7] = scene.lights.length; f.set(cam.up, 8); f.set(cam.forward, 12); u[15] = 1;
    u.set([width, height, 0, height], 16); f.set([0, cam.focus, 6, cam.pixelAngle, t, knob], 20); u[26] = this.matsAt; u[27] = this.lightsAt;
    f.set(surroundingsAt(scene, t).flat(), 28); f.set([...jitter, 1, 0, dt, 1], 36);
    const at = UNIFORM_STRIDE * (MAX_TILES - 1);
    g.device.queue.writeBuffer(this.uniforms, at, data);
    const e = g.device.createCommandEncoder({ label: 'outlines' }), pass = e.beginComputePass({ label: 'outlines' });
    pass.setPipeline(outlines); pass.setBindGroup(0, bind, [at]); if (this.tracedBind) pass.setBindGroup(1, this.tracedBind);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8)); pass.end(); g.device.queue.submit([e.finish()]);
    return buffer;
  }

  private empty: GPUBindGroup | null = null;
  private emptyBind(): GPUBindGroup { const d = this.gpu.device; return (this.empty ??= d.createBindGroup({ layout: d.createBindGroupLayout({ label: 'no traced shapes', entries: [] }), entries: [] })); }
  /** Gives the path tracer the grid that the photons filled. */
  private bindGlow(): void {
    const region = this.photons?.region, cells = this.photons?.cells;
    if (!this.glowLayout || this.glowBind || !region || !cells) return;
    const data = new ArrayBuffer(32);
    new Float32Array(data).set([...region.lo, region.cell]); new Uint32Array(data).set(region.dims, 4);
    this.glowUniform ??= this.gpu.buffer('beam region', 32, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.gpu.device.queue.writeBuffer(this.glowUniform, 0, data);
    this.glowBind = this.gpu.device.createBindGroup({ label: 'beam region', layout: this.glowLayout, entries: [{ binding: 0, resource: { buffer: this.glowUniform } }, { binding: 1, resource: { buffer: cells } }] });
  }

  /** The buffers belong to their generators. This only follows them when a buffer object is replaced. */
  private bindTraced(): void {
    if (!this.tracedLayout) return;
    const now = tracedBuffers(this.traced).map((b) => b.buffer);
    if (this.tracedBind && now.every((b, i) => b === this.tracedBuffers[i])) return;
    this.tracedBuffers = now;
    this.tracedBind = this.gpu.device.createBindGroup({ label: 'traced shapes', layout: this.tracedLayout, entries: now.map((buffer, binding) => ({ binding, resource: { buffer } })) });
  }

  /** False until the fixed instances of the scene have their boxes and are on the GPU. */
  private placed = false;
  /** Fixed sets with a tree of their own. Empty when the scene has too few instances in them. */
  private crowds: PathTracer['sets'] = [];
  /** The tree over the crowds outlives the scene, because an animated lamp makes a new scene for every frame. */
  private crowdTree: { of: readonly { set: InstanceSet; first: number }[]; tree: Bvh } | null = null;
  private topNodes = new Float32Array(0);

  /** Tree over a part of the instances. Its order holds the numbers they have in the scene. */
  private treeOver(sets: PathTracer['sets']): Bvh {
    const members = Uint32Array.from(sets.flatMap((s) => Array.from({ length: s.set.count }, (_, i) => s.first + i))), boxes = new Float32Array(members.length * 6);
    members.forEach((i, k) => boxes.set(this.boxes.subarray(i * 6, i * 6 + 6), k * 6));
    const tree = this.live ? this.tlasBuilder.follow(boxes, members.length, 2, 128, true) : this.tlasBuilder.build(boxes, members.length, 2);
    return { ...tree, order: Uint32Array.from(tree.order.subarray(0, members.length), (k) => members[k]) };
  }

  /** Where the instances of each set were in the last moving picture, by name and place among sets of that name. */
  private past = new Map<string, { set: InstanceSet; world: Float32Array | null }>();
  /** Something had moved in the last moving picture, so the next one has to say that it stopped. */
  private moving = false;
  /** Forgets where things were, for a picture that does not follow on the last one. */
  forget(): void { this.past.clear(); }
  /** Compares the places with those of the last moving picture. Returns them by set, or null for a set that stands still. */
  private since(): (Float32Array | null)[] {
    const seen = new Map<string, number>(), next: PathTracer['past'] = new Map();
    const out = this.sets.map(({ set, first }) => {
      const n = seen.get(set.name) ?? 0, key = `${set.name}/${n}`, old = this.past.get(key); seen.set(set.name, n + 1);
      const own = set.shape.kind === 'traced' && set.shape.moves === true;
      if (old?.set === set && !set.dynamic && !own) { next.set(key, old); return null; }
      const now = this.world.slice(first * 12, (first + set.count) * 12), was = old?.world?.length === now.length ? old.world : now;
      next.set(key, { set, world: now });
      return own || was.some((x, i) => x !== now[i]) ? was : null;
    });
    this.past = next; this.moving = out.some((x) => x !== null);
    return out;
  }

  /** Boxes in the world of the instances of one set. */
  private enclose(s: PathTracer['sets'][number]): void {
    const { world, boxes } = this;
    const b = s.box, sphere = (s.flags & 1) !== 0;
    const cx = (b[0] + b[3]) / 2, cy = (b[1] + b[4]) / 2, cz = (b[2] + b[5]) / 2, ex = (b[3] - b[0]) / 2, ey = (b[4] - b[1]) / 2, ez = (b[5] - b[2]) / 2;
    for (let i = s.first; i < s.first + s.set.count; i++) {
      for (let r = 0; r < 3; r++) {
        const o = i * 12 + r * 4, x = world[o], y = world[o + 1], z = world[o + 2];
        const c = x * cx + y * cy + z * cz + world[o + 3];
        const e = sphere ? Math.sqrt(x * x + y * y + z * z) : Math.abs(x) * ex + Math.abs(y) * ey + Math.abs(z) * ez;
        boxes[i * 6 + r] = c - e; boxes[i * 6 + 3 + r] = c + e;
      }
    }
  }

  /** Places every instance at time t and rebuilds the top-level BVH. What stands still is placed only once. */
  private pose(t: number, live: boolean): void {
    const { world, boxes, sets, instData, instBits, count, crowds, placed } = this;
    for (const s of sets) {
      if (s.set.dynamic) s.set.sample(t, world, s.first * 12); else if (placed) continue;
      this.enclose(s);
    }
    const q = this.gpu.device.queue, st = this.static_!, owner = this.owner();
    let order: Uint32Array, from = 0, depth: number;
    if (crowds.length === 0) {
      const bvh = live ? this.tlasBuilder.follow(boxes, count, 2, 128, true) : this.tlasBuilder.build(boxes, count, 2);
      order = bvh.order; depth = bvh.depth;
      q.writeBuffer(st.nodes, 0, bvh.nodes as Float32Array<ArrayBuffer>, 0, bvh.nodeCount * NODE_FLOATS);
    } else {
      // Node 0 joins the tree of the crowds, which is kept, and a small one over all the rest.
      let kept = this.crowdTree;
      if (!kept || kept.of.length !== crowds.length || kept.of.some((c, i) => c.set !== crowds[i].set || c.first !== crowds[i].first)) {
        const tree = this.treeOver(crowds);
        kept = this.crowdTree = { of: crowds.map(({ set, first }) => ({ set, first })), tree: { ...tree, nodes: tree.nodes.slice(0, tree.nodeCount * NODE_FLOATS) } };
      }
      const crowd = kept.tree, rest = this.treeOver(sets.filter((s) => !crowds.includes(s))), nodes = 1 + crowd.nodeCount + rest.nodeCount, size = Math.max(nodes, count) * NODE_FLOATS;
      if (this.topNodes.length !== size) this.topNodes = new Float32Array(size);
      const top = this.topNodes as Float32Array<ArrayBuffer>, tail = (1 + crowd.nodeCount) * NODE_FLOATS;
      if (!placed) graft(top, 1, crowd, 0);
      graft(top, 1 + crowd.nodeCount, rest, crowd.order.length);
      joinRoots(top, 1, 1 + crowd.nodeCount);
      if (placed) { q.writeBuffer(st.nodes, 0, top, 0, NODE_FLOATS); q.writeBuffer(st.nodes, tail * 4, top, tail, nodes * NODE_FLOATS - tail); from = crowd.order.length; }
      else q.writeBuffer(st.nodes, 0, top, 0, nodes * NODE_FLOATS);
      depth = 1 + Math.max(crowd.depth, rest.depth);
      order = new Uint32Array(count); order.set(crowd.order); order.set(rest.order, crowd.order.length);
    }
    this.stats_.topLevels = depth;
    if (depth > TOP_LEVELS) throw new GenesisError({ severity: 'error', code: 'scene.depth', message: `the tree over the ${count} instances is ${depth} levels deep, but the path tracer can follow only ${TOP_LEVELS}`, hint: 'spread the instances out, or merge many that lie almost at one place into one mesh' });
    const was = live ? this.since() : null, before = was && this.moving ? new Float32Array((count - from) * 16) : null;
    for (let k = from; k < count; k++) {
      const i = order[k], j = owner[i], s = sets[j], o = k * 16, old = was?.[j];
      invertAffine(world, instData, i * 12, o);
      instBits[o + 12] = s.root; instBits[o + 13] = s.material; instData[o + 14] = ((i * 0.61803398875) % 1); instBits[o + 15] = s.flags | (old ? 256 : 0);
      if (old) before!.set(old.subarray((i - s.first) * 12, (i - s.first) * 12 + 12), (k - from) * 16);
    }
    if (count > from) q.writeBuffer(st.table, from * INST_ROWS * 16, instData as Float32Array<ArrayBuffer>, from * 16, (count - from) * 16);
    if (before) q.writeBuffer(st.table, (Math.max(1, count) + from) * INST_ROWS * 16, before);
    this.placed = !was || !crowds.some((c) => was[sets.indexOf(c)]);   // a crowd that moved once has to be told that it stopped
  }
  private owners: Uint32Array | null = null;
  private ownersFor: unknown = null;
  private owner(): Uint32Array {
    if (this.ownersFor !== this.sets) {
      this.owners = new Uint32Array(this.count);
      this.sets.forEach((s, j) => this.owners!.fill(j, s.first, s.first + s.set.count));
      this.ownersFor = this.sets;
    }
    return this.owners!;
  }

  private releaseScene(): void { if (this.static_) { const { live: _, ...buffers } = this.static_; this.gpu.free(...Object.values(buffers)); } this.static_ = null; this.models = []; }
  dispose(): void {
    this.releaseScene();
    this.atlas?.release(); this.atlas = null;
    this.gpu.free(this.accum, this.guide, this.edges?.buffer, this.uniforms, this.glowUniform);
    this.photons?.dispose();
    this.accum = this.guide = null;
    this.scene = null;
  }
}

/** Mat.optic: 0 for ordinary materials, the Abbe number of a solid, −1 − lines per millimetre for a thin sheet. */
export function opticOf(m: Material): number {
  const bad = (what: string, hint: string): never => { throw new GenesisError({ severity: 'error', code: 'material.optics', message: `material "${m.name}" ${what}`, hint }); };
  if (m.dispersion === undefined && !m.thin && m.grating === undefined) return 0;
  if (!((m.transmission ?? 0) > 0.5)) return 0;
  if (m.dispersion !== undefined && !(m.dispersion >= 5 && m.dispersion <= 120)) bad(`has an Abbe number of ${m.dispersion}`, 'use 5 to 120. Smaller spreads colours more');
  if (m.grating !== undefined && !m.thin) bad('has a grating but is not thin', 'set thin: true, and model the grating as one sheet');
  if (m.grating !== undefined && !(m.grating >= 10 && m.grating <= 3000)) bad(`has a grating of ${m.grating} lines per mm`, 'use 10 to 3000');
  if (m.thin && m.dispersion !== undefined) bad('is thin and disperses', 'a sheet without thickness does not bend light. Leave one of them out');
  return m.thin ? -1 - (m.grating ?? 0) : m.dispersion!;
}

/** Flags of an instance whose material is a thin sheet: 1024 light shines through, 512 it has gaps. Only meshes have gaps. */
export function sheetOf(m: Material): number {
  const through = m.translucency ?? 0, open = m.openness ?? 0;
  if (through === 0 && open === 0) return 0;
  if (!(through >= 0 && through <= 1 && open >= 0 && open <= 1)) throw new GenesisError({ severity: 'error', code: 'material.sheet', message: `material "${m.name}" has a translucency of ${through} and an openness of ${open}`, hint: 'use 0 to 1 for both' });
  if ((m.transmission ?? 0) > 0.5) throw new GenesisError({ severity: 'error', code: 'material.sheet', message: `material "${m.name}" is clear and lets light shine through like cloth`, hint: 'leave transmission or translucency out' });
  return (through > 0 ? 1024 : 0) | (open > 0 ? 512 : 0);
}

const joined = (parts: readonly Float32Array[]): Float32Array<ArrayBuffer> => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

function packMaterials(materials: readonly Material[], slots: ReadonlyMap<string, number>, shapes: readonly (ImplicitShape | TracedShape)[], implicits: readonly SurfaceProgram[], traced: readonly TracedShape[], medium: Medium | undefined, atlas: Atlas | null): Float32Array<ArrayBuffer> {
  const row = matRows(atlas !== null) * 4, f = new Float32Array(Math.max(1, materials.length + shapes.length + (medium ? 1 : 0)) * row), u = new Uint32Array(f.buffer);
  materials.forEach((m, i) => {
    const o = i * row;
    f.set(m.baseColor, o); f[o + 3] = m.metallic;
    f.set([m.roughness, m.anisotropy ?? 0, m.ior ?? 1.5, m.transmission ?? 0], o + 4);
    f.set(sheetOf(m) ? [m.translucency ?? 0, m.openness ?? 0, 0] : (m.absorption ?? [0, 0, 0]), o + 8); f[o + 11] = m.coat ?? 0;
    f.set(m.emission ?? [0, 0, 0], o + 12); f[o + 15] = m.coatRoughness ?? 0.05;
    f[o + 16] = m.filmThickness ?? 0; f[o + 17] = m.filmIor ?? 1.5;
    u[o + 18] = m.finish ? slots.get(m.finish.program.id)! : 0; f[o + 19] = opticOf(m);
    f.set(m.finish?.a ?? [0, 0, 0, 0], o + 20); f.set(m.finish?.b ?? [0, 0, 0, 0], o + 24);
    if (atlas) { const r = atlas.read(m); u.set(r.maps, o + 28); f[o + 32] = r.normal; f[o + 33] = r.cutoff; }
  });
  shapes.forEach((s, i) => { // layout documented next to march() in the kernel
    const o = (materials.length + i) * row;
    f.set(s.min, o); f.set(s.max, o + 8);
    if (s.kind === 'implicit') { f[o + 4] = s.relaxation ?? 1; f[o + 5] = s.detail ?? 0; f[o + 16] = s.maxSteps ?? 192; f.set(s.quick ?? s.b ?? [0, 0, 0, 0], o + 12); }
    u[o + 18] = s.kind === 'implicit' ? implicits.findIndex((q) => q.id === s.program.id) : traced.findIndex((q) => q.program.id === s.program.id);
    f.set(s.a ?? [0, 0, 0, 0], o + 20); f.set(s.b ?? [0, 0, 0, 0], o + 24);
  });
  if (medium) {   // layout documented next to mediumWgsl
    const o = f.length - row;
    f.set(medium.albedo, o); f[o + 3] = medium.anisotropy ?? 0; f[o + 16] = medium.maxDistance ?? 1e9;
    f.set(medium.a ?? [0, 0, 0, 0], o + 20); f.set(medium.b ?? [0, 0, 0, 0], o + 24);
  }
  return f;
}

/** 1 without a grid, otherwise 2 + the cosine of its half angle. The sign is free for one more flag. */
export function packSpread(l: AreaLight): number {
  const s = l.spread ?? 90;
  if (!(s >= 1 && s <= 90)) throw new GenesisError({ severity: 'error', code: 'light.spread', message: `light "${l.name}" has a spread of ${s}°`, hint: 'use a half angle from 1 to 90; 90 means no grid' });
  return s === 90 ? 1 : 2 + Math.cos((s * Math.PI) / 180);
}

function packLights(lights: readonly AreaLight[]): Float32Array<ArrayBuffer> {
  const f = new Float32Array(Math.max(1, lights.length) * 20);
  lights.forEach((l, i) => {
    const o = i * 20, { n, u, v } = lightFrame(l);
    f.set(l.position, o); f[o + 3] = l.size[0] / 2;
    f.set(u, o + 4); f[o + 7] = l.size[1] / 2;
    f.set(v, o + 8); f[o + 11] = l.shape === 'disc' ? 1 : 0;
    f.set(n, o + 12); f[o + 15] = packSpread(l) * (l.visible ? 1 : -1);
    f.set(l.radiance, o + 16); f[o + 19] = l.falloff ?? 0;
  });
  return f;
}
