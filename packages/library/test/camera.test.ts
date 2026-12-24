import { describe, expect, it } from 'vitest';
import { add, defineScene, dot, length, normalize, ref, scale, sub, type CameraPose, type ParamValue, type SceneDocument, type Vec3 } from '@genesis/sdk';
import { cameraBasis } from '@genesis/render';
import { Cooker } from '@genesis/runtime';
import { createLibrary, inspectCamera } from '../src/index.ts';
import { curveThrough } from '../src/camera/path.ts';
import { glide } from '../src/camera/rig.ts';

const registry = createLibrary(), DURATION = 10;
type Node = SceneDocument['nodes'][number];
const camera = (id: string, params: Record<string, ParamValue> = {}, inputs?: Node['inputs']): Node => ({ id, generator: `camera.${id}@1`, params, ...(inputs ? { inputs } : {}) });
const of = (id: string) => ({ camera: ref(id, 'camera') });
/** Cooks a chain of cameras and returns the last one. */
async function shoot(nodes: Node[], over: Partial<SceneDocument> = {}): Promise<(t: number) => CameraPose> {
  const doc = { ...defineScene({ name: 'x', title: 'x', seed: 1, duration: DURATION, fps: 24, loop: true, nodes: [{ id: 'light', generator: 'lighting.product-studio@1' }, ...nodes], output: [ref('light', 'scene')], shots: [{ id: 's', start: 0, end: DURATION, camera: ref(nodes.at(-1)!.id, 'camera') }] }), ...over };
  const cooked = await new Cooker(registry).cook(doc);
  return (t) => cooked.pose(doc.shots[0], t);
}
/** Where the renderer draws a world point, in frame widths from the centre, right and up. */
function seen(pose: CameraPose, q: Vec3): { x: number; y: number; depth: number } {
  const b = cameraBasis(pose, 1920, 1), v = sub(q, b.position), depth = dot(v, b.forward), rr = dot(b.right, b.right);
  return { x: dot(v, b.right) / rr / depth / 2, y: dot(v, b.up) / rr / depth / 2, depth };
}
const orbit = camera('orbit', { azimuth: -90, elevation: 0, distance: 1000, targetY: 0, focalLength: 50 }), START: CameraPose = (await shoot([orbit]))(0);
const moved = async (params: Record<string, ParamValue>): Promise<CameraPose> => (await shoot([orbit, camera('move', { end: 5, ...params }, of('orbit'))]))(5);
const near = (a: Vec3, b: Vec3, digits = 6): void => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits));

describe('framing', () => {
  it.each([[24, 0.8, 0.2, -0.1, 30, 40], [100, 0.3, -0.167, 0.05, -90, 12], [50, 0.1, 0.45, 0.3, 200, -60], [300, 0.5, 0, 0, 5, 80]])('with %i mm puts the subject where it was asked for', async (focalLength, fill, across, above, azimuth, elevation) => {
    const subject: Vec3 = [30, -20, 55], pose = (await shoot([camera('framing', { subject, size: 80, fill, across, above, azimuth, elevation, focalLength })]))(0), at = seen(pose, subject);
    expect([at.x, at.y]).toEqual([expect.closeTo(across, 6), expect.closeTo(above, 6)]);
    expect((80 * focalLength) / 36 / length(sub(subject, pose.position))).toBeCloseTo(fill, 6);
    expect(pose.focusDistance).toBeCloseTo(at.depth, 5);
  });
  it('agrees with the orbit camera about angles', async () => {
    const angles = { azimuth: 35, elevation: 25 }, a = (await shoot([camera('framing', { ...angles, size: 100, fill: 0.5, focalLength: 90 })]))(0), b = (await shoot([camera('orbit', { ...angles, targetY: 0, distance: 500 })]))(0);
    near(normalize(a.position), normalize(b.position)); expect(length(a.position)).toBeCloseTo(500, 6);
  });
  it('keeps the subject equally large when only the lens changes, which is a dolly zoom', async () => {
    const pose = await shoot([camera('framing', { size: 100 })], { tracks: [{ node: 'framing', param: 'focalLength', keys: [{ t: 0, value: 24 }, { t: 9, value: 200 }] }] });
    for (const t of [0, 3, 9]) expect((100 * pose(t).focalLength) / 36 / length(pose(t).position)).toBeCloseTo(0.4, 6);
    expect(length(pose(9).position)).toBeGreaterThan(5 * length(pose(0).position));
  });
});

