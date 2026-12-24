import { contacts, crossings, defineGenerator, GenesisError, p, xform, TAU, type Contact, type EventsValue, type InstanceSet, type MeshData, type Vec3 } from '@genesis/sdk';
import { MeshBuilder, extrude, circle, lathe } from '@genesis/geometry';
import { moving, UNIT_SPHERE } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';

/**
 * Follower lift Y(u) over one wavelength. Its trough is an arc concentric with the ball, so a ball riding on
 * discrete tappets keeps a constant height. A quintic carries the trough to a flat crest with matched slope and
 * curvature at the join.
 */
export function waveLift(q: number, uc: number, half: number, crest: number): (u: number) => number {
  const y0 = q - Math.sqrt(q * q - uc * uc), d0 = uc / Math.sqrt(q * q - uc * uc), c0 = (q * q) / (q * q - uc * uc) ** 1.5, L = half - uc;
  const A = y0, B = d0 * L, C = (c0 * L * L) / 2;
  // Remaining coefficients solve value = crest, slope = 0 and curvature = crestCurvature at s = 1.
  const crestCurvature = -crest * 0.95 * (Math.PI / half) ** 2 * 0.5 * L * L;
  const r0 = crest - A - B - C, r1 = -B - 2 * C, r2 = crestCurvature - 2 * C;
  const D = 10 * r0 - 4 * r1 + r2 / 2, E = -15 * r0 + 7 * r1 - r2, F = 6 * r0 - 3 * r1 + r2 / 2;
  const wave = 2 * half;
  return (u) => {
    const a = Math.abs(((((u + half) % wave) + wave) % wave) - half);
    if (a <= uc) return q - Math.sqrt(q * q - a * a);
    const s = (a - uc) / L;
    return A + s * (B + s * (C + s * (D + s * (E + s * F))));
  };
}

interface TappetShape { inner: number; outer: number; ring: number; pitchAngle: number; gap: number; rho: number; rhoX: number; depth: number; edge: number }

/** Wedge blade with a saddle-shaped top: convex along travel, concave across it so that the ball stays centred. */
function tappetMesh(s: TappetShape): MeshData {
  const m = new MeshBuilder();
  const nx = 10, nw = 28, rows: number[][] = [];
  const at = (i: number, j: number, inset: number): { x: number; w: number } => {
    const r = s.inner + inset + ((s.outer - s.inner - 2 * inset) * j) / nw;
    const half = (r * s.pitchAngle) / 2 - s.gap / 2 - inset;
    return { x: -half + (2 * half * i) / nx, w: r - s.ring };
  };
  const top = (x: number, w: number): number => -(s.rho - Math.sqrt(s.rho * s.rho - x * x)) + (s.rhoX - Math.sqrt(s.rhoX * s.rhoX - w * w));
  const normal = (x: number, w: number): Vec3 => {
    const dx = -x / Math.sqrt(s.rho * s.rho - x * x), dw = w / Math.sqrt(s.rhoX * s.rhoX - w * w), l = Math.hypot(dx, 1, dw);
    return [-dw / l, 1 / l, dx / l]; // object x = radial, object −z = travel
  };
  for (let i = 0; i <= nx; i++) {
    rows.push([]);
    for (let j = 0; j <= nw; j++) { const { x, w } = at(i, j, s.edge); rows[i].push(m.vertex([w, top(x, w), -x], normal(x, w))); }
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nw; j++) m.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  // Edge break and walls, walked counter-clockwise seen from above.
  const rim: [number, number][] = [];
  for (let j = 0; j < nw; j++) rim.push([0, j]);
  for (let i = 0; i < nx; i++) rim.push([i, nw]);
  for (let j = nw; j > 0; j--) rim.push([nx, j]);
  for (let i = nx; i > 0; i--) rim.push([i, 0]);
  const side = (k: number): Vec3 => (k < nw ? [0, 0, 1] : k < nw + nx ? [1, 0, 0] : k < 2 * nw + nx ? [0, 0, -1] : [-1, 0, 0]);
  for (let k = 0; k < rim.length; k++) {
    const l = (k + 1) % rim.length, n = side(k), d = Math.SQRT1_2;
    const inner = [k, l].map((q) => { const { x, w } = at(...rim[q], s.edge); return [w, top(x, w), -x] as const; });
    const outer = [k, l].map((q) => { const { x, w } = at(...rim[q], 0), c = at(...rim[q], s.edge); return [w, top(c.x, c.w) - s.edge, -x] as const; });
    const bevel: Vec3 = [n[0] * d, d, n[2] * d];
    m.quad(m.vertex(outer[0], bevel), m.vertex(outer[1], bevel), m.vertex(inner[1], bevel), m.vertex(inner[0], bevel));
    const low = outer.map((q) => [q[0], -s.depth, q[2]] as const);
    m.quad(m.vertex(low[0], n), m.vertex(low[1], n), m.vertex(outer[1], n), m.vertex(outer[0], n));
  }
  const floor = rim.map((q) => { const { x, w } = at(...q, 0); return m.vertex([w, -s.depth, -x], [0, -1, 0]); });
  const mid = m.vertex([0, -s.depth, 0], [0, -1, 0]);
  floor.forEach((v, k) => m.triangle(mid, floor[(k + 1) % floor.length], v));
  return m.build();
}

