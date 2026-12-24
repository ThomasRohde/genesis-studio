import { describe, expect, it } from 'vitest';
import type { CameraValue } from '@genesis/sdk';
import { createLibrary } from '@genesis/library';
import { dolly, eyeOf, fly, freeFrom, look, orbit, orbitParams, poseOf, type FreeCamera } from '../src/ui/view.ts';
import { union } from '../src/ui/profiler.ts';

const cam: FreeCamera = { target: [10, 20, -5], azimuth: 37, elevation: 24, distance: 300, focalLength: 50 };
const near = (a: readonly number[], b: readonly number[]): void => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 3));

describe('free camera', () => {
  it('starts exactly where a shot stands', () => {
    const back = freeFrom(poseOf(cam));
    near(eyeOf(back), eyeOf(cam)); expect(back.azimuth).toBeCloseTo(37, 6); expect(back.elevation).toBeCloseTo(24, 6);
  });
  it('orbits about the target and looks around from the eye', () => {
    near(orbit(cam, 30, 10).target, cam.target);
    near(eyeOf(look(cam, 30, -12)), eyeOf(cam));
    expect(orbit(cam, 0, 200).elevation).toBe(89);
  });
  it('flies along its own axes', () => {
    const ahead = fly(cam, 0, 0, 0.1), e = eyeOf(cam), f = eyeOf(ahead), d = [f[0] - e[0], f[1] - e[1], f[2] - e[2]], to = cam.target.map((x, i) => x - e[i]);
    expect(Math.hypot(...d)).toBeCloseTo(30, 6); expect((d[0] * to[0] + d[1] * to[1] + d[2] * to[2]) / 30 / 300).toBeCloseTo(1, 9);
    const up = eyeOf(fly(cam, 0, 0.1, 0)); expect(up[1]).toBeGreaterThan(e[1]);
    expect(dolly(cam, 0.5).distance).toBe(150);
  });
  it('becomes an orbit camera that sees the same', () => {
    const g = createLibrary().resolve('camera.orbit@1'), params = orbitParams(cam, 8);
    expect(Object.keys(params).sort()).toEqual(Object.keys(g.params).sort());
    const signals = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, () => v]));
    const out = g.cook({ params, signals, inputs: {}, context: { duration: 10 } }) as { outputs: { camera: CameraValue } }, pose = out.outputs.camera.sample(3.3);
    near(pose.position, eyeOf(cam)); near(pose.target, cam.target); near(pose.up!, [0, 1, 0]);
  });
});
it('counts overlapping passes once', () => {
  expect(union([[0, 2], [1, 3], [5, 6], [5.2, 5.4]])).toBeCloseTo(4, 9);
  expect(union([])).toBe(0);
});
