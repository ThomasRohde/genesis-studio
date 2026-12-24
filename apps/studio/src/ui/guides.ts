import type { Look } from '@genesis/render';

/**
 * Shows what the path tracer notes about the first surface of every path. Implicit and traced shapes exist only there,
 * so this is how their scenes get a clay, normal, colour or depth look.
 */
export const TRACED_LOOKS: readonly Look[] = ['picture', 'clay', 'normal', 'albedo', 'depth'];
const CODE = /* wgsl */ `
struct U { size: vec2f, samples: f32, look: f32, focus: f32, eye_x: f32, eye_y: f32, eye_z: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> guide: array<vec4f>;   // sum of [albedo, log2(1 + depth)] then [normal, 1]
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let q = min(vec2u(v.uv * u.size), vec2u(u.size) - 1u); let i = q.y * u32(u.size.x) + q.x;
  let a = guide[i * 2u] / u.samples; let n = guide[i * 2u + 1u].xyz / u.samples; let hit = length(n);
  let to_eye = vec3f(u.eye_x, u.eye_y, u.eye_z);
  var c = vec3f(0.0);
  switch i32(u.look) {
    case 1: { c = vec3f(0.16 + 0.5 * saturate(dot(n, to_eye)) + 0.2 * (0.5 + 0.5 * n.y)); }
    case 3: { c = n * 0.5 + 0.5; }
    case 4: { c = pow(saturate(a.rgb), vec3f(1.0 / 2.2)); }
    default: { c = vec3f(saturate(0.5 - 0.5 * log2(max((exp2(a.a) - 1.0) / u.focus, 1e-6)))); }
  }
  return vec4f(select(vec3f(0.0), c, hit > 0.01), 1.0);
}`;

export interface GuideView { readonly guide: GPUBuffer; readonly width: number; readonly height: number; readonly samples: number; readonly look: number; readonly focus: number; /** Unit vector from the target to the eye. */ readonly eye: readonly [number, number, number] }
export class GuideLook {
  private readonly device: GPUDevice;
  private readonly pipeline: GPURenderPipeline;
  private readonly uniform: GPUBuffer;
  constructor(device: GPUDevice, format: GPUTextureFormat) {
    this.device = device;
    const module = device.createShaderModule({ label: 'guide look', code: CODE });
    this.pipeline = device.createRenderPipeline({ label: 'guide look', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    this.uniform = device.createBuffer({ label: 'guide look', size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }
  draw(v: GuideView, into: GPUTextureView): void {
    const { device } = this, e = device.createCommandEncoder({ label: 'guide look' });
    device.queue.writeBuffer(this.uniform, 0, new Float32Array([v.width, v.height, v.samples, v.look, v.focus, ...v.eye]));
    const p = e.beginRenderPass({ label: 'guide look', colorAttachments: [{ view: into, loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(this.pipeline);
    p.setBindGroup(0, device.createBindGroup({ layout: this.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.uniform } }, { binding: 1, resource: { buffer: v.guide } }] }));
    p.draw(3); p.end();
    device.queue.submit([e.finish()]);
  }
  dispose(): void { this.uniform.destroy(); }
}
