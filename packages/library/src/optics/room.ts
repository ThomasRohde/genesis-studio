import { defineGenerator, p, type InstanceSet, type Vec3, type Xform } from '@genesis/sdk';
import { extrude, lathe } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { facing, lab } from './parts.ts';

/** Colours of the small lamps, as linear light: mostly amber, some ice blue, a few green. */
const LAMPS: readonly { readonly name: string; readonly share: number; readonly colour: Vec3 }[] = [
  { name: 'amber', share: 0.62, colour: [1, 0.36, 0.05] }, { name: 'ice', share: 0.9, colour: [0.45, 0.75, 1] }, { name: 'green', share: 1, colour: [0.1, 1, 0.35] },
];

export const instrumentRacks = defineGenerator({
  id: 'optics.instrument-racks', version: '1.0.0', category: 'optics',
  title: 'Instrument racks',
  summary: 'Two walls of dark instrument racks around the table. Only their small lamps show, and out of focus these become soft discs that give the room its depth.',
  tags: ['room', 'background', 'laboratory'], temporal: 'static', cost: { cookMs: 5, triangles: 9000, instances: 500 },
  params: {
    distance: p.float(1050, { min: 600, max: 3000, group: 'Room', description: 'From the middle of the table to the walls.' }),
    glow: p.float(3.2, { min: 0, max: 100, group: 'Lamps' }), share: p.float(0.2, { min: 0, max: 1, group: 'Lamps', description: 'Share of the instruments that are switched on.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const random = (): number => context.random.range(0, 1);
    const cases: Xform[] = [], lamps = LAMPS.map((): Xform[] => []);
    // One wall stands behind the table and one at its far end. Each rack is 230 wide and holds units of 90.
    const walls: ((along: number, y: number, out: number) => Xform)[] = [(a, y, out) => facing(a, y, -q.distance + out, 0), (a, y, out) => facing(q.distance + 150 - out, y, a, -Math.PI / 2)];
    walls.forEach((at, wall) => {
      for (let i = -5; i <= 5; i++) for (let j = -4; j <= 5; j++) {
        const x = i * 246 + (wall ? -60 : 90), y = j * 96;
        cases.push(at(x, y, 0));
        if (random() > q.share) continue;
        // An instrument that is switched on has one row of lamps, of one kind and at even steps.
        const kind = random(), some = 1 + Math.floor(random() * 5), left = -96 + random() * 90, high = random() > 0.5 ? 20 : -16, small = 0.45 + random() * 0.5;
        const of = lamps[LAMPS.findIndex((l) => kind <= l.share)];
        for (let k = 0; k < some; k++) of.push(at(x + left + k * 17, y + high, 4.5).scale(small));
      }
    });
    const front = extrude({ outer: [[-115, -44], [115, -44], [115, 44], [-115, 44]] }, { y0: -40, y1: 4, bevel: 1.5 }), lamp = lathe([[0, -1], [2.6, -1], [2.6, 0.4], [2, 1.2], [0, 1.6]], 16, 0.6);
    const instances: InstanceSet[] = [fixed('racks', front, lab.black, cases)];
    LAMPS.forEach((l, i) => { if (lamps[i].length && q.glow > 0) instances.push(fixed(`${l.name} lamps`, lamp, { name: `${l.name} lamp`, baseColor: [0, 0, 0], metallic: 0, roughness: 1, emission: [l.colour[0] * q.glow, l.colour[1] * q.glow, l.colour[2] * q.glow] }, lamps[i])); });
    return { outputs: { scene: { kind: 'scene', instances, lights: [] } } };
  },
});
