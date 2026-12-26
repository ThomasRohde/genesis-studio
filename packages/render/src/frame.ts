import type { AreaLight, BeamLight, CameraPose, Environment, FourNumbers, Grade, SceneValue, Shape, TracedShape, Vec3 } from '@genesis/sdk';

/** Ways to draw the scene. Everything but `picture` shows data, already display-encoded, and skips the grade. */
export const LOOKS = ['picture', 'clay', 'facets', 'normal', 'albedo', 'roughness', 'depth', 'parts'] as const;
export type Look = (typeof LOOKS)[number];

/** What every render backend needs to produce one picture. */
export interface FrameView {
  readonly scene: SceneValue;
  readonly camera: (t: number) => CameraPose;
  /** Shutter opens at this time in seconds. */
  readonly time: number;
  /** Shutter duration in seconds. 0 freezes motion. */
  readonly shutter: number;
  readonly width: number;
  readonly height: number;
  readonly metresPerUnit: number;
  readonly grade: Grade;
  /** Only the raster preview draws looks. Defaults to `picture`. */
  readonly look?: Look;
}

export interface CameraBasis { position: [number, number, number]; right: [number, number, number]; up: [number, number, number]; forward: [number, number, number]; lensRadius: number; focus: number; pixelAngle: number }

/** `right` and `up` are scaled so that a horizontal offset of ±0.5 reaches the edge of a 36 mm sensor. */
/** One part of the picture: where its middle is, from the left and from the top, and how much of the width it takes. All are from 0 to 1. */
export interface Close { readonly x: number; readonly y: number; readonly part: number }
/** The same camera from the same place, turned to one part of its picture and with a longer lens. Blur stays as strong as it is in the whole picture. */
export function closeUp(pose: CameraPose, { x, y, part }: Close, width: number, height: number): CameraPose {
  const b = cameraBasis(pose, width, 1), across = 2 * x - 1, up = ((1 - 2 * y) * height) / width, d = b.forward.map((f, i) => f + b.right[i] * across + b.up[i] * up), far = Math.hypot(...d);
  return { ...pose, target: pose.position.map((v, i) => v + d[i] * b.focus) as unknown as Vec3, focalLength: (pose.focalLength * far) / part, fStop: (pose.fStop * far) / part, focusDistance: b.focus * far };
}

export function cameraBasis(pose: CameraPose, width: number, metresPerUnit: number): CameraBasis {
  const f = [pose.target[0] - pose.position[0], pose.target[1] - pose.position[1], pose.target[2] - pose.position[2]];
  const dist = Math.hypot(...f);
  const F = f.map((x) => x / dist);
  const u = pose.up ?? [0, 1, 0];
  const r = [F[1] * u[2] - F[2] * u[1], F[2] * u[0] - F[0] * u[2], F[0] * u[1] - F[1] * u[0]];
  const rl = Math.hypot(...r) || 1;
  const R = r.map((x) => x / rl);
  const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const half = 18 / pose.focalLength;
  return {
    position: [...pose.position], right: R.map((x) => x * half) as [number, number, number], up: U.map((x) => x * half) as [number, number, number], forward: F as [number, number, number],
    lensRadius: Number.isFinite(pose.fStop) ? pose.focalLength / 1000 / pose.fStop / 2 / metresPerUnit : 0,
    focus: pose.focusDistance ?? dist, pixelAngle: (2 * half) / width,
  };
}

const NONE: FourNumbers = [0, 0, 0, 0];
/** The numbers a and b of the surroundings at a time in seconds. */
export function surroundingsAt(scene: SceneValue, t: number): readonly [a: FourNumbers, b: FourNumbers] {
  const at = (x: Environment['a']): FourNumbers => (typeof x === 'function' ? x(t) : (x ?? NONE));
  return [at(scene.environment?.a), at(scene.environment?.b)];
}

/**
 * Whether even a moving picture must come from the path tracer, because the raster preview would leave out the subject:
 * a simulation or a landscape that lives in GPU buffers, or implicit shapes
 * with hardly anything beside them, whose look depends on light between their parts.
 */
export function needsTracing(scene: SceneValue): boolean {
  const all = scene.instances;
  return all.some((s) => s.shape.kind === 'traced') || (all.some((s) => s.shape.kind === 'implicit') && all.every((s) => s.shape.kind === 'implicit' || s.count < 4));
}

/** Water that is traced, and that a flat surface can stand in for: much wider than its waves are high. */
export const liesFlat = (s: Shape): s is TracedShape => s.kind === 'traced' && s.min[1] <= 0 && s.max[1] >= 0 && (s.max[1] - s.min[1]) * 20 < Math.min(s.max[0] - s.min[0], s.max[2] - s.min[2]);
const across = (s: Shape): number => (s.kind === 'traced' ? Math.max(s.max[0] - s.min[0], s.max[2] - s.min[2]) : 0);
/**
 * Whether the quick preview can stand in for a scene that must be traced, until its shaders are there. The waves of its water are missing then,
 * and `parts` says that smaller things such as a splash are missing too. Something about as wide as the water, such as a coast, is too much to miss.
 */
export function standsIn(scene: SceneValue): false | 'waves' | 'parts' {
  const traced = scene.instances.map((s) => s.shape).filter((s) => s.kind === 'traced'), rest = traced.filter((s) => !liesFlat(s)), wide = Math.max(0, ...traced.filter(liesFlat).map(across));
  return wide > 0 && rest.every((s) => across(s) * 4 < wide) ? (rest.length ? 'parts' : 'waves') : false;
}

/** What a scene has and its quick preview leaves out, in words for a person, or nothing. Shadows and reflections of things are missing in every preview. */
export function notInPreview(scene: SceneValue): string {
  return needsTracing(scene) ? '' : [...(scene.beams?.length ? ['beams of light'] : []), ...(scene.medium ? ['haze'] : [])].join(' and ');
}

/** Axes of a light: n is the way it faces, u and v span it. */
export function lightFrame(l: AreaLight | BeamLight): { n: Vec3; u: Vec3; v: Vec3 } {
  const d = [l.target[0] - l.position[0], l.target[1] - l.position[1], l.target[2] - l.position[2]], dl = Math.hypot(...d);
  const n: Vec3 = [d[0] / dl, d[1] / dl, d[2] / dl];
  const up: Vec3 = Math.abs(n[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
  const a = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]], al = Math.hypot(...a);
  const x = a.map((q) => q / al), y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
  const c = Math.cos(l.roll ?? 0), s = Math.sin(l.roll ?? 0);
  return { n, u: [0, 1, 2].map((k) => x[k] * c + y[k] * s) as unknown as Vec3, v: [0, 1, 2].map((k) => y[k] * c - x[k] * s) as unknown as Vec3 };
}
