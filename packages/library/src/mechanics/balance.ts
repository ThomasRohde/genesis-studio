import { defineGenerator, p, xform, TAU, type InstanceSet, type Xform } from '@genesis/sdk';
import { circle, extrude, lathe, tube, mergeMeshes, type Outline } from '@genesis/geometry';
import { fixed, moving } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';
import { slottedHead } from './epicyclic.ts';

export interface SprungBalance { readonly radius: number; readonly coils: number; readonly beats: number; readonly amplitude: number; /** Half the length of the staff. */ readonly staff: number; readonly duration: number }

/** Balance wheel, staff and breathing hairspring in the frame that `parent` returns. The staff is Y, and the wheel sits just above y = 0. */
export function sprungBalance(q: SprungBalance, parent: (t: number) => Xform): InstanceSet[] {
  const R = q.radius;
  const swing = (t: number): number => ((q.amplitude * Math.PI) / 180) * Math.sin((TAU * q.beats * t) / q.duration);
  const rim = lathe([[R - 2.4, 0], [R - 0.3, 0], [R, 0.3], [R, 3.1], [R - 0.3, 3.4], [R - 2.4, 3.4], [R - 2.7, 3.1], [R - 2.7, 0.3], [R - 2.4, 0]], 160, 0.4);
  const armOutline: Outline = Array.from({ length: 64 }, (_, i) => {
    const a = (i / 64) * TAU, c = Math.cos(a), s = Math.sin(a), long = R - 1.4;
    const w = 1.3 + 2.6 * Math.exp(-((c * long) ** 2) / 14);
    return [c * long, Math.sign(s) * Math.min(Math.abs(s) * long, w)] as const;
  });
  const arm = extrude({ outer: armOutline, holes: [circle(1.2, 24)] }, { y0: 0.7, y1: 2.5, bevel: 0.25 });
  const k = q.staff;
  const staff = lathe([[0, -k + 2.6], [0.5, -k + 3], [1.2, -k + 5], [1.2, k - 1.6], [0.45, k - 0.4], [0.45, k + 2.6], [0, k + 2.8]], 32);
  const collet = lathe([[1.2, 3.6], [2.5, 3.6], [2.5, 5.2], [2.2, 5.5], [1.2, 5.5]], 40);
  const weight = extrude({ outer: slottedHead(1.05, 0.3) }, { y0: 0, y1: 1.7, bevel: 0.14 });
  const nWeights = 14;

  // Hairspring: overlapping short links on an Archimedean spiral whose twist follows the swing.
  const links = q.coils * 72, r0 = 2.6, r1 = R * 0.62;
  const link = tube([[-0.5, 0, 0], [0.5, 0, 0]], 1, 10);
  const point = (s: number, b: number): readonly [number, number] => { const a = TAU * q.coils * s + b * (1 - s), r = r0 + (r1 - r0) * s; return [Math.cos(a) * r, -Math.sin(a) * r]; };

  const turning = (t: number): Xform => parent(t).rotateY(swing(t));
  return [
    moving('balance rim', mergeMeshes(rim, arm), metals.turned('balance', F0.gold, 0.16), 1, turning),
    moving('balance staff', mergeMeshes(staff, collet), metals.polishedSteel, 1, turning),
    moving('balance weights', weight, metals.gold, nWeights, (t, i) => turning(t).rotateY(((i + 0.5) / nWeights) * TAU).translate(R - 0.3, 1.7, 0).rotateZ(-Math.PI / 2)),
    moving('hairspring', link, metals.bluedSteel, links, (t, i) => {
      const b = swing(t), a0 = point(i / links, b), a1 = point((i + 1) / links, b);
      const dx = a1[0] - a0[0], dz = a1[1] - a0[1], len = Math.hypot(dx, dz);
      return parent(t).translate((a0[0] + a1[0]) / 2, 4.6, (a0[1] + a1[1]) / 2).rotateY(Math.atan2(-dz, dx)).scale(len * 1.12, 0.55, 0.13);
    }),
  ];
}