describe('moves mean what a film crew means', () => {
  const O: Vec3 = [0, 0, 0];
  it('truck and pedestal carry the camera, pan and tilt turn it', async () => {
    const truck = await moved({ truck: 0.2 }), up = await moved({ pedestal: 0.2 }), pan = await moved({ pan: 10 }), tilt = await moved({ tilt: 5 });
    near(truck.position, [200, 0, 1000]); near(up.position, [0, 200, 1000]); near(pan.position, START.position); near(tilt.position, START.position);
    expect(seen(truck, O).x).toBeLessThan(-0.1); expect(seen(up, O).y).toBeLessThan(-0.1); expect(seen(pan, O).x).toBeLessThan(-0.1); expect(seen(tilt, O).y).toBeLessThan(-0.05);
  });
  it('arc and crane go round the subject, which stays in the middle and sharp', async () => {
    for (const [params, place] of [[{ arc: 90 }, [1000, 0, 0]], [{ crane: 30 }, [0, 500, 1000 * Math.cos(Math.PI / 6)]]] as const) {
      const pose = await moved(params), at = seen(pose, O);
      near(pose.position, place as unknown as Vec3, 5); expect([at.x, at.y]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)]); expect(pose.focusDistance).toBeCloseTo(1000, 5);
    }
  });
  it('a dolly goes its share of the way and keeps the subject sharp', async () => { const d = await moved({ dolly: 0.3 }); near(d.position, [0, 0, 700]); expect(d.focusDistance).toBeCloseTo(700, 6); });
  it('a dolly zoom keeps the size of the subject', async () => { const d = await moved({ dolly: 0.6, keepSize: true }); expect(d.focalLength / length(d.position)).toBeCloseTo(START.focalLength / 1000, 9); });
  it('a clockwise roll turns the picture the other way', async () => expect(seen(await moved({ roll: 10 }), [0, 100, 0]).x).toBeLessThan(-0.01));
  it('nothing happens before the move, and return brings everything back', async () => {
    const pose = await shoot([orbit, camera('move', { start: 2, end: 6, arc: 40, dolly: 0.3, zoom: 2, after: 'return' }, of('orbit'))]);
    for (const t of [0, 2, 6, 9]) { near(pose(t).position, START.position, 5); expect(pose(t).focalLength).toBeCloseTo(50, 9); }
    expect(pose(4).focalLength).toBeCloseTo(100, 6);
  });
  it('chain', async () => {
    const nodes = [orbit, { ...camera('move', { end: 4, dolly: 0.5 }, of('orbit')), id: 'one' }, { ...camera('move', { start: 4, end: 8, truck: 0.1 }, of('one')), id: 'two' }];
    near((await shoot(nodes))(9).position, [50, 0, 500], 5);
  });
});

describe('focus', () => {
  it('stays on a point while the camera moves, and racks to the other', async () => {
    const from: Vec3 = [20, 10, 100], to: Vec3 = [-50, 0, -400], pose = await shoot([orbit, camera('move', { arc: 20, dolly: 0.2 }, of('orbit')), camera('focus', { from, to, start: 3, end: 5, aperture: 2 }, of('move'))]);
    for (const [t, q] of [[0, from], [2.9, from], [5, to], [8, to]] as const) expect(pose(t).focusDistance).toBeCloseTo(seen(pose(t), q).depth, 5);
    const between = pose(4).focusDistance!; expect(between).toBeGreaterThan(seen(pose(4), from).depth); expect(between).toBeLessThan(seen(pose(4), to).depth);
    expect(pose(0).fStop).toBe(2);
  });
  it('refuses a point behind the camera', async () => { const pose = await shoot([orbit, camera('focus', { from: [0, 0, 2000] }, of('orbit'))]); expect(() => pose(0)).toThrow(/behind the camera/); });
});

