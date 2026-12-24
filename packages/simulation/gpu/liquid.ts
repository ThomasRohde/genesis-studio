import { applyEdit, Cooker } from '../../runtime/src/index.ts';
import { GeneratorRegistry, type SceneDocument, type SceneEdit, type SceneValue } from '@genesis/sdk';
import { Gpu } from '@genesis/gpu';
import { surfaceProgram } from '../src/liquid.wgsl.ts';
import { simulationGenerators } from '../src/index.ts';
import { compile } from '../src/kernels.ts';
import { passTimer } from './timer.ts';

/** A quick look at two liquids without path tracing: one refraction, one mirror reflection and the room of the scene. One picture for each time. */
const gpu = await Gpu.request(), { device } = gpu, buffers = new Map<string, GPUBuffer>();
const createBuffer = device.createBuffer.bind(device);
device.createBuffer = (d) => { const b = createBuffer(d); if (d.label) buffers.set(d.label, b); return b; };
const times = passTimer(device);

const VIEW = (environment: string): string => /* wgsl */ `
const INF = 1e30;
struct TracedHit { t: f32, prim: u32 } struct TracedPoint { n: vec3f, data: vec4f }
struct V { eye: vec3f, ior: f32, x: vec3f, w: f32, y: vec3f, h: f32, z: vec3f, both: f32, a: vec4f, b: vec4f, colour: vec4f, absorb: vec4f }
@group(0) @binding(0) var<uniform> v: V;
@group(0) @binding(1) var<storage, read> m_field: array<u32>;
@group(0) @binding(2) var<storage, read> m_blocks: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> image: array<u32>;
${environment}
${surfaceProgram('m', 'x')}
${surfaceProgram('m', 'y').replaceAll(/\bm(?=[_(])/g, 'c').replaceAll('c_field', 'm_field').replaceAll('c_blocks', 'm_blocks')}
fn metal(o: vec3f, d: vec3f) -> vec4f { // colour, distance
  let h = m(o, d, INF, 0.0, false, v.a, v.b); if (h.t >= INF) { return vec4f(0.0, 0.0, 0.0, -1.0); }
  let p = o + d * h.t; let n = m_at(0u, p, 0.0, v.a, v.b).n; let r = reflect(d, n);
  let again = m(p + n * 0.8, r, INF, 0.0, false, v.a, v.b);
  var c = environment(r); if (again.t < INF) { let q = p + r * again.t; c = environment(reflect(r, m_at(0u, q, 0.0, v.a, v.b).n)) * v.colour.xyz * 0.8; }
  return vec4f(c * mix(v.colour.xyz, vec3f(1.0), pow(1.0 - saturate(dot(n, -d)), 5.0)), h.t);
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let u = (vec2f(g.xy) + 0.5) / vec2f(v.w, v.h) * 2.0 - 1.0;
  let d = normalize(v.z + v.x * u.x - v.y * u.y * v.h / v.w); var o = v.eye; var c = vec3f(0.0); var through = vec3f(1.0); var ray = d;
  var near = metal(o, d);
  if (v.both > 0.0) {
    let s = c_hit(o, d);
    if (s.t < INF && (near.w < 0.0 || s.t < near.w)) {
      let p = o + d * s.t; let n = c_at(0u, p, 0.0, v.a, v.b).n; let f = 0.03 + 0.97 * pow(1.0 - saturate(dot(n, -d)), 5.0);
      c = environment(reflect(d, n)) * f; through = vec3f(1.0 - f); ray = refract(d, n, 1.0 / v.ior); o = p - n * 0.5; near = metal(o, ray);
      let far = c_hit(o, ray); let len = select(min(far.t, 200.0), near.w, near.w >= 0.0); through *= exp(-v.absorb.xyz * len);
      if (near.w < 0.0 && far.t < INF) { let q = o + ray * far.t; let k = refract(ray, -c_at(0u, q, 0.0, v.a, v.b).n, v.ior); ray = select(reflect(ray, c_at(0u, q, 0.0, v.a, v.b).n), k, dot(k, k) > 0.0); }
    }
  }
  c += through * select(near.xyz, environment(ray), near.w < 0.0);
  image[g.y * u32(v.w) + g.x] = pack4x8unorm(vec4f(pow(c / (1.0 + 0.35 * c), vec3f(1.0 / 2.2)), 1.0));
}
fn c_hit(o: vec3f, d: vec3f) -> TracedHit { return c(o, d, INF, 0.0, false, v.a, v.b); }`;

