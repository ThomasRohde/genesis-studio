import * as library from '@genesis/library';
import { circle, extrude, lathe } from '@genesis/geometry';
import * as render from '@genesis/render';
import { cameraBasis, pathTracerWgsl, programsOf, implicitsOf, surfaceDispatch, DEFAULT_ENVIRONMENT, FROSTED, type FrameView } from '@genesis/render';
import { applyEdit, Engine } from '@genesis/runtime';
import {
  DEFAULT_GRADE, defineScene, normalize, ref, resolveParams, SURFACE_WGSL, TAU, toDiagnostics, xform,
  type AreaLight, type CameraPose, type InstanceSet, type Material, type SceneDocument, type SceneEdit, type SceneValue, type Shape, type SurfaceProgram, type Vec3,
} from '@genesis/sdk';
import contracts from '../../packages/sdk/src/values.ts?raw';
import { findScene, listScenes } from '../../apps/studio/src/scenes.ts';
import { drainShaders, instrument, memory, timePasses } from './instrument.ts';
import { REFERENCE_WGSL } from './reference.wgsl.ts';

instrument();
const lost: string[] = [];
const create = (): Promise<Engine> => Engine.create(library.createLibrary(), (reason, message) => { lost.push(`${reason}: ${message}`); });
let engine = await create();

export interface PictureSpec { scene: string; time: number; width: number; height: number; samples: number; denoise: number; shot?: string; edits?: SceneEdit[]; /** `preview` is the raster backend, which has no noise. */ mode?: 'final' | 'preview'; /** Another random sequence for the same picture. */ noise?: number }

const documentOf = (scene: string, edits: readonly SceneEdit[] = []): SceneDocument => edits.reduce(applyEdit, findScene(scene));
const toBase64 = (bytes: Uint8Array): string => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };

/** Every document worth compiling: the scenes, and each generator alone at its defaults and at each example. */
function documents(): { name: string; doc: SceneDocument }[] {
  const out = listScenes().map(({ name }) => ({ name: `scene ${name}`, doc: findScene(name) }));
  for (const g of engine.registry.list()) {
    // A material hangs on a sphere. A generator that changes another scene gets one with a sphere.
    const find = (type: string): string | undefined => Object.entries(g.outputs).find(([, p]) => p.type === type)?.[0], port = find('scene'), stuff = port ? undefined : find('material');
    const needs = Object.entries(g.inputs).filter(([, i]) => !i.optional && !i.many);
    if (!(port || stuff) || needs.some(([, i]) => i.type !== 'scene')) continue;
    const ball = { id: 'ball', generator: 'shape.sphere', ...(stuff ? { inputs: { material: ref('it', stuff) } } : {}) }, helped = needs.length > 0 || stuff !== undefined;
    for (const [example, params] of Object.entries({ defaults: {}, ...g.examples })) out.push({
      name: `${g.id} ${example}`,
      doc: defineScene({ name: 'lab', title: 'lab', seed: 1, duration: 4, fps: 24, loop: true, nodes: [...(helped ? [ball] : []), { id: 'it', generator: g.id, params: params as never, ...(needs.length ? { inputs: Object.fromEntries(needs.map(([k]) => [k, ref('ball', 'scene')])) } : {}) }, { id: 'cam', generator: 'camera.orbit' }], output: [port ? ref('it', port) : ref('ball', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('cam', 'camera') }] }),
    });
  }
  return out;
}

/** The kernels of `reference.wgsl.ts`, timed next to real work so that a busy or hot GPU cancels out. */
class Reference {
  private readonly data: GPUBuffer; private readonly out: GPUBuffer;
  private pipeline: GPUComputePipeline | null = null;
  private readonly gpu: Engine['gpu'];
  constructor(gpu: Engine['gpu']) {
    this.gpu = gpu;
    const n = 1 << 22, a = new Uint32Array(n);
    let x = 1;
    for (let i = 0; i < n; i++) a[i] = x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    this.data = gpu.storage('lab reference data', a); this.out = gpu.storage('lab reference out', 4 << 16);
  }
  async run(): Promise<void> {
    this.pipeline ??= await this.gpu.compute('lab reference', REFERENCE_WGSL);
    const { device } = this.gpu, e = device.createCommandEncoder(), p = e.beginComputePass();
    p.setPipeline(this.pipeline);
    p.setBindGroup(0, device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.data } }, { binding: 1, resource: { buffer: this.out } }] }));
    p.dispatchWorkgroups(32, 32); p.end();
    device.queue.submit([e.finish()]);
    await device.queue.onSubmittedWorkDone();
  }
  dispose(): void { this.gpu.free(this.data, this.out); }
}

