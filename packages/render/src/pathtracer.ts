import { GenesisError, invertAffine, type AreaLight, type ImplicitShape, type InstanceSet, type Material, type Medium, type SceneValue, type SurfaceProgram, type TracedShape } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { buildBlas, BvhBuilder, graft, joinRoots, NODE_FLOATS, type Blas, type Bvh } from './bvh.ts';
import { cameraBasis, lightFrame, type FrameView } from './frame.ts';
import { mapFlags, mapped, MapStore, trianglePlaces, type Atlas } from './maps.ts';
import { LightTracer } from './lighttracer.ts';
export { lightFrame };
import { DEFAULT_ENVIRONMENT, INST_ROWS, matRows, pathTracerWgsl, tracedBuffers } from './pathtracer.wgsl.ts';
import { unlitOf } from './unlit.ts';

export interface PathTracerStats {
  readonly triangles: number; readonly uniqueMeshes: number; readonly instances: number; readonly lights: number;
  readonly samples: number; readonly topLevelMs: number; /** Depth of the tree over the instances. */ readonly topLevels: number; readonly msPerSample: number; readonly blasMs: number;
}
export interface TraceOptions { readonly maxBounces?: number; readonly clampIndirect?: number; readonly seed?: number;
  /** Samples that share one moment of the shutter. More is faster, and fewer moments blur motion less smoothly. */
  readonly hold?: number;
  /** Value of `frame.knob`, for the studio's editor alone. Reset the picture when it changes. */
  readonly knob?: number }

const UNIFORM_STRIDE = 256;
const MAX_TILES = 64;
const FRAME_BYTES = 144;
const NONE = [0, 0, 0, 0] as const;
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

