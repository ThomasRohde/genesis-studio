import { needsTracing } from '@genesis/render';
import type { CookedScene, Engine } from '@genesis/runtime';
import type { CameraPose } from '@genesis/sdk';

/** Pixels on the longer side at rest. More is hard to see and heats the card. */
const LONG = 1920, SAMPLES = 256, STEPS = [0.5, 0.625, 0.75, 1];
export interface Moment { readonly time: number; readonly playing: boolean; /** Somebody turns the camera just now. */ readonly turning: boolean; readonly camera: CameraPose | null }

/** Draws the scene into one canvas: at once while it moves, and finer and finer while it rests. */
export class Picture {
  private readonly engine: Engine;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: GPUCanvasContext;
  private readonly blit: GPURenderPipeline;
  private readonly sampler: GPUSampler;
  private seen = '';
  private samples = 0;
  private speed = 1;
  private slow = 0;

  constructor(engine: Engine, canvas: HTMLCanvasElement) {
    const { device } = engine.gpu, format = navigator.gpu.getPreferredCanvasFormat();
    this.engine = engine; this.canvas = canvas; this.context = canvas.getContext('webgpu')!;
    this.context.configure({ device, format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ label: 'present', code: `
@group(0) @binding(0) var picture: texture_2d<f32>; @group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(picture, smp, v.uv); }` });
    this.blit = device.createRenderPipeline({ label: 'present', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  /** Draws what changed, or one sample more. False when the picture is finished. */
  async draw({ time, playing, turning, camera }: Moment): Promise<boolean> {
    const { engine, canvas } = this, cooked = await engine.cook(time), moved = await engine.advance(time, true), traced = needsTracing(cooked.scene), moving = playing || turning;
    const box = [canvas.clientWidth, canvas.clientHeight], scale = Math.min(devicePixelRatio, LONG / Math.max(1, ...box)) * (moving ? this.speed * (traced ? 0.4 : 1) : 1);
    const [w, h] = box.map((x) => Math.max(64, Math.round((x * scale) / 8) * 8)), key = `${cooked.revision}|${time}|${w}x${h}|${JSON.stringify(camera)}`;
    const base = engine.view(cooked, { time, width: w, height: h }), view = camera ? { ...base, camera: () => camera } : base, began = performance.now();
    if (key !== this.seen || moved) {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      this.seen = key; this.samples = 0;
      if (traced) await this.sample(cooked, view, true); else this.present(await engine.preview(view));
      await engine.gpu.device.queue.onSubmittedWorkDone();
      if (moving) this.pace(performance.now() - began, 1000 / cooked.document.fps);
      return true;
    }
    if (moving || this.samples >= SAMPLES) return moving;
    await this.sample(cooked, view, traced);
    await engine.gpu.device.queue.onSubmittedWorkDone();
    return true;
  }
  /** `always` shows the picture also while it is still coarse, because there is no better one. */
  private async sample(cooked: CookedScene, view: ReturnType<Engine['view']>, always: boolean): Promise<void> {
    const { tracer, post } = this.engine;
    if (this.samples === 0) { await this.engine.check(cooked); tracer.reset(view.width, view.height); }
    await tracer.sample(view, { seed: 1 });
    const n = (this.samples = tracer.samples);
    if (n < (always ? 1 : 6) || (n >= 32 && n % 4 !== 0)) return;
    await post.resolve(view.width, view.height, tracer.accum!, tracer.guide!, n, 2.5, false, tracer.lens);
    this.present(await post.finish(cooked.document.grade, 1));
  }
  /** Fewer pixels when the pictures come too late, and more again when there is room. */
  private pace(ms: number, budget: number): void {
    const at = STEPS.indexOf(this.speed);
    this.slow = ms > budget * 0.75 ? Math.max(1, this.slow + 1) : ms < budget * 0.3 ? Math.min(-1, this.slow - 1) : 0;
    const to = this.slow > 6 ? at - 1 : this.slow < -48 ? at + 1 : at;
    if (to !== at) { this.speed = STEPS[to] ?? this.speed; this.slow = 0; }
  }
  private present(texture: GPUTexture): void {
    const { device } = this.engine.gpu, e = device.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(this.blit);
    p.setBindGroup(0, device.createBindGroup({ layout: this.blit.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: this.sampler }] }));
    p.draw(3); p.end();
    device.queue.submit([e.finish()]);
  }
}
