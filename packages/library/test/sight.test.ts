import { describe, expect, it } from 'vitest';
import { add, defineScene, dot, ref, scale, sub, type CameraPose, type InstanceSet, type SceneDocument, type SceneValue, type Vec3 } from '@genesis/sdk';
import { cameraBasis } from '@genesis/render';
import { Cooker } from '@genesis/runtime';
import { createLibrary, inspectSight, objectsOf } from '../src/index.ts';

const material = { name: 'm', baseColor: [1, 1, 1] as Vec3, metallic: 0, roughness: 0.5 };
/** Balls of radius `r` at places that may depend on time. */
const balls = (name: string, at: (t: number) => readonly Vec3[], r = 10): SceneValue => ({ kind: 'scene', lights: [], instances: [{
  name, material, shape: { kind: 'sphere' }, count: at(0).length, dynamic: true,
  sample: (t, out, o) => at(t).forEach((p, i) => out.set([r, 0, 0, p[0], 0, r, 0, p[1], 0, 0, r, p[2]], o + i * 12)),
} satisfies InstanceSet] });
const ball = (p: Vec3, r = 10): SceneValue => balls('ball', () => [p], r);
/** Looks along −z from the origin. At 1000 units the picture is 720 wide and 405 high. */
const still: CameraPose = { position: [0, 0, 0], target: [0, 0, -1000], focalLength: 50, fStop: 8 };
const shot = (pose: (t: number) => CameraPose = () => still, id = 's', start = 0, end = 4) => ({ id, start, end, pose });
const check = (scene: SceneValue, looks = [shot()]) => inspectSight([{ name: 'new', scene }], looks, 24, 16 / 9);
/** Where the renderer draws a world point, in frame widths from the centre. */
function drawn(pose: CameraPose, q: Vec3): { x: number; y: number; depth: number } {
  const b = cameraBasis(pose, 1920, 1), v = sub(q, b.position), depth = dot(v, b.forward), rr = dot(b.right, b.right);
  return { x: dot(v, b.right) / rr / depth / 2, y: dot(v, b.up) / rr / depth / 2, depth };
}