/** Distinct traced shapes of a scene, in a stable order. Their buffers are named after the program, so ids are unique. */
export function tracedOf(scene: SceneValue): TracedShape[] {
  const found = new Map<string, TracedShape>();
  for (const { shape } of scene.instances) {
    if (shape.kind !== 'traced') continue;
    const before = found.get(shape.program.id);
    if (before && before !== shape) throw new GenesisError({ severity: 'error', code: 'shape.traced-id', message: `two different traced shapes share the id "${shape.program.id}"`, hint: 'their buffers are named after the id, so derive it from context.random.seed' });
    found.set(shape.program.id, shape);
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
  private static_: { /** The tree over the instances, then those of the meshes. */ nodes: GPUBuffer; tris: GPUBuffer; /** Instances, materials and lights. */ table: GPUBuffer; places?: GPUBuffer } | null = null;
  /** Rows of the table where materials and lights begin. */
  private matsAt = 0;
  private lightsAt = 0;
  private sets: { set: InstanceSet; first: number; root: number; box: Float32Array; material: number; flags: number }[] = [];
  private count = 0;
  private world = new Float32Array(0);
  private boxes = new Float32Array(0);
  private instData = new Float32Array(0);
  private instBits = new Uint32Array(0);
  private bind: GPUBindGroup | null = null;

  /** Follows the light of beams. Made for the first scene that has any. */
  private photons: LightTracer | null = null;
  private lit = false;
  private transparent = false;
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

  /** Compiles shaders and uploads everything that does not move. Unchanged scenes return at once. `transparent` leaves out what camera rays see of the environment and records how much of each pixel is covered. */
  async prepare(scene: SceneValue, transparent = false): Promise<void> {
    if (scene === this.scene && this.static_ && transparent === this.transparent) return;
    // Old and new images do not always fit together. Without the old ones nothing can be drawn until a scene is prepared, which also holds if this one fails.
    const next = this.atlas && this.maps.plan(scene);
    if (this.atlas && next && next.key !== this.atlas.key && this.atlas.buffer.size + next.bytes > this.maps.room) { this.releaseScene(); this.atlas.release(); this.atlas = null; this.scene = null; this.bind = null; }
    const atlas = await this.maps.take(scene);
    try { await this.build(scene, transparent, atlas); } catch (e) { atlas?.release(); throw e; }
    this.atlas?.release(); this.atlas = atlas;
  }
  private async build(scene: SceneValue, transparent: boolean, atlas: Atlas | null): Promise<void> {
    const programs = programsOf(scene), implicits = implicitsOf(scene), traced = tracedOf(scene);
    const external = tracedBuffers(traced).length, limit = this.gpu.device.limits.maxStorageBuffersPerShaderStage, OWN = OWN_STORAGE_BUFFERS + (atlas ? MAP_STORAGE_BUFFERS : 0);
    const own = atlas ? (this.mapLayout ??= this.ownLayout([6, 7])) : this.plainLayout, flagsOf = (s: InstanceSet): number => (mapped(s) ? mapFlags(s.material, atlas) : 0), holes = scene.instances.some((s) => (flagsOf(s) & 64) !== 0);
    if (OWN + external > limit) throw new GenesisError({ severity: 'error', code: 'gpu.limit', message: `the scene's traced shapes bind ${external} storage buffers and the path tracer ${OWN}, but maxStorageBuffersPerShaderStage is ${limit}`, hint: 'merge buffers or use fewer traced shapes' });
    let layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own] }), tracedLayout: GPUBindGroupLayout | null = null;
    if (external > 0) {
      tracedLayout = this.gpu.device.createBindGroupLayout({ label: 'traced shapes', entries: Array.from({ length: external }, (_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' as const } })) });
      layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own, tracedLayout] });
    }
    const environment = scene.environment ?? DEFAULT_ENVIRONMENT, lit = (scene.beams?.length ?? 0) > 0, glow = lit && scene.medium !== undefined && scene.beamRegion !== undefined;
    if (lit) await (this.photons ??= new LightTracer(this.gpu)).prepare(scene, own, tracedLayout, { programs, environment, implicits, traced, maps: atlas !== null, holes });
    this.glowLayout = null; this.glowBind = null;
    if (glow) {
      if (OWN + external + 1 > limit) throw new GenesisError({ severity: 'error', code: 'gpu.limit', message: `traced shapes bind ${external} storage buffers, and the path tracer ${OWN + 1} with a beam region, but maxStorageBuffersPerShaderStage is ${limit}`, hint: 'leave out the beam region or merge buffers' });
      const at = (binding: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
      this.glowLayout = this.gpu.device.createBindGroupLayout({ label: 'beam region', entries: [at(0, 'uniform'), at(1, 'read-only-storage')] });
      layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own, tracedLayout ?? this.gpu.device.createBindGroupLayout({ label: 'no traced shapes', entries: [] }), this.glowLayout] });
    }
    this.pipeline = await this.gpu.compute('pathtracer', pathTracerWgsl(programs, environment, implicits, traced, scene.medium, { optics: scene.instances.some((s) => opticOf(s.material) !== 0), glow, beams: lit, transparent, unlit: scene.instances.some((s) => unlitOf(s.material)), maps: atlas !== null, holes }), layout);
    this.layout = own;
    this.lit = lit; this.transparent = transparent;
    this.tracedLayout = tracedLayout; this.traced = traced; this.tracedBind = null;
    const began = performance.now();

    const meshes = new Map<string, { blas: Blas; root: number; triBase: number }>(), pictured = scene.instances.filter((s) => flagsOf(s) !== 0), places: Float32Array<ArrayBuffer>[] = [];
    // The tree over the instances goes in front of those of the meshes and gets its place here. It is filled when the instances are placed.
    const top = scene.instances.reduce((n, s) => n + s.count, 0) + 2;
    let nodes = top, tris = 0;
    // Meshes that show images come first. The kernel finds the places of a triangle by its number.
    for (const { shape } of pictured.length ? [...pictured, ...scene.instances] : scene.instances) {
      if (shape.kind !== 'mesh' || meshes.has(shape.key)) continue;
      let blas = PathTracer.blasCache.get(shape);
      if (!blas) PathTracer.blasCache.set(shape, (blas = buildBlas(shape)));
      meshes.set(shape.key, { blas, root: nodes, triBase: tris });
      if (shape.uvs && pictured.some((s) => s.shape === shape)) places.push(trianglePlaces(shape.uvs, shape.indices, blas.order!));
      nodes += blas.nodeCount; tris += blas.triangleCount;
    }
    if (tris >= 1 << 24) throw new Error(`${tris} unique triangles exceed the 16.7 million that a leaf can address`);
    const nodeData = new Float32Array(nodes * NODE_FLOATS), triData = new Float32Array(Math.max(1, tris) * 12);
    for (const { blas, root, triBase } of meshes.values()) {
      graft(nodeData, root, blas, triBase);
      triData.set(blas.triangles, triBase * 12);
    }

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
      this.sets.push({ set, first: this.count, root: boxed ? materials.length + shapes.indexOf(shape) : (mesh?.root ?? 0), box: boxed ? new Float32Array([...shape.min, ...shape.max]) : (mesh?.blas.box ?? new Float32Array([-1, -1, -1, 1, 1, 1])), material, flags: (shape.kind === 'sphere' ? 1 : shape.kind === 'implicit' ? 4 : shape.kind === 'traced' ? 8 : 0) | ((set.material.transmission ?? 0) > 0.5 ? 2 : 0) | (unlitOf(set.material) ? 16 : 0) | flagsOf(set) });
      this.count += set.count;
    }
    this.world = new Float32Array(this.count * 12);
    this.boxes = new Float32Array(this.count * 6);
    this.instData = new Float32Array(Math.max(1, this.count) * 16);
    this.instBits = new Uint32Array(this.instData.buffer);
    for (const s of this.sets) if (!s.set.dynamic) s.set.sample(0, this.world, s.first * 12);
    this.placed = false;
    const crowds = this.sets.filter((s) => !s.set.dynamic && s.set.count >= CROWD), many = crowds.reduce((n, s) => n + s.set.count, 0);
    this.crowds = many >= CROWDED && (this.count - many) * 8 <= many ? crowds : [];
    if (this.crowds.length === 0) { this.crowdTree = null; this.topNodes = new Float32Array(0); }   // lets go of the last forest

    const g = this.gpu, mats = packMaterials(materials, slots, shapes, implicits, traced, scene.medium, atlas), lights = packLights(scene.lights);
    this.matsAt = this.instData.length / 4; this.lightsAt = this.matsAt + mats.length / 4;
    this.releaseScene();
    this.static_ = {
      nodes: g.storage('pt trees', nodeData), tris: g.storage('pt triangles', triData), table: g.storage('pt table', joined([this.instData, mats, lights])),
      ...(atlas ? { places: g.storage('pt places on images', joined(places)) } : {}),
    };
    this.scene = scene;
    this.bind = null;
    this.stats_ = { ...this.stats_, triangles: tris, uniqueMeshes: meshes.size, blasMs: performance.now() - began };
  }

  /** Focus distance, and the lens radius over the angle of a pixel. The denoiser derives the blur of each pixel from them. */
  lens: readonly [number, number] = [1, 0];
  /** Clears the picture. Call it whenever anything visible changes. */
  reset(width: number, height: number): void {
    const g = this.gpu;
    this.posedAt = NaN;
    const guideBytes = width * height * (this.lit ? 80 : this.scene?.medium ? 48 : 32);   // a medium adds one plane for the light it scatters, and beams two more
    if (width !== this.width || height !== this.height || !this.accum || this.guide?.size !== guideBytes) {
      g.free(this.accum, this.guide);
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

  /** Adds one sample per pixel. Work is cut into submissions short enough to stay clear of the Windows GPU timeout. */
  private posedAt = NaN;
  async sample(view: FrameView, options: TraceOptions = {}): Promise<void> {
    const { static_: s, pipeline, accum, guide, scene } = this;
    if (!s || !pipeline || !accum || !guide || !scene) throw new Error('prepare() and reset() must run before sample()');
    const device = this.gpu.device;
    // Golden-ratio-free stratification: any prefix of samples covers the shutter evenly.
    const t = view.time + view.shutter * radicalInverse(Math.floor(this.samples / Math.max(1, options.hold ?? 1)) + 1);
    // Placing thousands of parts costs as much as a small picture, so it happens only when they moved.
    const at = this.sets.some((x) => x.set.dynamic) ? t : 0;
    if (at !== this.posedAt) {
      const began = performance.now();
      this.pose(t);
      this.posedAt = at;
      this.stats_.topLevelMs = performance.now() - began;
    }

    this.bind ??= device.createBindGroup({ label: 'pathtracer', layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.uniforms, size: FRAME_BYTES } }, ...[s.nodes, s.tris, s.table, accum, guide, ...(this.atlas && s.places ? [this.atlas.buffer, s.places] : [])].map((buffer, i) => ({ binding: i + 1, resource: { buffer } }))] });
    this.bindTraced();
    const cam = cameraBasis(view.camera(t), this.width, view.metresPerUnit);
    this.lens = [cam.focus, cam.lensRadius / cam.pixelAngle];
    const rows = Math.max(this.rowsPerTile, Math.ceil(this.height / MAX_TILES / 8) * 8);
    const tiles = Math.ceil(this.height / rows);
    const data = new ArrayBuffer(UNIFORM_STRIDE * tiles), f = new Float32Array(data), u = new Uint32Array(data);
    for (let i = 0; i < tiles; i++) {
      const o = (i * UNIFORM_STRIDE) / 4;
      f.set(cam.position, o); u[o + 3] = this.samples;
      f.set(cam.right, o + 4); u[o + 7] = scene.lights.length;
      f.set(cam.up, o + 8); u[o + 11] = options.maxBounces ?? 7;
      f.set(cam.forward, o + 12); u[o + 15] = options.seed ?? 1;
      u.set([this.width, this.height, i * rows, Math.min(rows, this.height - i * rows)], o + 16);
      f.set([cam.lensRadius, cam.focus, options.clampIndirect ?? 6, cam.pixelAngle, t, options.knob ?? 0], o + 20);
      u[o + 26] = this.matsAt; u[o + 27] = this.lightsAt;
      f.set([...(scene.environment?.a ?? NONE), ...(scene.environment?.b ?? NONE)], o + 28);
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
    await device.queue.onSubmittedWorkDone();
    const ms = performance.now() - start;
    this.stats_.msPerSample = this.samples === 0 ? ms : this.stats_.msPerSample * 0.8 + ms * 0.2;
    // Aim for about 100 ms per submission, and never more than double a step.
    const next = (rows * 100 * tiles) / Math.max(ms, 1);
    this.rowsPerTile = Math.min(this.height, Math.max(8, Math.floor(Math.min(next, rows * 2) / 8) * 8));
    this.samples++;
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
    const tree = this.tlasBuilder.build(boxes, members.length, 2);
    return { ...tree, order: Uint32Array.from(tree.order.subarray(0, members.length), (k) => members[k]) };
  }

  /** Places every instance at time t and rebuilds the top-level BVH. What stands still is placed only once. */
  private pose(t: number): void {
    const { world, boxes, sets, instData, instBits, count, crowds, placed } = this;
    for (const s of sets) {
      if (s.set.dynamic) s.set.sample(t, world, s.first * 12); else if (placed) continue;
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
    const q = this.gpu.device.queue, st = this.static_!, owner = this.owner();
    let order: Uint32Array, from = 0, depth: number;
    if (crowds.length === 0) {
      const bvh = this.tlasBuilder.build(boxes, count, 2);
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
    for (let k = from; k < count; k++) {
      const i = order[k], s = sets[owner[i]], o = k * 16;
      invertAffine(world, instData, i * 12, o);
      instBits[o + 12] = s.root; instBits[o + 13] = s.material; instData[o + 14] = ((i * 0.61803398875) % 1); instBits[o + 15] = s.flags;
    }
    if (count > from) q.writeBuffer(st.table, from * INST_ROWS * 16, instData as Float32Array<ArrayBuffer>, from * 16, (count - from) * 16);
    this.placed = true;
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

  private releaseScene(): void { if (this.static_) this.gpu.free(...Object.values(this.static_)); this.static_ = null; }
  dispose(): void {
    this.releaseScene();
    this.atlas?.release(); this.atlas = null;
    this.gpu.free(this.accum, this.guide, this.uniforms, this.glowUniform);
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

const joined = (parts: readonly Float32Array[]): Float32Array<ArrayBuffer> => { const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

function packMaterials(materials: readonly Material[], slots: ReadonlyMap<string, number>, shapes: readonly (ImplicitShape | TracedShape)[], implicits: readonly SurfaceProgram[], traced: readonly TracedShape[], medium: Medium | undefined, atlas: Atlas | null): Float32Array<ArrayBuffer> {
  const row = matRows(atlas !== null) * 4, f = new Float32Array(Math.max(1, materials.length + shapes.length + (medium ? 1 : 0)) * row), u = new Uint32Array(f.buffer);
  materials.forEach((m, i) => {
    const o = i * row;
    f.set(m.baseColor, o); f[o + 3] = m.metallic;
    f.set([m.roughness, m.anisotropy ?? 0, m.ior ?? 1.5, m.transmission ?? 0], o + 4);
    f.set(m.absorption ?? [0, 0, 0], o + 8); f[o + 11] = m.coat ?? 0;
    f.set(m.emission ?? [0, 0, 0], o + 12); f[o + 15] = m.coatRoughness ?? 0.05;
    f[o + 16] = m.filmThickness ?? 0; f[o + 17] = m.filmIor ?? 1.5;
    u[o + 18] = m.finish ? slots.get(m.finish.program.id)! : 0; f[o + 19] = opticOf(m);
    f.set(m.finish?.a ?? [0, 0, 0, 0], o + 20); f.set(m.finish?.b ?? [0, 0, 0, 0], o + 24);
    if (atlas) { const r = atlas.read(m); u.set(r.maps, o + 28); f[o + 32] = r.normal; f[o + 33] = r.cutoff; }
  });
  shapes.forEach((s, i) => { // layout documented next to march() in the kernel
    const o = (materials.length + i) * row;
    f.set(s.min, o); f.set(s.max, o + 8);
    if (s.kind === 'implicit') { f[o + 4] = s.relaxation ?? 1; f[o + 5] = s.detail ?? 0; f[o + 16] = s.maxSteps ?? 192; }
    u[o + 18] = s.kind === 'implicit' ? implicits.findIndex((q) => q.id === s.program.id) : traced.indexOf(s);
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
