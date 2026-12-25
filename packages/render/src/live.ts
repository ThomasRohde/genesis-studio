import type { Gpu } from '@genesis/gpu';
import type { CameraBasis } from './frame.ts';
import { COMPARE, DRESS, FOLLOW_SKIN, FOLLOW_VEIL, GROW, JOIN, SETTLE_SKIN, SETTLE_VEIL, SMOOTH_SKIN, SMOOTH_VEIL } from './live.wgsl.ts';

/** What the path tracer has for one picture of a scene in motion. */
export interface LiveInput {
  readonly accum: GPUBuffer; readonly guide: GPUBuffer;
  /** Traced size. It may change from picture to picture. */
  readonly width: number; readonly height: number;
  readonly samples: number; readonly jitter: readonly [number, number]; readonly camera: CameraBasis;
  /** Planes of the guides before those for motion, and what the scene has. */
  readonly planes: number; readonly volumes: boolean;
  /** First surfaces at a larger size, from `PathTracer.outline`. */
  readonly edges?: { readonly buffer: GPUBuffer; readonly width: number; readonly height: number; readonly jitter: readonly [number, number] };
}
interface Memory { readonly width: number; readonly height: number; readonly skin: GPUBuffer; readonly veil: GPUBuffer | null }
const SKIN_BYTES = 64, VEIL_BYTES = 48, UNIFORM_BYTES = 192;
const SKIN_STEPS = [1, 2, 4, 8, 16] as const, VEIL_STEPS = [1, 2, 4, 8] as const;

/** Turns noisy small pictures of a moving scene into clean large ones. It remembers what it needs from the pictures before. */
export class LiveFilter {
  /** Pictures that light is averaged over at most, and how strongly the rest of the noise is smoothed. */
  tune = { most: 32, strength: 3 };
  private readonly gpu: Gpu;
  private readonly uniform: GPUBuffer;
  private readonly fine: GPUBuffer;
  private dressed: { key: string; buffers: GPUBuffer[]; width: number; height: number } = { key: '', buffers: [], width: 0, height: 0 };
  private readonly sampler: GPUSampler;
  private was: Memory | null = null;
  private spare: Memory | null = null;
  private camera: CameraBasis | null = null;
  private work: { key: string; buffers: GPUBuffer[] } = { key: '', buffers: [] };
  private large: { key: string; textures: GPUTexture[] } = { key: '', textures: [] };
  private turn = 0;
  private fresh = true;