/** Solid of revolution whose upper surface follows a height field of angle and radius. */
export function sculptedRing(inner: number, outer: number, bottom: number, height: (angle: number, r: number) => number, segments: number, rings: number): MeshData {
  const m = new MeshBuilder();
  const point = (k: number, j: number): Vec3 => {
    const a = ((k % segments) / segments) * TAU, r = inner + ((outer - inner) * j) / rings;
    return [Math.cos(a) * r, height(a, r), -Math.sin(a) * r];
  };
  const grid: number[][] = [];
  const e = 1e-3;
  for (let k = 0; k <= segments; k++) {
    const a = ((k % segments) / segments) * TAU;
    grid.push(Array.from({ length: rings + 1 }, (_, j) => {
      const r = inner + ((outer - inner) * j) / rings;
      const dr = (height(a, r + e) - height(a, r - e)) / (2 * e), da = (height(a + e, r) - height(a - e, r)) / (2 * e * r);
      const l = Math.hypot(dr, 1, da), c = Math.cos(a), s = Math.sin(a);
      return m.vertex(point(k, j), [(-dr * c + da * s) / l, 1 / l, (dr * s + da * c) / l]);
    }));
  }
  for (let k = 0; k < segments; k++) for (let j = 0; j < rings; j++) m.quad(grid[k][j], grid[k][j + 1], grid[k + 1][j + 1], grid[k + 1][j]);
  for (const [j, sign] of [[0, -1], [rings, 1]] as const) {
    for (let k = 0; k < segments; k++) {
      const q = [k, k + 1].map((i) => { const t = point(i, j), a = ((i % segments) / segments) * TAU, n: Vec3 = [sign * Math.cos(a), 0, -sign * Math.sin(a)]; return [m.vertex(t, n), m.vertex([t[0], bottom, t[2]], n)]; });
      if (sign > 0) m.quad(q[0][1], q[1][1], q[1][0], q[0][0]); else m.quad(q[1][1], q[0][1], q[0][0], q[1][0]);
    }
  }
  for (let k = 0; k < segments; k++) {
    const v = ([[k, 0], [k + 1, 0], [k + 1, rings], [k, rings]] as const).map(([i, j]) => { const t = point(i, j); return m.vertex([t[0], bottom, t[2]], [0, -1, 0]); });
    m.quad(v[0], v[1], v[2], v[3]);
  }
  return m.build();
}

