import type { Diagnostic, MapImage, Material, SceneValue, TextureMap } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { FILL_WGSL, MAP_ROW } from './maps.wgsl.ts';

/** What the images of one scene may take on the graphics card. Other programs use it too. */
const MAP_BYTES = 512 << 20;
/** The same, as far as one buffer of this card can hold it. */
export const mapRoom = (device?: Partial<Pick<GPUDevice, 'limits'>> | null): number => Math.min(MAP_BYTES, device?.limits?.maxStorageBufferBindingSize ?? MAP_BYTES);
/** An image gets this many times smaller on a side in one step at most. */
const STEP = 64;
const WRAP = { repeat: 0, mirror: 1, clamp: 2 } as const;

/** True when the images of the material show on this instance set. */
export const mapped = (set: SceneValue['instances'][number]): boolean => set.count > 0 && set.shape.kind === 'mesh' && set.shape.uvs !== undefined && set.material.maps !== undefined;

const levelsOf = (w: number, h: number): number => 1 + Math.floor(Math.log2(Math.max(w, h)));
const texelsOf = (w: number, h: number): number => { let n = 0; for (let i = levelsOf(w, h); i > 0; i--) { n += w * h; w = Math.max(1, w >> 1); h = Math.max(1, h >> 1); } return n; };
/** An image as it lies on the card. `light` says that its numbers are colours. The same image may be there in both ways. */
interface Placed { readonly image: MapImage; readonly light: boolean; width: number; height: number }
export interface MapPlan { readonly images: readonly Placed[]; /** Images that got smaller to fit. */ readonly smaller: number; readonly bytes: number }
const nameOf = (image: MapImage, light: boolean): string => `${image.key} ${light}`;

/** The images of a scene, each once. The largest are halved until all of them fit. The same scene always gets the same sizes. */
export function mapPlan(scene: SceneValue, most = mapRoom()): MapPlan | null {
  const found = new Map<string, Placed>(), add = (t: TextureMap | undefined, light: boolean): void => { if (t && !found.has(nameOf(t.image, light))) found.set(nameOf(t.image, light), { image: t.image, light, width: t.image.width, height: t.image.height }); };
  for (const set of scene.instances) if (mapped(set)) { const m = set.material.maps!; add(m.base, true); add(m.surface, false); add(m.normal, false); add(m.emission, true); }
  if (found.size === 0) return null;
  const images = [...found.values()], sum = (): number => (images.length * MAP_ROW + images.reduce((n, i) => n + texelsOf(i.width, i.height), 0)) * 4, smaller = new Set<Placed>();
  while (sum() > most) {
    const side = Math.max(...images.map((i) => Math.max(i.width, i.height)));
    if (side <= 1) break;
    for (const i of images) if (Math.max(i.width, i.height) === side && sum() > most) { i.width = Math.max(1, i.width >> 1); i.height = Math.max(1, i.height >> 1); smaller.add(i); }
  }
  return { images, smaller: smaller.size, bytes: sum() };
}

/** All images of a scene in one buffer, behind a table of their sizes. */
export class Atlas {
  /** Equal for equal images in equal sizes. */
  readonly key: string;
  readonly buffer: GPUBuffer;
  private readonly rows: ReadonlyMap<string, number>;
  private readonly done: () => void;
  constructor(key: string, buffer: GPUBuffer, rows: ReadonlyMap<string, number>, done: () => void) { this.key = key; this.buffer = buffer; this.rows = rows; this.done = done; }
  private code(t: TextureMap | undefined, light: boolean): number {
    const row = t && this.rows.get(nameOf(t.image, light));
    return row === undefined ? 0 : (row + 1) | (WRAP[t!.wrap?.[0] ?? 'repeat'] << 16) | (WRAP[t!.wrap?.[1] ?? 'repeat'] << 18) | (t!.nearest ? 1 << 20 : 0);
  }
  /** The numbers of the four maps, how strong the normals are, and where holes begin (0 without any). */
  read({ maps }: Material): { maps: readonly [number, number, number, number]; normal: number; cutoff: number } {
    const base = this.code(maps?.base, true);
    return { maps: [base, this.code(maps?.surface, false), this.code(maps?.normal, false), this.code(maps?.emission, true)], normal: maps?.normal?.scale ?? 1, cutoff: base ? (maps?.cutoff ?? 0) : 0 };
  }
  /** Whoever took the atlas calls this once when it no longer draws with it. */
  release(): void { this.done(); }
}

