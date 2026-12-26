import type { Gpu } from '@genesis/gpu';
import type { Environment, FourNumbers } from '@genesis/sdk';
import { environmentWgsl } from './pathtracer.wgsl.ts';

/** Pixels around the horizon in the picture that mirrors read. Clouds that drift are drawn again for every picture, so theirs is smaller. */
const AROUND = 2048, AROUND_MOVING = 1024;
/** Finds the place of a direction in the picture of everything around. */
export const AROUND_WGSL = /* wgsl */ `
fn around_seen(sky: texture_2d<f32>, smooth_: sampler, d: vec3f) -> vec3f {
  return textureSampleLevel(sky, smooth_, vec2f(0.5 + atan2(d.z, d.x) * 0.15915494, acos(clamp(d.y, -1.0, 1.0)) * 0.31830989), 0.0).rgb;
}`;
/** `plain` draws the soft surroundings, which compile in a moment. */
export const skyPictureWgsl = (e: Environment, plain: boolean): string => /* wgsl */ `${environmentWgsl(e)}
struct Seen { right: vec4f, up: vec4f, ahead: vec4f, a: vec4f, b: vec4f, size: vec2f, around: f32 }
@group(0) @binding(0) var<uniform> seen: Seen;
@group(0) @binding(1) var seen_out: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let at = (vec2f(g.xy) + 0.5) / seen.size; if (any(at >= vec2f(1.0))) { return; }
  let turn = (at.x - 0.5) * 6.28318531; let down = at.y * 3.14159265;
  let d = select(normalize(seen.ahead.xyz + seen.right.xyz * (at.x * 2.0 - 1.0) + seen.up.xyz * (1.0 - at.y * 2.0)), vec3f(cos(turn) * sin(down), cos(down), sin(turn) * sin(down)), seen.around > 0.5);
  textureStore(seen_out, vec2i(g.xy), vec4f(clamp(surroundings${plain ? '_soft' : ''}(d, seen.a, seen.b), vec3f(0.0), vec3f(6e4)), 1.0));
}`;

/** Axes of a camera, as long as half the picture is wide and high at a distance of 1. */
export interface Axes { readonly right: readonly number[]; readonly up: readonly number[]; readonly ahead: readonly number[] }

/**
 * Surroundings that take long to compile, such as clouds, drawn into pictures by one shader of their own. The materials of the preview read them there,
 * so that no other shader contains them. Until that one is compiled, the soft surroundings can stand in.
 */
export class SkyPicture {
  private readonly gpu: Gpu;
  private readonly full: Promise<GPUComputePipeline>;
  private readonly plain: () => Promise<GPUComputePipeline>;
  private there: GPUComputePipeline | null = null;
  private readonly numbers: readonly GPUBuffer[];
  /** Everything around, for mirrors. Drawn again only when it changed. */
  readonly around: GPUTexture | null;
  private last = '';

  constructor(gpu: Gpu, e: Environment, mirrors: boolean) {
    const at = (x: Environment['a'], t: number): string => String(typeof x === 'function' ? x(t) : x), moves = [0.37, 1.9].some((t) => at(e.a, t) !== at(e.a, 0) || at(e.b, t) !== at(e.b, 0)), wide = moves ? AROUND_MOVING : AROUND;
    this.gpu = gpu; this.full = SkyPicture.compile(gpu, e); this.plain = () => gpu.compute('plain sky', skyPictureWgsl(e, true));
    this.full.then((p) => { this.there = p; }, () => undefined);   // a fault comes again when it is drawn
    this.numbers = [0, 1].map(() => gpu.buffer('sky numbers', 96, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST));
    this.around = mirrors ? skyTexture(gpu, 'sky around', wide, wide / 2) : null;
  }
  static compile(gpu: Gpu, e: Environment): Promise<GPUComputePipeline> { return gpu.compute('sky', skyPictureWgsl(e, false)); }

  /** Draws the sky behind the scene into `out`. Unless `patient`, the soft surroundings stand in while the full ones are compiled. Then the answer is a promise of those. */
  async draw(out: GPUTexture, axes: Axes, a: FourNumbers, b: FourNumbers, patient: boolean): Promise<{ readonly better: Promise<unknown> | null }> {
    // The card has the shaders of a known sky within a moment.
    const full = this.there ?? (await (patient ? this.full : Promise.race([this.full, new Promise<null>((r) => setTimeout(r, 30, null))]))), pipeline = full ?? (await this.plain());
    const { device } = this.gpu, e = device.createCommandEncoder({ label: 'sky' }), key = `${full !== null} ${a.join()} ${b.join()}`, pass = e.beginComputePass();
    pass.setPipeline(pipeline);
    const put = (i: number, to: GPUTexture): void => {
      device.queue.writeBuffer(this.numbers[i], 0, new Float32Array([...axes.right, 0, ...axes.up, 0, ...axes.ahead, 0, ...a, ...b, to.width, to.height, i, 0]));
      pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.numbers[i] } }, { binding: 1, resource: to.createView() }] }));
      pass.dispatchWorkgroups(Math.ceil(to.width / 8), Math.ceil(to.height / 8));
    };
    put(0, out);
    if (this.around && key !== this.last) { put(1, this.around); this.last = key; }
    pass.end(); device.queue.submit([e.finish()]);
    return { better: full ? null : this.full.catch(() => undefined) };
  }
  dispose(): void { this.gpu.free(this.around, ...this.numbers); }
}
export const skyTexture = (gpu: Gpu, label: string, w: number, h: number): GPUTexture => gpu.texture(label, w, h, 'rgba16float', GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING);
