import { createRandom, GenesisError, mix, saturate, smoothstep, type Random } from '@genesis/sdk';
import { fbm, gradientNoise, hash2 } from './noise.ts';

/**
 * The land of a small round world. Rain and time make it: uplift raises rock, rivers cut it down (stream power law, solved
 * implicitly after Braun & Willett 2013), and slopes that are too steep slide. Then the young volcano grows in the middle.
 * Everything runs on the processor, so tests, trees and the ray program all read the same numbers.
 *
 * Units: the world has radius `radius`, the sea stands at y = 0, and the volcano stands on the axis. Azimuth 0° is +X and
 * −90° is +Z, as for cameras. A wedge of the world is cut out, and its two faces show what lies below.
 */
export interface LandOptions {
  readonly seed: number;
  /** Cells along each side of the finished map. */
  readonly cells: number;
  readonly radius: number;
  readonly peak: number;
  readonly crater: number;
  /** Mean radius of the coast. */
  readonly coast: number;
  readonly seaDepth: number;
  /** Azimuths in degrees in which lava leaves the crater. */
  readonly flows: readonly number[];
  /** Angle in degrees of the piece that is cut out around +Z. */
  readonly wedge: number;
}
/** A place where lava reaches the sea, and when, in seconds after the eruption at a speed of 1 unit per second on flat land. */
export interface Entry { readonly x: number; readonly z: number; readonly at: number }

export interface Land {
  readonly options: LandOptions;
  readonly cells: number;
  /** The map covers −extent … extent in x and z. Sample (i, j) lies at the corner i, j of the grid. */
  readonly extent: number;
  readonly height: Float32Array<ArrayBuffer>;
  /** Nearness to the middle of a river: 1 in the middle, 0 at the bank, negative beyond, at least -1. */
  readonly river: Float32Array;
  /** Distance to the coast, positive on land. */
  readonly coast: Float32Array;
  /** When the front of the lava arrives, in units of travel. NEVER where it does not. */
  readonly lava: Float32Array;
  readonly entries: readonly Entry[];
  readonly heightAt: (x: number, z: number) => number;
  /** Distance to the cut, negative inside the piece that is gone. */
  readonly fromCut: (x: number, z: number) => number;
  readonly sample: (map: Float32Array, x: number, z: number) => number;
}
export const NEVER = 1e6;
const SQRT2 = Math.SQRT2;
const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];

/** Binary heap of cell numbers, ordered by a key that is stored beside them. */
class CellHeap {
  private readonly keys: Float64Array; private readonly ids: Int32Array; size = 0;
  constructor(capacity: number) { this.keys = new Float64Array(capacity + 1); this.ids = new Int32Array(capacity + 1); }
  push(id: number, key: number): void {
    const { keys, ids } = this; let i = this.size++;
    while (i > 0) { const up = (i - 1) >> 1; if (keys[up] <= key) break; keys[i] = keys[up]; ids[i] = ids[up]; i = up; }
    keys[i] = key; ids[i] = id;
  }
  pop(): number {
    const { keys, ids } = this, top = ids[0], n = --this.size, key = keys[n], id = ids[n]; let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= key) break;
      keys[i] = keys[c]; ids[i] = ids[c]; i = c;
    }
    keys[i] = key; ids[i] = id;
    return top;
  }
  get least(): number { return this.keys[0]; }
}

/**
 * Where water runs. Floods the land from the sea upwards (Barnes et al. 2014), so that no hollow traps a river, and lets
 * every cell drain to its steepest neighbour on the flooded surface. `chance` seeds a small disturbance of that choice, without
 * which valleys follow the eight directions of the grid. `order` lists land cells from the sea upwards.
 */
