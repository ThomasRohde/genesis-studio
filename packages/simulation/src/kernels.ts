import { GenesisError, type Diagnostic, type ResourceScope } from '@genesis/sdk';

/** Compiles one WGSL module and turns compiler messages into diagnostics that show the offending lines. */
export async function compile(device: GPUDevice, label: string, code: string): Promise<GPUShaderModule> {
  device.pushErrorScope('validation');
  const module = device.createShaderModule({ label, code });
  const [info] = await Promise.all([module.getCompilationInfo(), device.popErrorScope()]);
  const lines = code.split('\n');
  const failures = info.messages.filter((m) => m.type === 'error').map((m): Diagnostic => ({
    severity: 'error', code: 'shader.compile', message: m.message, path: label,
    source: { file: label, line: m.lineNum, column: m.linePos, excerpt: lines.slice(Math.max(0, m.lineNum - 3), m.lineNum + 2).map((x, i) => `${Math.max(1, m.lineNum - 2) + i} | ${x}`).join('\n') },
  }));
  if (failures.length) throw new GenesisError(failures);
  return module;
}

/** Buffers and textures of one solver. Everything is released with the scope of the cook. */
export class Store {
  readonly device: GPUDevice;
  private readonly scope: ResourceScope;
  bytes = 0;
  constructor(device: GPUDevice, scope: ResourceScope) { this.device = device; this.scope = scope; }

  buffer(label: string, bytes: number, usage: GPUBufferUsageFlags = 0): GPUBuffer {
    const { maxStorageBufferBindingSize: limit } = this.device.limits;
    if (bytes > limit) throw new GenesisError({ severity: 'error', code: 'gpu.limit', message: `this simulation needs ${Math.ceil(bytes / 2 ** 20)} MB in one piece for "${label}", and this graphics card allows ${Math.floor(limit / 2 ** 20)} MB`, hint: 'use fewer bodies or a coarser grid' });
    const b = this.device.createBuffer({ label, size: Math.max(16, Math.ceil(bytes / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC | usage });
    this.scope.own(() => b.destroy());
    this.bytes += b.size;
    return b;
  }
  /** Values that never change after the cook. */
  constants(label: string, data: ArrayBuffer | ArrayBufferView<ArrayBuffer>, usage: GPUBufferUsageFlags = GPUBufferUsage.UNIFORM): GPUBuffer {
    const b = this.device.createBuffer({ label, size: Math.max(16, Math.ceil(data.byteLength / 16) * 16), usage: usage | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(b, 0, data);
    this.scope.own(() => b.destroy());
    return b;
  }
  volume(label: string, size: number, format: GPUTextureFormat): GPUTexture {
    const t = this.device.createTexture({ label, size: [size, size, size], dimension: '3d', format, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
    this.scope.own(() => t.destroy());
    this.bytes += size ** 3 * (format.startsWith('rgba32') ? 16 : format === 'r32float' ? 4 : 8);
    return t;
  }
  async pipeline(label: string, code: string, entryPoint = 'main'): Promise<GPUComputePipeline> {
    return this.pipelines(label, code, [entryPoint]).then((p) => p[0]);
  }
  /** Several entry points of one module. */
  async pipelines(label: string, code: string, entryPoints: readonly string[]): Promise<GPUComputePipeline[]> {
    const module = await compile(this.device, label, code);
    return Promise.all(entryPoints.map((entryPoint) => this.device.createComputePipelineAsync({ label: `${label} ${entryPoint}`, layout: 'auto', compute: { module, entryPoint } })));
  }
  bind(pipeline: GPUComputePipeline, ...resources: readonly (GPUBuffer | GPUTexture | GPUSampler | GPUBufferBinding)[]): GPUBindGroup {
    return this.device.createBindGroup({
      label: pipeline.label, layout: pipeline.getBindGroupLayout(0),
      entries: resources.map((r, binding) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r instanceof GPUTexture ? r.createView() : r })),
    });
  }
}

export const run = (pass: GPUComputePassEncoder, pipeline: GPUComputePipeline, group: GPUBindGroup, x: number, y = 1, z = 1): void => {
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(x, y, z);
};
