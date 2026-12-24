/**
 * Watches WebGPU from outside, so that render code needs no test hooks. It records every shader module with the
 * compiler's messages, every buffer and texture whoever made it, and, on request, GPU time for every compute pass.
 */
export interface ShaderRecord { label: string; code: string; bytes: number; messages: { type: string; message: string; line: number; excerpt: string }[] }
export interface PipelineRecord { label: string; ms: number; error?: string }
export interface PassTime { pipeline: string; ms: number }

const shaders: ShaderRecord[] = [], pipelines: PipelineRecord[] = [], waiting: Promise<unknown>[] = [];
const live = new Map<GPUBuffer | GPUTexture, { label: string; bytes: number }>();

const texelBytes = (format: string): number => (format.startsWith('rgba32') ? 16 : /^(rgba16|rg32)/.test(format) ? 8 : /^r8|^stencil8/.test(format) ? 1 : /^(rg8|r16)/.test(format) ? 2 : 4);

export function instrument(): void {
  const device = GPUDevice.prototype, { createShaderModule, createComputePipelineAsync, createBuffer, createTexture } = device;
  device.createShaderModule = function (d) {
    const module = createShaderModule.call(this, d), code = d.code, lines = code.split('\n');
    const record: ShaderRecord = { label: d.label ?? '', code, bytes: code.length, messages: [] };
    shaders.push(record);
    waiting.push(module.getCompilationInfo().then((info) => {
      record.messages = info.messages.map((m) => ({ type: m.type, message: m.message, line: m.lineNum, excerpt: (lines[m.lineNum - 1] ?? '').trim().slice(0, 160) }));
    }));
    return module;
  };
  device.createComputePipelineAsync = async function (d) {
    const began = performance.now(), record: PipelineRecord = { label: d.label ?? '', ms: 0 };
    pipelines.push(record);
    try { return await createComputePipelineAsync.call(this, d); } catch (e) { record.error = String(e); throw e; } finally { record.ms = performance.now() - began; }
  };
  device.createBuffer = function (d) { const b = createBuffer.call(this, d); live.set(b, { label: d.label ?? '', bytes: d.size }); return b; };
  device.createTexture = function (d) {
    const t = createTexture.call(this, d);
    live.set(t, { label: d.label ?? '', bytes: t.width * t.height * t.depthOrArrayLayers * texelBytes(t.format) * (t.mipLevelCount > 1 ? 4 / 3 : 1) });
    return t;
  };
  for (const kind of [GPUBuffer.prototype, GPUTexture.prototype] as { destroy: () => undefined }[]) {
    const { destroy } = kind;
    kind.destroy = function (this: GPUBuffer | GPUTexture) { live.delete(this); return destroy.call(this); };
  }
}

/** Everything recorded since the last call. */
export async function drainShaders(): Promise<{ shaders: ShaderRecord[]; pipelines: PipelineRecord[] }> {
  await Promise.all(waiting.splice(0));
  return { shaders: shaders.splice(0), pipelines: pipelines.splice(0) };
}
export const memory = (): { bytes: number; objects: number; labels: string[] } =>
  ({ bytes: Math.round([...live.values()].reduce((s, v) => s + v.bytes, 0)), objects: live.size, labels: [...live.values()].map((v) => v.label).sort() });

/** Adds timestamps to every compute pass that `job` encodes. Times include waiting for other GPU programs. */
export async function timePasses<T>(device: GPUDevice, job: () => Promise<T>): Promise<{ result: T; passes: PassTime[] }> {
  if (!device.features.has('timestamp-query')) return { result: await job(), passes: [] };
  const LIMIT = 2048, set = device.createQuerySet({ type: 'timestamp', count: LIMIT * 2 }), names: string[] = [];
  const encoder = GPUCommandEncoder.prototype, pass = GPUComputePassEncoder.prototype;
  const { beginComputePass } = encoder, { setPipeline } = pass, slot = new WeakMap<GPUComputePassEncoder, number>();
  encoder.beginComputePass = function (d = {}) {
    if (d.timestampWrites || names.length >= LIMIT) return beginComputePass.call(this, d);
    const i = names.push(d.label ?? '') - 1;
    const p = beginComputePass.call(this, { ...d, timestampWrites: { querySet: set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } });
    slot.set(p, i);
    return p;
  };
  pass.setPipeline = function (q) { const i = slot.get(this); if (i !== undefined) names[i] = q.label || names[i]; return setPipeline.call(this, q); };
  let result: T;
  try { result = await job(); } finally { encoder.beginComputePass = beginComputePass; pass.setPipeline = setPipeline; }
  const bytes = Math.max(16, names.length * 16);
  const raw = device.createBuffer({ label: 'lab timestamps', size: bytes, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const staging = device.createBuffer({ label: 'lab timestamps', size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const e = device.createCommandEncoder();
  if (names.length) { e.resolveQuerySet(set, 0, names.length * 2, raw, 0); e.copyBufferToBuffer(raw, 0, staging, 0, bytes); }
  device.queue.submit([e.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const t = new BigUint64Array(staging.getMappedRange());
  const passes = names.map((pipeline, i) => ({ pipeline, ms: Number(t[i * 2 + 1] - t[i * 2]) / 1e6 }));
  staging.unmap(); staging.destroy(); raw.destroy(); set.destroy();
  return { result, passes };
}
