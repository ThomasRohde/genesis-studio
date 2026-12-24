import type { Engine } from '@genesis/runtime';
import { DEFAULT_GRADE, type CameraPose, type Material, type SceneValue, xform } from '@genesis/sdk';
import type { FrameView } from '@genesis/render';

/** A ball that only shows its emission, in a bright room, under a lamp and a beam. It looks the same from everywhere, and nothing may add to it. */
export interface UnlitCase { name: string; got: number; want: number; tolerance: number }

const W = 48, GLOW = [0.5, 0.25, 0.125] as const;
const OUTSIDE: CameraPose = { position: [0, 0, 20], target: [0, 0, 0], focalLength: 180, fStop: Infinity }, INSIDE: CameraPose = { ...OUTSIDE, position: [0, 0, 0.2] };
// The finish makes the light, as the finish of a cloud does.
const finish: Material['finish'] = { program: { id: 'lab_glow', wgsl: 'fn lab_glow(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).emission = a.xyz; }' }, a: [...GLOW, 0] };
const room = (unlit: boolean, more: Partial<SceneValue> = {}): SceneValue => ({
  kind: 'scene', environment: { wgsl: 'fn environment(d: vec3f) -> vec3f { return vec3f(0.3); }' },
  lights: [{ name: 'lamp', shape: 'rect', position: [4, 6, 9], target: [0, 0, 0], size: [3, 3], radiance: [20, 20, 20] }],
  instances: [{ name: 'ball', shape: { kind: 'sphere' }, material: { name: 'lab', baseColor: [0.1, 0.4, 0.8], metallic: 0, roughness: 0.3, finish, ...(unlit ? { unlit } : {}) }, count: 1, dynamic: false, sample: (_t, o, at) => xform().write(o, at) }], ...more,
});
const BEAM: Partial<SceneValue> = { beams: [{ name: 'beam', shape: 'disc', position: [0, 3, 5], target: [0, 0, 0], size: [1, 1], irradiance: [50, 50, 50] }] };
const viewOf = (scene: SceneValue, pose: CameraPose): FrameView => ({ scene, camera: () => pose, time: 0, shutter: 0, width: W, height: W, metresPerUnit: 0.01, grade: DEFAULT_GRADE });

/** Mean colour of the middle, mean of the colour that the denoiser divides by there, and the share of the picture that is covered. */
const shoot = (engine: Engine, scene: SceneValue, pose: CameraPose, transparent = false, samples = 16) => engine.exclusive(async () => {
  const { tracer, gpu } = engine; engine.tracerOwner = null;
  await tracer.prepare(scene, transparent); tracer.reset(W, W);
  for (let i = 0; i < samples; i++) await tracer.sample(viewOf(scene, pose), { seed: 1 });
  const f = await gpu.readFloats(tracer.accum!), g = await gpu.readFloats(tracer.guide!), light = [0, 0, 0], colour = [0, 0, 0], n = 100 * samples; let cover = 0;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; cover += g[(i * 2 + 1) * 4 + 3] / (W * W * samples);
    if (Math.abs(x - W / 2 + 0.5) < 5 && Math.abs(y - W / 2 + 0.5) < 5) for (let c = 0; c < 3; c++) { light[c] += f[i * 4 + c] / n; colour[c] += g[i * 8 + c] / n; }
  }
  return { light, colour, cover };
});
const off = (a: readonly number[], b: readonly number[]): number => Math.max(...a.map((x, i) => Math.abs(x - b[i])));

export async function unlit(engine: Engine): Promise<UnlitCase[]> {
  const scene = room(true), front = await shoot(engine, scene, OUTSIDE), inside = await shoot(engine, scene, INSIDE), beam = await shoot(engine, room(true, BEAM), OUTSIDE);
  const covered = await shoot(engine, scene, OUTSIDE, true), solid = await shoot(engine, room(false), OUTSIDE, true);
  return [
    { name: 'unlit ball in a lit room: colour error', got: off(front.light, GLOW), want: 0, tolerance: 1e-4 },
    { name: 'unlit ball from inside: colour error', got: off(inside.light, GLOW), want: 0, tolerance: 1e-4 },
    { name: 'unlit ball in a beam: colour error', got: off(beam.light, GLOW), want: 0, tolerance: 1e-4 },
    { name: 'unlit ball: colour that the denoiser divides by', got: Math.min(...front.colour), want: 1, tolerance: 1e-6 },
    { name: 'unlit ball in a transparent picture: coverage against a solid ball', got: covered.cover / solid.cover, want: 1, tolerance: 1e-6 },
    { name: 'the same ball without `unlit` does reflect: colour difference above 0.02', got: off(solid.light, GLOW) > 0.02 ? 1 : 0, want: 1, tolerance: 0 },
  ];
}
/** Builds every kernel that treats such a surface in its own way: path tracer, transparent path tracer, photons and preview. */
export async function unlitKernels(engine: Engine): Promise<void> {
  await shoot(engine, room(true), OUTSIDE, false, 1); await shoot(engine, room(true), OUTSIDE, true, 1); await shoot(engine, room(true, BEAM), OUTSIDE, false, 1);
  await engine.exclusive(() => engine.preview(viewOf(room(true), OUTSIDE)));
}
