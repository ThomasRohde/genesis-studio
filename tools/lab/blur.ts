import type { Engine } from '@genesis/runtime';
import { DEFAULT_GRADE, type CameraPose, type SceneValue, xform } from '@genesis/sdk';
import type { FrameView } from '@genesis/render';

/**
 * The denoiser where the lens blurs an outline. A ball that only sends out light hangs far behind the focus, in front of
 * nothing. A perfect lens spreads its light over a known disc and no further, so all light beyond that is made up.
 */
export interface BlurCase { name: string; got: number; want: number; tolerance: number; atMost?: boolean }

const W = 160, WIDE = 4, PIXELS = W / WIDE;                                     // the picture is 4 units wide in the plane of the ball
const DISTANCE = 20, FOCUS = 15, STOP = 8, FOCAL = 180;
const LENS = FOCAL / 10 / (2 * STOP);                                          // radius in units of 10 mm
const DISC = PIXELS * LENS * (DISTANCE - FOCUS) / FOCUS, BALL = PIXELS * DISTANCE / Math.sqrt(DISTANCE ** 2 - 1);
export const half = (x: number): number => { const e = (x >> 10) & 31, m = x & 1023; return (x & 32768 ? -1 : 1) * (e === 0 ? m * 2 ** -24 : (1 + m / 1024) * 2 ** (e - 15)); };

export async function blur(engine: Engine): Promise<BlurCase[]> {
  const { gpu, tracer, post } = engine, out: BlurCase[] = [];
  const value: SceneValue = {
    kind: 'scene', lights: [], environment: { wgsl: 'fn environment(d: vec3f) -> vec3f { return vec3f(0.0); }' },
    instances: [{ name: 'ball', shape: { kind: 'sphere' }, material: { name: 'lab', baseColor: [0, 0, 0], metallic: 0, roughness: 1, ior: 1, emission: [1, 1, 1] }, count: 1, dynamic: false, sample: (_t, o, at) => xform().write(o, at) }],
  };
  const pose: CameraPose = { position: [0, 0, DISTANCE], target: [0, 0, 0], focalLength: FOCAL, fStop: STOP, focusDistance: FOCUS };
  const view: FrameView = { scene: value, camera: () => pose, time: 0, shutter: 0, width: W, height: W, metresPerUnit: 0.01, grade: DEFAULT_GRADE };
  /** Linear light before the grade, once for each strength of the denoiser. */
  const shoot = (samples: number, strengths: readonly number[]): Promise<Float64Array[]> => engine.exclusive(async () => {
    engine.tracerOwner = null;
    await tracer.prepare(value); tracer.reset(W, W);
    for (let i = 0; i < samples; i++) await tracer.sample(view, { seed: 1 });
    const all: Float64Array[] = [], copy = gpu.storage('lab blur', W * W * 8, GPUBufferUsage.COPY_SRC);
    for (const strength of strengths) {
      await post.resolve(W, W, tracer.accum!, tracer.guide!, samples, strength, false, tracer.lens);
      const e = gpu.device.createCommandEncoder();
      e.copyTextureToBuffer({ texture: post.hdr }, { buffer: copy, bytesPerRow: W * 8 }, [W, W]);
      gpu.device.queue.submit([e.finish()]);
      const raw = new Uint16Array(await gpu.readBytes(copy));
      all.push(Float64Array.from({ length: W * W }, (_, i) => half(raw[i * 4 + 1])));
    }
    gpu.free(copy);
    return all;
  });
  const [truth] = await shoot(2048, [0]), [plain, ...filtered] = await shoot(48, [0, 0.8, 2.5]);
  const distance = (i: number): number => Math.hypot((i % W) + 0.5 - W / 2, Math.floor(i / W) + 0.5 - W / 2);
  const sum = (a: Float64Array): number => a.reduce((s, x) => s + x, 0);
  const beyond = (a: Float64Array): number => a.reduce((s, x, i) => (distance(i) > BALL + DISC + 2 ? s + x : s), 0) / sum(a);
  const ring = (a: Float64Array): number => { let e = 0, n = 0; a.forEach((x, i) => { if (Math.abs(distance(i) - BALL) < DISC) { e += Math.abs(x - truth[i]); n++; } }); return e / n; };
  out.push({ name: 'blurred ball: light beyond its edge (share), long render', got: beyond(truth), want: 0, tolerance: 1e-6 });
  [0.8, 2.5].forEach((strength, k) => {
    const a = filtered[k], name = `blurred ball, denoised with ${strength}`;
    out.push({ name: `${name}: light beyond its edge (share)`, got: beyond(a), want: 0, tolerance: 5e-4 });
    out.push({ name: `${name}: error in the soft edge, as a share of the error without it`, got: ring(a) / ring(plain), want: 1, tolerance: 0, atMost: true });
    out.push({ name: `${name}: all light together (relative)`, got: sum(a) / sum(plain), want: 1, tolerance: 0.01 });
  });
  return out;
}
