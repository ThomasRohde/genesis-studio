import { GenesisError, type BeamLight, type Environment, type SceneValue, type SurfaceProgram, type TracedShape } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { BEAM_FLOATS, JOB_BYTES, lightTracerWgsl, MAX_PHOTONS, mergeWgsl } from './lighttracer.wgsl.ts';
import { lightFrame } from './frame.ts';
import { unlitOf } from './unlit.ts';

const refuse = (code: string, message: string, hint: string): never => { throw new GenesisError({ severity: 'error', code, message, hint }); };
const within = (x: number, lo: number, hi: number): boolean => x >= lo && x <= hi;

/** One row per beam that is on, laid out as `Beam` in the kernel. Photons are dealt out by luminous flux. */
export function packBeams(all: readonly BeamLight[]): Float32Array<ArrayBuffer> {
  for (const b of all) if (!(b.size[0] > 0 && b.size[1] > 0) || !b.irradiance.every((e) => e >= 0 && e < Infinity)) refuse('beam.size', `beam "${b.name}" has an impossible size or irradiance`, 'the size is above 0, and the irradiance is 0 or more');
  const beams = all.filter((b) => b.irradiance.some((e) => e > 0));
  const f = new Float32Array(beams.length * BEAM_FLOATS), flux = beams.map((b) => {
    const area = b.shape === 'disc' ? (Math.PI / 4) * b.size[0] * b.size[1] : b.size[0] * b.size[1];
    return b.irradiance.map((e) => e * area);
  });
  const bright = flux.map((x) => 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]), sum = bright.reduce((a, x) => a + x, 0);
  let upto = 0;
  beams.forEach((b, i) => {
    const { pulses: p, spread = 0, falloff = 0 } = b, o = i * BEAM_FLOATS;
    if (!within(spread, 0, 60)) refuse('beam.spread', `beam "${b.name}" has a spread of ${spread}°`, 'use a half angle from 0 to 60');
    if (!within(falloff, 0, 1)) refuse('beam.falloff', `beam "${b.name}" has a falloff of ${falloff}`, 'use 0 to 1');
    if (p && !(p.speed > 0 && p.spacing > 0 && p.length > 0 && p.length <= p.spacing && within(p.rest ?? 0, 0, 1))) refuse('beam.pulses', `beam "${b.name}" has impossible pulses`, 'speed, spacing and length are above 0, length is at most the spacing, and rest is from 0 to 1');
    const { n, u, v } = lightFrame(b), share = bright[i] / sum;
    upto += share;
    f.set([...b.position, b.size[0] / 2, ...u, b.size[1] / 2, ...v, b.shape === 'disc' ? 1 : 0, ...n, (spread * Math.PI) / 180, ...flux[i], upto, share, falloff, p?.lead ?? 0, p?.rest ?? 0, p?.speed ?? 0, p?.spacing ?? 0, p ? p.length / p.spacing : 1], o);
  });
  return f;
}

/** Cells of the beam region: cubes, at most about four million. */
export function regionGrid(r: NonNullable<SceneValue['beamRegion']>, most = 4e6): { cell: number; dims: [number, number, number] } {
  const size = [0, 1, 2].map((k) => r.max[k] - r.min[k]);
  if (!size.every((x) => x > 0)) refuse('beam.region', 'the beam region is empty', 'every coordinate of max must be above min');
  let cell = Math.cbrt((size[0] * size[1] * size[2]) / most);
  const dims = (): [number, number, number] => size.map((x) => Math.max(1, Math.ceil(x / cell - 1e-6))) as [number, number, number];
  while (dims().reduce((a, x) => a * x, 1) > most) cell *= 1.01;
  return { cell, dims: dims() };
}

/** What the light tracer borrows from the path tracer for one sample. */
export interface PhotonPass { readonly bind: GPUBindGroup; readonly traced: GPUBindGroup | null; readonly guide: GPUBuffer; readonly width: number; readonly height: number }