describe('handheld', () => {
  const held = (seed = 1, params: Record<string, ParamValue> = {}) => shoot([orbit, camera('handheld', { turn: 0.5, ...params }, of('orbit'))], { seed });
  it('shakes as much as asked, differs by seed and closes the loop', async () => {
    const a = await held(), b = await held(2), x = (f: typeof a) => Array.from({ length: 2000 }, (_, i) => Math.atan(seen(f((i / 2000) * DURATION), add(f((i / 2000) * DURATION).position, [0, 0, -1])).x * (36 / 50)) * (180 / Math.PI));
    const rms = Math.sqrt(x(a).reduce((s, v) => s + v * v, 0) / 2000);
    expect(rms).toBeGreaterThan(0.35); expect(rms).toBeLessThan(0.7);
    expect(x(a)[100]).not.toBeCloseTo(x(b)[100], 3);
    near(a(0).position, a(DURATION).position); near(normalize(sub(a(0).target, a(0).position)), normalize(sub(a(DURATION).target, a(DURATION).position)), 9);
  });
});

describe('blend', () => {
  it('starts as one camera, ends as the other and stays upright between them', async () => {
    const b = { ...camera('orbit', { azimuth: 60, elevation: 30, distance: 300, targetY: 0, focalLength: 100 }), id: 'b' };
    const pose = await shoot([orbit, b, camera('blend', { start: 2, end: 6 }, { from: ref('orbit', 'camera'), to: ref('b', 'camera') })]), end = (await shoot([b]))(0);
    near(pose(1).position, START.position); near(pose(7).position, end.position, 5); expect(pose(7).focalLength).toBeCloseTo(100, 9);
    near(pose(5.9999).position, end.position, 2); near(normalize(sub(pose(5.9999).target, pose(5.9999).position)), normalize(sub(end.target, end.position)), 4);
    expect(pose(4).focalLength).toBeCloseTo(Math.sqrt(50 * 100), 5);
    expect(dot(pose(4).up!, normalize(sub(pose(4).target, pose(4).position)))).toBeCloseTo(0, 9);
  });
});

describe('path', () => {
  const ring: Vec3[] = [[0, 0, 100], [100, 20, 0], [0, 0, -100], [-300, 0, 0]];
  it('goes through its points at an even speed and closes without a kink', () => {
    const c = curveThrough(ring, true), steps = Array.from({ length: 400 }, (_, i) => c.at(i / 400)), gaps = steps.map((q, i) => length(sub(steps[(i + 1) % 400], q)));
    for (const q of ring) expect(Math.min(...steps.map((s) => length(sub(s, q))))).toBeLessThan(c.length / 400);
    expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.01);
    const bends = gaps.map((_, i) => length(add(sub(steps[(i + 2) % 400], steps[(i + 1) % 400]), scale(sub(steps[(i + 1) % 400], steps[i]), -1))));
    bends.forEach((b, i) => expect(Math.abs(b - bends[(i + 1) % 400])).toBeLessThan(0.12 * Math.max(...bends))); // the curvature does not jump
  });
  it('refuses two equal neighbours', () => expect(() => curveThrough([[0, 0, 0], [0, 0, 0], [1, 0, 0]], false)).toThrow(/the same/));
  it('looks ahead, leans into the turn and loops', async () => {
    const pose = await shoot([camera('path', { look: 'ahead', bank: 30 })]), a = pose(0), b = pose(DURATION);
    near(a.position, b.position, 5); near(a.up!, b.up!, 5);
    // The default ring turns to the left when it is flown in this direction, so the camera leans to the left.
    const right = normalize(cameraBasis(a, 100, 1).right); expect(right[1]).toBeGreaterThan(0.02);
  });
});

