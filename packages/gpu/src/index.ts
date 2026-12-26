import { GenesisError, type Diagnostic, type ResourceScope } from '@genesis/sdk';

export interface GpuInfo {
  readonly vendor: string; readonly architecture: string; readonly fallback: boolean;
  readonly features: readonly string[];
  readonly limits: { readonly maxBufferSize: number; readonly maxStorageBufferBindingSize: number; readonly maxStorageBuffersPerShaderStage: number };
}

/** Releases everything it owns in reverse order. Scopes nest: a child is released with its parent. */
export class Scope implements ResourceScope {
  private disposers: (() => void)[] = [];
  private closed = false;
  own(dispose: () => void): void {
    if (this.closed) { dispose(); return; }
    this.disposers.push(dispose);
  }
  child(): Scope { const c = new Scope(); this.own(() => c.dispose()); return c; }
  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    for (const d of this.disposers.reverse()) d();
    this.disposers = [];
  }
}

const OPTIONAL: readonly GPUFeatureName[] = ['timestamp-query', 'float32-filterable', 'float32-blendable', 'shader-f16', 'subgroups' as GPUFeatureName, 'rg11b10ufloat-renderable', 'bgra8unorm-storage', 'texture-compression-bc'];

/**
 * Tells that the card stopped. When the whole graphics process ends, the browser may give the reason "destroyed", as if this page
 * had closed the device itself (measured in the desktop app with Electron 45). So only `device.destroy()` itself counts as that.
 */
export function watchLoss(device: Pick<GPUDevice, 'lost' | 'destroy'>, onLost: (reason: string, message: string) => void): void {
  let closed = false;
  const destroy = device.destroy.bind(device);
  device.destroy = () => { closed = true; return destroy(); };
  void device.lost.then((e) => { if (!closed) onLost(e.reason ?? 'unknown', e.message); });
}
const megabytes = (n: number): string => `${Math.ceil(n / 2 ** 20)} MB`;

/** One device shared by every backend. Tracks memory, compiles shaders with readable errors and reports device loss. */
export class Gpu {
  readonly device: GPUDevice;
  readonly adapter: GPUAdapter;
  readonly info: GpuInfo;
  readonly errors: Diagnostic[] = [];
  private readonly live = new Map<GPUBuffer | GPUTexture, number>();
  private readonly pipelines = new Map<string, Promise<GPUComputePipeline>>();
  private readonly building = { count: 0, since: 0, ms: 0 };

  private constructor(adapter: GPUAdapter, device: GPUDevice) {
    this.adapter = adapter;
    this.device = device;
    this.info = {
      vendor: adapter.info.vendor, architecture: adapter.info.architecture, fallback: adapter.info.isFallbackAdapter ?? false,
      features: [...device.features].sort(),
      limits: { maxBufferSize: device.limits.maxBufferSize, maxStorageBufferBindingSize: device.limits.maxStorageBufferBindingSize, maxStorageBuffersPerShaderStage: device.limits.maxStorageBuffersPerShaderStage },
    };
    device.addEventListener('uncapturederror', (e) => {
      if (this.errors.length < 50) this.errors.push({ severity: 'error', code: 'gpu.uncaptured', message: e.error.message });
    });
  }

  static async request(onLost?: (reason: string, message: string) => void): Promise<Gpu> {
    if (!('gpu' in navigator) || !navigator.gpu) throw new GenesisError({ severity: 'error', code: 'gpu.unavailable', message: 'this browser has no WebGPU', hint: 'use a current Chrome or Edge with hardware acceleration on. Genesis never falls back to WebGL' });
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new GenesisError({ severity: 'error', code: 'gpu.no-adapter', message: 'WebGPU found no adapter', hint: 'check chrome://gpu for a blocked driver' });
    const l = adapter.limits;
    const device = await adapter.requestDevice({
      label: 'genesis',
      requiredFeatures: OPTIONAL.filter((f) => adapter.features.has(f)),
      requiredLimits: {
        maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize,
        maxStorageBuffersPerShaderStage: l.maxStorageBuffersPerShaderStage, maxTextureDimension2D: l.maxTextureDimension2D,
        maxComputeWorkgroupStorageSize: l.maxComputeWorkgroupStorageSize, maxComputeInvocationsPerWorkgroup: l.maxComputeInvocationsPerWorkgroup,
        maxStorageTexturesPerShaderStage: l.maxStorageTexturesPerShaderStage, maxColorAttachmentBytesPerSample: l.maxColorAttachmentBytesPerSample,
      },
    }).catch((e: unknown) => { throw new GenesisError({ severity: 'error', code: 'gpu.no-device', message: e instanceof Error ? e.message : String(e), hint: 'close other programs that use the graphics card, or update its driver' }); });
    const gpu = new Gpu(adapter, device);
    if (onLost) watchLoss(device, onLost);
    return gpu;
  }

  /** Bytes and object count currently allocated through this class. */
  get memory(): { bytes: number; objects: number } {
    let bytes = 0;
    for (const b of this.live.values()) bytes += b;
    return { bytes, objects: this.live.size };
  }

  /** Live allocations made through this class, summed by label. Largest first. */
  get allocations(): readonly { readonly label: string; readonly bytes: number; readonly count: number }[] {
    const sums = new Map<string, { label: string; bytes: number; count: number }>();
    for (const [item, bytes] of this.live) {
      const label = item.label || 'unnamed', s = sums.get(label) ?? { label, bytes: 0, count: 0 };
      s.bytes += bytes; s.count++; sums.set(label, s);
    }
    return [...sums.values()].sort((a, b) => b.bytes - a.bytes);
  }

