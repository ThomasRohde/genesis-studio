import type { Engine } from '@genesis/runtime';
import { DEFAULT_GRADE, type CameraPose, type Grade, type InstanceSet, type Material, type SceneValue, type SurfaceProgram, xform } from '@genesis/sdk';
import type { FrameView } from '@genesis/render';

/** Transparent pictures: coverage against geometry, and the picture laid over a background against one rendered in front of it. */
export interface AlphaCase { name: string; got: number; want: number; tolerance: number; atMost?: boolean }

const ball = (m: Partial<Material>, x = 0, r = 1): InstanceSet => ({ name: 'ball', shape: { kind: 'sphere' }, material: { name: 'lab', baseColor: [0.8, 0.8, 0.8], metallic: 0, roughness: 1, ...m }, count: 1, dynamic: false, sample: (_t, o, at) => xform().scale(r).translate(x, 0, 0).write(o, at) });
const around = (e: number): { wgsl: string } => ({ wgsl: `fn environment(d: vec3f) -> vec3f { return vec3f(${e.toFixed(4)}); }` });
const scene = (e: number, instances: InstanceSet[], more: Partial<SceneValue> = {}): SceneValue => ({ kind: 'scene', instances, lights: [], environment: around(e), ...more });
const FRONT: CameraPose = { position: [0, 0, 20], target: [0, 0, 0], focalLength: 180, fStop: Infinity }; // 4 units wide
const W = 160;

export async function alpha(engine: Engine): Promise<AlphaCase[]> {
  const out: AlphaCase[] = [], { gpu, tracer, post } = engine;
  const shoot = (value: SceneValue, o: { transparent: boolean; pose?: CameraPose; samples?: number; denoise?: number; grade?: Partial<Grade> }): Promise<Uint16Array> => engine.exclusive(async () => {
    const { transparent, pose = FRONT, samples = 64, denoise = 0 } = o;
    engine.tracerOwner = null;
    await tracer.prepare(value, transparent); tracer.reset(W, W);
    const view: FrameView = { scene: value, camera: () => pose, time: 0, shutter: 0, width: W, height: W, metresPerUnit: 0.01, grade: { ...DEFAULT_GRADE, vignette: 0, grain: 0, ...o.grade } };
    for (let i = 0; i < samples; i++) await tracer.sample(view, { seed: 1 });
    await post.resolve(W, W, tracer.accum!, tracer.guide!, samples, denoise, transparent, tracer.lens);
    return new Uint16Array(await gpu.readBytes(await post.finishDeep(view.grade, 1, transparent)));
  });
  const mean = (a: Uint16Array, c: number): number => { let s = 0; for (let i = c; i < a.length; i += 4) s += a[i] / 65535; return s / (W * W); };

  // A ball at distance 20 covers a disc of radius d / √(d² − 1) in the plane of its centre, which is 4 units wide.
  add('share of the picture that a ball covers', mean(await shoot(scene(0.2, [ball({})]), { transparent: true, grade: { bloom: 0 } }), 3), (Math.PI * (400 / 399)) / 16, 0.0005);
  // Even haze that ends 20 units from the camera, and nothing in it.
  const haze: SurfaceProgram = { id: 'lab_haze', wgsl: 'fn lab_haze(p: vec3f, a: vec4f, b: vec4f) -> f32 { return 0.05; }' };
  add('coverage by haze', mean(await shoot(scene(0, [], { medium: { program: haze, albedo: [0, 0, 0], maxDistance: 20 } }), { transparent: true, samples: 256, grade: { bloom: 0 } }), 3), 1 - Math.exp(-1), 0.02);

  // Balls that send out their own light look the same in front of every background.
  const lit = (y: number): Partial<Material> => ({ emission: [y, y * 0.8, y * 0.5], baseColor: [0, 0, 0], ior: 1 }), soft: CameraPose = { ...FRONT, fStop: 8, focusDistance: 15 };
  // The last number is the mean error allowed at the edge, in steps of 8 bits, over black, middle grey and near white. It is not zero,
  // because an editor mixes display values and a lens mixes light. What was measured is rounded up.
  const sets: [string, InstanceSet[], CameraPose, Partial<Grade>, [number, number, number]][] = [
    ['dark ball, blurred', [ball(lit(0.02))], soft, { bloom: 0 }, [4, 16, 38]],
    ['grey ball', [ball(lit(0.25))], FRONT, { bloom: 0 }, [24, 1, 8]],
    ['grey ball, blurred', [ball(lit(0.25))], soft, { bloom: 0 }, [30, 1, 9]],
    ['white ball, blurred', [ball(lit(1.5))], soft, { bloom: 0 }, [17, 6, 17]],
    ['lamp with glow', [ball(lit(30), 0, 0.5)], FRONT, { bloom: 0.1 }, [1, 6, 18]],
    ['lamp with glow, blurred', [ball(lit(30), 0, 0.5)], soft, { bloom: 0.04 }, [1, 4, 10]],
  ];
  for (const [name, balls, pose, grade, limits] of sets) for (const [k, e] of [0, 0.2, 0.8].entries()) {
    const value = scene(e, balls), o = { pose, grade, samples: 64 }, over = await shoot(value, { ...o, transparent: true }), whole = await shoot(value, { ...o, transparent: false }), empty = await shoot(scene(e, []), { ...o, samples: 1, transparent: false });
    let inside = 0, edge = 0, edges = 0, worst = 0, sign = 0;
    for (let i = 0; i < W * W * 4; i += 4) {
      const a = over[i + 3] / 65535; let d = 0;
      for (let c = 0; c < 3; c++) { const x = (over[i + c] / 65535) * a + (empty[i + c] / 65535) * (1 - a) - whole[i + c] / 65535; d += Math.abs(x) / 3; sign += x / 3; }
      if (a > 0.999) inside = Math.max(inside, d); else if (a > 0.002) { edge += d; edges++; worst = Math.max(worst, d); }
    }
    add(`${name} over ${e}: inside`, inside * 255, 0, 1.5, true);
    add(`${name} over ${e}: mean at the edge (${edges} px, worst ${(worst * 255).toFixed(0)}, bias ${((sign / Math.max(1, edges)) * 255).toFixed(1)})`, (edge / Math.max(1, edges)) * 255, 0, limits[k], true);
  }
  return out;
  function add(name: string, got: number, want: number, tolerance: number, atMost = false): void { out.push({ name, got, want, tolerance, ...(atMost ? { atMost } : {}) }); }
}
