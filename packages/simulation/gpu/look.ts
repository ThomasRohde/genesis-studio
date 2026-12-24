import { applyEdit, Cooker } from '../../runtime/src/index.ts';
import { GeneratorRegistry, type SceneDocument, type SceneEdit, type SceneValue } from '@genesis/sdk';
import { Gpu } from '@genesis/gpu';
import { simulationGenerators } from '../src/index.ts';

/**
 * A quick look inside a colony without path tracing. One column for each time. Rows: all bodies from the front,
 * a slab through the middle, the activator and the trails in the same plane.
 */
const gpu = await Gpu.request(), { device } = gpu;
const textures = new Map<string, GPUTexture>(), buffers = new Map<string, GPUBuffer>();
const createTexture = device.createTexture.bind(device), createBuffer = device.createBuffer.bind(device);
device.createTexture = (d) => { const t = createTexture(d); if (d.label) textures.set(d.label, t); return t; };
device.createBuffer = (d) => { const b = createBuffer(d); if (d.label) buffers.set(d.label, b); return b; };

// GPU time of labelled passes. Wall time says little on a shared GPU.
const SLOTS = 1024, set = device.createQuerySet({ type: 'timestamp', count: SLOTS * 2 }), resolved = createBuffer({ size: SLOTS * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), mapped = createBuffer({ size: SLOTS * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
let timed: string[] = [];
const begin = GPUCommandEncoder.prototype.beginComputePass;
GPUCommandEncoder.prototype.beginComputePass = function (d) {
  if (!d?.label || timed.length >= SLOTS) return begin.call(this, d);
  const i = timed.push(d.label) - 1;
  return begin.call(this, { ...d, timestampWrites: { querySet: set, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } });
};
async function times(): Promise<string> {
  const e = device.createCommandEncoder(), n = timed.length;
  e.resolveQuerySet(set, 0, n * 2, resolved, 0); e.copyBufferToBuffer(resolved, 0, mapped, 0, SLOTS * 16);
  device.queue.submit([e.finish()]);
  await mapped.mapAsync(GPUMapMode.READ);
  const v = new BigUint64Array(mapped.getMappedRange()), by = new Map<string, number[]>();
  timed.forEach((l, i) => by.set(l, [...(by.get(l) ?? []), Number(v[i * 2 + 1] - v[i * 2]) / 1e6]));
  mapped.unmap(); timed = [];
  return [...by].map(([l, a]) => { a.sort((x, y) => x - y); return `${l} ${a[0].toFixed(2)} best, ${a[a.length >> 1].toFixed(2)} median ms (${a.length})`; }).join('; ');
}

const half = (h: number): number => { const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1; return s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
async function slice(label: string, channel: number): Promise<{ n: number; v: Float32Array }> {
  const t = textures.get(label)!, n = t.width, stride = Math.ceil((n * 8) / 256) * 256, b = createBuffer({ size: stride * n, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), e = device.createCommandEncoder();
  e.copyTextureToBuffer({ texture: t, origin: [0, 0, n >> 1] }, { buffer: b, bytesPerRow: stride }, [n, n, 1]);
  device.queue.submit([e.finish()]);
  await b.mapAsync(GPUMapMode.READ);
  const raw = b.getMappedRange(), f = new Float32Array(raw), h = new Uint16Array(raw), v = new Float32Array(n * n), wide = t.format === 'rg32float';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) v[y * n + x] = wide ? f[(y * stride) / 4 + x * 2 + channel] : half(h[(y * stride) / 2 + x * 4 + channel]);
  b.destroy();
  return { n, v };
}

export interface LookRequest { readonly doc: SceneDocument; readonly node: string; readonly times: readonly number[]; readonly edits?: readonly SceneEdit[]; readonly cell?: number; readonly extent?: number }
(window as unknown as { look: unknown }).look = async (q: LookRequest): Promise<{ png: string; notes: string[] }> => {
  const doc = (q.edits ?? []).reduce(applyEdit, { ...q.doc, output: [{ node: q.node, output: 'scene' }] });
  const S = q.cell ?? 340, notes: string[] = [];
  const lean: SceneDocument = { ...doc, nodes: [...doc.nodes.filter((n) => n.id === q.node), { id: 'look-cam', generator: 'look.camera@1' }], shots: [{ id: 'look', start: 0, end: doc.duration, camera: { node: 'look-cam', output: 'camera' } }], tracks: doc.tracks?.filter((t) => t.node === q.node) };
  const camera = { id: 'look.camera', version: '1.0.0', category: 'camera', title: '', summary: '', tags: [], temporal: 'static', params: {}, inputs: {}, outputs: { camera: { type: 'camera' } }, cook: () => ({ outputs: { camera: { kind: 'camera', sample: () => ({ position: [0, 0, 1], target: [0, 0, 0], up: [0, 1, 0], focalLength: 50, fStop: 8, focusDistance: 1 }) } } }) };
  const cooker = new Cooker(new GeneratorRegistry().register(camera as never, ...simulationGenerators), device);
  const canvas = new OffscreenCanvas(S * q.times.length, S * 4), g = canvas.getContext('2d')!;
  const put = (col: number, row: number, f: (x: number, y: number) => readonly [number, number, number]): void => {
    const im = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const c = f(x, y), o = (y * S + x) * 4; for (let k = 0; k < 3; k++) im.data[o + k] = 255 * Math.min(1, Math.max(0, c[k])) ** (1 / 2.2); im.data[o + 3] = 255; }
    g.putImageData(im, col * S, row * S);
  };
  for (const [col, t] of q.times.entries()) {
    const cooked = await cooker.cook(lean, t), began = performance.now();
    await cooker.advance(t);
    notes.push(`t=${t}: ${(performance.now() - began).toFixed(0)} ms wall. GPU: ${await times()}`);
    const shape = (cooked.scene as SceneValue).instances[0].shape as { min: readonly number[]; max: readonly number[] }, H = q.extent ?? shape.max[0];
    const bodies = (await gpu.readFloats(buffers.get([...buffers.keys()].find((k) => /bod/i.test(k) && !/sort/i.test(k))!)!)), bits = new Uint32Array(bodies.buffer, bodies.byteOffset, bodies.length), n = bodies.length / 8;
    const depth = new Float32Array(S * S).fill(-1e9), who = new Int32Array(S * S).fill(-1), slab = new Float32Array(S * S * 3);
    let r2 = 0, vmax = 0;
    for (let i = 0; i < n; i++) {
      const x = bodies[i * 8], y = bodies[i * 8 + 1], z = bodies[i * 8 + 2], px = Math.floor((x / H / 2 + 0.5) * S), py = Math.floor((0.5 - y / H / 2) * S);
      r2 += x * x + y * y + z * z; vmax = Math.max(vmax, Math.abs(bodies[i * 8 + 4]));
      if (px < 0 || py < 0 || px >= S || py >= S) continue;
      const o = py * S + px;
      if (z > depth[o]) { depth[o] = z; who[o] = i; }
      if (Math.abs(z) < H * 0.03) { const d = bits[i * 8 + 7], glow = (d & 255) / 255; slab[o * 3] += 0.12 + glow; slab[o * 3 + 1] += 0.12 + glow * 0.3; slab[o * 3 + 2] += 0.12; }
    }
    notes.push(`   rms radius ${Math.sqrt(r2 / n).toFixed(1)}`);
    put(col, 0, (x, y) => {
      const o = y * S + x, i = who[o];
      if (i < 0) return [0, 0, 0];
      const at = (dx: number, dy: number): number => { const v = depth[Math.min(S - 1, Math.max(0, y + dy)) * S + Math.min(S - 1, Math.max(0, x + dx))]; return Math.max(v, depth[o] - 12); };
      const d = bits[i * 8 + 7], glow = (d & 255) / 255, order = ((d >> 8) & 255) / 255, chem = ((d >> 16) & 255) / 255, s = (0.25 + 0.75 * Math.min(1, Math.max(0, 0.5 + (depth[o] - (at(-2, 0) + at(0, -2) + at(2, 0) + at(0, 2)) / 4) * 0.12))) * (0.35 + 0.65 * (depth[o] / H / 2 + 0.5));
      return [s * (0.8 - 0.6 * chem) + glow, s * (0.35 + 0.4 * order - 0.4 * chem) + glow * 0.35, s * (0.15 + 0.5 * order) + glow * 0.08];
    });
    put(col, 1, (x, y) => [slab[(y * S + x) * 3], slab[(y * S + x) * 3 + 1], slab[(y * S + x) * 3 + 2]]);
    for (const [row, label, channel, gain] of [[2, 'colony chemistry 0', 1, 2], [3, 'colony flow', 3, 0.12]] as const) {
      const { n: N, v } = await slice(label, channel);
      notes.push(`   ${label}: max ${v.reduce((a, b) => Math.max(a, b), 0).toFixed(3)}, mean ${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(4)}`);
      put(col, row, (x, y) => { const a = v[Math.min(N - 1, Math.floor((1 - (y + 0.5) / S) * N)) * N + Math.floor((x / S) * N)] * gain; return [a, a, a]; });
    }
  }
  cooker.dispose();
  for (const e of gpu.errors.splice(0)) notes.push(`GPU ${e.message}`);
  const blob = await canvas.convertToBlob({ type: 'image/png' }), url = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.readAsDataURL(blob); });
  return { png: url.slice(url.indexOf(',') + 1), notes };
};
