import { contacts, crossings, defineGenerator, p, xform, TAU, type EventsValue, type InstanceSet, type Vec3 } from '@genesis/sdk';
import { circle, extrude, lathe, spokeWindow, wheelRegion, type Outline } from '@genesis/geometry';
import { fixed, moving } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';
import { sprungBalance } from './balance.ts';
import { slottedHead } from './epicyclic.ts';

const M = 1; // module of the crown wheel and the cage wheel

/** Lyre in the plane of the two axes. u is horizontal, v is height above the seat. */
function lyre(reach: number, axis: number): Outline {
  const right: [number, number][] = [];
  const outer = reach + 5.4, inner = reach, r1 = 11, r0 = 5, n = 14; // with these radii the corner is as thick as the foot
  // Outer edge: out along the foot, round the corner and up to the boss.
  right.push([0, 0]);
  for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (Math.PI / 2) * (i / n); right.push([outer - r1 + Math.cos(a) * r1, r1 + Math.sin(a) * r1]); }
  const top = axis + 6.4, waist = axis - 9;
  for (let i = 1; i <= 10; i++) { const s = i / 10; right.push([outer - 1.6 * Math.sin((s * Math.PI) / 2), r1 + (waist - r1) * s]); }
  right.push([outer - 1.6, top - 1.6], [outer - 3.2, top], [inner + 1.6, top], [inner, top - 1.6]);
  // Inner edge back down, clear of the crown wheel.
  for (let i = 0; i <= n; i++) { const a = -(Math.PI / 2) * (i / n); right.push([inner - r0 + Math.cos(a) * r0, 2.8 + r0 + Math.sin(a) * r0]); }
  right.push([9, 2.8]);
  const left = right.slice(1).reverse().map(([u, v]) => [-u, v] as [number, number]);
  return [...right, ...left];
}