export function route(h: Float32Array, n: number, land: Uint8Array, chance = 0): { order: Int32Array; receiver: Int32Array; far: Float32Array; filled: Float32Array } {
  const total = n * n, filled = new Float32Array(total), done = new Uint8Array(total), heap = new CellHeap(total);
  let count = 0;
  for (let i = 0; i < total; i++) if (land[i]) count++;
  const order = new Int32Array(count), receiver = new Int32Array(total).fill(-1), far = new Float32Array(total).fill(1);
  for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) {
    const i = y * n + x;
    if (land[i]) continue;
    filled[i] = h[i]; done[i] = 1;
    for (let k = 0; k < 8; k++) if (land[i + DX[k] + DY[k] * n]) { filled[i] = 0; heap.push(i, 0); break; }
  }
  let at = 0;
  while (heap.size > 0) {
    const i = heap.pop();
    if (land[i]) order[at++] = i;
    for (let k = 0; k < 8; k++) {
      const j = i + DX[k] + DY[k] * n;
      if (done[j] || !land[j]) continue;
      done[j] = 1; filled[j] = Math.max(h[j], filled[i] + 1e-4); heap.push(j, filled[j]);
    }
  }
  for (let a = 0; a < at; a++) {
    const i = order[a]; let best = 0;
    for (let k = 0; k < 8; k++) {
      const j = i + DX[k] + DY[k] * n, d = k & 1 ? SQRT2 : 1, s = ((filled[i] - filled[j]) / d) * (chance ? 0.55 + 0.9 * (hash2(i, k, chance) / 4294967296) : 1);
      if (s > best) { best = s; receiver[i] = j; far[i] = d; }
    }
  }
  return { order: order.subarray(0, at), receiver, far, filled };
}

/** Area that drains through each cell, in cells. */
export function drain(n: number, r: ReturnType<typeof route>, rain?: Float32Array): Float32Array {
  const area = new Float32Array(n * n);
  for (const i of r.order) area[i] = rain ? rain[i] : 1;
  for (let a = r.order.length - 1; a >= 0; a--) { const i = r.order[a], j = r.receiver[i]; if (j >= 0) area[j] += area[i]; }
  return area;
}

interface Erosion { readonly steps: number; readonly dt: number; readonly k: number; readonly m: number; /** Steepest slope that stands. */ readonly repose: number; readonly creep: number; readonly uplift: Float32Array | null; readonly hardness: Float32Array }
function erode(h: Float32Array, n: number, cell: number, land: Uint8Array, e: Erosion): void {
  const soft = new Float32Array(n * n);
  for (let s = 0; s < e.steps; s++) {
    const r = route(h, n, land, s + 1), area = drain(n, r);
    for (const i of r.order) {
      const j = r.receiver[i]; if (j < 0) continue;
      const d = r.far[i] * cell, f = (e.k * e.hardness[i] * e.dt * (area[i] * cell * cell) ** e.m) / d, base = land[j] ? h[j] : Math.max(h[j], -0.2);
      const up = e.uplift ? e.uplift[i] * e.dt : 0;
      let z = (h[i] + up + f * base) / (1 + f);
      if (z < base) z = Math.min(h[i] + up, base + 1e-4); // a hollow keeps its water until its rim is cut
      h[i] = Math.min(z, base + e.repose * (0.8 + 0.4 * e.hardness[i]) * d);
    }
    if (e.creep > 0) {
      for (const i of r.order) soft[i] = h[i] + e.creep * (h[i - 1] + h[i + 1] + h[i - n] + h[i + n] - 4 * h[i]);
      for (const i of r.order) h[i] = soft[i];
    }
  }
}

/** Cubic B-spline-free resampling: Catmull-Rom, which keeps ridges sharp. */
function enlarge(src: Float32Array, n: number, m: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(m * m), k = (n - 1) / (m - 1), tmp = new Float32Array(m * n);
  const w = (f: number): [number, number, number, number] => [((-0.5 * f + 1) * f - 0.5) * f, (1.5 * f - 2.5) * f * f + 1, ((-1.5 * f + 2) * f + 0.5) * f, (0.5 * f - 0.5) * f * f];
  const c = (i: number): number => Math.min(n - 1, Math.max(0, i));
  for (let x = 0; x < m; x++) {
    const p = x * k, i = Math.min(n - 2, Math.floor(p)), [a, b, d, e] = w(p - i), i0 = c(i - 1), i1 = i, i2 = c(i + 1), i3 = c(i + 2);
    for (let y = 0; y < n; y++) { const o = y * n; tmp[y * m + x] = src[o + i0] * a + src[o + i1] * b + src[o + i2] * d + src[o + i3] * e; }
  }
  for (let y = 0; y < m; y++) {
    const p = y * k, i = Math.min(n - 2, Math.floor(p)), [a, b, d, e] = w(p - i), i0 = c(i - 1) * m, i1 = i * m, i2 = c(i + 1) * m, i3 = c(i + 2) * m;
    for (let x = 0; x < m; x++) out[y * m + x] = tmp[i0 + x] * a + tmp[i1 + x] * b + tmp[i2 + x] * d + tmp[i3 + x] * e;
  }
  return out;
}

