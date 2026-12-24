import { contacts, crossings, defineGenerator, GenesisError, p, xform, TAU, type Contact, type EventsValue, type InstanceSet, type Vec3 } from '@genesis/sdk';
import { circle, extrude, lathe, meshInternal, pitchRadius, ringRegion, wheelRegion, spokeWindow } from '@genesis/geometry';
import { fixed, moving } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';

export const epicyclicTrain = defineGenerator({
  id: 'mechanics.epicyclic-train', version: '1.1.0', category: 'mechanism',
  title: 'Epicyclic gear train',
  summary: 'Sun, planets, carrier and fixed ring with true involute teeth. Ring teeth follow from sun and planets, and every tooth meshes at every instant.',
  notes: 'The carrier turns once per scene duration. With the ring fixed, the sun turns 1 + ring/sun times. The loop closes exactly when that ratio is a whole number.',
  tags: ['gear', 'planetary', 'horology', 'loop'], temporal: 'closed-form', cost: { cookMs: 120, triangles: 60000, instances: 60 },
  params: {
    sunTeeth: p.int(48, { min: 12, max: 120, group: 'Teeth', locked: true }),
    planetTeeth: p.int(24, { min: 10, max: 60, group: 'Teeth', locked: true }),
    planets: p.int(6, { min: 2, max: 12, group: 'Teeth', locked: true }),
    module: p.float(1.5, { min: 0.4, max: 4, unit: 'mm', group: 'Teeth', locked: true }),
    height: p.float(48, { min: 0, max: 100, unit: 'mm', group: 'Placement', locked: true }),
    thickness: p.float(4.4, { min: 1, max: 12, unit: 'mm', group: 'Placement' }),
    bore: p.float(0, { min: 0, max: 4, unit: 'mm', group: 'Form', locked: true, description: 'Radius of a hole through the sun shaft, for a fixed arbor.' }),
    curve: p.float(0.55, { min: -1.2, max: 1.2, unit: 'rad', group: 'Form', description: 'Sweep of the wheel spokes.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'Moments at which teeth meet.' } },
  cook({ params: q, context }) {
    const m = q.module, ring = q.sunTeeth + 2 * q.planetTeeth;
    if ((q.sunTeeth + ring) % q.planets !== 0) throw new GenesisError({ severity: 'error', code: 'gear.assembly', message: `${q.planets} equally spaced planets cannot be assembled: (${q.sunTeeth} + ${ring}) / ${q.planets} is not whole`, path: 'params.planets', hint: 'choose a divisor of sun + ring' });
    const ratio = 1 + ring / q.sunTeeth;
    if (context.loop && Math.abs(ratio - Math.round(ratio)) > 1e-9) context.report('warning', 'gear.loop', `the sun turns ${ratio.toFixed(3)} times per loop, which leaves the loop open`);
    const orbit = pitchRadius({ teeth: q.sunTeeth, module: m }) + pitchRadius({ teeth: q.planetTeeth, module: m });
    const ringR = pitchRadius({ teeth: ring, module: m }), y0 = q.height, y1 = y0 + q.thickness;
    const theta = (t: number): number => (TAU * t) / context.duration;
    const bevel = { bevel: Math.min(0.28, m * 0.18), crease: 0.5 };

    const sun = extrude(wheelRegion({ teeth: q.sunTeeth, module: m, bore: 5, hub: 11, spokes: 6, spokeWidth: 3.4, rim: 2.6, curve: q.curve }), { y0, y1, ...bevel });
    const planet = extrude(wheelRegion({ teeth: q.planetTeeth, module: m, bore: 3.2, hub: 6, spokes: 5, spokeWidth: 2, rim: 1.5, curve: -q.curve * 0.7 }), { y0: y0 + 0.3, y1: y1 - 0.3, ...bevel });
    const ringGear = extrude(ringRegion({ teeth: ring, module: m }, ringR + m * 5.6), { y0: y0 - 0.6, y1: y1 + 0.6, bevel: 0.35, crease: 0.5 });
    const arms = extrude({
      outer: circle(orbit + 7, 180),
      holes: [circle(9, 48), ...Array.from({ length: q.planets }, (_, i) => spokeWindow(16, orbit - 10, (i / q.planets) * TAU, ((i + 1) / q.planets) * TAU, 7, 3))],
    }, { y0: y0 - 7.5, y1: y0 - 3, bevel: 0.5 });
    const post = lathe([[0, y0 - 7], [2.6, y0 - 7], [2.6, y1 + 0.2], [2.2, y1 + 0.6], [0, y1 + 0.6]], 40);
    const jewel = lathe([[2.75, 0], [4.5, 0], [4.5, 0.6], [4.2, 0.95], [3.9, 1], [3.1, 0.55], [2.75, 0.4], [2.75, 0]], 48, 0.9);
    const chaton = lathe([[4.55, 0], [5.6, 0], [5.6, 0.5], [5.35, 0.75], [4.7, 0.75], [4.55, 0.6], [4.55, 0]], 56);
    const screw = extrude({ outer: slottedHead(2.3, 0.55) }, { y0: 0, y1: 1.1, bevel: 0.18 });
    const pipe = lathe([[q.bore, y0 - 9], [4.6, y0 - 9], [4.6, y1 + 6], [4.1, y1 + 6.5], [q.bore, y1 + 6.5], ...(q.bore > 0 ? [[q.bore, y0 - 9] as const] : [])], 56);

    const at = (t: number, k: number): { a: number; spin: number } => { const a = theta(t) + (k / q.planets) * TAU; return { a, spin: meshInternal(0, ring, q.planetTeeth, a) }; };
    const seat = (t: number, k: number): ReturnType<typeof xform> => { const { a } = at(t, k); return xform().rotateY(a).translate(orbit, 0, 0); };
    const phase = Math.PI / q.sunTeeth * (sunNeedsHalfPitch(q.sunTeeth, q.planetTeeth) ? 1 : 0);
    const slots = Array.from({ length: q.planets }, () => context.random.range(0, Math.PI));
    const rimScrews = q.planets * 2;
    const instances: InstanceSet[] = [
      moving('sun wheel', sun, metals.snailed('ruthenium sun', [0.16, 0.16, 0.17]), 1, (t) => xform().rotateY(theta(t) * ratio + phase)),
      moving('sun pipe', pipe, metals.polishedSteel, 1, (t) => xform().rotateY(theta(t) * ratio)),
      moving('planet wheels', planet, metals.turned('rose planet', F0.roseGold, 0.22), q.planets, (t, k) => { const { a, spin } = at(t, k); return xform().translate(Math.cos(a) * orbit, 0, -Math.sin(a) * orbit).rotateY(spin); }),
      moving('carrier', arms, metals.turned('carrier', F0.platinum, 0.2), 1, (t) => xform().rotateY(theta(t))),
      moving('planet posts', post, metals.polishedSteel, q.planets, seat),
      moving('planet jewels', jewel, metals.ruby, q.planets, (t, k) => seat(t, k).translate(0, y1 - 0.2, 0)),
      moving('planet chatons', chaton, metals.gold, q.planets, (t, k) => seat(t, k).translate(0, y1 - 0.25, 0)),
      moving('planet screws', screw, metals.bluedSteel, q.planets, (t, k) => seat(t, k).translate(0, y1 + 0.55, 0).rotateY(slots[k])),
      fixed('ring gear', ringGear, metals.turned('ring gear', [0.17, 0.168, 0.17], 0.22), [xform()]),
      fixed('ring screws', screw, metals.bluedSteel, Array.from({ length: rimScrews }, (_, i) => xform().rotateY(((i + 0.5) / rimScrews) * TAU).translate(ringR + m * 3.6, y1 + 0.35, 0).rotateY(context.random.range(0, Math.PI)))),
    ];
    // Teeth meet where the pitch circles touch. A planet shows its next tooth to the ring, and to the sun on its other side.
    const sunR = pitchRadius({ teeth: q.sunTeeth, module: m }), turning = TAU / context.duration, all = Array.from({ length: q.planets }, (_, k) => k), high = (y0 + y1) / 2;
    const place = (a: number, r: number): Vec3 => [Math.cos(a) * r, high, -Math.sin(a) * r];
    const meet = (r: number, side: number): Contact[] => all.flatMap((k) => crossings((t) => { const { a, spin } = at(t, k); return ((spin - a - side) * q.planetTeeth) / TAU; }, context.duration).map((t) => ({ t, at: place(at(t, k).a, r), speed: turning * ringR, part: k })));
    const events: EventsValue = { kind: 'events', streams: {
      ring: contacts('Teeth on the ring', 'A planet tooth meets the fixed ring', () => meet(ringR, 0)),
      sun: contacts('Teeth on the sun', 'A planet tooth meets the sun wheel', () => meet(sunR, Math.PI)),
    } };
    return { outputs: { scene: { kind: 'scene', instances, lights: [] }, events } };
  },
});

/** Planet tooth 0 faces the ring at t = 0. An even planet then shows the sun a tooth, so the sun must offer a space. */
const sunNeedsHalfPitch = (_sun: number, planet: number): boolean => planet % 2 === 0;

/** Screw head outline with a slot cut from both sides, leaving a bridge that reads as the slot floor. */
export function slottedHead(radius: number, slot: number): [number, number][] {
  const depth = radius * 0.42, half = slot / 2, out: [number, number][] = [];
  const a0 = Math.asin(half / radius), n = 28;
  for (const side of [0, Math.PI]) {
    for (let i = 0; i <= n; i++) { const a = side + a0 + ((Math.PI - 2 * a0) * i) / n; out.push([Math.cos(a) * radius, Math.sin(a) * radius]); }
    const c = Math.cos(side + Math.PI);
    out.push([c * (radius - depth), Math.sin(side + Math.PI - a0) * radius], [c * (radius - depth), -Math.sin(side + Math.PI - a0) * radius]);
  }
  return out;
}
