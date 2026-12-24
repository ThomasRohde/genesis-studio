import { defineGenerator, p, xform, TAU, type InstanceSet } from '@genesis/sdk';
import { circle, extrude, lathe, roundCorners, type Outline } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';
import { slottedHead } from './epicyclic.ts';

const deg = Math.PI / 180;

export const movementFrame = defineGenerator({
  id: 'mechanics.movement-frame', version: '1.0.0', category: 'mechanism',
  title: 'Movement plates, pillars and bezel',
  summary: 'The still parts that hold a round movement: base plate, pillars, finished deck with an annular slot, bezel with engraved index and an inspection window.',
  tags: ['horology', 'plate', 'structure'], temporal: 'static', cost: { cookMs: 80, triangles: 40000, instances: 260 },
  params: {
    slotInner: p.float(111.4, { min: 40, max: 200, unit: 'mm', group: 'Slot', locked: true }),
    slotOuter: p.float(128.6, { min: 50, max: 220, unit: 'mm', group: 'Slot', locked: true }),
    bore: p.float(80.6, { min: 20, max: 150, unit: 'mm', group: 'Slot', locked: true }),
    radius: p.float(180, { min: 80, max: 300, unit: 'mm', group: 'Form' }),
    deckTop: p.float(46, { min: 10, max: 100, unit: 'mm', group: 'Form', locked: true }),
    pillars: p.int(24, { min: 6, max: 60, group: 'Form' }),
    window: p.float(48, { min: 0, max: 90, unit: '°', group: 'Window' }),
    windowAzimuth: p.float(-90, { min: -180, max: 180, unit: '°', group: 'Window' }),
    index: p.int(120, { min: 0, max: 360, group: 'Bezel', description: 'Engraved lines on the bezel.' }),
    hoop: p.bool(false, { group: 'Form', description: 'Clear sapphire guard inside the ball ring. It costs extra light bounces.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const y1 = q.deckTop, y0 = y1 - 6, R = q.radius, half = (q.window / 2) * deg, mid = q.windowAzimuth * deg;
    /** Annulus with a sector cut out of it. */
    const band = (r0: number, r1: number, corner = 2): { outer: Outline; holes?: Outline[] } => {
      if (half <= 0) return { outer: circle(r1, 256), holes: [circle(r0, 256)] };
      const n = 240, a0 = mid + half, span = TAU - 2 * half, pts: [number, number][] = [];
      for (let i = 0; i <= n; i++) { const a = a0 + (span * i) / n; pts.push([Math.cos(a) * r1, Math.sin(a) * r1]); }
      for (let i = n; i >= 0; i--) { const a = a0 + (span * i) / n; pts.push([Math.cos(a) * r0, Math.sin(a) * r0]); }
      return { outer: roundCorners(pts, corner) };
    };
    const inWindow = (a: number, margin = 0): boolean => Math.abs(((a - mid + Math.PI * 5) % TAU) - Math.PI) < half + margin;
    const base = lathe([[0, 0], [R - 3, 0], [R, 3], [R, 6.6], [R - 1.4, 8], [0, 8]], 256, 0.3);
    const inner = extrude({ outer: circle(q.slotInner, 256), holes: [circle(q.bore, 200)] }, { y0, y1, bevel: 0.7 });
    const outer = extrude(band(q.slotOuter, R - 8), { y0, y1, bevel: 0.7 });
    const bezel = extrude(band(R - 15, R - 4), { y0: y1, y1: y1 + 7, bevel: 1.6 });
    const lip = extrude({ outer: circle(q.slotInner - 0.2, 256), holes: [circle(q.slotInner - 4.6, 256)] }, { y0: y1, y1: y1 + 2.2, bevel: 0.6 });
    const seat = extrude({ outer: circle(q.bore + 3.6, 220), holes: [circle(q.bore, 200)] }, { y0: y1, y1: y1 + 7.2, bevel: 0.7 });
    const column = lathe([[0, 8], [4.6, 8], [4.6, 10], [3.7, 11], [3.2, 13], [3.2, y0 - 5], [3.7, y0 - 3], [4.6, y0 - 2], [4.6, y0], [0, y0]], 40, 0.6);
    const angles = Array.from({ length: q.pillars }, (_, i) => mid + ((i + 0.5) / q.pillars) * TAU);
    const screw = extrude({ outer: slottedHead(3, 0.7) }, { y0: 0, y1: 1.6, bevel: 0.28 });
    const cup = lathe([[3.1, 0], [4.4, 0], [4.4, 0.45], [4.1, 0.75], [3.4, 0.75], [3.1, 0.5], [3.1, 0]], 48);
    const spots = angles.filter((a) => !inWindow(a, 0.03));
    const line = extrude({ outer: [[-2.6, -0.22], [2.6, -0.22], [2.6, 0.22], [-2.6, 0.22]] }, { y0: 0, y1: 0.35, bevel: 0.08 });
    const index = Array.from({ length: q.index }, (_, i) => ({ a: (i / Math.max(1, q.index)) * TAU, major: i % 10 === 0 })).filter(({ a }) => !inWindow(a, 0.03));
    const instances: InstanceSet[] = [
      fixed('base plate', base, metals.perlage('base plate', [0.2, 0.205, 0.215], 9, 5.6, 0.3), [xform()]),
      fixed('inner deck', inner, metals.perlage('inner deck', [0.105, 0.108, 0.115], 4.6, 2.9, 0.27), [xform()]),
      fixed('outer deck', outer, metals.turned('outer deck', [0.13, 0.133, 0.14], 0.26), [xform()]),
      fixed('bezel', bezel, metals.turned('bezel', F0.platinum, 0.2), [xform()]),
      fixed('slot lip', lip, metals.gold, [xform()]),
      fixed('train seat', seat, metals.turned('train seat', F0.steel, 0.16), [xform()]),
      fixed('pillars', column, metals.polishedSteel, spots.map((a) => xform().rotateY(a).translate(R - 11, 0, 0))),
      fixed('bezel screws', screw, metals.polishedSteel, spots.map((a) => xform().rotateY(a).translate(R - 9.5, y1 + 6.5, 0).rotateY(context.random.range(0, Math.PI)))),
      fixed('bezel screw cups', cup, metals.gold, spots.map((a) => xform().rotateY(a).translate(R - 9.5, y1 + 6.6, 0))),
      fixed('bezel index', line, metals.gold, index.filter(({ a }) => !spots.some((s) => Math.abs(((s - a + Math.PI * 5) % TAU) - Math.PI) < 0.035)).map(({ a, major }) => xform().rotateY(a).translate(R - 9.5, y1 + 6.95, 0).scale(major ? 1.4 : 0.8, 1, major ? 1.6 : 1))),
    ];
    if (q.hoop) instances.push(fixed('sapphire hoop', lathe([[q.slotInner - 6, y1 + 0.5], [q.slotInner - 4.8, y1 + 0.5], [q.slotInner - 4.8, y1 + 19.6], [q.slotInner - 5.2, y1 + 20], [q.slotInner - 5.6, y1 + 20], [q.slotInner - 6, y1 + 19.6], [q.slotInner - 6, y1 + 0.5]], 256), metals.sapphire, [xform()]));
    return { outputs: { scene: { kind: 'scene', instances, lights: [] } } };
  },
});