// ---------------------------------------------------------------- scenes with a known answer
const material = (m: Partial<Material>): Material => ({ name: 'lab', baseColor: [1, 1, 1], metallic: 0, roughness: 1, ...m });
const still = (shape: Shape, m: Material, scale = 1): InstanceSet => ({ name: 'lab', shape, material: m, count: 1, dynamic: false, sample: (_t, o, at) => xform().scale(scale).write(o, at) });
const uniform = (radiance: number): { wgsl: string } => ({ wgsl: `fn environment(d: vec3f) -> vec3f { return vec3f(${radiance.toFixed(4)}); }` });
const BALL: SurfaceProgram = { id: 'lab_ball', wgsl: 'fn lab_ball(p: vec3f, a: vec4f, b: vec4f) -> f32 { return length(p) - a.x; }' };
const shapes = (): Record<'sphere' | 'mesh' | 'implicit', Shape> => ({
  sphere: { kind: 'sphere' },
  mesh: lathe(Array.from({ length: 257 }, (_, i) => { const a = -Math.PI / 2 + (i / 256) * Math.PI; return [i % 256 ? Math.cos(a) : 0, Math.sin(a)] as const; }), 512),
  implicit: { kind: 'implicit', program: BALL, min: [-1.01, -1.01, -1.01], max: [1.01, 1.01, 1.01], a: [1, 0, 0, 0] },
});
const viewOf = (scene: SceneValue, size: number, pose: CameraPose): FrameView => ({ scene, camera: () => pose, time: 0, shutter: 0, width: size, height: size, metresPerUnit: 0.01, grade: DEFAULT_GRADE });
/** Mean linear radiance over a centred square, and over the whole picture as blocks. */
async function measure(scene: SceneValue, pose: CameraPose, size: number, samples: number, part: number, bounces = 7, clampIndirect = 1e6): Promise<{ mean: number[]; blocks: number[] }> {
  return engine.exclusive(async () => {
    await engine.tracer.prepare(scene);
    engine.tracer.reset(size, size);
    const view = viewOf(scene, size, pose);
    for (let i = 0; i < samples; i++) await engine.tracer.sample(view, { seed: 1, maxBounces: bounces, clampIndirect });
    const f = await engine.gpu.readFloats(engine.tracer.accum!), lo = Math.round((size * (1 - part)) / 2), hi = size - lo, mean = [0, 0, 0], B = 8, blocks = new Array<number>((size / B) ** 2).fill(0);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
      const v = f[(y * size + x) * 4 + c] / samples;
      if (x >= lo && x < hi && y >= lo && y < hi) mean[c] += v / (hi - lo) ** 2;
      blocks[Math.floor(y / B) * (size / B) + Math.floor(x / B)] += v / 3 / B ** 2;
    }
    return { mean, blocks };
  });
}
interface Case { name: string; got: number; want: number; tolerance: number; atMost?: boolean }
const FRONT: CameraPose = { position: [0, 0, 20], target: [0, 0, 0], focalLength: 180, fStop: Infinity };