/**
 * Brings the images of imported models onto the graphics card, once for all renderers. The browser unpacks them, in the same
 * well-guarded place where it unpacks the images of web pages, and off the thread that runs the window. Nothing stays unpacked in memory.
 */
export class MapStore {
  private readonly gpu: Gpu;
  private readonly held = new Map<string, { atlas: Promise<Atlas>; users: number; bytes: number }>();
  private readonly failed = new Set<string>();
  readonly room: number;
  /** Images that the browser could not unpack so far. */
  get failures(): number { return this.failed.size; }
  constructor(gpu: Gpu) { this.gpu = gpu; this.room = mapRoom(gpu.device); }

  /** Says which images of the scene cannot be shown. Known only after the scene was drawn once. */
  notes(scene: SceneValue): Diagnostic[] {
    if (this.failed.size === 0) return [];
    const n = new Set(mapPlan(scene)?.images.map((i) => i.image.key).filter((k) => this.failed.has(k))).size;
    return n ? [{ severity: 'warning', code: 'model.image', message: `${n === 1 ? 'one image' : `${n} images`} of the models in this scene cannot be shown, so plain values show instead`, hint: 'the image may be damaged. Save it again in the program that it comes from, then bring the model in again' }] : [];
  }

  plan(scene: SceneValue): (MapPlan & { readonly key: string }) | null {
    const plan = mapPlan(scene, this.room);
    return plan && { ...plan, key: plan.images.map((i) => `${nameOf(i.image, i.light)} ${i.width}`).join('|') };
  }

  /** Null when no image shows in the scene. Give the atlas back with `release`. */
  async take(scene: SceneValue): Promise<Atlas | null> {
    const plan = this.plan(scene);
    if (!plan) { this.tidy(this.room); return null; }
    const { key } = plan;
    let one = this.held.get(key);
    if (!one) {
      this.tidy(plan.bytes);
      const made = (one = { users: 0, bytes: plan.bytes, atlas: this.build(key, plan, () => { made.users--; }) });
      this.held.set(key, made);
      made.atlas.catch(() => { if (this.held.get(key) === made) this.held.delete(key); });
    }
    this.held.delete(key); this.held.set(key, one);
    one.users++;
    try { return await one.atlas; } catch (e) { one.users--; throw e; }
  }
  /**
   * An atlas that nobody draws with waits for its scene to come back, as long as there is room beside the new one. A scene without
   * images ends that wait.
   */
  private tidy(more: number): void {
    let all = more + [...this.held.values()].reduce((n, h) => n + h.bytes, 0);
    for (const [key, h] of this.held) {
      if (all <= this.room) return;
      if (h.users > 0) continue;
      this.held.delete(key); all -= h.bytes;
      void h.atlas.then((a) => this.gpu.free(a.buffer), () => undefined);
    }
  }

  private async build(key: string, plan: MapPlan, done: () => void): Promise<Atlas> {
    const { gpu } = this, table = new Uint32Array(plan.images.length * MAP_ROW), rows = new Map<string, number>();
    let at = table.length;
    plan.images.forEach((i, k) => { table.set([at, i.width, i.height, levelsOf(i.width, i.height)], k * MAP_ROW); at += texelsOf(i.width, i.height); });
    const fill = await gpu.compute('images', FILL_WGSL), buffer = gpu.storage('images of models', at * 4);
    gpu.device.queue.writeBuffer(buffer, 0, table);
    try {
      // One after the other, because a large photo takes much room while it is unpacked.
      for (const [k, i] of plan.images.entries()) {
        const picture = await this.unpack(i);
        if (!picture) continue;
        this.put(fill, buffer, picture, i, table[k * MAP_ROW]);
        rows.set(nameOf(i.image, i.light), k);
        await gpu.device.queue.onSubmittedWorkDone();
      }
    } catch (e) { gpu.free(buffer); throw e; }
    return new Atlas(key, buffer, rows, done);
  }

