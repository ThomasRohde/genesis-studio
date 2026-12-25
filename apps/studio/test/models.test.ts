import { describe, expect, it } from 'vitest';
import { fitting, groupsOf } from '../src/ui/model-desk.ts';

const named = (...n: string[]): { name: string }[] => n.map((name) => ({ name }));
describe('files that a person gives to the studio', () => {
  it('makes one import of each model and sends data and material files along', () => {
    expect(groupsOf(named('a.obj', 'a.mtl', 'B.STL')).map((g) => g.map((f) => f.name))).toEqual([['a.obj', 'a.mtl'], ['B.STL', 'a.mtl']]);
    expect(groupsOf(named('photo.png', 'a.mtl'))).toEqual([]);
  });
});
describe('a model that goes into the scene', () => {
  const pose = { position: [0, 100, 720], target: [10, 0, 0], up: [0, 1, 0], focalLength: 50, fStop: 8, focusDistance: 700 } as unknown as Parameters<typeof fitting>[1], max = [0.5, 1, 0.5] as const;
  it('stands on the floor where the camera looks, and fits into the picture', () => {
    const p = fitting({ max }, pose);
    expect(p).toMatchObject({ x: 10, z: 0 }); expect(p['y']).toBeUndefined();
    expect(p['size']).toBeGreaterThan(100); expect(p['size']).toBeLessThan(200);
  });
  it('goes up to a camera that looks far above the floor, and stays inside the limits', () => {
    expect(fitting({ max }, { ...pose!, target: [0, 1500, 0], position: [0, 1500, 100] })['y']).toBeGreaterThan(1400);
    expect(fitting({ max }, { ...pose!, target: [9e6, 0, 0], position: [0, 0, 0] })).toMatchObject({ x: 2000, size: 5000 });
    expect(fitting({ max }, null)).toEqual({});
  });
});
