import type { Engine } from '@genesis/runtime';
import type { FrameView } from '@genesis/render';
import { DEFAULT_GRADE, type AreaLight, type CameraPose, type InstanceSet, type MapImage, type Material, type MaterialMaps, type MeshData, type SceneValue, type Shape, type SurfaceProgram } from '@genesis/sdk';
import { memory } from './instrument.ts';

export interface ImageCase { name: string; got: number; want: number; tolerance: number; atMost?: boolean }
type Rgba = readonly [number, number, number, number];
const SIZE = 128, FRONT: CameraPose = { position: [0, 0, 20], target: [0, 0, 0], focalLength: 180, fStop: Infinity };
const light = (v: number): number => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };

/** PNG from the browser's own encoder. It keeps pixels exactly as long as none is see-through, so `alpha` is 0 or 255. */
async function image(key: string, n: number, at: (x: number, y: number) => Rgba): Promise<MapImage> {
  const c = new OffscreenCanvas(n, n), g = c.getContext('2d')!, d = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.data.set(at(x, y), (y * n + x) * 4);
  g.putImageData(d, 0, 0);
  return { key, type: 'image/png', bytes: new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()), width: n, height: n };
}
/** A square from -1 to 1 that looks at the camera. The first pixel of an image is at its top left. `times` repeats the image. */
const square = (times = 1): MeshData => ({ kind: 'mesh', key: `lab square ${times}`, positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]), uvs: new Float32Array([0, times, times, times, times, 0, 0, 0]) });
const put = (shape: Shape, maps: MaterialMaps | undefined, more: Partial<Material> = {}, scale: readonly [number, number] = [1, 1], z = 0): InstanceSet => ({
  name: `lab ${z}`, shape, count: 1, dynamic: false, material: { name: 'lab', baseColor: [1, 1, 1], metallic: 0, roughness: 1, ...more, ...(maps ? { maps } : {}) },
  sample: (_t, out, at) => { out.set([scale[0], 0, 0, 0, 0, scale[1], 0, 0, 0, 0, 1, z], at); },
});
const sceneOf = (instances: InstanceSet[], lights: AreaLight[] = [], radiance = 1): SceneValue => ({ kind: 'scene', instances, lights, environment: { wgsl: `fn environment(d: vec3f) -> vec3f { return vec3f(${radiance.toFixed(3)}); }` } });
const viewOf = (scene: SceneValue, look: FrameView['look'] = 'picture'): FrameView => ({ scene, look, camera: () => FRONT, time: 0, shutter: 0, width: SIZE, height: SIZE, metresPerUnit: 0.01, grade: DEFAULT_GRADE });
/** Mean over a small patch around a point of the plane z = 0. */
const patch = (f: ArrayLike<number>, x: number, y: number, first = 0, stride = 4, r = 3): number[] => {
  const px = Math.round((x / 4 + 0.5) * SIZE), py = Math.round((0.5 - y / 4) * SIZE), sum = [0, 0, 0];
  for (let j = -r; j < r; j++) for (let i = -r; i < r; i++) for (let k = 0; k < 3; k++) sum[k] += f[((py + j) * SIZE + px + i) * stride + first + k] / (2 * r) ** 2;
  return sum;
};
const QUARTERS = [['top left', -0.5, 0.5], ['top right', 0.5, 0.5], ['bottom left', -0.5, -0.5], ['bottom right', 0.5, -0.5]] as const;