  private async unpack(i: Placed): Promise<ImageBitmap | null> {
    const { image, width, height } = i;
    try {
      const whole = await createImageBitmap(new Blob([image.bytes], { type: image.type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (Math.max(whole.width, whole.height) <= this.gpu.device.limits.maxTextureDimension2D && whole.width >= width && whole.height >= height) return whole;
      whole.close(); throw new Error('size');
    } catch { this.failed.add(image.key); return null; }
  }
  private put(fill: GPUComputePipeline, buffer: GPUBuffer, picture: ImageBitmap, i: Placed, start: number): void {
    const { device } = this.gpu, { width, height } = i, stride = 256, steps = levelsOf(width, height) + (Math.max(picture.width / width, picture.height / height) > STEP ? 1 : 0), jobs = new Uint32Array((stride / 4) * steps);
    const texture = this.gpu.texture('unpacked image', picture.width, picture.height, 'rgba8unorm', GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT);
    device.queue.copyExternalImageToTexture({ source: picture }, { texture, premultipliedAlpha: false }, [picture.width, picture.height]);
    const { width: W, height: H } = picture, far = Math.max(W / width, H / height) > STEP;
    picture.close();
    // One pixel that covers millions would hold the card for too long. Then a size in between comes first, beside the buffer.
    const between = far ? [0, Math.max(width, Math.ceil(W / STEP)), Math.max(height, Math.ceil(H / STEP))] : null, skip = between ? between[1] * between[2] : 0;
    const aside = between && this.gpu.storage('image in between', (skip + texelsOf(width, height)) * 4, GPUBufferUsage.COPY_SRC), into = aside ?? buffer;
    const sizes: [number, number][] = [], first = [aside ? skip : start, width, height];
    for (let k = 0, from = [0, W, H], to = between ?? first; k < steps; k++) {
      jobs.set([...from, ...to, i.light ? 1 : 0, k === 0 ? 1 : 0], (k * stride) / 4); sizes.push([to[1], to[2]]);
      from = to; to = to === between ? first : [to[0] + to[1] * to[2], Math.max(1, to[1] >> 1), Math.max(1, to[2] >> 1)];
    }
    const uniform = this.gpu.buffer('image steps', jobs.byteLength, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(uniform, 0, jobs);
    const e = device.createCommandEncoder({ label: 'images' }), view = texture.createView();
    sizes.forEach(([w, h], k) => {
      const pass = e.beginComputePass();
      pass.setPipeline(fill);
      pass.setBindGroup(0, device.createBindGroup({ layout: fill.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform, offset: k * stride, size: 32 } }, { binding: 1, resource: { buffer: into } }, { binding: 2, resource: view }] }));
      pass.dispatchWorkgroups(Math.ceil(w / 8), Math.ceil(h / 8));
      pass.end();
    });
    if (aside) e.copyBufferToBuffer(aside, skip * 4, buffer, start * 4, texelsOf(width, height) * 4);
    device.queue.submit([e.finish()]);
    this.gpu.free(texture, uniform, aside);
  }
  dispose(): void { for (const h of this.held.values()) void h.atlas.then((a) => this.gpu.free(a.buffer), () => undefined); this.held.clear(); }
}

/** Uvs of the triangles in the order in which the tree has them, three pairs each. */
export function trianglePlaces(uvs: Float32Array, indices: Uint32Array, order: Uint32Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(order.length * 6);
  order.forEach((t, i) => { for (let k = 0; k < 3; k++) { const v = indices[t * 3 + k] * 2; out[i * 6 + k * 2] = uvs[v]; out[i * 6 + k * 2 + 1] = uvs[v + 1]; } });
  return out;
}
/** Number 32 of the flags of an instance: it has maps. 64: they make holes. */
export const mapFlags = (m: Material, atlas: Atlas | null): number => { if (!atlas) return 0; const r = atlas.read(m); return r.maps.some((x) => x > 0) ? 32 | (r.cutoff > 0 ? 64 : 0) : 0; };