/** The photon pass for the beams of a scene. It owns the integer picture and the grid, and adds to the guide buffer. */
export class LightTracer {
  private readonly gpu: Gpu;
  private readonly layout: GPUBindGroupLayout;
  private readonly none: GPUBindGroupLayout;
  private pipeline: GPUComputePipeline | null = null;
  private merge: GPUComputePipeline | null = null;
  private beams: GPUBuffer | null = null;
  private count = 0;
  private grid: { lo: readonly number[]; cell: number; dims: readonly [number, number, number] } | null = null;
  private splats: GPUBuffer | null = null;
  private readonly job: GPUBuffer;
  private readonly noneBind: GPUBindGroup;
  private reach = 1e6;
  private perDispatch = 1 << 14;
  /** World-space fluence of the beams per cell, summed over samples. Null without a region. */
  cells: GPUBuffer | null = null;

  constructor(gpu: Gpu) {
    this.gpu = gpu;
    const at = (binding: number, type: GPUBufferBindingType): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type, hasDynamicOffset: type === 'uniform' } });
    this.layout = gpu.device.createBindGroupLayout({ label: 'photons', entries: [at(0, 'uniform'), at(1, 'read-only-storage'), at(2, 'storage')] });
    this.none = gpu.device.createBindGroupLayout({ label: 'no traced shapes', entries: [] });
    this.noneBind = gpu.device.createBindGroup({ layout: this.none, entries: [] });
    this.job = gpu.buffer('photon jobs', 256 * 256, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
  }

  /** Compiles both kernels, and changes nothing that is in use. */
  compile(scene: SceneValue, own: GPUBindGroupLayout, tracedLayout: GPUBindGroupLayout | null, parts: { programs: readonly SurfaceProgram[]; environment: Environment; implicits: readonly SurfaceProgram[]; traced: readonly TracedShape[]; maps: boolean; holes: boolean }): Promise<[GPUComputePipeline, GPUComputePipeline]> {
    const region = scene.beamRegion && scene.medium ? scene.beamRegion : undefined, layout = this.gpu.device.createPipelineLayout({ bindGroupLayouts: [own, tracedLayout ?? this.none, this.layout] });
    return Promise.all([
      this.gpu.compute('photons', lightTracerWgsl(parts.programs, parts.environment, parts.implicits, parts.traced, scene.medium, region !== undefined, scene.instances.some((s) => unlitOf(s.material)), parts.maps, parts.holes), layout),
      this.gpu.compute('photon merge', mergeWgsl(region !== undefined)),
    ]);
  }
  async prepare(scene: SceneValue, own: GPUBindGroupLayout, tracedLayout: GPUBindGroupLayout | null, parts: { programs: readonly SurfaceProgram[]; environment: Environment; implicits: readonly SurfaceProgram[]; traced: readonly TracedShape[]; maps: boolean; holes: boolean }): Promise<void> {
    const data = packBeams(scene.beams ?? []), region = scene.beamRegion && scene.medium ? scene.beamRegion : undefined;
    [this.pipeline, this.merge] = await this.compile(scene, own, tracedLayout, parts);
    this.release();
    this.beams = this.gpu.storage('photon beams', data.length ? data : 4 * BEAM_FLOATS);
    this.count = data.length / BEAM_FLOATS;
    this.reach = Math.min(scene.medium?.maxDistance ?? 1e6, 1e6);
    if (region) {
      this.grid = { lo: region.min, ...regionGrid(region) };
      this.cells = this.gpu.storage('photon cells', this.cellCount * 16, GPUBufferUsage.COPY_SRC);
    }
  }
  private get cellCount(): number { return this.grid ? this.grid.dims[0] * this.grid.dims[1] * this.grid.dims[2] : 0; }
  /** The grid as the path tracer reads it: corner, cell size and cells per axis. */
  get region(): { lo: readonly number[]; cell: number; dims: readonly [number, number, number] } | null { return this.grid; }

  /** Forgets the light so far. Call it with the size of the next picture. */
  reset(width: number, height: number): void {
    const size = (width * height * 2 + this.cellCount) * 16;
    if (this.splats?.size !== size) { this.gpu.free(this.splats); this.splats = null; this.splats = this.gpu.storage('photon splats', size); }
    const e = this.gpu.device.createCommandEncoder();
    e.clearBuffer(this.splats!); if (this.cells) e.clearBuffer(this.cells);
    this.gpu.device.queue.submit([e.finish()]);
  }

  /** Photons per sample for a picture of this size. */
  static budget(width: number, height: number): number { return Math.min(MAX_PHOTONS, Math.max(1 << 17, Math.ceil((width * height) / 65536) * 65536)); }

  /** Sends one sample's worth of photons, in submissions of about 100 ms. The uniforms of the path tracer must be written. */
  async sample({ bind, traced, guide, width, height }: PhotonPass): Promise<void> {
    const { pipeline, merge, beams, splats, gpu } = this;
    if (!pipeline || !merge || !beams || !splats) throw new Error('prepare() and reset() must run before sample()');
    if (this.count === 0) return; // every lamp is off
    const total = LightTracer.budget(width, height), step = Math.max(this.perDispatch, Math.ceil(total / 255 / 64) * 64), jobs = Math.ceil(total / step), pixels = width * height, g = this.grid;
    const data = new ArrayBuffer(256 * jobs), f = new Float32Array(data), u = new Uint32Array(data);
    for (let i = 0; i < jobs; i++) {
      const o = i * 64;
      u.set([i * step, Math.min(step, total - i * step), total, this.count], o);
      if (g) { f.set(g.lo, o + 4); f[o + 7] = g.cell; u.set(g.dims, o + 8); }
      u[o + 11] = pixels; f[o + 12] = this.reach; u[o + 13] = pixels + this.cellCount;
    }
    gpu.device.queue.writeBuffer(this.job, 0, data);
    const group = gpu.device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.job, size: JOB_BYTES } }, { binding: 1, resource: { buffer: beams } }, { binding: 2, resource: { buffer: splats } }] });
    const began = performance.now();
    for (let i = 0; i < jobs; i++) {
      const e = gpu.device.createCommandEncoder({ label: `photons ${i}` }), pass = e.beginComputePass({ label: 'photons' });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind, [0]); pass.setBindGroup(1, traced ?? this.noneBind); pass.setBindGroup(2, group, [i * 256]);
      pass.dispatchWorkgroups(Math.ceil(Math.min(step, total - i * step) / 64));
      pass.end();
      if (i === jobs - 1) {
        const add = e.beginComputePass({ label: 'photon merge' }), groups = Math.ceil((pixels * 2 + this.cellCount) / 256), across = Math.min(groups, 32768);
        add.setPipeline(merge);
        add.setBindGroup(0, gpu.device.createBindGroup({ layout: merge.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.job, size: JOB_BYTES } }, { binding: 1, resource: { buffer: splats } }, { binding: 2, resource: { buffer: guide } }, ...(this.cells ? [{ binding: 3, resource: { buffer: this.cells } }] : [])] }));
        add.dispatchWorkgroups(across, Math.ceil(groups / across));
        add.end();
      }
      gpu.device.queue.submit([e.finish()]);
    }
    await gpu.device.queue.onSubmittedWorkDone();
    const ms = Math.max(performance.now() - began, 1);
    this.perDispatch = Math.max(4096, Math.floor(Math.min((step * 100 * jobs) / ms, step * 2, MAX_PHOTONS) / 64) * 64);
  }

  private release(): void { this.gpu.free(this.beams, this.cells, this.splats); this.beams = this.cells = this.splats = null; this.grid = null; }
  dispose(): void { this.release(); this.gpu.free(this.job); }
}
