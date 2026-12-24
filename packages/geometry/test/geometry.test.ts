import { describe, expect, it } from 'vitest';
import { circle, extrude, gearOutline, inspectMesh, lathe, meshExternal, meshInternal, pitchRadius, ringRegion, rotateOutline, translateOutline, tube, wheelRegion, type Outline } from '../src/index.ts';

const closed = (m: ReturnType<typeof extrude>) => {
  const r = inspectMesh(m);
  expect(r).toMatchObject({ openEdges: 0, badNormals: 0, flipped: 0 });
  expect(r.volume).toBeGreaterThan(0);
  return r;
};
const inside = (o: Outline, x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) if (o[i][1] > y !== o[j][1] > y && x < ((o[j][0] - o[i][0]) * (y - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) c = !c;
  return c;
};

describe('solids are closed, outward and accurate', () => {
  it('cylinder volume', () => { expect(closed(extrude({ outer: circle(2, 256) }, { y0: 0, y1: 3 })).volume).toBeCloseTo(Math.PI * 12, 1); });
  it('bevelled washer', () => { closed(extrude({ outer: circle(2), holes: [circle(1)] }, { y0: 0, y1: 1, bevel: 0.1, bevelSegments: 3 })); });
  it('skeletonised wheel', () => { closed(extrude(wheelRegion({ teeth: 60, module: 0.2, bore: 0.4, spokes: 5, curve: 0.3 }), { y0: 0, y1: 0.4, bevel: 0.02 })); });
  it('ring gear', () => { closed(extrude(ringRegion({ teeth: 90, module: 0.2 }, 10), { y0: 0, y1: 0.4, bevel: 0.02 })); });
  it('sphere by lathe', () => {
    const arc = Array.from({ length: 65 }, (_, i) => { const a = -Math.PI / 2 + (i / 64) * Math.PI; return [i % 64 ? Math.cos(a) : 0, Math.sin(a)] as const; });
    expect(closed(lathe(arc, 128)).volume).toBeCloseTo((4 / 3) * Math.PI, 1);
  });
  it('open and closed tubes', () => {
    closed(tube([[0, 0, 0], [0, 1, 0], [0, 2, 0.5]], 0.2));
    closed(tube(Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2; return [Math.cos(a) * 3, Math.sin(3 * a) * 0.4, Math.sin(a) * 3] as const; }), 0.2, 16, true));
  });
});

describe('gears mesh without interference through a whole tooth cycle', () => {
  const a = { teeth: 24, module: 0.5 }, b = { teeth: 40, module: 0.5 };
  it('external pair', () => {
    const A = gearOutline(a), B = gearOutline(b), dir = 0.7, d = pitchRadius(a) + pitchRadius(b);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * ((Math.PI * 2) / a.teeth);
      const wa = rotateOutline(A, ang), wb = translateOutline(rotateOutline(B, meshExternal(ang, a.teeth, b.teeth, dir)), Math.cos(dir) * d, Math.sin(dir) * d);
      expect(wa.filter(([x, y]) => inside(wb, x, y)).length + wb.filter(([x, y]) => inside(wa, x, y)).length).toBe(0);
    }
  });
  it('planet in ring', () => {
    const ring = { teeth: 96, module: 0.5 }, hole = gearOutline(ring, true), P = gearOutline(a), dir = -1.1, d = pitchRadius(ring) - pitchRadius(a);
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * ((Math.PI * 2) / ring.teeth);
      const h = rotateOutline(hole, ang), q = translateOutline(rotateOutline(P, meshInternal(ang, ring.teeth, a.teeth, dir)), Math.cos(dir) * d, Math.sin(dir) * d);
      expect(q.filter(([x, y]) => !inside(h, x, y)).length).toBe(0);
    }
  });
});

describe('a bevel wider than the shape allows', () => {
  it('lets edges shorter than itself shrink away', () => {
    const nick: Outline = [[0, 0], [10, 0], [10, 5], [9.9, 5.1], [9.8, 5.2], [9.7, 10], [0, 10]];
    closed(extrude({ outer: nick }, { y0: 0, y1: 4, bevel: 0.8, bevelSegments: 3 }));
  });
  it('gets narrower between two walls that are close', () => {
    const m = extrude({ outer: [[0, 0], [20, 0], [20, 1], [0, 1]] }, { y0: 0, y1: 4, bevel: 0.8 });
    closed(m);
    expect(m.positions.filter((_, i) => i % 3 === 1).some((y) => y > 0 && y < 0.8)).toBe(true);
  });
});
