import { describe, expect, it } from 'vitest';
import type { AreaLight, CameraPose, Vec3 } from '@genesis/sdk';
import { brightestSun, isSun, SHADOW_SIZE, shadowView } from '../src/sunshadow.ts';

const lamp = (position: Vec3, size: number, radiance = 1): AreaLight => ({ name: 'l', shape: 'disc', position, target: [0, 0, 0], size: [size, size], radiance: [radiance, radiance, radiance] });
const pose = (target: Vec3, distance = 5): CameraPose => ({ position: [target[0], target[1], target[2] + distance], target, focalLength: 50, fStop: 8 });
const sun = lamp([600, 800, 0], 9), bulb = lamp([0, 4, 0], 0.1), softbox = lamp([0, 4, 0], 3, 50);

describe('the lamp that throws shadows in the quick preview', () => {
  it('is small, and the one that gives the most light', () => {
    expect([isSun(sun), isSun(bulb), isSun(softbox)]).toEqual([true, true, false]);
    expect(brightestSun([softbox, bulb], [0, 0, 0])).toBe(1); expect(brightestSun([softbox], [0, 0, 0])).toBe(-1);
    expect(brightestSun([bulb, { ...sun, radiance: [9e4, 9e4, 9e4] }], [0, 0, 0])).toBe(1);
    expect(brightestSun([{ ...bulb, target: [0, 9, 0] }], [0, 0, 0]), 'it faces away').toBe(-1);
  });
  it('has rays side by side when it is far, and rays that spread when it is close', () => { expect(shadowView(sun, pose([0, 0, 0]), 100).parallel).toBe(true); expect(shadowView(bulb, pose([0, 0, 0], 1), 100).parallel).toBe(false); });
  it('looks no further than the scene reaches', () => { expect(shadowView(sun, pose([0, 0, 0]), 2).half).toBe(2); expect(shadowView(sun, pose([0, 0, 0]), 1e6).half).toBe(16); });
  it('moves in whole pixels', () => {
    const at = (x: number): readonly number[] => shadowView(sun, pose([x, 0, 0]), 100).target, step = 32 / SHADOW_SIZE, moved = Math.hypot(...at(0.37).map((x, i) => x - at(0)[i]).slice(0, 2), 0);
    expect(at(0.001).map((x) => Math.round(x * 1e4))).toEqual(at(0.0011).map((x) => Math.round(x * 1e4))); expect(moved).toBeGreaterThan(0.37 - 2 * step); expect(moved).toBeLessThan(0.37 + 2 * step);
  });
});