export const waveCam = defineGenerator({
  id: 'mechanics.wave-cam', version: '1.1.0', category: 'mechanism',
  title: 'Travelling-wave cam with circulating spheres',
  summary: 'A rotating face cam lifts a ring of tappets in a travelling wave. Spheres rest in its troughs and roll round for ever.',
  notes: 'Ring radius = lobes × ball radius gives exactly one ball turn per lobe, which is what makes the rolling slip-free and the loop exact. The cam turns once per scene duration.',
  tags: ['cam', 'follower', 'kinetic', 'loop'], temporal: 'closed-form',
  cost: { cookMs: 250, triangles: 90000, instances: 2100 },
  params: {
    lobes: p.int(9, { min: 6, max: 24, group: 'Motion', description: 'Waves round the ring, and seats for balls.' }),
    ballRadius: p.float(40 / 3, { min: 4, max: 20, unit: 'mm', group: 'Motion' }),
    lift: p.float(14, { min: 2, max: 18, unit: 'mm', group: 'Motion', description: 'Height of the crest above the trough.' }),
    tappetsPerLobe: p.int(16, { min: 6, max: 24, group: 'Tappets' }),
    width: p.float(16, { min: 8, max: 24, unit: 'mm', group: 'Tappets', description: 'Radial length of each blade.' }),
    gap: p.float(0.3, { min: 0.1, max: 1, unit: 'mm', group: 'Tappets' }),
    trough: p.float(52, { min: 30, max: 90, unit: 'mm', group: 'Placement', description: 'Height of the lowest point of the wave.' }),
    rubyBalls: p.int(1, { min: 0, max: 24, group: 'Balls', description: 'Balls made of ruby. One breaks the symmetry and marks the revolution.' }),
    rubySeat: p.int(5, { min: 0, max: 23, group: 'Balls', description: 'Seat of the first ruby ball. It decides when that ball passes the camera.' }),
    crownRows: p.int(5, { min: 0, max: 9, group: 'Crown', description: 'Rows of thin pins that carry the wave outwards until it dies.' }),
    crownPerLobe: p.int(32, { min: 8, max: 36, group: 'Crown' }),
    crownLag: p.float(0.07, { min: -0.25, max: 0.25, group: 'Crown', description: 'Phase lag per row in wavelengths. It turns the wave into a spiral.' }),
    window: p.float(48, { min: 0, max: 90, unit: '°', group: 'Crown', description: 'Opening in the crown that reveals the cam.' }),
    windowAzimuth: p.float(-90, { min: -180, max: 180, unit: '°', group: 'Crown' }),
  },
  inputs: {},
  outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'Rolling of the spheres, and the blades they cross.' }, drive: { type: 'motion', description: 'Rotation of the cam, for parts that share its shaft.' } },
  examples: { 'sixteen fine lobes': { lobes: 16, ballRadius: 7.5, lift: 8 } },
  cook({ params: q, context }) {
    const { lobes, ballRadius: r } = q;
    const R = lobes * r, N = lobes * q.tappetsPerLobe, wavelength = (TAU * R) / lobes, rho = r * 0.6;
    const pitch = (TAU * R) / N, widest = (TAU * (R + q.width / 2)) / N; // the wedges are widest at the rim
    if (widest / 2 > rho * 0.95) throw new GenesisError({ severity: 'error', code: 'mechanics.pitch', message: `blades ${widest.toFixed(1)} mm wide are too coarse for balls of radius ${r.toFixed(1)}`, path: 'params.tappetsPerLobe', hint: 'raise tappetsPerLobe, or lower width' });
    const lift = waveLift(r + rho, 1.02 * pitch, wavelength / 2, q.lift);
    const slope = Math.max(...Array.from({ length: 200 }, (_, i) => { const u = (i / 200) * (wavelength / 2); return Math.abs(lift(u + 1e-3) - lift(u)) / 1e-3; }));
    if (slope > Math.tan((35 * Math.PI) / 180)) context.report('warning', 'mechanics.pressure-angle', `the cam reaches ${((Math.atan(slope) * 180) / Math.PI).toFixed(0)}°, steeper than followers like`);
    const turn = (t: number): number => (TAU * t) / context.duration;
    const height = (angle: number): number => q.trough + lift(R * angle);

    const rollerR = 4, reach = 30, w2 = q.width / 2;
    const blade = tappetMesh({ inner: R - w2, outer: R + w2, ring: R, pitchAngle: TAU / N, gap: q.gap, rho, rhoX: Math.max(r * 1.4, w2 * 1.15), depth: 13, edge: 0.22 });
    const stem = lathe([[0, -reach + 1], [1.5, -reach + 1], [1.5, -12], [0, -12]], 20);
    const fork = extrude({ outer: [[-2.6, -1.4], [2.6, -1.4], [2.6, 1.4], [-2.6, 1.4]] }, { y0: -reach + rollerR - 0.6, y1: -reach + rollerR + 2.4, bevel: 0.3 });
    const roller = extrude({ outer: circle(rollerR, 40), holes: [circle(1.1, 20)] }, { y0: -2.3, y1: 2.3, bevel: 0.45, bevelSegments: 3 });
    const axle = extrude({ outer: circle(1.05, 20) }, { y0: -3.1, y1: 3.1, bevel: 0.2 });
    // Neighbouring rollers are wider than the blade pitch, so they run on two concentric tracks.
    const tracks = [R - w2 / 2, R + w2 / 2] as const;
    const hang = (t: number, i: number): ReturnType<typeof xform> => { const a = (i / N) * TAU; return xform().rotateY(a).translate(tracks[i % 2], height(a - turn(t)), 0); };
    const instances: InstanceSet[] = [
      moving('tappets', blade, { ...metals.satinSteel, roughness: 0.2 }, N, (t, i) => { const a = (i / N) * TAU; return xform().rotateY(a).translate(R, height(a - turn(t)), 0); }),
      moving('tappet stems', stem, metals.polishedSteel, N, hang),
      moving('tappet forks', fork, metals.gold, N, hang),
      moving('rollers', roller, metals.polishedSteel, N, (t, i) => hang(t, i).translate(0, -reach, 0).rotateX((turn(t) * tracks[i % 2]) / rollerR).rotateZ(Math.PI / 2)),
      moving('roller axles', axle, metals.gold, N, (t, i) => hang(t, i).translate(0, -reach, 0).rotateZ(Math.PI / 2)),
    ];

    // Cam surface: the path of the roller centre, offset by the roller radius along its normal.
    const camTop = (track: number): Float32Array => {
      const pts: [number, number][] = [];
      const len = (TAU * track) / lobes;
      for (let i = -256; i <= 2304; i++) {
        const u = (i / 2048) * len, f = (x: number): number => lift((x / len) * wavelength);
        const s = (f(u + 1e-3) - f(u - 1e-3)) / 2e-3, l = Math.hypot(1, s);
        pts.push([(u + (rollerR * s) / l) / len, f(u) - rollerR / l]);
      }
      const out = new Float32Array(2048);
      let k = 0;
      for (let i = 0; i < out.length; i++) { const x = i / out.length; while (pts[k + 1][0] < x) k++; const f = (x - pts[k][0]) / (pts[k + 1][0] - pts[k][0]); out[i] = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f; }
      return out;
    };
    const profile = camTop(R), read = (x: number): number => { const f = (((x % 1) + 1) % 1) * profile.length, i = Math.floor(f); return profile[i % profile.length] + (profile[(i + 1) % profile.length] - profile[i % profile.length]) * (f - i); };
    const camBase = q.trough - reach - 15;
    const rows = q.crownRows, rowR = (k: number): number => R + w2 + 8 + 6 * k, gain = (k: number): number => Math.cos((Math.PI * (k + 1)) / (2 * (rows + 1))) ** 2;
    const crownOuter = rowR(Math.max(0, rows - 1)) + 4;
    const cam = sculptedRing(R - w2 + 1, crownOuter, camBase, (a, radius) => {
      const k = (radius - rowR(0)) / 6; // continues the wave outwards with each pin row's gain and lag
      const g = k <= -1 ? 1 : k < 0 ? 1 + (gain(0) - 1) * (k + 1) : gain(Math.min(rows - 1, k));
      return q.trough - reach + g * read((a * lobes) / TAU - Math.max(0, k + 1) * q.crownLag) - (k > -1 ? Math.min(1, k + 1) * 2 : 0);
    }, lobes * 48, 40);
    instances.push(moving('wave cam', cam, metals.turned('bronze cam', F0.bronze, 0.34), 1, (t) => xform().rotateY(turn(t))));

    const inlaid = Math.max(0, lobes - q.rubyBalls);
    const ball = (seat: number) => (t: number) => { const j = (seat + q.rubySeat) % lobes; const a = turn(t) + (j / lobes) * TAU; return xform().rotateY(a).translate(R, q.trough + r, 0).rotateX(-(R / r) * a + j * 0.7).scale(r); };
    if (inlaid) instances.push(moving('balls', UNIT_SPHERE, metals.inlaidBall, inlaid, (t, i) => ball(i + q.rubyBalls)(t)));
    if (q.rubyBalls) instances.push(moving('ruby balls', UNIT_SPHERE, metals.rubyBall, Math.min(lobes, q.rubyBalls), (t, i) => ball(i)(t)));

    if (rows > 0) {
      // Dark shafts under bright domes: each pin becomes one point of light, and the wave reads as a field of them.
      const shaft = lathe([[0, -26], [0.8, -26], [0.8, -1], [0, -1]], 14);
      const dome = Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * (Math.PI / 2); return [i === 8 ? 0 : 1.35 * Math.cos(a), -1.1 + 1.1 * Math.sin(a)] as const; });
      const head = lathe([[0, -2.6], [1.1, -2.6], [1.35, -2.3], ...dome], 22, 0.9);
      const per = lobes * q.crownPerLobe, half = ((q.window / 2) * Math.PI) / 180, centre = (q.windowAzimuth * Math.PI) / 180;
      const pins: { a: number; k: number }[] = [];
      for (let k = 0; k < rows; k++) for (let i = 0; i < per; i++) {
        const a = ((i + (k % 2) * 0.5) / per) * TAU;
        const off = Math.abs(((a - centre + Math.PI * 5) % TAU) - Math.PI);
        if (off > half + 0.012) pins.push({ a, k });
      }
      const g = Array.from({ length: rows }, (_, k) => gain(k));
      const stand = (t: number, i: number): ReturnType<typeof xform> => {
        const { a, k } = pins[i];
        return xform().rotateY(a).translate(rowR(k), q.trough - (k + 1) + 1 + g[k] * lift(R * (a - turn(t)) - (k + 1) * q.crownLag * wavelength), 0);
      };
      instances.push(moving('crown shafts', shaft, metals.darkSteel, pins.length, stand), moving('crown heads', head, metals.polishedSteel, pins.length, stand));
    }
    // The ball moves with its trough. It runs over one blade after another, at a height that never changes.
    const ballAngle = (t: number, i: number): number => turn(t) + ((i + q.rubySeat) / lobes) * TAU, under = (a: number): Vec3 => [Math.cos(a) * R, q.trough, -Math.sin(a) * R], pace = (TAU / context.duration) * R, rubies = Math.min(lobes, q.rubyBalls);
    const over = (from: number, to: number): Contact[] => Array.from({ length: to - from }, (_, n) => from + n).flatMap((i) => crossings((t) => (ballAngle(t, i) * N) / TAU - 0.5, context.duration).map((t) => ({ t, at: under(ballAngle(t, i)), speed: pace, part: i })));
    const events: EventsValue = { kind: 'events', streams: {
      rolling: { kind: 'sliding', title: 'Spheres roll', says: 'All spheres roll over the blades', parts: lobes, sample: (t, i) => ({ at: under(ballAngle(t, i)), speed: pace }) },
      steps: contacts('Spheres cross the blades', 'A sphere rolls onto the next blade', () => over(rubies, lobes)),
      ...(rubies ? { ruby: contacts('Ruby crosses the blades', 'The ruby rolls onto the next blade', () => over(0, rubies)) } : {}),
    } };
    return { outputs: { events, scene: { kind: 'scene', instances, lights: [] }, drive: { kind: 'motion', dynamic: true, sample: (t, out) => xform().rotateY(turn(t)).write(out) } } };
  },
});