export const tourbillon = defineGenerator({
  id: 'mechanics.tourbillon', version: '1.1.0', category: 'mechanism',
  title: 'Two-axis flying tourbillon',
  summary: 'A sprung balance in a cage that rolls round a fixed crown wheel. A lyre carries it, so the balance turns about two axes while it swings.',
  notes: 'The cage turns turns × crown ÷ wheel times per loop, which must be whole for a closed loop. `seat` is the top of the shaft that drives the lyre. The balance swings freely: nothing here gates the train, so do not call it an escapement.',
  tags: ['tourbillon', 'balance', 'horology', 'loop'], temporal: 'closed-form', cost: { cookMs: 90, triangles: 70000, instances: 900 },
  params: {
    turns: p.int(3, { min: -12, max: 12, group: 'Motion', locked: true, description: 'Turns of the lyre per loop. Match the shaft below it.' }),
    phase: p.float(0, { min: -180, max: 180, unit: '°', group: 'Motion', description: 'Where the lyre points when the loop starts. It decides when the gold wheel passes the camera.' }),
    crownTeeth: p.int(80, { min: 40, max: 160, group: 'Teeth', locked: true }),
    wheelTeeth: p.int(60, { min: 30, max: 90, group: 'Teeth', locked: true }),
    beats: p.int(36, { min: 2, max: 120, group: 'Motion', description: 'Swings per loop.' }),
    amplitude: p.float(270, { min: 60, max: 320, unit: '°', group: 'Motion' }),
    coils: p.int(10, { min: 5, max: 16, group: 'Balance' }),
    seat: p.float(58.9, { min: 0, max: 200, unit: 'mm', group: 'Placement', locked: true }),
    floor: p.float(8, { min: 0, max: 100, unit: 'mm', group: 'Placement', locked: true, description: 'Where the fixed arbor stands.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'Tooth contacts and swings of the balance.' } },
  cook({ params: q, context }) {
    const Rc = (q.crownTeeth * M) / 2, Rw = (q.wheelTeeth * M) / 2, cageTurns = (q.turns * q.crownTeeth) / q.wheelTeeth;
    if (context.loop && !Number.isInteger(cageTurns)) context.report('warning', 'gear.loop', `the cage turns ${cageTurns.toFixed(3)} times per loop, which leaves the loop open`);
    // Heights above the seat: lyre foot 0.2 to 3, crown wheel 3.9 to 6.3, pitch plane 1.25 modules above its roots.
    const s0 = q.seat, crownTop = s0 + 6.3, axis = crownTop + 1.25 * M + Rw;
    const cageR = Rw - 5, h = cageR * 0.44, reach = Rc + 6.4;

    const phi = (t: number): number => (q.phase * Math.PI) / 180 + (TAU * q.turns * t) / context.duration;
    const lyreAt = (t: number): ReturnType<typeof xform> => xform().translate(0, axis, 0).rotateY(phi(t));
    // Rolling without slip at the lowest point of the wheel fixes the ratio and its sign.
    const cage = (t: number): ReturnType<typeof xform> => lyreAt(t).rotateX((-phi(t) * Rc) / Rw);
    const alongX = (x: ReturnType<typeof xform>): ReturnType<typeof xform> => x.rotateZ(-Math.PI / 2); // Y of a mesh → X

    // ---- fixed crown wheel on its arbor
    const crownOuter = Rc + 2.6, crownInner = Rc - 3;
    const crownRing = extrude({ outer: circle(crownOuter, 220), holes: [circle(2.4, 32), ...Array.from({ length: 3 }, (_, i) => spokeWindow(6.5, crownInner, (i / 3) * TAU, ((i + 1) / 3) * TAU, 3, 3, 0.5))] }, { y0: s0 + 3.9, y1: crownTop, bevel: 0.4 });
    const w = (Math.PI * M) / 4 - 0.07, tan = Math.tan((20 * Math.PI) / 180);
    const tooth = extrude({ outer: [[-w - 1.35 * tan * M, -0.1], [w + 1.35 * tan * M, -0.1], [w - tan * M, 2.25 * M], [-w + tan * M, 2.25 * M]] }, { y0: Rc - 1.9, y1: Rc + 1.9, bevel: 0.14 });
    const arbor = lathe([[0, q.floor], [2.35, q.floor], [2.35, crownTop + 1.4], [1.9, crownTop + 1.8], [0, crownTop + 1.8]], 40);
    const boss = lathe([[2.4, crownTop - 0.2], [5.4, crownTop - 0.2], [5.4, crownTop + 0.5], [5, crownTop + 0.9], [2.4, crownTop + 0.9]], 56);

    // ---- lyre
    const body = extrude({ outer: lyre(reach, axis - s0 - 0.2) }, { y0: -2.9, y1: 2.9, bevel: 0.85, crease: 0.45 });
    const hub = lathe([[2.7, s0], [8.6, s0], [9, s0 + 0.4], [9, s0 + 2.9], [8.5, s0 + 3.4], [2.7, s0 + 3.4], [2.7, s0]], 72, 0.6);
    const bush = lathe([[2.6, -0.3], [5.3, -0.3], [5.3, 5.8], [4.9, 6.2], [4.2, 6.2], [2.6, 5.6], [2.6, -0.3]], 56, 0.7);
    const stone = lathe([[1.5, 4.6], [2.6, 4.6], [2.6, 5.7], [2.2, 5.9], [1.7, 5.4], [1.5, 5.2], [1.5, 4.6]], 48, 0.9);

    // ---- cage, in a frame whose X is the cage axis and whose Y is the balance staff
    const bridge = extrude({ outer: circle(cageR, 180), holes: [circle(2.6, 40), ...Array.from({ length: 3 }, (_, i) => spokeWindow(4.8, cageR - 2.5, (i / 3) * TAU, ((i + 1) / 3) * TAU, 2.5, 1.4, 0.85))] }, { y0: 0, y1: 1.7, bevel: 0.42 });
    const post = lathe([[0, -h], [1.5, -h], [1.5, -h + 1], [1, -h + 2], [1, h - 2], [1.5, h - 1], [1.5, h], [0, h]], 28, 0.5);
    const cheek = extrude({ outer: [[cageR - 2.6, -3.6], [cageR + 0.6, -3.6], [cageR + 0.6, 3.6], [cageR - 2.6, 3.6]] }, { y0: -h + 0.4, y1: h - 0.4, bevel: 0.6 });
    const axle = lathe([[0, cageR], [2.6, cageR], [2.6, cageR + 2], [1.45, cageR + 3.2], [1.45, reach + 5.2], [0, reach + 5.6]], 32, 0.5);
    const wheel = extrude(wheelRegion({ teeth: q.wheelTeeth, module: M, bore: 1.4, hub: 5, spokes: 5, spokeWidth: 2.4, rim: 2, curve: 0.6 }), { y0: Rc - 1.2, y1: Rc + 1.2, bevel: 0.2, crease: 0.5 });
    const jewel = lathe([[0.6, 0], [2.6, 0], [2.6, 1.2], [2.3, 1.5], [1.9, 1.5], [0.9, 0.8], [0.6, 0.7], [0.6, 0]], 48, 0.9);
    const chaton = lathe([[2.65, 0], [3.7, 0], [3.7, 0.5], [3.4, 0.8], [2.85, 0.8], [2.65, 0.6], [2.65, 0]], 56);
    const screw = extrude({ outer: slottedHead(1.35, 0.36) }, { y0: 0, y1: 0.8, bevel: 0.16 });

    const postAt = (i: number): number => TAU * ((i + 0.5) / 4);
    const face = (t: number, side: number): ReturnType<typeof xform> => side ? cage(t).rotateX(Math.PI) : cage(t);
    const halfPitch = Math.PI / q.wheelTeeth;
    const black = metals.blackPolish;
    const instances: InstanceSet[] = [
      fixed('crown wheel', crownRing, metals.turned('crown wheel', F0.platinum, 0.18), [xform()]),
      fixed('crown teeth', tooth, metals.satinSteel, Array.from({ length: q.crownTeeth }, (_, i) => alongX(xform().rotateY((i / q.crownTeeth) * TAU).translate(0, crownTop, 0)).rotateY(Math.PI / 2))),
      fixed('crown arbor', arbor, metals.polishedSteel, [xform()]),
      fixed('crown boss', boss, metals.gold, [xform()]),
      moving('lyre', body, { ...metals.satinSteel, name: 'lyre', roughness: 0.16, anisotropy: 0.6 }, 1, (t) => xform().rotateY(phi(t)).translate(0, s0 + 0.2, 0).rotateX(Math.PI / 2)),
      moving('lyre hub', hub, metals.turned('lyre hub', F0.steel, 0.14), 1, (t) => xform().rotateY(phi(t))),
      moving('lyre bushes', bush, metals.gold, 2, (t, i) => alongX(lyreAt(t).rotateY(i * Math.PI)).translate(0, reach, 0)),
      moving('lyre jewels', stone, metals.ruby, 2, (t, i) => alongX(lyreAt(t).rotateY(i * Math.PI)).translate(0, reach, 0)),
      moving('cage bridges', bridge, black, 2, (t, i) => face(t, i).translate(0, h - 0.2, 0)),
      moving('cage posts', post, metals.polishedSteel, 4, (t, i) => cage(t).rotateY(postAt(i)).translate(cageR - 1.7, 0, 0)),
      moving('cage cheeks', cheek, black, 2, (t, i) => cage(t).rotateY(i * Math.PI)),
      moving('cage axles', axle, metals.polishedSteel, 2, (t, i) => alongX(cage(t).rotateY(i * Math.PI))),
      moving('cage wheel', wheel, metals.turned('cage wheel', F0.gold, 0.2), 1, (t) => alongX(cage(t)).rotateY(halfPitch)),
      moving('cage jewels', jewel, metals.ruby, 2, (t, i) => face(t, i).translate(0, h, 0)),
      moving('cage chatons', chaton, metals.gold, 2, (t, i) => face(t, i).translate(0, h + 1.3, 0)),
      moving('cage screws', screw, metals.bluedSteel, 8, (t, i) => face(t, i >> 2).rotateY(postAt(i % 4)).translate(cageR - 1.7, h + 1.3, 0).rotateY(0.4 + i * 1.9)),
      ...sprungBalance({ radius: cageR * 0.8, coils: q.coils, beats: q.beats, amplitude: q.amplitude, staff: h, duration: context.duration }, (t) => cage(t).translate(0, -2.6, 0)),
    ];
    const second = TAU / context.duration, bottom = (t: number): Vec3 => [Math.cos(phi(t)) * Rc, axis - Rw, -Math.sin(phi(t)) * Rc], centre: Vec3 = [0, axis, 0];
    const events: EventsValue = { kind: 'events', streams: {
      crown: contacts('Teeth on the crown', 'A tooth of the cage wheel meets the fixed crown', () => crossings((t) => (phi(t) * q.crownTeeth) / TAU, context.duration).map((t) => ({ t, at: bottom(t), speed: Math.abs(second * q.turns) * Rc, part: 0 }))),
      balance: contacts('Balance swings through', 'The balance passes its middle, where it is fastest', () => crossings((t) => (2 * q.beats * t) / context.duration, context.duration).map((t, i) => ({ t, at: centre, speed: ((q.amplitude * Math.PI) / 180) * second * q.beats * cageR * 0.8, part: i % 2 }))),
    } };
    return { outputs: { scene: { kind: 'scene', instances, lights: [] }, events } };
  },
});