/** What images of materials do, read from both renderers. */
export async function images(engine: Engine): Promise<{ cases: ImageCase[]; cycles: { objects: number; bytes: number }[]; errors: string[] }> {
  const out: ImageCase[] = [], { gpu } = engine;
  const traced = async (scene: SceneValue, samples = 32): Promise<{ accum: Float32Array; guide: Float32Array }> => engine.exclusive(async () => {
    await engine.tracer.prepare(scene); engine.tracer.reset(SIZE, SIZE);
    for (let i = 0; i < samples; i++) await engine.tracer.sample(viewOf(scene), { seed: 1, clampIndirect: 1e6 });
    return { accum: (await gpu.readFloats(engine.tracer.accum!)).map((v) => v / samples), guide: (await gpu.readFloats(engine.tracer.guide!)).map((v) => v / samples) };
  });
  const preview = async (scene: SceneValue, look: FrameView['look']): Promise<Float32Array> => engine.exclusive(async () => {
    const t = await engine.preview(viewOf(scene, look)), stride = Math.ceil((SIZE * 8) / 256) * 256, b = gpu.buffer('lab half floats', stride * SIZE, GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST), e = gpu.device.createCommandEncoder();
    e.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: stride }, [SIZE, SIZE]); gpu.device.queue.submit([e.finish()]);
    const half = new Uint16Array(await gpu.readBytes(b)), f = new Float32Array(SIZE * SIZE * 4); gpu.free(b);
    for (let i = 0; i < f.length; i++) { const h = half[Math.floor(i / (SIZE * 4)) * (stride / 2) + (i % (SIZE * 4))], x = (h >> 10) & 31, m = h & 1023; f[i] = (h >> 15 ? -1 : 1) * (x ? 2 ** (x - 15) * (1 + m / 1024) : (m / 1024) * 2 ** -14); }
    return f;
  });
  /** Colours in linear light, or directions, at points of the picture, from the final picture and from the preview. */
  const both = async (scene: SceneValue, what: 'albedo' | 'normal', points: readonly (readonly [number, number])[]): Promise<[string, number[][]][]> => {
    const { guide } = await traced(scene), quick = await preview(scene, what);
    return [['final', points.map(([x, y]) => patch(guide, x, y, what === 'albedo' ? 0 : 4, 8))], ['preview', points.map(([x, y]) => patch(quick, x, y).map((v) => (what === 'albedo' ? v ** 2.2 : v * 2 - 1)))]];
  };

  const four: Rgba[] = [[210, 40, 40, 255], [40, 170, 60, 255], [40, 70, 210, 255], [220, 200, 60, 255]], quarters = await image('quarters', 64, (x, y) => four[(y < 32 ? 0 : 2) + (x < 32 ? 0 : 1)]);
  const tilts: Rgba[] = [[179, 128, 238, 255], [128, 179, 238, 255], [77, 128, 238, 255], [128, 77, 238, 255]], lean = [[0.4, 0], [0, 0.4], [-0.4, 0], [0, -0.4]], bumps = await image('tilts', 64, (x, y) => tilts[(y < 32 ? 0 : 2) + (x < 32 ? 0 : 1)]);
  const points = QUARTERS.map(([, x, y]) => [x, y] as const);
  for (const mirrored of [false, true]) {
    const s = put(square(), { base: { image: quarters }, normal: { image: bumps } }, {}, [mirrored ? -1 : 1, 1]), name = mirrored ? 'mirrored object' : 'object';
    const from = (i: number): number => (mirrored ? i ^ 1 : i);
    for (const [who, got] of await both(sceneOf([s]), 'albedo', points)) got.forEach((c, i) => c.forEach((v, k) => out.push({ name: `${who}, ${name}, ${QUARTERS[i][0]}, ${'red green blue'.split(' ')[k]}`, got: v, want: light(four[from(i)][k]), tolerance: 0.02 })));
    for (const [who, got] of await both(sceneOf([s]), 'normal', points)) got.forEach((n, i) => { const w = lean[from(i)]; out.push({ name: `${who}, ${name}, ${QUARTERS[i][0]}, bump to the right`, got: n[0], want: mirrored ? -w[0] : w[0], tolerance: 0.03 }, { name: `${who}, ${name}, ${QUARTERS[i][0]}, bump upwards`, got: n[1], want: w[1], tolerance: 0.03 }); });
  }
  // A mirror turns the triangles of an object around. Its outside stays its outside, also without images, for glass and for shapes without triangles.
  // The final picture keeps the normal of what lies behind glass, so glass is only looked at in the preview.
  const plate = (key: string, ...sides: (readonly [number, readonly [number, number, number]])[]): MeshData => ({ kind: 'mesh', key, positions: new Float32Array(sides.flatMap(([z]) => [-1, -1, z, 1, -1, z, 1, 1, z, -1, 1, z])), normals: new Float32Array(sides.flatMap(([, n]) => [n, n, n, n].flat())), indices: new Uint32Array(sides.flatMap(([z], i) => (z < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((k) => k + i * 4))) });
  const slope = [0.4, 0.3, Math.sqrt(0.75)] as const, thick = plate('lab glass', [0, slope], [-0.5, [0, 0, -1]]), ball: SurfaceProgram = { id: 'lab_side_ball', wgsl: 'fn lab_side_ball(p: vec3f, a: vec4f, b: vec4f) -> f32 { return length(p) - 1.0; }' };
  const shapes: [string, Shape, Partial<Material>][] = [['plain', plate('lab slope', [0, slope]), {}], ['glass', thick, { transmission: 1 }], ['implicit', { kind: 'implicit', program: ball, min: [-1.01, -1.01, -1.01], max: [1.01, 1.01, 1.01] }, {}]];
  for (const [kind, shape, more] of shapes) for (const side of [1, -1]) for (const [who, [n]] of await both(sceneOf([put(shape, undefined, more, [side, 1])]), 'normal', [[0.4 * side, 0.3]])) if (kind !== 'glass' || who === 'preview') out.push({ name: `${who}, ${kind} ${side < 0 ? 'mirrored ' : ''}object, side`, got: n[0], want: 0.4 * side, tolerance: 0.03 }, { name: `${who}, ${kind} ${side < 0 ? 'mirrored ' : ''}object, up`, got: n[1], want: 0.3, tolerance: 0.03 });
  // From far away, black and white pixels give half of the light, and not half of the number in the file, which would be 0.21.
  const fine = await image('fine', 64, (x, y) => ((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const [who, [c]] of await both(sceneOf([put(square(16), { base: { image: fine } })]), 'albedo', [[0, 0]])) out.push({ name: `${who}, black and white pixels from far away`, got: c[0], want: 0.5, tolerance: 0.03 });
  // The same image shown at a sixteenth of its size.
  for (const [who, [c]] of await both(sceneOf([put(square(), { base: { image: { ...fine, key: 'fine, smaller', width: 4, height: 4 } } })]), 'albedo', [[0, 0]])) out.push({ name: `${who}, an image that was made smaller`, got: c[0], want: 0.5, tolerance: 0.03 });

  const wide = await image('wide', 4096, (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const [who, [c]] of await both(sceneOf([put(square(), { base: { image: { ...wide, width: 2, height: 2 } } })]), 'albedo', [[0, 0]])) out.push({ name: `${who}, an image that was made smaller in two steps`, got: c[0], want: 0.5, tolerance: 0.03 });

  // A gate whose left half is open, in front of a grey wall.
  const gate = await image('gate', 64, (x) => (x < 32 ? [0, 0, 0, 0] : [255, 255, 255, 255])), wall = put({ ...square(), key: 'lab wall' }, undefined, { baseColor: [0.2, 0.2, 0.2] }, [3, 3], -1), open: MaterialMaps = { base: { image: gate }, cutoff: 0.5 };
  for (const [who, [l, r]] of await both(sceneOf([put(square(), open), wall]), 'albedo', [[-0.5, 0], [0.5, 0]])) out.push({ name: `${who}, through the hole`, got: l[0], want: 0.2, tolerance: 0.02 }, { name: `${who}, beside the hole`, got: r[0], want: 1, tolerance: 0.02 });
  // Light from the right reaches this point of the wall only through the hole.
  const lamp: AreaLight = { name: 'lamp', shape: 'disc', position: [6, 0, 6], target: [-1.5, 0, -1], size: [0.4, 0.4], radiance: [900, 900, 900] }, seen = async (...front: InstanceSet[]): Promise<number> => patch((await traced(sceneOf([...front, wall], [lamp], 0), 64)).accum, -1.5, 0)[0];
  const free = await seen();
  out.push({ name: 'light through the hole', got: (await seen(put(square(), open))) / free, want: 1, tolerance: 0.05 }, { name: 'light behind the same square without a hole', got: (await seen(put(square(), { base: { image: gate } }))) / free, want: 0, tolerance: 0.1, atMost: true });

  // Opening, swapping and closing. The count must be the same after every round.
  const big = await Promise.all([0, 1, 2, 3].map((k) => image(`big ${k}`, 512, (x, y) => [(x + k * 60) & 255, y & 255, 90, 255]))), cycles: { objects: number; bytes: number }[] = [];
  const shown = big.map((b, k) => sceneOf([put({ ...square(), key: `lab big ${k}` }, { base: { image: b }, normal: { image: bumps } }), wall])), plain = [1, 2, 3].map((k) => sceneOf([put({ ...square(), key: `lab plain ${k}` }, undefined, { baseColor: [k / 4, 0.5, 0.5] })]));
  for (let round = 0; round < 4; round++) {
    for (const s of [...shown, shown[0], shown[3], ...plain]) { await traced(s, 1); await preview(s, 'picture'); }
    const m = memory(); cycles.push({ objects: m.objects, bytes: m.bytes });
  }
  return { cases: out, cycles: cycles.slice(1), errors: gpu.errors.splice(0).map((e) => e.message) };
}