export interface LookRequest { readonly doc: SceneDocument; readonly node: string; readonly times: readonly number[]; readonly edits?: readonly SceneEdit[]; readonly columns?: number }
(window as unknown as { look: unknown }).look = async (q: LookRequest): Promise<{ png: string; notes: string[] }> => {
  const doc = (q.edits ?? []).reduce(applyEdit, q.doc), W = 480, H = 270, columns = q.columns ?? Math.min(4, q.times.length), notes: string[] = [];
  const { mechanicsGenerators, ...library } = await import('../../library/src/index.ts') as unknown as Record<string, never>;
  const all = [mechanicsGenerators, ...Object.values(library)].flat().filter((g): g is never => !!g && typeof g === 'object' && 'cook' in g && 'id' in g);
  const unique = [...new Map([...all, ...simulationGenerators].map((g) => [(g as { id: string }).id, g])).values()];
  const cooker = new Cooker(new GeneratorRegistry().register(...(unique as never[])), device);
  const canvas = new OffscreenCanvas(W * columns, H * Math.ceil(q.times.length / columns)), g = canvas.getContext('2d')!;
  let pipeline: GPUComputePipeline | null = null;
  for (const [i, t] of q.times.entries()) {
    const cooked = await cooker.cook(doc, t), scene = cooked.scene as SceneValue, began = performance.now();
    await cooker.advance(t);
    if (i === 0) for (const p of cooked.diagnostics) notes.push(`${p.severity} ${p.code}: ${p.message}`);
    const cost = await times(); notes.push(`t=${t}: ${(performance.now() - began).toFixed(0)} ms wall. GPU: ${cost}`);
    pipeline ??= await device.createComputePipelineAsync({ layout: 'auto', compute: { module: await compile(device, 'liquid look', VIEW(scene.environment!.wgsl)), entryPoint: 'main' } });
    const s = cooked.pose(cooked.shotAt(t), t);
    const sub = (a: readonly number[], b: readonly number[]): number[] => a.map((x, k) => x - b[k]), unit = (a: number[]): number[] => { const l = Math.hypot(...a); return a.map((x) => x / l); }, cross = (a: readonly number[], b: readonly number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const z = unit(sub(s.target, s.position)), x = unit(cross(z, s.up)), y = cross(x, z), k = 18 / s.focalLength;
    const metal = scene.instances.find((n) => n.name === 'metal'), clear = scene.instances.find((n) => n.name === 'clear liquid'), shape = (metal ?? clear)!.shape as unknown as { a: number[]; b: number[] };
    const u = createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(u, 0, new Float32Array([...s.position, clear?.material.ior ?? 1.4, ...x.map((e) => e * k), W, ...y.map((e) => e * k), H, ...z, clear ? 1 : 0, ...shape.a, ...shape.b, ...((metal?.material.baseColor ?? [1, 1, 1]) as number[]), 0, ...((clear?.material.absorption ?? [0, 0, 0]) as number[]), 0]));
    const image = createBuffer({ size: W * H * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), e = device.createCommandEncoder(), pass = e.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [u, buffers.get('liquid field')!, buffers.get('liquid blocks')!, image].map((buffer, binding) => ({ binding, resource: { buffer } })) }));
    pass.dispatchWorkgroups(W / 8, Math.ceil(H / 8)); pass.end(); device.queue.submit([e.finish()]);
    const pixels = await gpu.readFloats(image);
    g.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer as ArrayBuffer, pixels.byteOffset, W * H * 4).slice(), W, H), (i % columns) * W, Math.floor(i / columns) * H);
    u.destroy(); image.destroy();
  }
  cooker.dispose();
  for (const e of gpu.errors.splice(0)) notes.push(`GPU ${e.message}`);
  const blob = await canvas.convertToBlob({ type: 'image/png' }), url = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
  return { png: url.slice(url.indexOf(',') + 1), notes };
};