/** Signed distance to the edge of a mask, by two sweeps in each direction. Good to a few percent. */
export function distanceTo(land: Uint8Array, n: number, cell: number): Float32Array {
  const a = new Float32Array(n * n), b = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) { a[i] = land[i] ? 1e9 : 0; b[i] = land[i] ? 0 : 1e9; }
  const S = cell, D = cell * 1.3507, T = cell * 0.9619;
  for (const f of [a, b]) {
    for (let y = 1; y < n - 1; y++) for (let x = 1; x < n - 1; x++) { const i = y * n + x; f[i] = Math.min(f[i], f[i - 1] + T, f[i - n] + T, f[i - n - 1] + D, f[i - n + 1] + D); }
    for (let y = n - 2; y > 0; y--) for (let x = n - 2; x > 0; x--) { const i = y * n + x; f[i] = Math.min(f[i], f[i + 1] + T, f[i + n] + T, f[i + n + 1] + D, f[i + n - 1] + D); }
  }
  for (let i = 0; i < a.length; i++) a[i] = land[i] ? Math.max(0, a[i] - S / 2) : -Math.max(0, b[i] - S / 2);
  return a;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Coast as a function of place, positive on land. It has a wide bay, two headlands and a few islets. */
function coastline(o: LandOptions, r: Random): (x: number, z: number) => number {
  const broad = fbm(r.stream('coast').seed, 4), fine = fbm(r.stream('shore').seed, 4), isles = gradientNoise(r.stream('isles').seed), bay = r.stream('bay').range(-2.75, -2.45), back = r.stream('back').range(1.1, 1.5);
  return (x, z) => {
    const d = Math.hypot(x, z), a = Math.atan2(-z, x), R = o.coast;
    const reach = R * (1 - 0.34 * Math.exp(-((wrap(a - bay) / 0.32) ** 2)) + 0.15 * Math.exp(-((wrap(a - bay - 0.62) / 0.2) ** 2)) + 0.1 * Math.exp(-((wrap(a - back) / 0.5) ** 2)));
    const main = reach - d + broad(x / 34, z / 34) * 17 + fine(x / 8, z / 8) * 2.6;
    const isle = (isles(x / 11 + 40, z / 11) - 0.5) * 26 + 9 * (broad(x / 47 + 9, z / 47) - 0.12) * 2 - Math.max(0, d - R - 21) * 1.2 - Math.max(0, R + 7 - d) * 1.2 + fine(x / 6, z / 6) * 2;
    return Math.max(main, isle);
  };
}

