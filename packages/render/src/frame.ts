import type { CameraPose, Grade, SceneValue } from '@genesis/sdk';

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
