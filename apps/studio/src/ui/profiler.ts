/**
 * GPU time per pass, measured from outside. While it runs, every encoder that the device hands out adds timestamps to
 * its passes, so render code, simulations and Three.js need no hooks. It costs nothing when it is off.
 */
export interface PassCost { readonly name: string; ms: number; calls: number; seen: number }
export interface FrameCost { readonly kind: 'preview' | 'trace'; readonly cook: number; readonly simulate: number; readonly draw: number; /** Time in which at least one pass ran. Null until it has been read back. */ gpu: number | null }

const SLOTS = 512, SETS = 3, KEPT = 240;
interface Reader { readonly set: GPUQuerySet; readonly raw: GPUBuffer; readonly staging: GPUBuffer; busy: boolean }

/** Passes in words for a person. */
export const NAMES: Record<string, string> = { pathtracer: 'Path tracing', photons: 'Light beams', 'photon merge': 'Light beams: gather', guides: 'Denoise: guides', resolve: 'Denoise: resolve', atrous: 'Denoise: filter', 'to-texture': 'Denoise: copy', 'bloom down': 'Bloom, down', 'bloom up': 'Bloom, up', grade: 'Tone and grade', 'grade to paint': 'Tone and grade', 'paint blur': 'Brush: soften', 'paint strokes': 'Brush: strokes', 'paint slope': 'Brush: directions', 'paint hang': 'Brush: relief', 'guide look': 'Data look', present: 'Copy to the window' };
export const nameOf = (n: string): string => NAMES[n] ?? (/^renderPipeline|^renderContext|^NodeMaterial/i.test(n) ? 'Preview drawing' : n);

export class Profiler {
  readonly supported: boolean;
  running = false;
  readonly frames: FrameCost[] = [];
  readonly passes = new Map<string, PassCost>();
  /** Chrome rounds timestamps to 0.1 ms unless it was started with developer features. */
  coarse = true;
  private readonly device: GPUDevice;
  private readers: Reader[] = [];
  private reader: Reader | null = null;
  private names: string[] = [];
  private count = 0;

  constructor(device: GPUDevice) { this.device = device; this.supported = device.features.has('timestamp-query'); }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.frames.length = 0; this.passes.clear();
    if (!this.supported) return;
    const { device } = this;
    this.readers = Array.from({ length: SETS }, () => ({
      set: device.createQuerySet({ label: 'profiler', type: 'timestamp', count: SLOTS * 2 }), busy: false,
      raw: device.createBuffer({ label: 'profiler', size: SLOTS * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
      staging: device.createBuffer({ label: 'profiler', size: SLOTS * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
    }));
    // An own property hides the method of the prototype. Deleting it brings the method back.
    device.createCommandEncoder = (d) => this.watch(GPUDevice.prototype.createCommandEncoder.call(device, d));
  }
  stop(): void {
    if (!this.running) return;
    this.running = false; this.reader = null;
    delete (this.device as { createCommandEncoder?: unknown }).createCommandEncoder;
    for (const r of this.readers) { r.set.destroy(); r.raw.destroy(); r.staging.destroy(); }
    this.readers = [];
  }

  private watch(encoder: GPUCommandEncoder): GPUCommandEncoder {
    const slot = <D extends { label?: string; timestampWrites?: unknown }>(d: D): D & { timestampWrites?: GPUComputePassTimestampWrites } => {
      if (!this.reader || d.timestampWrites || this.names.length >= SLOTS) return d as D & { timestampWrites?: GPUComputePassTimestampWrites };
      const i = this.names.push(d.label || 'pass') - 1;
      return { ...d, timestampWrites: { querySet: this.reader.set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } };
    };
    const name = (pass: GPUComputePassEncoder | GPURenderPassEncoder, i: number, own: boolean): void => {
      if (own || i < 0) return;
      const { names } = this, set = pass.setPipeline as (p: unknown) => undefined;
      let first = true;
      (pass as { setPipeline: unknown }).setPipeline = (p: GPUComputePipeline | GPURenderPipeline) => { if (first) { first = false; names[i] = p.label || names[i]; } return set.call(pass, p); };
    };
    encoder.beginComputePass = (d = {}) => { const before = this.names.length, p = GPUCommandEncoder.prototype.beginComputePass.call(encoder, slot(d)); name(p, this.names.length > before ? before : -1, !!d.label); return p; };
    encoder.beginRenderPass = (d) => { const before = this.names.length, p = GPUCommandEncoder.prototype.beginRenderPass.call(encoder, slot(d) as GPURenderPassDescriptor); name(p, this.names.length > before ? before : -1, !!d.label); return p; };
    return encoder;
  }

  /** Passes count from here on. Thumbnails between two frames are left out. */
  begin(): void {
    if (!this.running) return;
    this.names = [];
    this.reader = this.readers.find((r) => !r.busy) ?? null;
  }
  /** Ends the frame and reads its times back later. */
  end(cost: Omit<FrameCost, 'gpu'>): void {
    if (!this.running) return;
    const frame: FrameCost = { ...cost, gpu: null }, r = this.reader, names = this.names;
    this.reader = null;
    this.frames.push(frame);
    if (this.frames.length > KEPT) this.frames.shift();
    if (!r || names.length === 0) return;
    r.busy = true;
    const e = GPUDevice.prototype.createCommandEncoder.call(this.device, { label: 'profiler' }), bytes = names.length * 16;
    e.resolveQuerySet(r.set, 0, names.length * 2, r.raw, 0);
    e.copyBufferToBuffer(r.raw, 0, r.staging, 0, bytes);
    this.device.queue.submit([e.finish()]);
    r.staging.mapAsync(GPUMapMode.READ, 0, bytes).then(() => {
      const t = new BigUint64Array(r.staging.getMappedRange(0, bytes).slice(0));
      r.staging.unmap(); r.busy = false;
      this.record(frame, names, t);
    }, () => undefined); // the profiler was stopped
  }

  private record(frame: FrameCost, names: readonly string[], t: BigUint64Array): void {
    const spans: [number, number][] = [], now = new Map<string, { ms: number; calls: number }>();
    const from = t.reduce((a, b) => (b > 0n && b < a ? b : a), t.find((x) => x > 0n) ?? 0n);
    names.forEach((n, i) => {
      const a = Number(t[i * 2] - from) / 1e6, b = Number(t[i * 2 + 1] - from) / 1e6;
      if (t[i * 2] === 0n || b < a) return;
      if (this.coarse && t[i * 2] % 100_000n !== 0n) this.coarse = false;
      spans.push([a, b]);
      const x = now.get(n) ?? { ms: 0, calls: 0 };
      x.ms += b - a; x.calls++; now.set(n, x);
    });
    frame.gpu = union(spans);
    this.count++;
    for (const [name, x] of now) {
      const p = this.passes.get(name);
      if (p) { p.ms = p.ms * 0.85 + x.ms * 0.15; p.calls = x.calls; p.seen = this.count; } else this.passes.set(name, { name, ...x, seen: this.count });
    }
    for (const [name, p] of this.passes) if (this.count - p.seen > 60) this.passes.delete(name);
  }
  /** Passes of recent frames, the dearest first. */
  get ranking(): readonly PassCost[] { return [...this.passes.values()].filter((p) => this.count - p.seen < 8).sort((a, b) => b.ms - a.ms); }
}

/** Length of the union of intervals. Passes can overlap on the GPU, so their sum may exceed it. */
export function union(spans: readonly (readonly [number, number])[]): number {
  let sum = 0, end = -Infinity;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) { if (b <= end) continue; sum += b - Math.max(a, end); end = b; }
  return sum;
}