/** Travel of lava: cheap downhill, dear on the flat, out of the question uphill. Its tongues stay narrow because leaving a channel costs. */
function spread(h: Float32Array, n: number, cell: number, extent: number, o: LandOptions, r: Random): { arrival: Float32Array; entries: Entry[] } {
  const arrival = new Float32Array(n * n).fill(NEVER), rough = fbm(r.stream('lava').seed, 4), entries: Entry[] = [];
  const at = (x: number, z: number): number => Math.round((z + extent) / cell) * n + Math.round((x + extent) / cell);
  o.flows.forEach((deg, f) => {
    // The axis of the tongue is the way that the first melt finds. Then it widens around that axis.
    const a = (deg * Math.PI) / 180; let x = Math.cos(a) * o.crater * 1.05, z = -Math.sin(a) * o.crater * 1.05, vx = Math.cos(a), vz = -Math.sin(a), way = 0;
    const axis: { x: number; z: number; s: number; w: number }[] = [];
    const slope = (px: number, pz: number): [number, number] => { const e = cell * 3; const g = (u: number, v: number): number => h[at(u, v)]; return [(g(px + e, pz) - g(px - e, pz)) / (2 * e), (g(px, pz + e) - g(px, pz - e)) / (2 * e)]; };
    let under = 0, met = false;
    for (let s = 0; s < 4000 && under < 5; s++) {
      if (Math.hypot(x, z) > o.radius * 0.93) break;
      const y = h[at(x, z)];
      if (y < 0 && !met) { met = true; entries.push({ x, z, at: way }); }
      const [gx, gz] = slope(x, z), g = Math.hypot(gx, gz), out = Math.hypot(x, z) || 1, step = cell * 0.7;
      // Momentum and a pull outwards carry it through small hollows.
      vx = vx * 0.86 - gx * 0.22 + (x / out) * 0.028; vz = vz * 0.86 - gz * 0.22 + (z / out) * 0.028;
      const l = Math.hypot(vx, vz) || 1; vx /= l; vz /= l;
      axis.push({ x, z, s: way, w: (1.05 + 0.014 * way + 1.3 * Math.exp(-((y - 1) ** 2) / 14)) * (1 + 0.35 * rough(way / 7, f * 9.1)) });
      x += vx * step; z += vz * step; way += step / (0.45 + 1.6 * Math.min(1.2, g));
      if (y < -0.4) under += step;
    }
    for (const q of axis) {
      const m = Math.ceil((q.w * 1.5) / cell), cx = Math.round((q.x + extent) / cell), cz = Math.round((q.z + extent) / cell);
      for (let v = -m; v <= m; v++) for (let u = -m; u <= m; u++) {
        const i = (cz + v) * n + cx + u, px = (cx + u) * cell - extent, pz = (cz + v) * cell - extent, d = Math.hypot(px - q.x, pz - q.z);
        const w = q.w * (1 + 0.45 * rough(px / 2.6, pz / 2.6));
        if (d > w || i < 0 || i >= arrival.length) continue;
        arrival[i] = Math.min(arrival[i], q.s + (d / w) ** 2 * 2.2 + d * 0.5);
      }
    }
  });
  return { arrival, entries };
}

