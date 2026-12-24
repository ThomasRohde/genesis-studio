import type { Gpu } from '@genesis/gpu';
import { NOWHERE } from '../code/probe.ts';

/** What the picture shows instead of colours, and how to read it. */
export interface ValueReading { readonly lo: number; readonly hi: number; /** No point in sight computes the value. */ readonly empty: boolean }
const GRID = [96, 54] as const;
const CODE = /* wgsl */ `
struct U { size: vec2f, lo: f32, hi: f32, parts: f32, pad: f32, grid: vec2f }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> guide: array<vec4f>;
fn at(uv: vec2f) -> vec4f { let q = min(vec2u(uv * u.size), vec2u(u.size) - 1u); let i = (q.y * u32(u.size.x) + q.x) * 2u; return vec4f(guide[i].xyz, guide[i + 1u].w * f32(any(guide[i + 1u].xyz != vec3f(0.0)))); }`;
const GATHER = /* wgsl */ `${CODE}
@group(0) @binding(2) var<storage, read_write> some: array<vec4f>;
@compute @workgroup_size(8, 6) fn main(@builtin(global_invocation_id) g: vec3u) { some[g.y * u32(u.grid.x) + g.x] = at((vec2f(g.xy) + 0.5) / u.grid); }`;
const DRAW = /* wgsl */ `${CODE}
struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32) -> V { let q = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return V(vec4f(q * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), q); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let s = at(v.uv);
  if (s.w == 0.0) { return vec4f(0.04, 0.04, 0.04, 1.0); }
  // A dim, striped shape is a surface without the value. It keeps the picture readable.
  if (s.x < ${NOWHERE / 1e6}) {
    let q = min(vec2u(v.uv * u.size), vec2u(u.size) - 1u); let n = guide[(q.y * u32(u.size.x) + q.x) * 2u + 1u].xyz;
    return vec4f(vec3f((0.08 + 0.2 * (0.5 + 0.5 * dot(n, vec3f(0.35, 0.85, 0.4)))) * select(1.0, 0.86, fract((v.p.x + v.p.y) / 10.0) < 0.5)), 1.0);
  }
  let most = max(max(abs(u.lo), abs(u.hi)), 1e-30);
  if (u.parts > 1.5) {
    let c = select(s.xyz / max(u.hi, 1e-30), s.xyz / most * 0.5 + 0.5, u.lo < 0.0);
    return vec4f(saturate(select(c, vec3f(c.xy, 0.0), u.parts < 2.5)), 1.0);
  }
  if (u.lo < 0.0) { return vec4f(select(saturate(-s.x / most) * vec3f(0.25, 0.55, 1.0), vec3f(saturate(s.x / most)), s.x >= 0.0), 1.0); }
  return vec4f(vec3f(saturate((s.x - u.lo) / max(u.hi - u.lo, 1e-30))), 1.0);
}`;

/** Draws the values that the path tracer left in its guide buffer, one sample per pixel, so every pixel is a real value. */
export class ValueLook {
  private readonly gpu: Gpu;
  private readonly draw_: GPURenderPipeline;
  private readonly gather: GPUComputePipeline;
  private readonly uniform: GPUBuffer;
  private readonly some: GPUBuffer;
  constructor(gpu: Gpu, format: GPUTextureFormat) {
    const { device } = gpu, module = device.createShaderModule({ label: 'value look', code: DRAW });
    this.gpu = gpu;
    this.draw_ = device.createRenderPipeline({ label: 'value look', layout: 'auto', vertex: { module }, fragment: { module, targets: [{ format }] } });
    this.gather = device.createComputePipeline({ label: 'value range', layout: 'auto', compute: { module: device.createShaderModule({ label: 'value range', code: GATHER }) } });
    this.uniform = device.createBuffer({ label: 'value look', size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.some = device.createBuffer({ label: 'value range', size: GRID[0] * GRID[1] * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  }
  private set(w: number, h: number, r: ValueReading, parts: number): void { this.gpu.device.queue.writeBuffer(this.uniform, 0, new Float32Array([w, h, r.lo, r.hi, parts, 0, ...GRID])); }
  /** The range that holds nearly all values in sight. A few wild points would make the rest look flat. */
  async range(guide: GPUBuffer, w: number, h: number, parts: number): Promise<ValueReading> {
    const { device } = this.gpu, e = device.createCommandEncoder({ label: 'value range' }), p = e.beginComputePass();
    this.set(w, h, { lo: 0, hi: 1, empty: false }, parts);
    p.setPipeline(this.gather);
    p.setBindGroup(0, device.createBindGroup({ layout: this.gather.getBindGroupLayout(0), entries: [this.uniform, guide, this.some].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    p.dispatchWorkgroups(GRID[0] / 8, GRID[1] / 6); p.end(); device.queue.submit([e.finish()]);
    return rangeOf(await this.gpu.readFloats(this.some), parts);
  }
  draw(guide: GPUBuffer, w: number, h: number, r: ValueReading, parts: number, into: GPUTextureView): void {
    const { device } = this.gpu, e = device.createCommandEncoder({ label: 'value look' });
    this.set(w, h, r, parts);
    const p = e.beginRenderPass({ label: 'value look', colorAttachments: [{ view: into, loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(this.draw_);
    p.setBindGroup(0, device.createBindGroup({ layout: this.draw_.getBindGroupLayout(0), entries: [this.uniform, guide].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    p.draw(3); p.end(); device.queue.submit([e.finish()]);
  }
  /** The numbers of one pixel, or null where there is no value. */
  async read(guide: GPUBuffer, w: number, x: number, y: number, parts: number): Promise<readonly number[] | null> {
    const f = await this.gpu.readFloats(guide, 32, (y * w + x) * 32);
    return f[7] === 0 || (f[4] === 0 && f[5] === 0 && f[6] === 0) || f[0] < NOWHERE / 1e6 ? null : [...f.subarray(0, parts)];
  }
}
export function rangeOf(some: Float32Array, parts: number): ValueReading {
  const all: number[] = [];
  for (let i = 0; i < some.length; i += 4) if (some[i + 3] !== 0 && some[i] > NOWHERE / 1e6) for (let k = 0; k < parts; k++) if (Number.isFinite(some[i + k])) all.push(some[i + k]);
  if (!all.length) return { lo: 0, hi: 1, empty: true };
  all.sort((a, b) => a - b);
  const pick = (q: number): number => all[Math.round(q * (all.length - 1))];
  return { lo: pick(0.01), hi: pick(0.99), empty: false };
}