  constructor(gpu: Gpu) {
    this.gpu = gpu; this.uniform = gpu.buffer('live uniform', UNIFORM_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.fine = gpu.buffer('live outline uniform', UNIFORM_BYTES, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.sampler = gpu.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }
  /** The next picture does not follow on the last one. */
  forget(): void { this.fresh = true; }

  private memory(width: number, height: number, veiled: boolean): Memory {
    const m = this.spare; this.spare = null;
    if (m && m.width === width && m.height === height && (m.veil !== null) === veiled) return m;
    this.drop(m);
    return { width, height, skin: this.gpu.storage('live surfaces', width * height * SKIN_BYTES), veil: veiled ? this.gpu.storage('live volume', width * height * VEIL_BYTES) : null };
  }
  private drop(m: Memory | null): void { if (m) this.gpu.free(m.skin, m.veil); }

  /** Writes the picture into `into`, whose size is the full one. */
  async draw(x: LiveInput, into: GPUTexture): Promise<void> {
    const g = this.gpu, { width: w, height: h } = x, medium = x.planes >= 3, beams = x.planes >= 5, veiled = medium || x.volumes, W = into.width, H = into.height;
    const load = (name: string, code: string): Promise<GPUComputePipeline> => g.compute(`live ${name}`, code);
    const [follow, settle, join, grow, skinSteps, veilParts] = await Promise.all([
      load('follow', FOLLOW_SKIN), load('settle', SETTLE_SKIN), load('join', JOIN(veiled)), load('grow', GROW), Promise.all(SKIN_STEPS.map((s) => load(`smooth ${s}`, SMOOTH_SKIN(s)))),
      veiled ? Promise.all([load('follow volume', FOLLOW_VEIL), load('settle volume', SETTLE_VEIL), ...VEIL_STEPS.map((s) => load(`smooth volume ${s}`, SMOOTH_VEIL(s)))]) : null,
    ]);
    const { edges } = x, dress = edges ? await load('dress', DRESS(veiled)) : null;
    const next = this.memory(w, h, veiled);
    if (this.was && (this.was.veil !== null) !== veiled) { this.drop(this.was); this.was = null; }
    const key = `${w}x${h}${veiled}`;
    if (this.work.key !== key) { g.free(...this.work.buffers); this.work = { key, buffers: ['a', 'b', 'colour', 'flow', ...(veiled ? ['volume a', 'volume b', 'volume noise'] : [])].map((n) => g.storage(`live ${n}`, w * h * (n === 'volume noise' ? 8 : 16))) }; }
    if (this.large.key !== `${W}x${H}`) {
      g.free(...this.large.textures); this.fresh = true;
      this.large = { key: `${W}x${H}`, textures: [0, 1].map((i) => g.texture(`live picture ${i}`, W, H, 'rgba16float', GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING)) };
    }
    const cam = x.camera, old = this.fresh || !this.was ? null : this.was, o = (old && this.camera) || cam, first = !old;
    const data = new ArrayBuffer(UNIFORM_BYTES), f = new Float32Array(data), u = new Uint32Array(data);
    u.set([w, h, old?.width ?? w, old?.height ?? h, W, H, x.planes, (first ? 1 : 0) | (x.volumes ? 2 : 0) | (medium ? 4 : 0) | (beams ? 8 : 0)]);
    f.set([...x.jitter, x.samples, this.tune.strength, ...cam.position, cam.lensRadius / cam.pixelAngle, ...cam.right, cam.focus, ...cam.up, this.tune.most, ...cam.forward, 0, ...o.position, 0, ...o.right, 0, ...o.up, 0, ...o.forward, 0], 8);
    g.device.queue.writeBuffer(this.uniform, 0, data);
    if (edges) {   // the same camera for the large size
      const { width: ew, height: eh } = edges, key = `${ew}x${eh}`, d = this.dressed, was = d.width ? d : edges;
      u.set([ew, eh, was.width, was.height]); f.set(edges.jitter, 8); f[15] = (cam.lensRadius / cam.pixelAngle) * (ew / w);
      f[31] = w; f[35] = h; f[39] = x.jitter[0]; f[43] = x.jitter[1];
      if (d.key !== key) { g.free(...d.buffers); this.dressed = { key, width: ew, height: eh, buffers: ['colour', 'flow'].map((n) => g.storage(`live large ${n}`, ew * eh * 16)) }; }
      g.device.queue.writeBuffer(this.fine, 0, data);
    }

    const e = g.device.createCommandEncoder({ label: 'live' }), pass = e.beginComputePass({ label: 'live' }), U = { buffer: this.uniform };
    const run = (p: GPUComputePipeline, resources: readonly (GPUBuffer | GPUBindingResource)[], a = w, b = h, uniform = U): void => {
      pass.setPipeline(p);
      pass.setBindGroup(0, g.device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [uniform, ...resources].map((r, binding) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r })) }));
      pass.dispatchWorkgroups(Math.ceil(a / 8), Math.ceil(b / 8));
    };
    let [a, b, colour, flow, va, vb, noise] = this.work.buffers;
    const before = old ?? this.nothing(veiled);
    run(follow, [x.accum, x.guide, before.skin, next.skin]);
    run(settle, [next.skin, a]);
    for (const p of skinSteps) { run(p, [next.skin, a, b]); [a, b] = [b, a]; }
    if (veilParts) {
      const [followVeil, settleVeil, ...steps] = veilParts;
      run(followVeil, [x.guide, before.veil!, next.veil!]);
      run(settleVeil, [next.veil!, va, noise]);
      for (const p of steps) { run(p, [next.skin, va, noise, vb]); [va, vb] = [vb, va]; }
    }
    run(join, [x.guide, next.skin, a, colour, flow, ...(veiled ? [va, next.veil!] : [])]);
    const [from, to] = this.turn++ % 2 ? this.large.textures : [this.large.textures[1], this.large.textures[0]];
    const large = edges && this.dressed.buffers, V = { buffer: this.fine };
    if (edges) run(dress!, [edges.buffer, next.skin, a, colour, ...large!, ...(veiled ? [va, next.veil!] : [])], edges.width, edges.height, V);
    run(grow, [...(large ?? [colour, flow]), from.createView(), this.sampler, to.createView(), into.createView()], W, H, large ? V : U);
    pass.end();
    g.device.queue.submit([e.finish()]);
    this.spare = this.was; this.was = next; this.camera = cam; this.fresh = false;
  }
  private empty: Memory | null = null;
  /** Stands in for the picture before the first one. Nothing reads it. */
  private nothing(veiled: boolean): { skin: GPUBuffer; veil: GPUBuffer | null } { return veiled || !this.empty ? (this.empty ??= { width: 1, height: 1, skin: this.gpu.storage('live nothing', SKIN_BYTES), veil: this.gpu.storage('live nothing', VEIL_BYTES) }) : this.empty; }

  dispose(): void { this.drop(this.was); this.drop(this.spare); this.drop(this.empty); this.was = this.spare = this.empty = null; this.gpu.free(this.uniform, this.fine, ...this.dressed.buffers, ...this.work.buffers, ...this.large.textures); }
}

/** Tells when a picture that gets better and better does not change any more. */
export class Settled {
  private readonly gpu: Gpu;
  private old: GPUBuffer | null = null;
  private readonly found: GPUBuffer;
  constructor(gpu: Gpu) { this.gpu = gpu; this.found = gpu.storage('settled count', 4, GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST); }
  /** Share of the pixels that look different from the picture of the last call. The first call says 1. */
  async changed(now: GPUTexture): Promise<number> {
    const g = this.gpu, px = now.width * now.height, first = this.old?.size !== px * 4, pipeline = await g.compute('settled', COMPARE);
    if (first) { g.free(this.old); this.old = g.storage('settled picture', px * 4); }
    g.device.queue.writeBuffer(this.found, 0, new Uint32Array(1));
    const e = g.device.createCommandEncoder({ label: 'settled' }), p = e.beginComputePass();
    p.setPipeline(pipeline);
    p.setBindGroup(0, g.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: now.createView() }, { binding: 1, resource: { buffer: this.old! } }, { binding: 2, resource: { buffer: this.found } }] }));
    p.dispatchWorkgroups(Math.ceil(now.width / 8), Math.ceil(now.height / 8)); p.end();
    g.device.queue.submit([e.finish()]);
    const n = new Uint32Array(await g.readBytes(this.found))[0];
    return first ? 1 : n / px;
  }
  dispose(): void { this.gpu.free(this.old, this.found); this.old = null; }
}