export function growLand(o: LandOptions): Land {
  if (!(o.coast + 12 < o.radius)) throw new GenesisError({ severity: 'error', code: 'world.coast', message: `a coast at ${o.coast} leaves no sea in a world of radius ${o.radius}`, path: 'params.coast', hint: `use at most ${o.radius - 13}` });
  if (!(o.crater * 3 < o.coast)) throw new GenesisError({ severity: 'error', code: 'world.crater', message: `a crater of radius ${o.crater} does not fit an island of ${o.coast}`, path: 'params.crater', hint: `use at most ${(o.coast / 3).toFixed(1)}` });
  const r = createRandom(o.seed), extent = o.radius * 1.04, shore = coastline(o, r);
  const grid = (n: number): { cell: number; each: (f: (x: number, z: number, i: number) => void) => void } => { const cell = (2 * extent) / (n - 1); return { cell, each: (f) => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f(i * cell - extent, j * cell - extent, j * n + i); } }; };

  // Old land: a crescent of worn mountains around the middle. It drains to the sea in valleys.
  const n2 = Math.min(768, Math.round(o.cells / 2)), n1 = Math.round(n2 * 0.42), g1 = grid(n1), land1 = new Uint8Array(n1 * n1), uplift = new Float32Array(n1 * n1), hard1 = new Float32Array(n1 * n1); let h = new Float32Array(n1 * n1);
  const lift = fbm(r.stream('uplift').seed, 4), rock = fbm(r.stream('rock').seed, 4), rough = fbm(r.stream('rough').seed, 5), warp = fbm(r.stream('warp').seed, 3), ridge = r.stream('ridge').range(1.35, 1.75);
  g1.each((x, z, i) => {
    const c = shore(x, z), d = Math.hypot(x, z), a = Math.atan2(-z, x);
    land1[i] = c > 0 ? 1 : 0;
    const crescent = Math.exp(-(((d - o.coast * 0.56 - 6 * warp(x / 30, z / 30)) / (o.coast * 0.24)) ** 2)) * (0.08 + 0.92 * Math.exp(-((wrap(a - ridge) / 1.05) ** 2)) + 0.3 * Math.exp(-((wrap(a + 1.75) / 0.55) ** 2)));
    uplift[i] = Math.max(0.03, 0.07 + 1.1 * crescent + 0.3 * Math.exp(-((d / (o.coast * 0.3)) ** 2)) + 0.3 * lift(x / 24, z / 24)) * smoothstep(-1, 16, c);
    hard1[i] = Math.exp(1.1 * rock(x / 13, z / 13) + 0.5 * rock(x / 3 + 90, z / 3));
    h[i] = c > 0 ? 0.3 + 0.35 * rough(x / 5, z / 5) + c * 0.02 : -0.3;
  });
  erode(h, n1, g1.cell, land1, { steps: 46, dt: 1, k: 0.2,  m: 0.46, repose: 0.95, creep: 0.03, uplift, hardness: hard1 });
  let top = 0; g1.each((_x, _z, i) => { if (h[i] > top) top = h[i]; });
  const old = (o.peak * 0.56) / Math.max(top, 1e-6);
  for (let i = 0; i < h.length; i++) if (land1[i]) h[i] = Math.max(0.02, h[i] * old);

  // Finer rain on the same mountains, and the young volcano, which is hardly worn yet.
  const g2 = grid(n2), land2 = new Uint8Array(n2 * n2), hard2 = new Float32Array(n2 * n2), cone = o.coast * 0.42, gully = fbm(r.stream('gully').seed, 3);
  const mountain = (d: number): number => o.peak * (1.02 * Math.max(0, 1 - Math.max(0, d - o.crater) / (o.coast * 0.7)) ** 1.55 - 0.05 * smoothstep(0, o.coast * 0.7, d));
  h = enlarge(h, n1, n2);
  g2.each((x, z, i) => {
    const c = shore(x, z), d = Math.hypot(x, z), a = Math.atan2(-z, x);
    land2[i] = c > 0 ? 1 : 0;
    if (!land2[i]) { h[i] = -0.3; return; }
    const spokes = Math.abs(gully(Math.cos(a) * 5.5, Math.sin(a) * 5.5 + d * 0.012)) * 3.4 * smoothstep(o.crater, o.crater * 3.2, d);
    const young = mountain(d) - spokes + rough(x / 7, z / 7) * 1.1 * smoothstep(o.crater, o.crater * 2, d);
    const k = 3.2, q = saturate(0.5 + (0.5 * (young - h[i])) / k);       // the two grow into each other
    h[i] = Math.max(0.03, mix(h[i], young, q) + k * q * (1 - q) + 0.45 * rough(x / 3.1, z / 3.1) * smoothstep(0, 6, c));
    hard2[i] = Math.exp(0.9 * rock(x / 9, z / 9) + 0.6 * rock(x / 2 + 30, z / 2)) * mix(1, 0.4, smoothstep(cone * 0.9, o.crater * 1.5, d));
  });
  erode(h, n2, g2.cell, land2, { steps: 7, dt: 1, k: 0.05, m: 0.45, repose: 1.05, creep: 0.05, uplift: null, hardness: hard2 });

  // The crater, the sea bed, and beaches where the coast is flat.
  const far = distanceTo(land2, n2, g2.cell), bed = fbm(r.stream('bed').seed, 5), reef = gradientNoise(r.stream('reef').seed);
  g2.each((x, z, i) => {
    const d = Math.hypot(x, z), c = far[i];
    if (land2[i]) {
      if (d < o.crater * 3) {
        const a = Math.atan2(-z, x), notch = o.flows.reduce((v, deg, k) => v + (k ? 0.9 : 1.7) * Math.exp(-((wrap(a - (deg * Math.PI) / 180) / 0.42) ** 2)), 0), lip = o.peak * 0.93 - notch + 1.1 * rough(x / 3.2, z / 3.2), bowl = lip - o.peak * 0.13 * (1 - (d / o.crater) ** 2) ** 0.8;
        // Rain has worn the summit down. The last eruptions built the rim up again: steep near the top, and level with the old flank further out.
        const out = d - o.crater, flank = lip - 1.32 * out + 0.018 * out * out + 0.5 * rough(Math.cos(a) * 9, Math.sin(a) * 9 + 40) * smoothstep(0, 3, out);
        h[i] = d < o.crater ? bowl : Math.max(h[i], flank);
      }
      const flat = smoothstep(4.2, 0.4, h[i]) * smoothstep(3.6, 0, c);     // waves have planed the lowest land
      h[i] = mix(h[i], Math.max(0.02, Math.min(h[i], c * 0.2 + 0.03)), flat * smoothstep(-0.25, 0.3, rock(x / 16 + 7, z / 16)));
    } else {
      const s = -c, shelf = -0.10 - s * 0.24 - 0.35 * smoothstep(0, 3, s) * (1 + bed(x / 7, z / 7));
      const deep = -o.seaDepth * (1 + 0.32 * bed(x / 26, z / 26)), y = mix(shelf, deep, smoothstep(5, 21, s + 5 * bed(x / 17, z / 17)));
      const coral = smoothstep(0.12, 0.5, reef(x / 6, z / 6)) * smoothstep(4, 7, s) * smoothstep(13, 9, s);
      h[i] = mix(Math.min(y, -0.05), -0.55, coral * 0.75) + 0.12 * bed(x / 2.2, z / 2.2) * smoothstep(1, 5, s);
    }
  });

  // Rivers cut their beds. The bigger the catchment, the wider and deeper the bed.
  const rain = new Float32Array(n2 * n2); g2.each((x, z, i) => { rain[i] = Math.hypot(x, z) < o.crater * 1.9 ? 0 : 1; }); // the crater keeps its rain
  const flow2 = drain(n2, route(h, n2, land2), rain);
  const carve = new Float32Array(n2 * n2), near = new Float32Array(n2 * n2).fill(-1);
  g2.each((_x, _z, i) => {
    const area = flow2[i] * g2.cell * g2.cell;
    if (!land2[i] || area < 22) return;
    const w = Math.min(0.9, 0.032 * Math.sqrt(area)), m = Math.ceil((w * 2.2) / g2.cell), deep = Math.min(0.75, 0.028 * Math.sqrt(area));
    for (let v = -m; v <= m; v++) for (let u = -m; u <= m; u++) { const j = i + v * n2 + u, d = (Math.hypot(u, v) * g2.cell) / w; if (land2[j] && d < 2.2) { carve[j] = Math.max(carve[j], deep * Math.exp(-d * d * 0.9)); near[j] = Math.max(near[j], 1 - d); } }
  });
  for (let i = 0; i < h.length; i++) if (land2[i] && carve[i] > 0) h[i] = Math.max(0.012, h[i] - carve[i]);

  // The finished map, with the detail that erosion on a coarse grid cannot give.
  const n = o.cells, g = grid(n), height = enlarge(h, n2, n), land = new Uint8Array(n * n), crag = fbm(r.stream('crag').seed, 3);
  g.each((x, z, i) => {
    const y = height[i];
    if (y > 0.25) height[i] = y + crag(x / 1.1, z / 1.1) * Math.min(0.34, 0.012 + 0.03 * y);
    land[i] = height[i] > 0 ? 1 : 0;
  });
  const { arrival, entries } = spread(height, n, g.cell, extent, o, r);
  // Older tongues have already raised the ground where the new one will run.
  for (let i = 0; i < arrival.length; i++) if (arrival[i] < NEVER) height[i] += 0.16;
  const coast = distanceTo(land, n, g.cell);
  const ws = Math.sin((o.wedge * Math.PI) / 360), wc = Math.cos((o.wedge * Math.PI) / 360);
  const sample = (map: Float32Array, x: number, z: number): number => {
    const u = Math.min(n - 1.001, Math.max(0, (x + extent) / g.cell)), v = Math.min(n - 1.001, Math.max(0, (z + extent) / g.cell)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * n + i;
    return (map[k] * (1 - a) + map[k + 1] * a) * (1 - b) + (map[k + n] * (1 - a) + map[k + n + 1] * a) * b;
  };
  return { options: o, cells: n, extent, height, river: enlarge(near, n2, n), coast, lava: arrival, entries, sample, heightAt: (x, z) => sample(height, x, z), fromCut: (x, z) => -Math.min(z * ws - x * wc, z * ws + x * wc) };
}
