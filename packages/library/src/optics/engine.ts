import { defineGenerator, p, TAU, xform, type BeamLight, type InstanceSet, type Material, type SceneValue, type Vec3, type Xform } from '@genesis/sdk';
import { circle, extrude, lathe, orient, roundCorners, type Outline } from '@genesis/geometry';
import { fixed, moving } from '../instances.ts';
import { metals } from '../surface/metals.ts';
import { DEFAULT_LAYOUT, FLINT, layOut, yaw } from './layout.ts';
import { BEAM, cutStone, facing, knurl, lab, ringFrame, sheet, stands, table, type Stand } from './parts.ts';
import { SOAP } from './finishes.ts';
import type { Flat } from './spectrum-path.ts';

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** An outline in the plane of the table, given as [x, z]. */
const flat = (o: readonly Flat[]): Outline => orient(o.map(([x, z]) => [x, -z] as const), true);
const place = {
  prismX: p.float(DEFAULT_LAYOUT.prismX, { min: -400, max: 0, group: 'Layout', locked: true }), prismZ: p.float(DEFAULT_LAYOUT.prismZ, { min: -200, max: 200, group: 'Layout', locked: true }),
  crystalX: p.float(DEFAULT_LAYOUT.crystalX, { min: -150, max: 250, group: 'Layout', locked: true }), crystalZ: p.float(DEFAULT_LAYOUT.crystalZ, { min: 110, max: 280, group: 'Layout', locked: true }),
};

