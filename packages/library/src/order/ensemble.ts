import { defineGenerator, GenesisError, p, type InstanceSet, type SceneValue } from '@genesis/sdk';
import { metals } from '../surface/metals.ts';
import { sortingNetwork } from './network.ts';
import { moments } from './moments.ts';
import { cascade, petal, placeOn, smoother, type Bend, type Place } from './form.ts';
import { GILT, glaze, pieceMeshes, tide } from './parts.ts';

const TAU = 2 * Math.PI;
/** Order in which the lines of an exchange start, from 0 to 1. x runs across the lines. */
const SORTING: readonly ((x: number) => number)[] = [(x) => 1 - x, (x) => Math.abs(2 * x - 1), (x) => x, (x) => 1 - Math.abs(2 * x - 1)];
/** Disorder spreads from the middle, on both axes in turn. */
const spreading = (x: number): number => Math.abs(2 * x - 1);

export const perfectOrder = defineGenerator({
  id: 'choreography.perfect-order', version: '1.0.0', category: 'motion',
  title: 'Perfect order',
  summary: 'Thousands of rigid pieces, glazed above and gilt below. A real sorting network brings them into order, two bends turn the sheet into a cylinder, a torus and a sun, and nothing ever collides.',
  notes: [
    'Everything that happens is one of a few live numbers, so the whole choreography is in the tracks of the scene and its rhythm can be read and changed there.',
    'order: 0 is disorder, and each whole number is one finished stage of exchanges. In the middle of the range everything is in place, and at the end the same disorder is back. Key it linearly: the pieces ease by themselves.',
    'form: 0 sheet, 1 cylinder, 2 torus, 3 sun, 4 sheet. Let it rest on whole numbers.',
    'turn and wave move closed rings. Both must be whole, and wave 0, when form leaves 2. ripple and pulse are flat at 0 and 1. flip 0 shows glaze, 1 gold, 2 glaze again.',
    'While pieces change places on the flat sheet the least distance between two centres is exactly one spacing. packages/library/test/order.test.ts proves it for all pieces.',
  ].join(' '),
  tags: ['choreography', 'sorting', 'loop', 'kinetic'], temporal: 'closed-form', cost: { cookMs: 60, triangles: 3000, instances: 8192 },
  params: {
    bits: p.int(6, { min: 3, max: 6, group: 'Pieces', locked: true, description: 'The sheet has 2^bits × 2^bits pieces.' }),
    spacing: p.float(10, { min: 1, max: 100, unit: 'mm', group: 'Pieces', locked: true }),
    chroma: p.float(1, { min: 0, max: 1.4, group: 'Colour' }),
    swell: p.float(6, { min: 0, max: 20, group: 'Colour', description: 'Height of the waves in the finished pattern, in pieces.' }),
    folds: p.int(4, { min: 1, max: 16, group: 'Colour', description: 'Waves across the sheet. They become petals round the torus and the sun.' }),
    disorder: p.choice('coins', ['coins', 'tiles', 'weave'], { group: 'Pieces', description: 'Who trades places when the order dissolves: pairs by chance, whole tiles by chance, or whole lines by a rule, half of them in every stage.' }),
    order: p.float(0, { min: 0, max: 24, group: 'Score', live: true, description: 'Stages of the network that are done. 4 × bits is a whole cycle.' }),
    form: p.float(0, { min: 0, max: 4, group: 'Score', live: true }),
    turn: p.float(0, { min: -20, max: 20, group: 'Score', live: true, description: 'Turns of all rings together.' }),
    wave: p.float(0, { min: -4, max: 4, group: 'Score', live: true, description: 'Turns by which the rings run ahead and behind.' }),
    drift: p.float(0, { min: -8, max: 8, group: 'Score', live: true, description: 'Moves the places of the rings that run ahead, in whole folds.' }),
    flip: p.float(0, { min: 0, max: 2, group: 'Score', live: true }),
    ripple: p.float(0, { min: 0, max: 1, group: 'Score', live: true, description: 'Way of one ring-shaped swell from the middle to beyond the corners.' }),
    pulse: p.float(0, { min: 0, max: 1, group: 'Score', live: true, description: 'Way of one swell along all rows at once, from their first piece to beyond their last. In the sun that is outwards.' }),
    pulseHeight: p.float(3.2, { min: 0, max: 6, group: 'Score', description: 'In spacings.' }),
    solo: p.float(0, { min: 0, max: 1, group: 'Score', live: true, description: 'One piece jumps and turns over once, alone. Move it only while order rests.' }),
    soloColumn: p.int(16, { min: 0, max: 63, group: 'Score' }), soloRow: p.int(59, { min: 0, max: 63, group: 'Score', description: 'Row of the piece that jumps alone. The first exchange starts at the last row.' }),
    rippleHeight: p.float(2.2, { min: 0, max: 6, group: 'Score', description: 'In spacings.' }),
    somersaults: p.int(1, { min: 0, max: 3, group: 'Cascade', description: 'Turns of a piece while it changes places. Its gilt side flashes in flight.' }),
    returnSomersaults: p.int(0, { min: 0, max: 3, group: 'Cascade', description: 'The same while the order dissolves again. 0 keeps the glaze on top.' }),
    lag: p.float(0.5, { min: 0, max: 0.9, group: 'Cascade', description: 'Share of a stage by which the last line starts later than the first.' }),
    bendLag: p.float(0.3, { min: 0, max: 0.9, group: 'Cascade' }),
    openLag: p.float(0.5, { min: 0, max: 0.9, group: 'Cascade', description: 'For the rings that open into the sun.' }),
    wings: p.int(2, { min: 1, max: 16, group: 'Cascade', description: 'Places round the ring where the opening starts. The waves run from there and meet.' }),
    flipLag: p.float(0.72, { min: 0, max: 0.95, group: 'Cascade' }),
    sheetHeight: p.float(205, { min: 0, max: 5000, group: 'Place' }), ringHeight: p.float(175, { min: 0, max: 5000, group: 'Place' }), sunHeight: p.float(95, { min: 0, max: 5000, group: 'Place' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'Exchanges, landings, closing rings, the opening sun and every other moment of the score.' } },
  examples: { 'small': { bits: 4, folds: 2, swell: 2 }, 'half sorted': { order: 6 }, 'torus': { order: 12, form: 2 }, 'sun': { order: 12, form: 3 } },
  cook({ params: q, signals: s, context }) {
    const net = sortingNetwork(q.bits, context.random.stream('coins'), q.disorder), n = net.side, count = n * n, S = q.spacing, last = net.stages.length, c = (n - 1) / 2;
    const reach = (n / 4) * S, begins = (stage: number): ((x: number) => number) => (stage < last / 2 ? SORTING[stage % 4] : spreading);
    if (q.sheetHeight > 0 && q.sheetHeight < reach + S / 2) throw new GenesisError({ severity: 'error', code: 'order.floor', message: `pieces dip ${reach} below the sheet, and it hangs only ${q.sheetHeight} above the floor`, hint: `raise sheetHeight above ${reach + S / 2}` });
    const bend: Bend = { side: n, spacing: S, sheetHeight: q.sheetHeight, ringHeight: q.ringHeight, sunHeight: q.sunHeight, lag: q.bendLag, openLag: q.openLag, petals: q.wings };

    // The finished pattern: bands along the rows whose edges rise and fall across them. Pieces of one tone share a material.
    const tones = Array.from({ length: n }, (): number[] => []);
    for (let piece = 0; piece < count; piece++) {
      const i = piece % n, j = Math.floor(piece / n), a = (TAU * q.folds * (j - c)) / n;
      tones[(((i + Math.round(q.swell * (Math.cos(a) + 0.3 * Math.cos(2 * a)) * (n / 64))) % n) + n) % n].push(piece);
    }

    const rows = new Float32Array(count * 12), at: Place = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0, nx: 0, ny: 1, nz: 0 };
    const soloCell = Math.min(n - 1, q.soloRow) * n + Math.min(n - 1, q.soloColumn);
    let placedFor = '';
    /** Places all pieces for one instant. Every set reads the same result, so it is kept until one of the numbers behind it changes. */
    const place = (t: number): void => {
      const order = s.order(t) % last, form = s.form(t), turn = s.turn(t) * TAU, wave = s.wave(t) * TAU, drift = s.drift(t) * TAU, flip = s.flip(t), ripple = s.ripple(t), solo = s.solo(t), pulse = s.pulse(t), key = `${order},${form},${turn},${wave},${drift},${flip},${ripple},${solo},${pulse}`;
      if (key === placedFor) return;
      placedFor = key;
      const k = Math.min(last - 1, Math.floor(order)), u = order - k, stage = net.stages[k], from = net.cells[k], to = net.cells[k + 1], start = begins(k), turns = k < last / 2 ? q.somersaults : q.returnSomersaults;
      const turned = Math.floor(flip), over = flip - turned, front = ripple * (c * 1.42 + 20) - 10;
      for (let piece = 0; piece < count; piece++) {
        const a = from[piece], b = to[piece];
        let i = a % n, j = Math.floor(a / n), lift = 0, si = 0, sj = 0, roll = 0;
        if (a !== b) {
          const line = stage.axis === 0 ? j : i, ahead = b > a ? 1 : -1, r = stage.distance / 2, angle = Math.PI * smoother(cascade(u, start(line / (n - 1)), q.lag)), way = ahead * r * (1 - Math.cos(angle));
          if (stage.axis === 0) i += way; else j += way;
          lift = ahead * r * Math.sin(angle) * S; roll = 2 * angle * turns;
        }
        if (ripple > 0 && ripple < 1) {
          const dx = i - c, dz = j - c, d = Math.hypot(dx, dz) || 1, e = (d - front) / 3.4, bell = q.rippleHeight * Math.exp(-e * e), slope = (bell * -2 * e) / 3.4;
          lift += bell * S; si = (slope * dx) / d; sj = (slope * dz) / d;
        }
        if (pulse > 0 && pulse < 1) { const e = (i + 17 - pulse * (n + 34)) / 5, bell = q.pulseHeight * Math.exp(-e * e); lift += bell * S; si += (bell * -2 * e) / 5; }
        let turnover = 0;
        if (solo > 0 && solo < 1 && a === soloCell) { lift += 3 * S * Math.sin(Math.PI * smoother(solo)) ** 2; turnover = TAU * smoother(Math.min(1, solo * 1.5)); /* gold on the way up, glaze from the top on */ }
        placeOn(form, bend, i, j, lift, turn + wave * Math.sin((TAU * q.folds * (j - c)) / n + drift), at);
        let { ax, ay, az, nx, ny, nz } = at;
        if (si || sj) { // leans with the swell, about its own middle
          const bx = ay * nz - az * ny, by = az * nx - ax * nz, bz = ax * ny - ay * nx, l = Math.hypot(1, si, sj);
          const mx = (nx - si * ax - sj * bx) / l, my = (ny - si * ay - sj * by) / l, mz = (nz - si * az - sj * bz) / l, g = Math.hypot(1, si);
          ax = (ax + si * nx) / g; ay = (ay + si * ny) / g; az = (az + si * nz) / g; nx = mx; ny = my; nz = mz;
        }
        const home = piece % n, line = Math.floor(piece / n);
        // The first wave runs round the ring and meets itself. The second starts at the inner edge and runs outwards.
        const wait = turned === 0 ? 0.85 * Math.abs((2 * line) / (n - 1) - 1) + 0.15 * (home / (n - 1)) : home / (n - 1);
        const half = Math.PI * (turned + smoother(cascade(over, wait, q.flipLag))) + (roll < TAU * turns ? roll : 0) + turnover;
        if (half > 0) { // turns over about the direction of its row
          const cf = Math.cos(half), sf = Math.sin(half), bx = ay * nz - az * ny, by = az * nx - ax * nz, bz = ax * ny - ay * nx;
          nx = nx * cf + bx * sf; ny = ny * cf + by * sf; nz = nz * cf + bz * sf;
        }
        const o = piece * 12;
        rows[o] = ax; rows[o + 1] = nx; rows[o + 2] = ay * nz - az * ny; rows[o + 3] = at.x;
        rows[o + 4] = ay; rows[o + 5] = ny; rows[o + 6] = az * nx - ax * nz; rows[o + 7] = at.y;
        rows[o + 8] = az; rows[o + 9] = nz; rows[o + 10] = ax * ny - ay * nx; rows[o + 11] = at.z;
      }
    };
    const { cap, cup } = pieceMeshes(S);
    const set = (name: string, shape: typeof cap, material: InstanceSet['material'], pieces: readonly number[]): InstanceSet => ({
      name, shape, material, count: pieces.length, dynamic: true,
      sample: (t, out, offset) => { place(t); pieces.forEach((piece, k) => { for (let w = 0; w < 12; w++) out[offset + k * 12 + w] = rows[piece * 12 + w]; }); },
    });
    const scene: SceneValue = { kind: 'scene', lights: [], instances: [
      ...tones.map((pieces, k) => set(`glazed caps ${k + 1}`, cap, glaze(k, tide(k / (n - 1), q.chroma), S), pieces)).filter((x) => x.count > 0),
      set('gilt cups', cup, metals.turned('gilt', GILT, 0.28), Array.from({ length: count }, (_, i) => i)),
    ] };
    const events = moments({ net, bend, duration: context.duration, order: s.order, form: s.form, flip: s.flip, ripple: s.ripple, pulse: s.pulse, solo: s.solo, soloAt: [soloCell % n, Math.floor(soloCell / n)], turn: s.turn, wave: s.wave, lag: q.lag, start: (k, x) => begins(k)(x), petal: (j) => petal(bend, j) });
    return { outputs: { events, scene } };
  },
});