export const balance = defineGenerator({
  id: 'mechanics.balance', version: '1.0.0', category: 'mechanism',
  title: 'Balance wheel and hairspring',
  summary: 'A sprung balance that swings freely under a single-arm cock. The hairspring breathes: every coil is recomputed at every instant.',
  notes: 'It is a free resonator and does not gate the gear train, so do not call it an escapement.',
  tags: ['balance', 'hairspring', 'horology', 'loop'], temporal: 'closed-form', cost: { cookMs: 60, triangles: 30000, instances: 800 },
  params: {
    beats: p.int(36, { min: 2, max: 120, group: 'Motion', description: 'Swings per scene duration.' }),
    amplitude: p.float(270, { min: 60, max: 320, unit: '°', group: 'Motion' }),
    radius: p.float(24, { min: 10, max: 40, unit: 'mm', group: 'Form' }),
    height: p.float(66, { min: 20, max: 120, unit: 'mm', group: 'Placement', locked: true }),
    coils: p.int(11, { min: 5, max: 16, group: 'Form' }),
    cockAzimuth: p.float(60, { min: -180, max: 180, unit: '°', group: 'Placement' }),
    cockReach: p.float(95, { min: 50, max: 160, unit: 'mm', group: 'Placement', locked: true }),
    deck: p.float(46, { min: 0, max: 100, unit: 'mm', group: 'Placement', locked: true }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const R = q.radius, y = q.height;
    const az = (q.cockAzimuth * Math.PI) / 180, top = y + 8, L = q.cockReach;
    // Single arm that swells into a round boss over the balance and a broad foot on the deck.
    const cockSide = (sign: 1 | -1): (readonly [number, number])[] => Array.from({ length: 40 }, (_, i) => {
      const u = i / 39, x = 8 + (L - 8) * u;
      return [x, sign * (4.2 + 3.4 * Math.exp(-((x - 4) ** 2) / 40) + 10.5 * u ** 3.2)] as const;
    });
    const boss = Array.from({ length: 24 }, (_, i) => { const a = Math.PI / 2 + 0.55 + ((Math.PI - 1.1) * i) / 23; return [Math.cos(a) * 9.4, Math.sin(a) * 9.4] as const; });
    const foot = Array.from({ length: 16 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / 15; return [L + Math.cos(a) * 9, Math.sin(a) * 14.7] as const; });
    const cock = extrude({ outer: [...cockSide(-1), ...foot, ...cockSide(1).reverse(), ...boss], holes: [circle(3.6, 48), circle(3, 40, L - 2, 0)] }, { y0: top, y1: top + 7, bevel: 1.1 });
    const pillar = extrude({ outer: Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * TAU; return [L + Math.cos(a) * 7.6, Math.sin(a) * 12.6] as const; }) }, { y0: q.deck, y1: top, bevel: 0.6 });
    const jewel = lathe([[0.55, 0], [3.5, 0], [3.5, 1.6], [3.1, 2], [2.4, 2], [1.1, 1.05], [0.55, 0.9], [0.55, 0]], 64, 0.9);
    const chaton = lathe([[3.55, -0.2], [4.9, -0.2], [4.9, 0.9], [4.5, 1.25], [3.8, 1.25], [3.55, 1], [3.55, -0.2]], 64);
    const cap = extrude({ outer: slottedHead(4.6, 1) }, { y0: 0, y1: 2, bevel: 0.35 });
    const place = xform().rotateY(az);
    const instances: InstanceSet[] = [
      ...sprungBalance({ radius: R, coils: q.coils, beats: q.beats, amplitude: q.amplitude, staff: 10, duration: context.duration }, () => xform().translate(0, y, 0)),
      fixed('balance cock', cock, { ...metals.geneva('balance cock', F0.platinum, 5.5, 0.32, 0.17) }, [place]),
      fixed('cock pillar', pillar, metals.satinSteel, [place]),
      fixed('balance jewel', jewel, metals.ruby, [xform().translate(0, top + 5.2, 0)]),
      fixed('balance chaton', chaton, metals.gold, [xform().translate(0, top + 6.2, 0)]),
      fixed('cock screw', cap, metals.bluedSteel, [xform().rotateY(az).translate(L - 2, top + 5.4, 0).rotateY(0.6)]),
      fixed('spring stud', extrude({ outer: circle(0.9, 24) }, { y0: y + 3.6, y1: top + 1, bevel: 0.15 }), metals.polishedSteel, [xform().translate(R * 0.62, 0, 0)]),
    ];
    return { outputs: { scene: { kind: 'scene', instances, lights: [] } } };
  },
});