export const spectrumEngine = defineGenerator({
  id: 'optics.spectrum-engine', version: '1.0.0', category: 'optics',
  title: 'Spectrum engine',
  summary: 'Pulses of white light fall apart in a flint prism. A row of small moving mirrors sends every colour back so that all of them meet in a crystal at the same instant, and are white again.',
  notes: 'Units are millimetres. Each mirror stands where the optical way from the lamp to the crystal is the same for its colour. Between pulses the mirrors swing in a wave, and they stand still again before the next pulse arrives. Once per loop they can also fall out of order and find the crystal again one after another, from violet to red. The light needs the path tracer and a medium.',
  tags: ['light', 'prism', 'spectrum', 'caustics', 'kinetic', 'loop'], temporal: 'closed-form', cost: { cookMs: 60, triangles: 60000, instances: 1400 },
  params: {
    ...place,
    apex: p.float(DEFAULT_LAYOUT.apex, { min: 40, max: 57.5, unit: '°', group: 'Prism', locked: true, description: 'Wider spreads the colours more. Above 57.5° violet no longer leaves the glass.' }),
    mirrors: p.int(DEFAULT_LAYOUT.mirrors, { min: 8, max: 64, group: 'Mirrors' }),
    reach: p.float(DEFAULT_LAYOUT.reach, { min: 380, max: 620, group: 'Mirrors', locked: true, description: 'Way of the light from the prism to the mirrors.' }),
    swing: p.float(13, { min: 0, max: 30, unit: '°', group: 'Mirrors', description: 'Largest turn of a mirror between pulses.' }),
    waves: p.float(1.25, { min: 0, max: 6, group: 'Mirrors', description: 'Waves along the row.' }),
    scatterFrom: p.float(0, { min: 0, max: 3600, unit: 's', group: 'Search', description: 'From here every mirror points somewhere else and none at the crystal. It needs a cut, because the mirrors jump.' }),
    lockFrom: p.float(0, { min: 0, max: 3600, unit: 's', group: 'Search', description: 'The mirror of the deepest violet starts to turn to the crystal.' }),
    lockTo: p.float(0, { min: 0, max: 3600, unit: 's', group: 'Search', description: 'The last mirror, red, is in place. The search is off unless this is later than the start.' }),
    settle: p.float(1.1, { min: 0.1, max: 10, unit: 's', group: 'Search', description: 'Time in which one mirror finds the crystal. It turns a little too far and comes back.' }),
    pulses: p.int(4, { min: 1, max: 24, group: 'Light', locked: true, description: 'Pulses per loop.' }),
    spacing: p.float(1200, { min: 200, max: 4000, group: 'Light', locked: true, description: 'Way between two pulses.' }),
    length: p.float(130, { min: 10, max: 900, group: 'Light' }),
    rest: p.float(0.06, { min: 0, max: 1, group: 'Light', description: 'Share of the light that burns between pulses.' }),
    lead: p.float(316, { min: 0, max: 4000, group: 'Light', description: 'How far the first pulse is on its way when the loop starts.' }),
    power: p.float(110000, { min: 0, max: 1e6, group: 'Light' }),
    width: p.float(9, { min: 1, max: 14, group: 'Light' }), height: p.float(6, { min: 0.5, max: 12, group: 'Light' }),
    spread: p.float(0.1, { min: 0, max: 2, unit: '°', group: 'Light', description: 'Half angle of the beam. A little of it melts the pictures of the single mirrors into one arc.' }),
    turns: p.int(4, { min: -20, max: 20, group: 'Crystal', locked: true, description: 'Turns per loop, in steps from one facet to the next.' }),
    radius: p.float(21, { min: 8, max: 26, group: 'Crystal' }), sink: p.float(10, { min: -20, max: 20, group: 'Crystal', description: 'How far the middle of the stone lies below the beam. Light above the middle is bent down, onto the white plate.' }), sides: p.int(11, { min: 5, max: 15, step: 2, group: 'Crystal', description: 'Odd, so that no two facets are parallel.' }),
    crown: p.int(24, { min: 0, max: 90, group: 'Crystal', description: 'Small stones on the edge of the plate.' }),
    film: p.bool(true, { group: 'Second arm', description: 'Sends the other half of the light through a soap film and a grating onto a screen.' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const rail = DEFAULT_LAYOUT.rail, L = layOut({ ...DEFAULT_LAYOUT, ...q }), T = context.duration, period = T / q.pulses, speed = q.spacing / period;
    const lampX = -446, before = L.splitter[0] - lampX, [cx, cz] = L.crystal;

    // ---- mirrors: still from the moment when a pulse reaches them until it is in the crystal, a travelling wave in between.
    // Light is followed through the mirrors as they stand now, so a mirror that turned too early would take the pulse along.
    const half = q.length / q.spacing / 2 + 0.02, held = (L.toCrystal - L.toMirrors) / q.spacing + half, last = q.mirrors - 1;
    if (held + half > 0.85) context.report('warning', 'mirrors.time', 'the pulses follow each other so closely that the mirrors have no time to swing. Raise the spacing or shorten the pulses');
    const search = q.lockTo > q.scatterFrom, astray = (t: number, i: number): number => {
      const h = (i * 0.618034) % 1, away = (i % 2 ? 1 : -1) * (4.5 + 9 * h) + 1.5 * Math.sin(TAU * ((t - q.scatterFrom) * 0.16 + h));
      const begin = q.lockFrom + (i / Math.max(1, last)) * (q.lockTo - q.settle - q.lockFrom), k = smooth(0, 1, (t - begin) / q.settle);
      return ((away * Math.PI) / 180) * (1 - k) ** 2 * Math.cos(1.5 * Math.PI * k);
    };
    const tilt = (t: number, i: number): number => {
      if (search && t >= q.scatterFrom && t < q.lockTo) return astray(t, i);
      const x = (speed * t + q.lead - before - L.toMirrors) / q.spacing, u = Math.min(1, Math.max(0, (x - Math.floor(x) - held) / (1 - half - held)));
      return ((q.swing * Math.PI) / 180) * smooth(0, 0.4, u) * smooth(0, 0.4, 1 - u) * Math.sin(TAU * (u * 1.5 - (q.waves * i) / Math.max(1, last)));
    };
    const angles = L.facets.map((f) => yaw(f.normal)), thick = 1.6, w = Math.min(...L.facets.map((f) => f.width));
    const blade = extrude({ outer: [[-w / 2 + 0.12, -thick / 2], [w / 2 - 0.12, -thick / 2], [w / 2 - 0.12, thick / 2], [-w / 2 + 0.12, thick / 2]] }, { y0: BEAM - 15, y1: BEAM + 17, bevel: 0.16 });
    const stem = lathe([[0, 21], [1.5, 21], [1.7, 21.3], [1.7, 25], [0.8, 26.2], [0.8, 41], [1.5, 42], [1.5, 44.4], [0, 44.4]], 24, 0.5);
    const hinge = (t: number, i: number): Xform => { const f = L.facets[i]; return xform().translate(f.at[0] - (f.normal[0] * thick) / 2, 0, f.at[1] - (f.normal[1] * thick) / 2).rotateY(angles[i] + tilt(t, i)); };
    const offset = (d: number, i: number, along = 0): Flat => { const f = L.facets[i]; return [f.at[0] + f.normal[0] * d - f.normal[1] * along, f.at[1] + f.normal[1] * d + f.normal[0] * along]; };
    const line = Array.from({ length: q.mirrors }, (_, i) => i), rim = (d: number): Flat[] => [offset(d, 0, 12), ...line.map((i) => offset(d, i)), offset(d, last, -12)];
    const beamOf = (a: number, b: number, y0: number, y1: number, bevel: number): ReturnType<typeof extrude> => extrude({ outer: roundCorners(flat([...rim(a), ...rim(b).reverse()]), 3, 0.25) }, { y0, y1, bevel, bevelSegments: 2 });
    const pillars = [0, Math.round(last / 3), Math.round((2 * last) / 3), last].map((i) => offset(-6, i));
    const pillar = lathe([[0, 0], [9, 0], [9, 3], [8.4, 3.6], [4.6, 3.6], [4.6, 11], [0, 11]], 48, 0.5);
    const bearingRing = lathe([[1.75, 19.9], [2, 19.9], [2, 20.9], [1.75, 20.9], [1.75, 19.9]], 24, 0.5);

    // ---- prism on its table
    const prism = extrude({ outer: flat(L.prism.corners) }, { y0: 41, y1: 82, bevel: 0.5 }), centre: Flat = [0, 1].map((k) => (L.prism.corners[0][k] + L.prism.corners[1][k] + L.prism.corners[2][k]) / 3) as unknown as Flat;
    // A strip of black paint on the base, at the height of the beam. A clear base would send a second, white beam once round the inside and out along the rainbow.
    const [tip, footA, footB] = L.prism.corners, inset = (c: Flat, other: Flat, d: number): Flat => { const u = Math.hypot(other[0] - c[0], other[1] - c[1]), m: Flat = [(footA[0] + footB[0]) / 2, (footA[1] + footB[1]) / 2], h = Math.hypot(tip[0] - m[0], tip[1] - m[1]); return [c[0] + ((other[0] - c[0]) / u) * 1.6 + ((tip[0] - m[0]) / h) * d, c[1] + ((other[1] - c[1]) / u) * 1.6 + ((tip[1] - m[1]) / h) * d]; };
    const paint = extrude({ outer: flat([inset(footA, footB, 0.7), inset(footB, footA, 0.7), inset(footB, footA, 1.2), inset(footA, footB, 1.2)]) }, { y0: BEAM - 4.5, y1: BEAM + 4.5 });
    const stage = lathe([[0, 33], [36, 33], [37.5, 34], [37.5, 38.6], [36.8, 39.4], [0, 39.4]], 180, 0.4), dial = extrude({ outer: knurl(41, 220, 0.4), holes: [circle(37.7, 160)] }, { y0: 33.4, y1: 36.6, bevel: 0.3 });
    const tick = extrude({ outer: [[29.5, -0.14], [34.6, -0.14], [34.6, 0.14], [29.5, 0.14]] }, { y0: 39.4, y1: 39.5 }), longTick = extrude({ outer: [[26.5, -0.2], [34.6, -0.2], [34.6, 0.2], [26.5, 0.2]] }, { y0: 39.4, y1: 39.5 });
    const pad = lathe([[0, 39.4], [2.6, 39.4], [2.6, 40.6], [2.2, 41], [0, 41]], 32, 0.5);
    const flint: Material = { name: 'heavy flint', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, ior: FLINT.nd, dispersion: FLINT.abbe, absorption: [0.0002, 0.00025, 0.0012] };

    // ---- crystal
    const heart = BEAM - q.sink, stone = cutStone(q.radius, q.sides), spin = (t: number): Xform => xform().translate(cx, heart, cz).rotateY((TAU * q.turns * t) / (q.sides * T) + 0.35), cup = q.radius * 0.72;
    const gem: Material = { name: 'crystal', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, ior: 1.86, dispersion: 23 };
    const depth = heart - Math.sqrt(q.radius * q.radius * 0.93 - cup * cup * 0.86);
    const holder = lathe([[0, depth - 9], [3.2, depth - 9], [3.4, depth - 7.6], [cup - 1.6, depth - 3], [cup, depth - 1.4], [cup, depth + 0.4], [cup - 0.7, depth + 0.6], [cup - 2.2, depth - 1.6], [0, depth - 5]], 96, 0.5);

    const ceramic = lathe([[0, 0], [98, 0], [99, 1], [99, 6], [98, 7], [91, 7], [90.6, 6.7], [90, 6.7], [89.6, 7], [0, 7]], 256, 0.4), mark = (r0: number, r1: number, w: number): ReturnType<typeof extrude> => extrude({ outer: [[r0, -w], [r1, -w], [r1, w], [r0, w]] }, { y0: 7, y1: 7.06 });
    // A ring of small stones at the edge of the plate. They stay dark until light from the crystal finds them.
    const crown = (y: number, turn: number): Xform[] => Array.from({ length: q.crown }, (_, i) => xform().translate(cx, 0, cz).rotateY(((i + 0.5) / q.crown) * TAU).translate(95, y, 0).rotateY(i * turn)), jewel = cutStone(2.8, 7);
    const claw = lathe([[0, 6.9], [2.9, 6.9], [3.1, 7.2], [3.1, 8.2], [2.8, 9.3], [2.5, 9.3], [2.4, 8.4], [0, 7.8]], 32, 0.5);
    const ink = lab.black, onPlate = (every: number, skip: number): Xform[] => Array.from({ length: 360 / every }, (_, i) => i * every).filter((a) => !skip || a % skip).map((a) => xform().translate(cx, 0, cz).rotateY((a / 360) * TAU));

    // ---- lamp
    const along = (x: number, z = rail): Xform => facing(x, BEAM, z, Math.PI / 2);
    const barrel = lathe([[7.2, 0], [13, 0], [14, -1], [14, -7], [12.4, -8], [12.4, -44], [16, -46], [16, -92], [15, -93.5], [0, -93.5], [0, -60], [7.2, -60], [7.2, 0]], 96, 0.4);
    const fin = lathe([[15.9, -0.8], [19, -0.8], [19.3, -0.5], [19.3, 0.5], [19, 0.8], [15.9, 0.8], [15.9, -0.8]], 96, 0.5), lens: InstanceSet = fixed('lamp glow', lathe([[0, -3], [6.9, -3], [6.9, -2.4], [0, -2.4]], 48), { name: 'lamp glow', baseColor: [0, 0, 0], metallic: 0, roughness: 1, emission: [5, 5.2, 5.6] }, [along(lampX)]);

    // ---- beam splitter: a thin coated plate in a frame
    const s = L.splitter, frame = ringFrame(17, 4.5), plate = sheet(circle(17.2, 96)), upright = facing(s[0], BEAM, s[1], L.splitterNormal);
    // What the prism reflects would cross the table as a second white beam. A trap takes it, as on a real table.
    const [gx, gz] = L.prism.glance, trap: Flat = [L.prism.entry[0] + gx * 64 + gz * 2.6, L.prism.entry[1] + gz * 64 - gx * 2.6], throat = lathe([[13.4, 0], [16.4, 0], [17, -0.6], [17, -43], [16.2, -44], [0, -44], [0, -41], [13.4, -41], [13.4, 0]], 96, 0.4);
    const posts: Stand[] = [{ x: trap[0] + gx * 22, z: trap[1] + gz * 22, top: BEAM - 16.5, turn: 2.2 }, { x: centre[0], z: centre[1], top: 33.2, turn: 0.4 }, { x: cx, z: cz, top: depth - 8.6, turn: 0.2 }, { x: s[0], z: s[1], top: BEAM - 21, turn: 0.9 }, { x: lampX - 24, z: rail, top: BEAM - 13, turn: 0.3 }, { x: lampX - 70, z: rail, top: BEAM - 15.5, turn: 0.3 }];

    const instances: InstanceSet[] = [
      moving('mirrors', blade, lab.silver, q.mirrors, hinge),
      moving('mirror stems', stem, lab.brass, q.mirrors, hinge),
      fixed('mirror bearings', bearingRing, metals.ruby, line.map((i) => hinge(0, i))),
      fixed('mirror backing', beamOf(-9, -6.5, 20, BEAM + 15, 0.5), lab.black, [xform()]), fixed('mirror rail', beamOf(-9.5, 6, 11, 20, 0.9), lab.black, [xform()]), fixed('mirror rail inlay', beamOf(4.2, 5.2, 19.6, 20.25, 0.1), lab.gold, [xform()]),
      fixed('rail pillars', pillar, lab.steel, pillars.map(([x, z]) => xform().translate(x, 0, z))),
      fixed('prism', prism, flint, [xform()]), fixed('prism, black strip', paint, { name: 'black paint', baseColor: [0.01, 0.01, 0.01], metallic: 0, roughness: 0.8 }, [xform()]),
      fixed('prism stage', stage, lab.black, [xform().translate(centre[0], 0, centre[1])]), fixed('prism dial', dial, lab.brass, [xform().translate(centre[0], 0, centre[1])]),
      fixed('dial ticks', tick, lab.silver, Array.from({ length: 120 }, (_, i) => i).filter((i) => i % 10).map((i) => xform().translate(centre[0], 0, centre[1]).rotateY((i / 120) * TAU))),
      fixed('dial long ticks', longTick, lab.silver, Array.from({ length: 12 }, (_, i) => xform().translate(centre[0], 0, centre[1]).rotateY((i / 12) * TAU))),
      fixed('prism pads', pad, lab.brass, L.prism.corners.map(([x, z]) => xform().translate(centre[0] + (x - centre[0]) * 0.62, 0, centre[1] + (z - centre[1]) * 0.62))),
      moving('crystal', stone, gem, 1, spin), fixed('crystal cup', holder, lab.brass, [xform().translate(cx, 0, cz)]),
      fixed('white plate', ceramic, { name: 'glazed ceramic', baseColor: [0.17, 0.168, 0.165], metallic: 0, roughness: 0.6, ior: 1.5, coat: 0.7, coatRoughness: 0.06 }, [xform().translate(cx, 0, cz)]),
      ...(q.crown ? [fixed('crown', jewel, gem, crown(10.7, 2.4)), fixed('crown claws', claw, lab.brass, crown(0, 0))] : []),
      fixed('plate marks', mark(83, 89, 0.13), ink, onPlate(3, 15)), fixed('plate long marks', mark(77, 89, 0.2), ink, onPlate(15, 0)),
      fixed('lamp', barrel, lab.black, [along(lampX)]), fixed('lamp fins', fin, lab.black, Array.from({ length: 9 }, (_, i) => along(lampX - 51 - i * 4.6))), lens,
      fixed('beam trap', throat, lab.black, [facing(trap[0], BEAM, trap[1], yaw([-gx, -gz]))]),
      fixed('splitter frame', frame.body, lab.black, [upright]), fixed('splitter ring', frame.ring, lab.brass, [upright]),
      fixed('splitter plate', plate, { name: 'half mirror', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, thin: true, ior: 4 }, [upright]),
    ];

    if (q.film) {
      // The film sends its coloured reflection off the table and shows its face to the front.
      const x = -110, R = 43, film = ringFrame(R, 3.6), low = 40, hoop = xform().translate(x, low, rail).rotateY(0.45).rotateX(Math.PI / 2 - 0.25).translate(0, 0, -R - 3), g = 78, gy = facing(g, BEAM, rail, Math.PI / 2), small = ringFrame(18, 4.5);
      const soap: Material = { name: 'soap film', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, thin: true, ior: 1.33, filmThickness: 400, filmIor: 1.33, finish: { program: SOAP, a: [R, 25, 980, 0.85] } };
      const at = 392, card = extrude({ outer: roundCorners([[-128, -34], [128, -34], [128, 34], [-128, 34]], 4) }, { y0: -3, y1: 0, bevel: 0.5 }), wall = facing(at, BEAM + 2, rail - 42, -Math.PI / 2);
      // The film reflects a little of the beam down and back. A second trap takes it.
      const n: Vec3 = [Math.sin(0.45) * Math.cos(0.25), Math.sin(0.25), Math.cos(0.45) * Math.cos(0.25)], r: Vec3 = [1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[2]], hx = x + r[0] * 84, hy = BEAM + r[1] * 84 - 3, hz = rail + r[2] * 84, l = Math.hypot(r[0], r[2]);
      instances.push(fixed('film trap', throat, lab.black, [facing(hx, hy, hz, yaw([-r[0], -r[2]]))]));
      posts.push({ x: hx + (r[0] / l) * 22, z: hz + (r[2] / l) * 22, top: hy - 16.5, turn: 1.1 });
      posts.push({ x, z: rail, top: low, turn: 0.5 }, { x: g, z: rail, top: BEAM - 21.5, turn: 0.5 }, { x: at + 3, z: rail - 82, top: 40, turn: -1.4 }, { x: at + 3, z: rail - 2, top: 40, turn: -1.4 });
      instances.push(
        fixed('film hoop', film.body, lab.black, [hoop]), fixed('film hoop ring', film.ring, lab.thread, [hoop]), fixed('soap film', sheet(circle(R - 0.2, 160)), soap, [hoop]),
        fixed('grating frame', small.body, lab.black, [gy]), fixed('grating ring', small.ring, lab.brass, [gy]),
        fixed('grating', sheet(circle(18.2, 96)), { name: 'grating, 300 lines per millimetre', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, thin: true, ior: 1.5, grating: 300 }, [gy]),
        fixed('screen', card, { name: 'white ceramic', baseColor: [0.14, 0.14, 0.137], metallic: 0, roughness: 0.55, ior: 1.5 }, [wall]),
      );
    }
    instances.push(...stands(posts), ...table([-21, 18], [-15, 11]));
    const E = q.power, colour: Vec3 = [E, E * 0.985, E * 0.95];
    const beam: BeamLight = { name: 'lamp', shape: 'rect', position: [lampX, BEAM, rail], target: [0, BEAM, rail], size: [q.width, q.height], irradiance: colour, falloff: 0.8, spread: q.spread, pulses: { speed, spacing: q.spacing, length: q.length, rest: q.rest, lead: q.lead } };
    const scene: SceneValue = { kind: 'scene', instances, lights: [], beams: [beam], beamRegion: { min: [-470, 0, -345], max: [440, 90, 290] } };
    return { outputs: { scene } };
  },
});