  buffer(label: string, size: number, usage: GPUBufferUsageFlags): GPUBuffer {
    const buffer = this.device.createBuffer({ label, size: Math.max(16, Math.ceil(size / 4) * 4), usage });
    this.live.set(buffer, buffer.size);
    return buffer;
  }
  /** Throws when the card allows no buffer of that size for a shader. A card would only refuse it later, with a black picture. */
  storage(label: string, data: ArrayBufferView<ArrayBuffer> | number, extra: GPUBufferUsageFlags = 0): GPUBuffer {
    const size = typeof data === 'number' ? data : data.byteLength, most = Math.min(this.device.limits.maxStorageBufferBindingSize, this.device.limits.maxBufferSize);
    if (size > most) throw new GenesisError({ severity: 'error', code: 'gpu.limit', message: `this picture needs ${megabytes(size)} in one piece for "${label}", and this graphics card allows ${megabytes(most)}`, hint: 'use a smaller picture or a lighter scene' });
    const b = this.buffer(label, size, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extra);
    if (typeof data !== 'number' && data.byteLength > 0) this.device.queue.writeBuffer(b, 0, data);
    return b;
  }
  texture(label: string, width: number, height: number, format: GPUTextureFormat, usage: GPUTextureUsageFlags, mipLevelCount = 1): GPUTexture {
    const t = this.device.createTexture({ label, size: [width, height], format, usage, mipLevelCount });
    const bpp = format.startsWith('rgba32') ? 16 : format.startsWith('rgba16') ? 8 : 4;
    this.live.set(t, width * height * bpp * (mipLevelCount > 1 ? 4 / 3 : 1));
    return t;
  }
  free(...items: readonly (GPUBuffer | GPUTexture | undefined | null)[]): void {
    for (const i of items) if (i) { this.live.delete(i); i.destroy(); }
  }

  /** Time during which at least one compute pipeline was being compiled, in ms. */
  get compilingMs(): number { const b = this.building; return b.ms + (b.count ? performance.now() - b.since : 0); }
  /** Compiles a compute pipeline once per source. Compiler messages become diagnostics with the offending line. */
  compute(label: string, code: string, layout?: GPUPipelineLayout, entryPoint = 'main'): Promise<GPUComputePipeline> {
    const key = `${entryPoint}\n${code}`;
    let found = this.pipelines.get(key);
    if (!found) {
      const b = this.building; if (b.count++ === 0) b.since = performance.now();
      found = this.build(label, code, layout, entryPoint).finally(() => { if (--b.count === 0) b.ms += performance.now() - b.since; });
      this.pipelines.set(key, found);
      found.catch(() => this.pipelines.delete(key));
    }
    return found;
  }
  private async build(label: string, code: string, layout: GPUPipelineLayout | undefined, entryPoint: string): Promise<GPUComputePipeline> {
    // Validation errors surface through getCompilationInfo, so the uncaptured duplicate is swallowed.
    this.device.pushErrorScope('validation');
    const module = this.device.createShaderModule({ label, code });
    const [info] = await Promise.all([module.getCompilationInfo(), this.device.popErrorScope()]);
    const lines = code.split('\n');
    const failures = info.messages.filter((m) => m.type === 'error').map((m): Diagnostic => ({
      severity: 'error', code: 'shader.compile', message: m.message, path: label,
      source: { file: label, line: m.lineNum, column: m.linePos, excerpt: lines.slice(Math.max(0, m.lineNum - 3), m.lineNum + 2).map((x, i) => `${Math.max(1, m.lineNum - 2) + i} | ${x}`).join('\n') },
    }));
    if (failures.length) throw new GenesisError(failures);
    try {
      return await this.device.createComputePipelineAsync({ label, layout: layout ?? 'auto', compute: { module, entryPoint } });
    } catch (e) {
      throw new GenesisError({ severity: 'error', code: 'pipeline.create', message: e instanceof Error ? e.message : String(e), path: label });
    }
  }

  /** Tightly packed copy of an 8-bit RGBA texture. */
  async readRgba8(texture: GPUTexture): Promise<Uint8Array<ArrayBuffer>> {
    const { width, height } = texture;
    const stride = Math.ceil((width * 4) / 256) * 256;
    const staging = this.buffer('readback', stride * height, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow: stride }, [width, height]);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(staging.getMappedRange());
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) out.set(src.subarray(y * stride, y * stride + width * 4), y * width * 4);
    staging.unmap();
    this.free(staging);
    return out;
  }
  async readFloats(buffer: GPUBuffer, bytes = buffer.size, offset = 0): Promise<Float32Array<ArrayBuffer>> { return new Float32Array(await this.readBytes(buffer, bytes, offset)); }
  async readBytes(buffer: GPUBuffer, bytes = buffer.size, offset = 0): Promise<ArrayBuffer> {
    const staging = this.buffer('readback', bytes, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffer, offset, staging, 0, bytes);
    this.device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    const out = staging.getMappedRange().slice(0);
    staging.unmap();
    this.free(staging);
    return out;
  }
}
export { measureSpeed, SPEED_VERSION } from './speed.ts';