// ---------------------------------------------------------------- what the command line can ask for
const lab = {
  info: () => ({ gpu: engine.gpu.info, scenes: listScenes().map((s) => s.name), generators: engine.registry.list().map((g) => `${g.id}@${g.version}`), errors: engine.gpu.errors, lost }),

  /** Compiles every kernel that the project can produce and renders a thumbnail with each, which also builds the pipelines. A camera brings no kernel. */
  async shaders() {
    await drainShaders();
    const results: { name: string; ok: boolean; compileMs: number; bytes: number; problems: string[] }[] = [];
    const surfaces = new Map<string, SurfaceProgram>(), implicits = new Map<string, SurfaceProgram>(), covered = new Set<string>();
    const settle = async (name: string, problems: string[]): Promise<void> => {
      const { shaders, pipelines } = await drainShaders();
      for (const s of shaders) for (const m of s.messages) problems.push(`${m.type} in ${s.label}:${m.line} ${m.message}\n      ${m.excerpt}`);
      for (const p of pipelines) if (p.error) problems.push(`pipeline ${p.label}: ${p.error}`);
      for (const e of engine.gpu.errors.splice(0)) problems.push(`${e.code}: ${e.message}`);
      results.push({ name, ok: problems.length === 0, compileMs: pipelines.reduce((s, p) => s + p.ms, 0), bytes: shaders.reduce((s, x) => s + x.bytes, 0), problems });
    };
    for (const { name, doc } of documents()) {
      const problems: string[] = [];
      try {
        const { scene } = await engine.cook(0, doc);
        for (const n of doc.nodes) covered.add(engine.registry.resolve(n.generator).id);
        for (const [found, all] of [[programsOf(scene), surfaces], [implicitsOf(scene), implicits]] as const) for (const q of found) {
          const before = all.get(q.id);
          if (before && before.wgsl !== q.wgsl) problems.push(`"${q.id}" has two different definitions in the library`);
          all.set(q.id, q);
        }
        await engine.render({ width: 32, height: 32, samples: 1, denoise: 1.5 }, doc);
      } catch (e) { problems.push(...toDiagnostics(e).map((d) => `${d.code}: ${d.message}`)); }
      await settle(name, problems);
      const preview: string[] = [];
      try { await engine.render({ width: 32, height: 32, mode: 'preview' }, doc); } catch (e) { preview.push(...toDiagnostics(e).map((d) => `${d.code}: ${d.message}`)); }
      await settle(`${name}, preview`, preview);
    }
    // Programs that are exported but not used by any scene or default still have to compile.
    for (const q of Object.values(library) as Partial<SurfaceProgram>[]) if (typeof q === 'object' && typeof q.wgsl === 'string' && typeof q.id === 'string') (new RegExp(`fn ${q.id}\\(\\s*s\\s*:`).test(q.wgsl) ? surfaces : implicits).set(q.id, q as SurfaceProgram);
    // Alone, a program may use only what the contract gives it. Together, no two may collide.
    const attempt = async (name: string, code: string, pipeline: boolean): Promise<void> => {
      const problems: string[] = [];
      try { if (pipeline) await engine.gpu.device.createComputePipelineAsync({ label: name, layout: 'auto', compute: { module: engine.gpu.device.createShaderModule({ label: name, code }), entryPoint: 'main' } }); else engine.gpu.device.createShaderModule({ label: name, code }); } catch (e) { problems.push(String(e)); }
      await engine.gpu.device.queue.onSubmittedWorkDone();
      await settle(name, problems);
    };
    for (const q of surfaces.values()) await attempt(`finish ${q.id} alone`, SURFACE_WGSL + surfaceDispatch([q]), false);
    for (const q of implicits.values()) await attempt(`implicit ${q.id} alone`, q.wgsl, false);
    const glows: string[] = [];
    try { await (await import('./unlit.ts')).unlitKernels(engine); } catch (e) { glows.push(...toDiagnostics(e).map((d) => `${d.code}: ${d.message}`)); }
    await settle('unlit surface', glows);
    await attempt('all programs together', pathTracerWgsl([...surfaces.values()], DEFAULT_ENVIRONMENT, [...implicits.values()]), true);
    return { results, surfaces: [...surfaces.keys()].sort(), implicits: [...implicits.keys()].sort(), uncovered: engine.registry.list().filter((g) => !covered.has(g.id) && Object.values(g.outputs).some((o) => o.type !== 'camera')).map((g) => g.id) };
  },

  async picture(s: PictureSpec) {
    const doc = documentOf(s.scene, s.edits), { time, width, height, samples, denoise } = s;
    if (s.noise === undefined || s.mode === 'preview') {
      const f = await engine.render({ time, width, height, samples, denoise, mode: s.mode ?? 'final', ...(s.shot ? { shot: s.shot } : {}) }, doc);
      return { rgba: toBase64(f.pixels), ms: f.ms, ...(f.note ? { note: f.note } : {}) };
    }
    return engine.exclusive(async () => {
      const began = performance.now(), cooked = await engine.cook(time, doc), seed = 1_000_003 * (s.noise! + 1);
      await engine.advance(time);
      const view = engine.view(cooked, { time, width, height, ...(s.shot ? { shot: s.shot } : {}) });
      await engine.tracer.prepare(cooked.scene);
      engine.tracer.reset(width, height);
      for (let i = 0; i < samples; i++) await engine.tracer.sample(view, { seed });
      await engine.post.resolve(width, height, engine.tracer.accum!, engine.tracer.guide!, engine.tracer.samples, denoise, false, engine.tracer.lens);
      return { rgba: toBase64(await engine.gpu.readRgba8(await engine.post.finish(cooked.document.grade, seed % 65521))), ms: performance.now() - began };
    });
  },

  /** Costs of one scene. Each sample is timed between two runs of the reference kernel. */
  async profile(s: { scene: string; time: number; width: number; height: number; rounds: number; shot?: string }) {
    engine.dispose();
    engine = await create();
    await drainShaders();
    const reference = new Reference(engine.gpu), doc = documentOf(s.scene);
    await reference.run();
    const base = memory().bytes;
    const cookStart = performance.now(), cooked = await engine.cook(s.time, doc), cookMs = performance.now() - cookStart;
    await engine.advance(s.time);
    const view = engine.view(cooked, { time: s.time, width: s.width, height: s.height, ...(s.shot ? { shot: s.shot } : {}) });
    const prepareStart = performance.now();
    await engine.tracer.prepare(cooked.scene);
    const prepareMs = performance.now() - prepareStart;
    engine.tracer.reset(s.width, s.height);
    for (let i = 0; i < 3; i++) await engine.tracer.sample(view, { seed: 1 }); // lets the tile size settle
    const rounds: { reference: number; sample: number; wall: number; topLevel: number }[] = [];
    for (let i = 0; i < s.rounds; i++) {
      const wall = { ms: 0 };
      const { passes } = await timePasses(engine.gpu.device, async () => {
        await reference.run();
        const t = performance.now();
        await engine.tracer.sample(view, { seed: 1 });
        wall.ms = performance.now() - t;
        await reference.run();
      });
      const sum = (f: (name: string) => boolean): number => passes.filter((p) => f(p.pipeline)).reduce((a, p) => a + p.ms, 0);
      rounds.push({ reference: sum((n) => n === 'lab reference') / 2, sample: sum((n) => n === 'pathtracer'), wall: wall.ms, topLevel: engine.tracer.stats.topLevelMs });
    }
    const post: { passes: Record<string, number>; reference: number }[] = [];
    for (let i = 0; i < 9; i++) {
      const { passes } = await timePasses(engine.gpu.device, async () => {
        await reference.run();
        await engine.post.resolve(s.width, s.height, engine.tracer.accum!, engine.tracer.guide!, engine.tracer.samples, 1.5, false, engine.tracer.lens);
        await engine.post.finish(cooked.document.grade, 1);
        await engine.gpu.device.queue.onSubmittedWorkDone();
        await reference.run();
      });
      const all: Record<string, number> = {};
      for (const p of passes) all[p.pipeline] = (all[p.pipeline] ?? 0) + p.ms;
      const { 'lab reference': twice = 0, ...own } = all;
      post.push({ passes: own, reference: twice / 2 });
    }
    const { pipelines } = await drainShaders(), stats = engine.tracer.stats;
    const bytes = memory().bytes - base;
    reference.dispose();
    return { cookMs, prepareMs, blasMs: stats.blasMs, compileMs: pipelines.reduce((a, p) => a + p.ms, 0), triangles: stats.triangles, uniqueMeshes: stats.uniqueMeshes, instances: stats.instances, lights: stats.lights, bytes, rounds, post };
  },

  /**
   * Plays consecutive frames of every shot in the way the studio does, and waits for the GPU after each one. A scene that
   * `needsTracing` picks gets one traced sample at 0.4 of the size, as in the studio. Showing the picture in a window is not included.
   */
  async play(s: { scene: string; width: number; height: number; frames: number }) {
    const doc = documentOf(s.scene), shots: { shot: string; traced: boolean; missing: string[]; width: number; height: number; cook: number[]; steps: number[]; total: number[] }[] = [];
    for (const { id, start } of doc.shots) shots.push(await engine.exclusive(async () => {
      const first = await engine.cook(start, doc);
      const traced = render.needsTracing?.(first.scene) ?? first.scene.instances.some((i) => i.shape.kind === 'implicit'); // older sources lack the rule
      const size = (n: number): number => Math.round((n * (traced ? 0.4 : 1)) / 8) * 8, width = size(s.width), height = size(s.height);
      const cook: number[] = [], steps: number[] = [], total: number[] = [], warm = 8;
      for (let i = 0; i < warm + s.frames; i++) {
        const time = (start + i / doc.fps) % doc.duration, t0 = performance.now(), cooked = await engine.cook(time, doc), t1 = performance.now();
        await engine.advance(time);
        const t2 = performance.now(), view = engine.view(cooked, { time, width, height, shot: id });
        if (traced) {
          const { tracer, post } = engine;
          await engine.check(cooked); tracer.reset(width, height);
          await tracer.sample(view, { seed: 1 });
          await post.resolve(width, height, tracer.accum!, tracer.guide!, 1, 2.5, false, tracer.lens); await post.finish(doc.grade, 1);
        } else await engine.preview(view);
        await engine.gpu.device.queue.onSubmittedWorkDone();
        if (i >= warm) { cook.push(t1 - t0); steps.push(t2 - t1); total.push(performance.now() - t0); }
      }
      return { shot: id, traced, missing: traced ? [] : [...await engine.notDrawnInPreview(first.scene)], width, height, cook, steps, total };
    }));
    return { fps: doc.fps, shots };
  },

  /** Opens, resizes, edits and closes scenes, and counts what stays behind. */
  async lifecycle(s: { cycles: number }) {
    engine.dispose();
    const before = memory();
    engine = await create();
    const names = listScenes().map((x) => x.name), after: number[] = [], bytes: number[] = [];
    for (let i = 0; i < s.cycles; i++) {
      for (const name of names) {
        const doc = findScene(name);
        for (const [width, height] of [[64, 36], [48, 48]]) await engine.render({ width, height, samples: 1, time: (i % 3) * 0.25 }, doc);
        await engine.render({ width: 64, height: 36, samples: 1 }, { ...doc, seed: doc.seed + i + 1 }); // cooks everything again
      }
      // Memory follows the time and the seed, so every cycle ends with the same pictures before anything is counted.
      for (const name of names) await engine.render({ width: 64, height: 36, samples: 1, time: 0 }, findScene(name));
      const m = memory(); after.push(m.objects); bytes.push(m.bytes);
    }
    const tracked = engine.gpu.memory, seen = memory();
    engine.dispose();
    const left = memory();
    // The preview keeps a few scenes and drops the rest. Its last objects go with the device, so it is counted by itself.
    engine = await create();
    const drawn: string[] = [];
    for (const name of names) if (!render.needsTracing?.((await engine.cookAside(findScene(name))).scene)) drawn.push(name);
    const previews: number[] = [], kept = memory().objects;
    for (let i = 0; i <= s.cycles; i++) {
      for (const name of drawn) for (const f of [0, 1, 2, 3]) { const doc = findScene(name); await engine.render({ width: 64, height: 36, time: f / doc.fps, mode: 'preview' }, doc); }
      if (i > 0) previews.push(memory().objects - kept); // the first round only fills what the preview keeps
    }
    engine.dispose();
    engine = await create();
    return { drawn, previews, before: before.objects, after, bytes, untrackedObjects: seen.objects - before.objects - tracked.objects, left: left.objects - before.objects, leftLabels: left.labels };
  },

  /**
   * Light with a cone. It reaches the camera in four ways, and each one has its own line in the kernel: a sampled light on a
   * matt floor, a chance hit from a mirror, both at once on a glossy floor, and a sampled light in fog.
   */
  async cones() {
    const out: Case[] = [], floor = extrude({ outer: circle(50, 64) }, { y0: -1, y1: 0 }), h = 3, rho = 0.5;
    const spread = 20, edge = Math.cos((spread * Math.PI) / 180), soft = edge + (1 - edge) * 0.25;
    const cone = (c: number): number => { const t = Math.min(1, Math.max(0, (c - edge) / (soft - edge))); return t * t * (3 - 2 * t); };
    const lamp = (radius: number, radiance: number, spread?: number, x = 0): AreaLight => ({ name: 'l', shape: 'disc', position: [x, h, 0], target: [x, 0, 0], size: [2 * radius, 2 * radius], radiance: [radiance, radiance, radiance], ...(spread === undefined ? {} : { spread }) });
    const room = (m: Partial<Material>, light: AreaLight): SceneValue => ({ kind: 'scene', instances: [still(floor, material(m))], lights: [light], environment: uniform(0) });
    const SIZE = 64, PART = 0.25, GRID = 9;
    /** Mean of f over the part of the picture that is measured: the point on the floor, and the direction back to the camera. */
    const overPatch = (pose: CameraPose, f: (p: Vec3, back: Vec3) => number): number => {
      const b = cameraBasis(pose, SIZE, 0.01);
      let sum = 0;
      for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
        const u = (((i + 0.5) / GRID) * 2 - 1) * PART, v = (((j + 0.5) / GRID) * 2 - 1) * PART, d = normalize([0, 1, 2].map((k) => b.forward[k] + u * b.right[k] + v * b.up[k]) as unknown as Vec3), t = -pose.position[1] / d[1];
        sum += f([pose.position[0] + t * d[0], 0, pose.position[2] + t * d[2]], [-d[0], -d[1], -d[2]]) / GRID ** 2;
      }
      return sum;
    };
    /** Integral over the disc of brdf · radiance shape · cos · cos / distance². The light faces straight down. */
    const overDisc = (p: Vec3, radius: number, rings: number, brdf: (wi: Vec3) => number, shape: (c: number) => number): number => {
      let sum = 0;
      for (let j = 0; j < rings; j++) for (let k = 0; k < 2 * rings; k++) {
        const r = radius * Math.sqrt((j + 0.5) / rings), a = ((k + 0.5) / (2 * rings)) * TAU, to: Vec3 = [r * Math.cos(a) - p[0], h, r * Math.sin(a) - p[2]], d = Math.hypot(...to), c = h / d;
        sum += (brdf([to[0] / d, c, to[2] / d]) * shape(c) * c * c) / d ** 2;
      }
      return (sum * Math.PI * radius ** 2) / (2 * rings ** 2);
    };
    const matt = { baseColor: [rho, rho, rho] as const, ior: 1 }, full = (): number => 1;
    const above = (x: number): CameraPose => ({ position: [x, 2.5, 0], target: [x, 0, 0], up: [0, 0, -1], focalLength: 400, fStop: Infinity });
    for (const [place, x] of [['under its axis', 0], ['in its soft edge', 1], ['outside', 2]] as const) {
      const { mean } = await measure(room(matt, lamp(0.3, 50, spread)), above(x), SIZE, 256, PART, 1);
      const want = 50 * overPatch(above(x), (p) => overDisc(p, 0.3, 24, () => rho / Math.PI, cone));
      out.push({ name: `light with a cone on a matt floor, ${place}`, got: mean[1], want, tolerance: Math.max(1e-6, want * 0.02) });
    }
    {
      const [none, open] = [await measure(room(matt, lamp(0.3, 50)), above(1), SIZE, 16, PART, 1), await measure(room(matt, lamp(0.3, 50, 90)), above(1), SIZE, 16, PART, 1)];
      out.push({ name: 'a spread of 90 is no cone (relative)', got: open.mean[1] / none.mean[1], want: 1, tolerance: 1e-5 });
    }
    // The next two compare with the same light without its cone, so that nothing but the cone counts.
    const seen = (x: number, angle: number): CameraPose => ({ position: [x + 2 * Math.sin(angle), 2 * Math.cos(angle), 0], target: [x, 0, 0], focalLength: 400, fStop: Infinity });
    {
      const pose = seen(1, Math.atan(1 / h)), pair: number[] = [];
      for (const light of [lamp(0.9, 1, spread), lamp(0.9, 1)]) pair.push((await measure(room({ metallic: 1, roughness: 0 }, light), pose, SIZE, 64, PART, 2)).mean[1]);
      out.push({ name: 'light with a cone seen in a mirror (relative)', got: pair[0] / pair[1], want: overPatch(pose, (_p, back) => cone(back[1])), tolerance: 0.01 });
    }
    for (const roughness of [0.2, 0.45]) {
      const pose = seen(0.9, Math.atan(0.9 / h)), pair: number[] = [], a2 = roughness ** 4;
      const ggx = (o: Vec3) => (i: Vec3): number => {
        const m = normalize([o[0] + i[0], o[1] + i[1], o[2] + i[2]]), D = a2 / (Math.PI * (m[1] * m[1] * (a2 - 1) + 1) ** 2);
        return (D * 0.5) / (i[1] * Math.sqrt(a2 + (1 - a2) * o[1] ** 2) + o[1] * Math.sqrt(a2 + (1 - a2) * i[1] ** 2));
      };
      for (const light of [lamp(1, 1, spread), lamp(1, 1)]) pair.push((await measure(room({ metallic: 1, roughness }, light), pose, SIZE, 256, PART, 2)).mean[1]);
      const part = (shape: (c: number) => number): number => overPatch(pose, (p, back) => overDisc(p, 1, 96, ggx(back), shape));
      out.push({ name: `light with a cone on a glossy floor, roughness ${roughness} (relative)`, got: pair[0] / pair[1], want: part(cone) / part(full), tolerance: 0.01 });
    }
    {
      // The camera looks along x at height 0, and the light hangs over x = 5.
      const sigma = 0.15, albedo = 0.8, reach = 20, T = 4000, radius = 0.5, foggy = { program: { id: 'lab_fog', wgsl: 'fn lab_fog(p: vec3f, a: vec4f, b: vec4f) -> f32 { return a.x; }' }, a: [sigma, 0, 0, 0], albedo: [albedo, albedo, albedo], anisotropy: 0, maxDistance: reach } as const;
      let want = 0;
      for (let i = 0; i < T; i++) { const t = ((i + 0.5) / T) * reach; want += (reach / T) * sigma * albedo * Math.exp(-sigma * t) * overDisc([t - 5, 0, 0], radius, 16, (wi) => Math.exp((-sigma * h) / wi[1]) / (4 * Math.PI * wi[1]), cone); }
      const { mean } = await measure({ kind: 'scene', instances: [], lights: [lamp(radius, 40, spread, 5)], environment: uniform(0), medium: foggy }, { position: [0, 0, 0], target: [10, 0, 0], focalLength: 400, fStop: Infinity }, SIZE, 256, 1, 0);
      out.push({ name: 'light with a cone in even fog (relative)', got: mean[1] / (40 * want), want: 1, tolerance: 0.02 });
    }
    return out;
  },

  /** Pictures whose answer is known from physics, not from an earlier picture. */
  async physics() {
    const out: Case[] = [];
    const round = shapes();
    // White furnace: a body that absorbs nothing vanishes in a uniform room. Any other value is lost or invented energy.
    for (const roughness of [0.05, 0.25, 0.5, 0.8, 1]) {
      const { mean } = await measure({ kind: 'scene', instances: [still(round.sphere, material({ metallic: 1, roughness }))], lights: [], environment: uniform(1) }, FRONT, 64, 128, 0.25, 12);
      out.push({ name: `furnace, white metal, roughness ${roughness}`, got: mean[1], want: 1, tolerance: 0.05 });
    }
    for (const [name, m] of Object.entries({ 'white dielectric': material({ roughness: 0.4 }), 'white under clear coat': material({ roughness: 0.4, coat: 1 }), 'brushed white metal': material({ metallic: 1, roughness: 0.4, anisotropy: 0.85 }) })) {
      const { mean } = await measure({ kind: 'scene', instances: [still(round.sphere, m)], lights: [], environment: uniform(1) }, FRONT, 64, 128, 0.25, 12);
      out.push({ name: `furnace, ${name}`, got: mean[1], want: 1, tolerance: 0.02, atMost: true });
    }
    {
      const { mean } = await measure({ kind: 'scene', instances: [still(round.sphere, material({ roughness: 0, ior: 1.5, transmission: 1 }))], lights: [], environment: uniform(1) }, FRONT, 64, 128, 0.25, 24);
      out.push({ name: 'furnace, clear glass', got: mean[1], want: 1, tolerance: 0.02 });
    }
    {
      const { mean } = await measure({ kind: 'scene', instances: [still(round.sphere, material({ roughness: 0.42, ior: 1.5, transmission: 1 }))], lights: [], environment: uniform(1) }, FRONT, 64, 128, 0.25, 24);
      out.push({ name: 'furnace, frosted glass', got: mean[1], want: 1, tolerance: 0.02 });
      // From FROSTED on, lamps are looked for through the rough surface. That must not change the light, so both sides of the limit show the same.
      const lit = async (roughness: number): Promise<number> => (await measure({ kind: 'scene', instances: [still(round.sphere, material({ roughness, ior: 1.5, transmission: 1 }))], lights: [{ name: 'l', shape: 'rect', position: [0, 4, -3], target: [0, 0, 0], size: [6, 6], radiance: [1, 1, 1] }], environment: uniform(0) }, FRONT, 64, 1024, 0.25, 12)).mean[1];
      out.push({ name: 'a lamp through frosted glass, with and without looking for it (relative)', got: (await lit(FROSTED)) / (await lit(FROSTED - 1e-4)), want: 1, tolerance: 0.02 });
    }
    // Irradiance of a coaxial disc on a matt floor: E = πL·R²/(R²+h²), and the floor reflects ρE/π.
    const floor = extrude({ outer: circle(50, 64) }, { y0: -1, y1: 0 }), L = 5, R = 2, h = 3, rho = 0.5;
    const down: CameraPose = { position: [0, 2.5, 0], target: [0, 0, 0], up: [0, 0, -1], focalLength: 400, fStop: Infinity };
    for (const [shape, size, want] of [
      ['disc', [2 * R, 2 * R], (rho * L * R * R) / (R * R + h * h)],
      // Rectangle a × b straight above: configuration factor of a differential element to a parallel rectangle, four corners.
      ['rect', [2 * R, 2 * R], (() => { const x = R / h, k = Math.sqrt(1 + x * x); return rho * L * 4 * (1 / (2 * Math.PI)) * 2 * (x / k) * Math.atan(x / k); })()],
    ] as const) {
      const { mean } = await measure({ kind: 'scene', instances: [still(floor, material({ baseColor: [rho, rho, rho], ior: 1 }))], lights: [{ name: 'l', shape, position: [0, h, 0], target: [0, 0, 0], size, radiance: [L, L, L] }], environment: uniform(0) }, down, 64, 64, 1, 1);
      out.push({ name: `${shape} light on a matt floor`, got: mean[1], want, tolerance: 0.02 });
    }
    // Fog. Through an absorbing one the room dims by exp(−σ·distance). In a scattering one, light that turns once towards
    // the camera is an integral along the ray and over the disc, done here by plain quadrature.
    const fog = (sigma: number, albedo: number, anisotropy: number, maxDistance: number): SceneValue['medium'] => ({ program: { id: 'lab_fog', wgsl: 'fn lab_fog(p: vec3f, a: vec4f, b: vec4f) -> f32 { return a.x; }' }, a: [sigma, 0, 0, 0], albedo: [albedo, albedo, albedo], anisotropy, maxDistance });
    const along: CameraPose = { position: [0, 0, 0], target: [10, 0, 0], focalLength: 400, fStop: Infinity };
    {
      const { mean } = await measure({ kind: 'scene', instances: [], lights: [], environment: uniform(1), medium: fog(0.1, 0, 0, 10) }, along, 64, 16, 1, 0);
      out.push({ name: 'absorbing fog in front of a uniform room', got: mean[1], want: Math.exp(-1), tolerance: 0.004 });
    }
    for (const g of [0, 0.6]) {
      const sigma = 0.15, albedo = 0.8, reach = 20, radiance = 40, radius = 0.5, light: [number, number, number] = [5, 3, 0], T = 2000, U = 12, V = 24;
      let want = 0;
      for (let i = 0; i < T; i++) for (let j = 0; j < U; j++) for (let k = 0; k < V; k++) {
        const t = ((i + 0.5) / T) * reach, r = radius * Math.sqrt((j + 0.5) / U), a = ((k + 0.5) / V) * 2 * Math.PI;
        const x = light[0] + r * Math.cos(a) - t, y = light[1], z = r * Math.sin(a), d = Math.hypot(x, y, z), c = x / d;
        want += (albedo * sigma * Math.exp(-sigma * (t + d)) * ((1 - g * g) / (4 * Math.PI * (1 + g * g - 2 * g * c) ** 1.5)) * radiance * (y / d) / d ** 2) * (reach / T) * ((Math.PI * radius ** 2) / (U * V));
      }
      const { mean } = await measure({ kind: 'scene', instances: [], lights: [{ name: 'l', shape: 'disc', position: light, target: [5, 0, 0], size: [2 * radius, 2 * radius], radiance: [radiance, radiance, radiance] }], environment: uniform(0), medium: fog(sigma, albedo, g, reach) }, along, 64, 128, 1, 0);
      out.push({ name: `light scattered once by even fog, g ${g} (relative)`, got: mean[1] / want, want: 1, tolerance: 0.02 });
    }
    // Older revisions have lights without a cone. The report names what it left out.
    const skipped: string[] = [];
    out.push(...(await (await import('./blur.ts')).blur(engine)), ...(await (await import('./even.ts')).even(engine)));
    if (/interface AreaLight \{[^}]*\breadonly spread\?/.test(contracts)) out.push(...(await this.cones())); else skipped.push('lights with a cone, because AreaLight has no `spread` in these sources');
    if (/\breadonly unlit\?/.test(contracts)) out.push(...(await (await import('./unlit.ts')).unlit(engine))); else skipped.push('unlit surfaces, because Material has no `unlit` in these sources');
    // One ball, three representations.
    const lit = (shape: Shape): SceneValue => ({ kind: 'scene', instances: [still(shape, material({ baseColor: [0.8, 0.5, 0.3], metallic: 1, roughness: 0.3 }))], environment: uniform(0.1), lights: [{ name: 'l', shape: 'rect', position: [-6, 8, 9], target: [0, 0, 0], size: [5, 5], radiance: [6, 6, 6] }] });
    const exact = await measure(lit(round.sphere), FRONT, 128, 96, 1);
    for (const kind of ['mesh', 'implicit'] as const) {
      const other = await measure(lit(round[kind]), FRONT, 128, 96, 1);
      const worst = Math.max(...exact.blocks.map((v, i) => Math.abs(v - other.blocks[i]) / Math.max(v, 0.05)));
      out.push({ name: `${kind} ball against the exact sphere, worst block`, got: worst, want: 0, tolerance: 0.06 });
    }
    return { cases: out, skipped };
  },

  /** Beams of light, traced from the lamp, against geometry and optics. Loaded late, because older revisions have no beams. */
  optics: async () => (await import('./optics.ts')).optics(engine),
  /** Transparent pictures against geometry and against pictures with their background. */
  alpha: async () => (await import('./alpha.ts')).alpha(engine),
  images: async () => (await import('./images.ts')).images(engine),

  /** Cooks random siblings of a scene, as the variation explorer does. Refusals are legal, but each one is a blank tile. */
  async variations(s: { scene: string; count: number; amount: number }) {
    const refused: { seed: number; code: string; message: string }[] = [];
    for (let seed = 1; seed <= s.count; seed++) {
      try { await engine.cook(0, engine.variation(seed, s.amount, undefined, findScene(s.scene))); } catch (e) { const d = toDiagnostics(e)[0]; refused.push({ seed, code: d.code, message: `${d.path ?? ''} ${d.message}`.slice(0, 200) }); }
    }
    return { count: s.count, refused };
  },

  /** The number that a scene gives to a parameter now. */
  value(s: { scene: string; node: string; param: string }): number {
    const doc = findScene(s.scene), node = doc.nodes.find((n) => n.id === s.node);
    if (!node) throw new Error(`${s.scene} has no node ${s.node}`);
    const g = engine.registry.resolve(node.generator);
    if (doc.tracks?.some((t) => t.node === s.node && t.param === s.param)) throw new Error(`${s.scene} ${s.node}.${s.param} is animated, so it has no single value`);
    const v = (resolveParams(g.params, node.params ?? {}).values as Record<string, unknown>)[s.param];
    if (typeof v !== 'number') throw new Error(`${s.scene} ${s.node}.${s.param} is not a number`);
    return v;
  },

  defaults: () => Object.fromEntries(engine.registry.list().map((g) => [g.id, resolveParams(g.params, {}).values])),
  /** After the GPU process died: is the loss reported, and does a new engine work in the same page? */
  async recover() {
    for (let i = 0; i < 50 && lost.length === 0; i++) await new Promise((r) => setTimeout(r, 100));
    const reported = [...lost];
    engine = await create();
    const f = await engine.render({ width: 32, height: 32, samples: 1 }, findScene(listScenes()[0].name));
    return { reported, rendered: f.pixels.some((v, i) => i % 4 !== 3 && v > 0) };
  },
};
export type Lab = typeof lab;
Object.assign(window, { lab });
