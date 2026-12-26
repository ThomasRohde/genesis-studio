import { describe, expect, it } from 'vitest';
import { dot, length, type AreaLight, type CameraPose, type Vec3 } from '@genesis/sdk';
import { cameraBasis, closeUp } from '../src/frame.ts';
import { lightFrame, packSpread } from '../src/pathtracer.ts';

const pose: CameraPose = { position: [3, 4, 10], target: [-1, 2, 0], focalLength: 50, fStop: 2 };

describe('camera', () => {
  const b = cameraBasis(pose, 1920, 0.001);
  it('has a right-handed, orthogonal frame that looks at the target', () => {
    for (const [a, c] of [[b.right, b.up], [b.right, b.forward], [b.up, b.forward]] as [Vec3, Vec3][]) expect(dot(a, c)).toBeCloseTo(0, 12);
    expect(b.right[0]).toBeGreaterThan(0); // seen from +z, right is +x
    expect(b.up[1]).toBeGreaterThan(0);
    const d = Math.hypot(4, 2, 10);
    [-4, -2, -10].forEach((x, i) => expect(b.forward[i]).toBeCloseTo(x / d, 12));
    expect(b.focus).toBeCloseTo(d, 12);
  });
  it('sees what a 36 mm sensor sees', () => { expect(2 * Math.atan(length(b.right)) * (180 / Math.PI)).toBeCloseTo(39.6, 1); expect(b.pixelAngle * 1920).toBeCloseTo(36 / 50, 12); });
  it('has a real lens: 50 mm at f/2 is 25 mm wide', () => {
    expect(b.lensRadius * 0.001).toBeCloseTo(0.0125, 12);
    expect(cameraBasis({ ...pose, fStop: Infinity }, 1920, 0.001).lensRadius).toBe(0);
  });
  it('looks closely at a part: its middle comes to the middle, its edge to the edge, and the lens stays as wide', () => {
    const W = 1600, H = 900, whole = cameraBasis(pose, W, 1), at = { x: 0.7, y: 0.2, part: 0.25 }, near = closeUp(pose, at, W, H), c = cameraBasis(near, W, 1);
    // The place in the picture, 0 to 1, of a point that the whole picture has at (x, y), at the distance in focus.
    const seen = (x: number, y: number): readonly [number, number, number] => {
      const d = whole.forward.map((f, i) => f + whole.right[i] * (2 * x - 1) + whole.up[i] * (((1 - 2 * y) * H) / W)) as unknown as Vec3, z = dot(d, c.forward), half = length(c.right);
      return [0.5 + dot(d, c.right) / half / half / z / 2, 0.5 - ((dot(d, c.up) / half / half / z) * W) / H / 2, z * whole.focus];
    };
    expect(seen(0.7, 0.2)[0]).toBeCloseTo(0.5, 9); expect(seen(0.7, 0.2)[1]).toBeCloseTo(0.5, 9); expect(seen(0.7, 0.2)[2]).toBeCloseTo(c.focus, 9);
    expect(Math.abs(seen(0.7 + 0.125, 0.2)[0] - 1)).toBeLessThan(0.05); expect(Math.abs(seen(0.7, 0.2 + 0.125)[1] - 1)).toBeLessThan(0.05);
    expect(c.lensRadius).toBeCloseTo(whole.lensRadius, 12);
    const all = cameraBasis(closeUp(pose, { x: 0.5, y: 0.5, part: 1 }, W, H), W, 1);
    expect(all.focus).toBeCloseTo(whole.focus, 9); all.right.forEach((v, i) => expect(v).toBeCloseTo(whole.right[i], 9));
  });
  it('stays finite when it looks straight down', () => { for (const v of Object.values(cameraBasis({ ...pose, position: [0, 9, 0], target: [0, 0, 0] }, 100, 1)).flat()) expect(v).not.toBeNaN(); });
});

describe('lights', () => {
  it.each<[string, Vec3, Vec3, number]>([['oblique', [5, 8, 3], [0, 1, 0], 0.3], ['straight down', [0, 9, 0], [0, 0, 0], 0], ['straight up', [0, -9, 0], [0, 0, 0], 1]])('%s: face their target with an orthonormal frame', (_n, position, target, roll) => {
    const light: AreaLight = { name: 'l', shape: 'rect', position, target, size: [4, 2], radiance: [1, 1, 1], roll }, { n, u, v } = lightFrame(light);
    for (const [a, b] of [[n, u], [n, v], [u, v]]) expect(dot(a, b)).toBeCloseTo(0, 9);
    for (const a of [n, u, v]) expect(length(a)).toBeCloseTo(1, 9);
    expect(dot(n, [target[0] - position[0], target[1] - position[1], target[2] - position[2]])).toBeGreaterThan(0);
  });
  it('pack their spread, and refuse one that is no cone', () => {
    const light: AreaLight = { name: 'l', shape: 'disc', position: [0, 3, 0], target: [0, 0, 0], size: [1, 1], radiance: [1, 1, 1] };
    expect(packSpread(light)).toBe(1); expect(packSpread({ ...light, spread: 90 })).toBe(1);
    expect(packSpread({ ...light, spread: 60 })).toBeCloseTo(2.5, 12);
    for (const spread of [0, 0.5, 91, -20, NaN]) expect(() => packSpread({ ...light, spread })).toThrow(/spread/);
  });
});