describe('every camera', () => {
  const chain = [orbit, camera('move', { arc: 30, after: 'return' }, of('orbit')), camera('focus', {}, of('move')), camera('handheld', {}, of('focus')), camera('framing', { turns: 1 }), camera('path')];
  it.each(['move', 'focus', 'handheld', 'framing', 'path'])('camera.%s is a pure function of time that closes the loop', async (id) => {
    const pose = await shoot([...chain.filter((n) => n.id !== id), chain.find((n) => n.id === id)!]);
    const first = JSON.stringify(pose(3.21)); pose(7); pose(0); expect(JSON.stringify(pose(3.21))).toBe(first);
    near(pose(0).position, pose(DURATION).position, 4); near(pose(0).target, pose(DURATION).target, 4);
  });
  it('covers its way with a speed that never jumps', () => {
    for (const ramp of [0.1, 0.35, 0.5]) { const v = Array.from({ length: 1000 }, (_, i) => 1000 * (glide((i + 1) / 1000, ramp) - glide(i / 1000, ramp))); v.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(-1e-9); expect(Math.abs(x - (v[i + 1] ?? 0))).toBeLessThan(0.02 / ramp); }); }
    expect([glide(0, 0.3), glide(0.5, 0.3), glide(1, 0.3)]).toEqual([0, expect.closeTo(0.5, 9), 1]);
  });
});

describe('inspection of a camera', () => {
  const look = async (nodes: Node[]) => inspectCamera(await shoot(nodes), 0, DURATION, 24, 0.001);
  it('finds nothing to say about a camera at rest', async () => { const r = await look([orbit]); expect(r.subjectSpeed.peak).toBe(0); expect(r.notes).toEqual([]); expect(r.focus).toEqual([1000, 1000]); });
  it('hears the jolt of a pan without a ramp, and not the one with it', async () => {
    const pan = (ramp: number): Node[] => [orbit, camera('move', { start: 2, end: 8, pan: 40, ramp }, of('orbit'))];
    const hard = await look(pan(0)), soft = await look(pan(0.4));
    expect(hard.jolts.map((j) => Math.round(j.at))).toEqual([2, 8]); expect(soft.jolts).toEqual([]);
    expect(hard.backgroundSpeed.peak).toBeGreaterThan(0.1);
  });
  it('knows that an arc moves the background and not the subject', async () => { const r = await look([orbit, camera('move', { arc: 60 }, of('orbit'))]); expect(r.backgroundSpeed.peak).toBeGreaterThan(0.1); expect(r.subjectSpeed.peak).toBeLessThan(0.02); });
  it('looks at the seam of a loop', async () => {
    const saw = await shoot([orbit, camera('move', { arc: 40, ramp: 0 }, of('orbit'))]), ring = await shoot([camera('path')]);
    const seam = inspectCamera(saw, 0, DURATION, 24, 0.001, true);
    expect(seam.jolts.length).toBeGreaterThan(0); expect(seam.notes.filter((n) => /jolt/.test(n))).toEqual([expect.stringMatching(/the end meets the start/)]); expect(seam.subjectSpeed.peak).toBeLessThan(0.05);
    expect(inspectCamera(ring, 0, DURATION, 24, 0.001, true).jolts).toEqual([]);
  });
  it('computes the sharp range as a lens table does', async () => {
    // 50 mm at f/8 and 1 m with a circle of confusion of 0.01875 mm: hyperfocal distance 16.72 m.
    const r = await look([camera('orbit', { distance: 1000, focalLength: 50, fStop: 8, targetY: 0 })]);
    expect(r.sharp[0].near).toBeCloseTo(945, -1); expect(r.sharp[0].far).toBeCloseTo(1060, -1);
  });
});
