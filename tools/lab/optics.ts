import { circle, extrude } from '@genesis/geometry';
import type { Engine } from '@genesis/runtime';
import { DEFAULT_GRADE, LAMBDA_MAX, LAMBDA_MIN, refractiveIndex, wavelengthRgb, xform, type BeamLight, type CameraPose, type InstanceSet, type Material, type SceneValue, type Shape, type Vec3 } from '@genesis/sdk';

/** Beams, glass, gratings and pulses against answers from geometry and optics. */
export interface OpticsCase { name: string; got: number; want: number; tolerance: number }

const matt = (rho: number): Material => ({ name: 'matt', baseColor: [rho, rho, rho], metallic: 0, roughness: 1, ior: 1 });
const glass = (m: Partial<Material>): Material => ({ name: 'glass', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, ior: 1.5, ...m });
const put = (shape: Shape, material: Material, x = xform()): InstanceSet => ({ name: 'lab', shape, material, count: 1, dynamic: false, sample: (_t, o, at) => x.write(o, at) });
const dark = { wgsl: 'fn environment(d: vec3f) -> vec3f { return vec3f(0.0); }' };
const FLOOR = extrude({ outer: circle(60, 64) }, { y0: -1, y1: 0 });
const block = (w: number, h: number, y0: number, y1: number): Shape => extrude({ outer: [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] }, { y0, y1 });
const lamp = (m: Partial<BeamLight> = {}): BeamLight => ({ name: 'b', shape: 'rect', position: [0, 5, 0], target: [0, 0, 0], size: [1, 1], irradiance: [Math.PI, Math.PI, Math.PI], ...m });
const scene = (instances: InstanceSet[], beams: BeamLight[], more: Partial<SceneValue> = {}): SceneValue => ({ kind: 'scene', instances, lights: [], beams, environment: dark, ...more });
const RHO = 0.5;

