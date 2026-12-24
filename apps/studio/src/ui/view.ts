import type { CameraPose, ParamValue, Vec3 } from '@genesis/sdk';

/** A camera for looking around. It never changes the shots. */
export interface FreeCamera { readonly target: Vec3; /** Degrees, as in camera.orbit. */ readonly azimuth: number; readonly elevation: number; readonly distance: number; readonly focalLength: number }

const RAD = Math.PI / 180;
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
/** From the target to the eye. */
export const arm = (c: Pick<FreeCamera, 'azimuth' | 'elevation'>): Vec3 => { const a = c.azimuth * RAD, e = c.elevation * RAD; return [Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e)]; };
export const eyeOf = (c: FreeCamera): Vec3 => add(c.target, arm(c), c.distance);
export const poseOf = (c: FreeCamera): CameraPose => ({ position: eyeOf(c), target: c.target, focalLength: c.focalLength, fStop: Infinity });

/** Starts where a shot stands. A roll is dropped, because looking around with a tilted horizon is confusing. */
export function freeFrom(p: CameraPose): FreeCamera {
  const d: Vec3 = [p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2]], distance = Math.hypot(...d);
  return { target: [...p.target], azimuth: Math.atan2(-d[2], d[0]) / RAD, elevation: Math.min(89, Math.max(-89, Math.asin(d[1] / distance) / RAD)), distance, focalLength: p.focalLength };
}
const turn = (c: FreeCamera, da: number, de: number): Pick<FreeCamera, 'azimuth' | 'elevation'> => ({ azimuth: ((c.azimuth + da + 540) % 360) - 180, elevation: Math.min(89, Math.max(-89, c.elevation + de)) });
export const orbit = (c: FreeCamera, da: number, de: number): FreeCamera => ({ ...c, ...turn(c, da, de) });
/** Turns the head: the eye stays where it is. */
export function look(c: FreeCamera, da: number, de: number): FreeCamera {
  const eye = eyeOf(c), next = { ...c, ...turn(c, da, de) };
  return { ...next, target: add(eye, arm(next), -c.distance) };
}
/** Moves eye and target together: right, up and forward, in units of the distance. */
export function fly(c: FreeCamera, right: number, up: number, forward: number): FreeCamera {
  const back = arm(c), a = c.azimuth * RAD, side: Vec3 = [-Math.sin(a), 0, -Math.cos(a)];
  const over: Vec3 = [side[1] * -back[2] - side[2] * -back[1], side[2] * -back[0] - side[0] * -back[2], side[0] * -back[1] - side[1] * -back[0]];
  return { ...c, target: add(add(add(c.target, side, right * c.distance), over, up * c.distance), back, -forward * c.distance) };
}
export const dolly = (c: FreeCamera, k: number): FreeCamera => ({ ...c, distance: Math.min(1e7, Math.max(1e-6, c.distance * k)) });
/** The same view as parameters of camera.orbit, with every built-in move switched off. */
export const orbitParams = (c: FreeCamera, fStop: number): Record<string, ParamValue> => {
  const n = (x: number): number => +x.toPrecision(6);
  return { azimuth: n(c.azimuth), elevation: n(c.elevation), distance: n(c.distance), targetX: n(c.target[0]), targetY: n(c.target[1]), targetZ: n(c.target[2]), targetRadius: 0, focalLength: n(c.focalLength), fStop, focusOffset: 0, sway: 0, lift: 0, push: 0, turns: 0, roll: 0 };
};
