import { circle, extrude } from '@genesis/geometry';
import type { Engine } from '@genesis/runtime';
import { DEFAULT_GRADE, type CameraPose, type SceneValue, xform } from '@genesis/sdk';
import type { FrameView } from '@genesis/render';
import { half, type BlurCase } from './blur.ts';

/**
 * The denoiser on light that is the same everywhere, but noisy: a matt floor behind the focus, and even fog, which has a filter
 * of its own. The floor is lit by a small bright patch of sky that the paths meet by chance, so the noise is the path tracer's
 * own, lone bright pixels included. The fog is lit by a large lamp far to the side. Every pattern in the result was made by the filter. One at every second pixel is the easiest to make, because
 * four of its five passes never compare neighbours.
 */
const SIZE = 256, TILE = 32, N = TILE / 2;

/** Power at every second pixel (along x, along y, diagonally), each divided by the mean power of the pitches next to it. */
function finest(light: Float64Array, size = SIZE): [number, number, number] {
  const peaks = [[N, 0], [0, N], [N, N]] as const, top = [0, 0, 0], near = [0, 0, 0], counts = [0, 0, 0];
  const hann = Float64Array.from({ length: TILE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / TILE));
  for (let ty = 0; ty + TILE <= size; ty += N) for (let tx = 0; tx + TILE <= size; tx += N) {
    const power = (u: number, v: number): number => {
      let a = 0, b = 0;
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) { const q = light[(ty + y) * size + tx + x] * hann[x] * hann[y], p = (2 * Math.PI * (u * x + v * y)) / TILE; a += q * Math.cos(p); b -= q * Math.sin(p); }
      return a * a + b * b;
    };
    peaks.forEach(([u, v], k) => {
      top[k] += power(u, v);
      for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const far = Math.hypot(i, j); if (far >= 2.9 && far <= 4.2) { near[k] += power(u + i, v + j); if (tx + ty === 0) counts[k]++; } }
    });
  }
  return top.map((t, k) => t / (near[k] / counts[k])) as [number, number, number];
}

interface EvenSpec { samples: number; strength: number; seed: number; fog?: boolean }
async function shoot(engine: Engine, s: EvenSpec): Promise<Float64Array> {
  const { gpu, tracer, post } = engine;
  const value: SceneValue = {
    kind: 'scene',
    lights: s.fog ? [{ name: 'lamp', shape: 'disc', position: [200, 10, 0], target: [0, 10, 0], size: [20, 20], radiance: [900, 900, 900] }] : [],
    environment: { wgsl: s.fog ? 'fn environment(d: vec3f) -> vec3f { return vec3f(0.0); }' : 'fn environment(d: vec3f) -> vec3f { return vec3f(150.5 * pow(max(dot(d, normalize(vec3f(0.3, 1.0, 0.5))), 0.0), 300.0)); }' },
    ...(s.fog ? { medium: { program: { id: 'lab_even', wgsl: 'fn lab_even(p: vec3f, a: vec4f, b: vec4f) -> f32 { return a.x; }' }, a: [0.05, 0, 0, 0] as const, albedo: [0.9, 0.9, 0.9] as const, anisotropy: 0, maxDistance: 30 } } : {}),
    instances: s.fog ? [] : [{ name: 'floor', shape: extrude({ outer: circle(50, 64) }, { y0: -1, y1: 0 }), material: { name: 'lab', baseColor: [0.6, 0.6, 0.6], metallic: 0, roughness: 1, ior: 1 }, count: 1, dynamic: false, sample: (_t, o, at) => xform().write(o, at) }],
  };
  const pose: CameraPose = { position: [0, 20, 0], target: [0, 0, 0], up: [0, 0, -1], focalLength: 180, fStop: 4, focusDistance: 12 };
  const view: FrameView = { scene: value, camera: () => pose, time: 0, shutter: 0, width: SIZE, height: SIZE, metresPerUnit: 0.01, grade: DEFAULT_GRADE };
  return engine.exclusive(async () => {
    engine.tracerOwner = null;
    await tracer.prepare(value); tracer.reset(SIZE, SIZE);
    for (let i = 0; i < s.samples; i++) await tracer.sample(view, { seed: s.seed });
    const copy = gpu.storage('lab even', SIZE * SIZE * 8, GPUBufferUsage.COPY_SRC);
    await post.resolve(SIZE, SIZE, tracer.accum!, tracer.guide!, s.samples, s.strength, false, tracer.lens);
    const e = gpu.device.createCommandEncoder();
    e.copyTextureToBuffer({ texture: post.hdr }, { buffer: copy, bytesPerRow: SIZE * 8 }, [SIZE, SIZE]);
    gpu.device.queue.submit([e.finish()]);
    const raw = new Uint16Array(await gpu.readBytes(copy));
    gpu.free(copy);
    return Float64Array.from({ length: SIZE * SIZE }, (_, i) => half(raw[i * 4 + 1]));
  });
}
/** More than this at every second pixel is a grid. Unfiltered noise has 0.9 to 1.3, the filter at most 1.2. Without its sixth pass it had 33 and more on the floor, and 5 to 8 in fog. */
const LIMIT = 1.6;
export async function even(engine: Engine): Promise<BlurCase[]> {
  const out: BlurCase[] = [], names = ['along x', 'along y', 'diagonally'];
  for (const [name, spec] of [
    ['blurred floor, 16 samples', { samples: 16, strength: 1, seed: 1 }],
    ['blurred floor, 48 samples', { samples: 48, strength: 2.5, seed: 2 }],
    ['even fog, 16 samples', { samples: 16, strength: 2.5, seed: 1, fog: true }],
    ['even fog, 48 samples', { samples: 48, strength: 2.5, seed: 2, fog: true }],
  ] as const) finest(await shoot(engine, spec)).forEach((got, k) => out.push({ name: `${name}: light at every second pixel ${names[k]}, over the pitches next to it`, got, want: LIMIT, tolerance: 0, atMost: true }));
  return out;
}
