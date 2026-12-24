import { add, cross, dot, length, mix, normalize, p, scale, sub, type CameraPose, type Vec3 } from '@genesis/sdk';

/** A camera pose as an operator thinks of it: a place, three directions and a lens. Camera generators work on this. */
export interface Rig {
  readonly position: Vec3;
  /** Unit vectors. `right` × `up` points back at the viewer, so `forward` = `up` × `right`. */
  readonly right: Vec3; readonly up: Vec3; readonly forward: Vec3;
  readonly focalLength: number; readonly fStop: number;
  /** Depth of the sharp plane along `forward`. */
  readonly focus: number;
}
/** Width of the sensor in millimetres, as the renderers assume it. */
export const SENSOR = 36;
export const DEG = Math.PI / 180;

export function rigOf(c: CameraPose): Rig {
  const way = sub(c.target, c.position), forward = normalize(way);
  let right = cross(forward, c.up ?? [0, 1, 0]);
  if (length(right) < 1e-9) right = [1, 0, 0]; // looks straight along its own up vector
  right = normalize(right);
  return { position: c.position, right, up: cross(right, forward), forward, focalLength: c.focalLength, fStop: c.fStop, focus: c.focusDistance ?? length(way) };
}
export const poseOf = (r: Rig): CameraPose => ({ position: r.position, target: add(r.position, scale(r.forward, r.focus)), up: r.up, focalLength: r.focalLength, fStop: r.fStop, focusDistance: r.focus });

/** Turns v about a unit axis, counter-clockwise when the axis points at the viewer. */
export function turn(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle), s = Math.sin(angle), k = dot(axis, v) * (1 - c), x = cross(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * k, v[1] * c + x[1] * s + axis[1] * k, v[2] * c + x[2] * s + axis[2] * k];
}
export const turnRig = (r: Rig, axis: Vec3, angle: number): Rig => ({ ...r, right: turn(r.right, axis, angle), up: turn(r.up, axis, angle), forward: turn(r.forward, axis, angle) });

/**
 * Way travelled at time x of a move, both 0 … 1. The speed rises for the share `ramp` of the time, stays even, and falls
 * for the same share. It never jumps unless the ramp is 0. A ramp of 0.5 speeds up to the middle and slows down again.
 */
export function glide(x: number, ramp: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (ramp <= 0) return x;
  const top = 1 / (1 - ramp), rise = (y: number): number => { const u = y / ramp; return top * ramp * u * u * u * (1 - u / 2); };
  return x < ramp ? rise(x) : x > 1 - ramp ? 1 - rise(1 - x) : top * (x - ramp / 2);
}

/** When a move happens. Shared by all generators that move a camera during a part of the scene. */
export const timing = {
  start: p.float(0, { min: 0, max: 3600, unit: 's', group: 'Time', live: true }),
  end: p.float(0, { min: 0, max: 3600, unit: 's', group: 'Time', live: true, description: '0 means the end of the scene.' }),
  ramp: p.float(0.35, { min: 0, max: 0.5, group: 'Time', live: true, description: 'Share of the time to gather speed, and again to stop. 0 starts and stops with a jolt.' }),
  after: p.choice('hold', ['hold', 'return'], { group: 'Time', live: true, description: 'return goes there and back within the same time, which closes a loop.' }),
};
type Read<T> = (t: number) => T;
export function progress(s: { start: Read<number>; end: Read<number>; ramp: Read<number>; after: Read<string> }, duration: number): Read<number> {
  return (t) => {
    const from = s.start(t), to = s.end(t) || duration, x = to > from ? (t - from) / (to - from) : t >= to ? 1 : 0, ramp = s.ramp(t);
    return s.after(t) === 'return' ? (x < 0.5 ? glide(2 * x, ramp) : glide(2 - 2 * x, ramp)) : glide(x, ramp);
  };
}

/** Rotation from one set of axes to another, taken in shares. The angle grows evenly and the axis stays. */
export function blendAxes(a: Rig, b: Rig, k: number): Pick<Rig, 'right' | 'up' | 'forward'> {
  const rows = [0, 1, 2].map((i) => [0, 1, 2].map((j) => b.right[i] * a.right[j] + b.up[i] * a.up[j] + b.forward[i] * a.forward[j]));
  const angle = Math.acos(Math.min(1, Math.max(-1, (rows[0][0] + rows[1][1] + rows[2][2] - 1) / 2)));
  let axis: Vec3 = [rows[2][1] - rows[1][2], rows[0][2] - rows[2][0], rows[1][0] - rows[0][1]];
  if (length(axis) < 1e-7) {
    if (angle < 1) return a;
    axis = a.up; // half a turn has no single shortest way, so it goes round the camera's own upright
  }
  const r = turnRig(a, normalize(axis), angle * k);
  return { right: r.right, up: r.up, forward: r.forward };
}
/** Distances blend by their reciprocals, as the focus ring of a lens turns. */
export const blendFocus = (a: number, b: number, k: number): number => 1 / mix(1 / a, 1 / b, k);