export async function optics(engine: Engine): Promise<OpticsCase[]> {
  const out: OpticsCase[] = [], add = (name: string, got: number, want: number, tolerance: number): void => { out.push({ name, got, want, tolerance }); };
  /** Light of the beams alone (plane 3 of the guides) or of the path tracer, as a picture of linear radiance. */
  const shoot = (value: SceneValue, pose: CameraPose, o: { size?: number; samples?: number; time?: number; path?: boolean } = {}): Promise<{ at: (x: number, y: number) => number[]; size: number; mean: (part?: number) => number[] }> => engine.exclusive(async () => {
    const size = o.size ?? 64, samples = o.samples ?? 16, t = engine.tracer;
    await t.prepare(value); t.reset(size, size);
    for (let i = 0; i < samples; i++) await t.sample({ scene: value, camera: () => pose, time: o.time ?? 0, shutter: 0, width: size, height: size, metresPerUnit: 0.01, grade: DEFAULT_GRADE }, { seed: 1, clampIndirect: 1e6 });
    const f = await engine.gpu.readFloats(o.path ? t.accum! : t.guide!), base = o.path ? 0 : size * size * 3;
    const at = (x: number, y: number): number[] => [0, 1, 2].map((c) => f[(base + y * size + x) * 4 + c] / samples);
    return { at, size, mean: (part = 1) => { const lo = Math.round((size * (1 - part)) / 2), hi = size - lo, sum = [0, 0, 0]; for (let y = lo; y < hi; y++) for (let x = lo; x < hi; x++) at(x, y).forEach((v, c) => (sum[c] += v / (hi - lo) ** 2)); return sum; } };
  });
  /** Looks straight at a plane from far away. `wide` is the width of the plane that fills the picture. +X is to the right. */
  const above = (wide: number, x = 0, y = 0, height = 40): CameraPose => ({ position: [x, y + height, 0], target: [x, y, 0], up: [0, 0, -1], focalLength: (36 * height) / wide, fStop: Infinity });

  // A parallel beam of irradiance π on a matt floor of reflectance ρ gives the radiance ρ, with and without a lens.
  const plain = scene([put(FLOOR, matt(RHO))], [lamp()]);
  add('spot of a beam on a matt floor', (await shoot(plain, above(0.8, 0, 0, 4))).mean()[1], RHO, 0.005);
  add('the same through an open lens, whole power', (await shoot(plain, { ...above(3, 0, 0, 4), fStop: 2, focusDistance: 3 })).mean()[1], RHO / 9, 0.001);

  // Slab at normal incidence: with all echoes, T = 2n / (n² + 1). What does not reach the floor reaches the ceiling.
  {
    const n = 1.8, slab = put(block(6, 6, 2, 3), glass({ ior: n })), ceiling = put(FLOOR, matt(RHO), xform().translate(0, 6, 0)), T = (2 * n) / (n * n + 1);
    const down = await shoot(scene([put(FLOOR, matt(RHO)), slab], [lamp()]), { position: [4, 1, 0], target: [0, 0, 0], focalLength: 150, fStop: Infinity });
    const bare = await shoot(scene([put(FLOOR, matt(RHO))], [lamp()]), { position: [4, 1, 0], target: [0, 0, 0], focalLength: 150, fStop: Infinity });
    add('light through a slab (share)', down.mean()[1] / bare.mean()[1], T, 0.01);
    const up = await shoot(scene([ceiling, slab], [lamp()]), { position: [4, 4.4, 0], target: [0, 5, 0], focalLength: 150, fStop: Infinity });
    const full = await shoot(scene([ceiling], [lamp({ position: [0, 2, 0], target: [0, 9, 0] })]), { position: [4, 4.4, 0], target: [0, 5, 0], focalLength: 150, fStop: Infinity });
    add('light through plus light back from a slab', down.mean()[1] / bare.mean()[1] + up.mean()[1] / full.mean()[1], 1, 0.015);
  }

  /** Mean position of each colour channel along x. The weights are those of the wavelengths that arrive. */
  const centre = (p: Awaited<ReturnType<typeof shoot>>, wide: number, x0 = 0): number[] => [0, 1, 2].map((c) => { let s = 0, w = 0; for (let y = 0; y < p.size; y++) for (let x = 0; x < p.size; x++) { const v = p.at(x, y)[c]; s += v * (((x + 0.5) / p.size - 0.5) * wide + x0); w += v; } return s / w; });
  const expected = (x: (l: number) => number, weight: (l: number) => number = () => 1): number[] => { const s = [0, 0, 0], w = [0, 0, 0]; for (let i = 0; i < 600; i++) { const l = LAMBDA_MIN + ((i + 0.5) / 600) * (LAMBDA_MAX - LAMBDA_MIN), k = weight(l); wavelengthRgb(l).forEach((v, c) => { s[c] += v * k * x(l); w[c] += v * k; }); } return s.map((v, c) => v / w[c]); };

  // Prism of flint with a level entrance face and an exit face that leans by A: the ray leaves at asin(n sin A) − A.
  {
    const nd = 1.75, abbe = 20, A = (25 * Math.PI) / 180, h = 5, w = 2, wedge = extrude({ outer: [[-w, 0], [w, 0], [w, -2 * w * Math.tan(A)]] }, { y0: -3, y1: 3 });
    // Extrude works along Y, so the wedge is turned until its axis is Z. The middle of the exit face is at height h.
    const prism = put(wedge, glass({ ior: nd, dispersion: abbe }), xform().translate(0, h + w * Math.tan(A), 0).rotateX(Math.PI / 2));
    const t = (l: number): number => Math.asin(refractiveIndex(nd, abbe, l) * Math.sin(A)) - A;
    const narrow = lamp({ position: [0, 9, 0], size: [0.05, 0.05], irradiance: [400, 400, 400] }), wide = 1.2, x0 = 2.1;
    const seen = await shoot(scene([put(FLOOR, matt(RHO)), prism], [narrow]), above(wide, x0, 0, 2.2), { size: 128, samples: 24 });
    const r = (l: number): number => { const n = refractiveIndex(nd, abbe, l), i = A, o = Math.asin(n * Math.sin(A)), rs = (n * Math.cos(i) - Math.cos(o)) / (n * Math.cos(i) + Math.cos(o)), rp = (Math.cos(i) - n * Math.cos(o)) / (Math.cos(i) + n * Math.cos(o)); return 1 - (rs * rs + rp * rp) / 2; };
    const got = centre(seen, wide, x0), want = expected((l) => h * Math.tan(t(l)), r);
    (['red', 'green', 'blue'] as const).forEach((c, i) => add(`place of the ${c} light behind a prism`, got[i], want[i], 0.02));
  }

  // Grating: sin θ = m λ / period. The first order alone, because the picture shows only its side of the floor.
  {
    const lines = 500;
    const flat: Shape = { kind: 'mesh', key: 'lab-sheet', positions: new Float32Array([-1.5, 0, 1.5, 1.5, 0, 1.5, 1.5, 0, -1.5, -1.5, 0, -1.5]), normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
    const x = (l: number): number => 4 * Math.tan(Math.asin(l * lines * 1e-6)), x0 = 1.18, wide = 1.1;
    const s = await shoot(scene([put(FLOOR, matt(RHO)), put(flat, glass({ thin: true, ior: 1.0001, grating: lines }), xform().translate(0, 4, 0))], [lamp({ size: [0.05, 0.05], irradiance: [400, 400, 400] })]), above(wide, x0, 0, 2), { size: 128, samples: 24 });
    const got = centre(s, wide, x0), want = expected(x);
    (['red', 'green', 'blue'] as const).forEach((c, i) => add(`place of the ${c} light behind a grating`, got[i], want[i], 0.01));
  }

  // A wide beam in thin even fog, seen from the side: σ · albedo / 4π · E · depth, dimmed on both ways.
  const sigma = 0.05, albedo = 0.8, fog = { program: { id: 'lab_fog', wgsl: 'fn lab_fog(p: vec3f, a: vec4f, b: vec4f) -> f32 { return a.x; }' }, a: [sigma, 0, 0, 0], albedo: [albedo, albedo, albedo], anisotropy: 0, maxDistance: 100 } as const;
  const shaft = lamp({ position: [-10, 0, 0], target: [0, 0, 0], size: [2, 2], irradiance: [1, 1, 1] }), side: CameraPose = { position: [0, 0, 8], target: [0, 0, 0], focalLength: 600, fStop: Infinity };
  const through = (near: number, far: number): number => (Math.exp(-sigma * near) - Math.exp(-sigma * far)) / sigma, haze = ((sigma * albedo) / (4 * Math.PI)) * Math.exp(-sigma * 10) * through(7, 9);
  const direct = (await shoot(scene([], [shaft], { medium: fog }), side, { samples: 32 })).mean()[1];
  add('shaft in even fog (relative)', direct / haze, 1, 0.015);

  // The same shaft in a mirror. The photons cannot reach it, so the path tracer reads the grid. Mirror and lens face each other.
  {
    const mirror: Material = { name: 'mirror', baseColor: [1, 1, 1], metallic: 1, roughness: 0 }, wall = put(FLOOR, mirror, xform().translate(0, 0, 12).rotateX(-Math.PI / 2));
    const seen = await shoot(scene([wall], [shaft], { medium: fog, beamRegion: { min: [-3, -2, -2], max: [3, 2, 2] } }), { position: [0, 0, 6], target: [0, 0, 12], focalLength: 600, fStop: Infinity }, { samples: 64, path: true });
    const want = ((sigma * albedo) / (4 * Math.PI)) * Math.exp(-sigma * 10) * through(6 + 12 - 1, 6 + 12 + 1);
    add('the same shaft in a mirror, from the grid (relative)', seen.mean()[1] / want, 1, 0.02);
  }

  // Pulses. At x the light left the lamp x + 10 ago, so the picture must follow the raised cosine there.
  for (const time of [0.1, 0.35, 0.6]) {
    const pulses = { speed: 4, spacing: 4, length: 2, rest: 0.1 }, phase = (pulses.speed * time - 10) / pulses.spacing, q = Math.abs(phase - Math.round(phase)) / 0.5;
    const want = pulses.rest + (1 - pulses.rest) * (q < 0.5 ? 0.5 + 0.5 * Math.cos(2 * Math.PI * q) : 0);
    const got = (await shoot(scene([], [{ ...shaft, pulses }], { medium: fog }), side, { samples: 32, time })).mean()[1] / direct;
    add(`pulse after ${time} s (share)`, got, want, 0.02);
  }
  return out;
}