describe('objects outside the picture', () => {
  it('says nothing about one that is in it, and names it', () => expect(check(ball([0, 0, -1000])).s).toEqual({ shows: ['new'], outside: [] }));
  it.each<[string, Vec3, string]>([['right', [900, 0, -1000], 'right'], ['left', [-900, 0, -1000], 'left'], ['above', [0, 700, -1000], 'above'], ['below', [0, -700, -1000], 'below'], ['corner', [900, -700, -1000], 'below right']])('names the side: %s', (_, at, side) => {
    const [o] = check(ball(at)).s.outside, p = drawn(still, at), r = 10 / 720;
    expect(o).toMatchObject({ object: 'new', side, inPicture: 0, from: 0, seenIn: [], at });
    const dx = Math.max(0, Math.abs(p.x) - r - 0.5), dy = Math.max(0, Math.abs(p.y) - r - 0.5 / (16 / 9));
    expect(o.widths!).toBeCloseTo(Math.hypot(dx, dy), 1);
    expect(o.units! / 720).toBeCloseTo(o.widths!, 1);
    expect(o.says).toMatch(/"new" is outside the picture during the whole shot.*No shot shows it/);
  });
  it('gives a place where it would be seen', () => {
    for (const at of [[4000, 300, -1000], [50, 20, 800]] as Vec3[]) {
      const pose: CameraPose = { position: [100, 50, 30], target: [-400, 120, -900], focalLength: 35, fStop: 8 }, look = [shot(() => pose)];
      const [o] = check(ball(at), look).s.outside, p = drawn(pose, o.middle);
      expect([p.x, p.y].map(Math.abs).every((x) => x < 0.01)).toBe(true);
      expect(check(ball(o.middle), look).s).toEqual({ shows: ['new'], outside: [] });
    }
  });
  it('knows what is behind the camera', () => expect(check(ball([0, 0, 500])).s.outside).toMatchObject([{ side: 'behind the camera', widths: null, units: null }]));
  it('tells one that hardly shows from one that is cut in the middle', () => {
    expect(check(ball([368, 0, -1000])).s.outside).toMatchObject([{ side: 'right', says: expect.stringMatching(/^only \d+ % of "new" is in the picture during the whole shot\. The rest is beyond the right edge$/) }]);
    expect(check(ball([360, 0, -1000])).s.outside).toEqual([]);
  });
  it('finds the frame in which a moving shot loses it and gets it back', () => {
    // The object leaves on the left when the camera has turned far enough, and the camera comes back.
    const turn = (t: number): CameraPose => { const a = 0.9 * Math.sin((Math.PI * t) / 4); return { ...still, target: [1000 * Math.sin(a), 0, -1000 * Math.cos(a)] }; };
    const { shows, outside } = check(ball([0, 0, -1000]), [shot(turn)]).s, out = outside.filter((o) => o.inPicture === 0);
    expect(shows).toEqual([]); expect(out).toHaveLength(1); expect(out[0]).toMatchObject({ side: 'left', seenIn: ['s'] });
    const edge = (t: number): number => -drawn(turn(t), [0, 0, -1000]).x;
    for (const t of [out[0].from, out[0].to]) expect(edge(t)).toBeGreaterThan(0.5);
    for (const t of [out[0].from - 2 / 24, out[0].to + 2 / 24]) expect(edge(t)).toBeLessThan(0.5 + 0.03);
  });
  it('says which other shot shows it', () => {
    const away: CameraPose = { ...still, target: [0, 0, 1000] }, r = check(ball([0, 0, -1000]), [shot(() => still, 'a', 0, 2), shot(() => away, 'b', 2, 4)]);
    expect(r.a.outside).toEqual([]);
    expect(r.b.outside).toMatchObject([{ from: 2, seenIn: ['a'], says: expect.stringMatching(/Shown by: "a"$/) }]);
  });
  it('leaves out a room, a floor that runs on past the edges, and a close-up', () => {
    const box = (min: Vec3, max: Vec3): SceneValue => ({ kind: 'scene', lights: [], instances: [{ name: 'box', material, count: 1, dynamic: false, sample: (_t, out, o) => out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], o), shape: { kind: 'implicit', program: { id: 'x', wgsl: '' }, min, max } }] });
    expect(check(box([-5000, -100, -5000], [5000, 3000, 5000])).s.outside).toEqual([]);
    expect(check(box([-50_000, -101, -50_000], [50_000, -100, 50_000])).s.outside).toEqual([]);
    expect(check(ball([0, 0, -700], 600)).s.outside).toEqual([]);
  });
  it('finds the few parts of a swarm that are seen, and a named part that nobody sees', () => {
    const swarm = Array.from({ length: 3000 }, (_, i): Vec3 => (i === 1234 ? [0, 0, -1000] : [5000 + i, 0, -1000]));
    expect(check(balls('swarm', () => swarm)).s.outside.some((o) => o.inPicture === 0)).toBe(false);
    const two: SceneValue = { kind: 'scene', lights: [], instances: [...ball([0, 0, -1000]).instances, ...balls('moon', () => [[3000, 0, -1000]]).instances] };
    const r = check(two, [shot(() => still, 'a'), shot(() => still, 'b')]);
    expect([...r.a.outside, ...r.b.outside]).toMatchObject([{ object: 'new › moon', part: true }]);
  });
});

describe('objects of a scene', () => {
  const registry = createLibrary();
  it('finds one that was placed with a node, by its own name, and leaves out the lighting', async () => {
    const doc: SceneDocument = defineScene({
      name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true,
      nodes: [{ id: 'light', generator: 'lighting.product-studio@1' }, { id: 'orb', generator: 'implicit.gyroid-orb@1' }, { id: 'aside', generator: 'scene.move@1', params: { x: 5000 }, inputs: { scene: ref('orb', 'scene') } }, { id: 'cam', generator: 'camera.orbit@1' }],
      output: [ref('aside', 'scene'), ref('light', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('cam', 'camera') }],
    });
    const c = await new Cooker(registry).cook(doc), objects = objectsOf(doc, c.outputOf, (g) => registry.resolve(g));
    expect(objects.map((o) => o.name)).toEqual(['orb']);
    const { outside } = inspectSight(objects, [{ id: 's', start: 0, end: 4, pose: (t) => c.pose(doc.shots[0], t) }], 24, 16 / 9).s;
    expect(outside.map((o) => o.object)).toContain('orb');
    // The way from its place to the middle of the picture, added to the node, brings it back.
    const o = outside.find((x) => x.inPicture === 0)!, by = add(o.middle, scale(o.at, -1));
    const back = { ...doc, nodes: doc.nodes.map((n) => (n.id === 'aside' ? { ...n, params: { x: 5000 + by[0], y: by[1], z: by[2] } } : n)) };
    const c2 = await new Cooker(registry).cook(back);
    expect(inspectSight(objectsOf(back, c2.outputOf, (g) => registry.resolve(g)), [{ id: 's', start: o.from, end: o.from + 1 / 24, pose: (t) => c2.pose(doc.shots[0], t) }], 24, 16 / 9).s.shows).toEqual(['orb']);
  });
});
