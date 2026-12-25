import { LivePicture, type Engine } from '@genesis/runtime';
import type { CameraPose } from '@genesis/sdk';

/** Pixels on the longer side. More is hard to see and heats the card. */
const LONG = 1920;
export interface Moment { readonly time: number; readonly playing: boolean; readonly camera: CameraPose | null }

/** Shows the scene in one canvas. How it is drawn, at rest and in motion, is the same as in the studio. */
export class Picture {
  private readonly engine: Engine;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: GPUCanvasContext;
  private readonly blit: GPURenderPipeline;
  private readonly sampler: GPUSampler;
  private readonly live: LivePicture;
  /** The simulations of the scene take longer than the time that they simulate, so it plays slower than real time. */
  heavy = false;
  private simulated = 0;

  constructor(engine: Engine, canvas: HTMLCanvasElement) {
    const { device } = engine.gpu, format = navigator.gpu.getPreferredCanvasFormat();
    this.engine = engine; this.canvas = canvas; this.context = canvas.getContext('webgpu')!; this.live = new LivePicture(engine);
    this.context.configure({ device, format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ label: 'present', code: `
@group(0) @binding(0) var picture: texture_2d<f32>; @group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(picture, smp, v.uv); }` });
    this.blit = device.createRenderPipeline({ label: 'present', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  /** Draws the next picture. `shown` says whether there is a new one, `more` whether another call makes it better. */
  async draw({ time, playing, camera }: Moment): Promise<{ readonly shown: boolean; readonly more: boolean }> {
    const { engine, canvas } = this, began = performance.now(), cooked = await engine.cook(time), before = performance.now(), moved = await engine.advance(time, true), passed = (time - this.simulated) * 1000;
    if (playing) { if (moved && passed > 0) this.heavy = performance.now() - before > passed * (this.heavy ? 0.6 : 0.9); else if (!moved) this.heavy = false; }
    this.simulated = time;
    const box = [canvas.clientWidth, canvas.clientHeight], scale = Math.min(devicePixelRatio, LONG / Math.max(1, ...box)), [width, height] = box.map((x) => Math.max(64, Math.round((x * scale) / 8) * 8));
    const base = engine.view(cooked, { time, width, height }), view = camera ? { ...base, camera: () => camera } : base;
    const { texture, more } = await this.live.draw(cooked, view, { playing, moved, fps: cooked.document.fps, began });
    if (texture) {
      // A new size empties the canvas, so it waits for a picture to put there.
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      this.present(texture);
    }
    return { shown: texture !== null, more };
  }
  private present(texture: GPUTexture): void {
    const { device } = this.engine.gpu, e = device.createCommandEncoder(), p = e.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(this.blit);
    p.setBindGroup(0, device.createBindGroup({ layout: this.blit.getBindGroupLayout(0), entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: this.sampler }] }));
    p.draw(3); p.end();
    device.queue.submit([e.finish()]);
  }
}
