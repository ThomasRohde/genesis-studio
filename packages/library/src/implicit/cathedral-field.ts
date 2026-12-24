import { type Vec3 } from '@genesis/sdk';
import { COARSE, FOCUS, VAULT } from './cathedral.wgsl.ts';

export interface CathedralShape { readonly halfWidth: number; readonly spring: number; readonly apex: number; readonly lantern: number; readonly detail: number; readonly rib: number; readonly glassDepth: number }
export interface CathedralField { readonly stone: number; readonly trim: number; readonly glass: number; readonly rest: number }

/** The same field as the WGSL, for the processor. Tests and path checks read it; pictures never do. */
export function cathedralField(p: Vec3, s: CathedralShape): CathedralField {
  const { hypot, max, min, abs, floor, round, exp } = Math, clamp = (x: number): number => max(0, min(1, x));
  const lod = -Math.log(max(hypot(...p), 1e-5)) / Math.log(3), rise = s.apex - s.spring, c = (rise * rise - s.halfWidth ** 2) / (2 * s.halfWidth), radius = s.halfWidth + c;
  const arch = (u: number, y: number, k = 1): number => (y > s.spring * (k === 1 ? 1 : 0.92) ? hypot(u + c * k, y - s.spring * (k === 1 ? 1 : 0.92)) - radius * k : u - s.halfWidth * k);
  const tracery = (u: number, y: number): number => {
    const eye = hypot(u, y - s.spring - 0.155), light = abs(arch(abs(u - s.halfWidth * 0.5), y, 0.5));
    const ex = abs(u), ey = abs(y - s.spring - 0.155);
    return min(y > s.spring * 0.92 || u < 0.01 ? light : u, abs(eye - 0.052), abs(hypot(max(ex, ey) - 0.021, min(ex, ey)) - 0.0195) + 0.0035);
  };
  const first = Math.ceil(lod - Math.log(COARSE) / Math.log(3)), finest = lod + s.detail;
  let stone = -1e9, trim = 1e9, glass = 1e9, wall = -1e9, rest = 1e9, web = 1e9, shield = 1e9, plumb = -1e9, pier = 1e9;
  for (let k = first; k < finest; k++) {
    const pitch = 3 ** -k;
    if (stone > 0.3 * pitch) { stone -= 0.04 * pitch; rest = stone; break; }
    let ox = 0, oz = 0;
    for (let i = k; i < 0; i++) [ox, oz] = [1 - 3 * oz, 3 * ox - 1];
    const lx = (p[0] + FOCUS[0] - ox) / pitch, ly = p[1] / pitch, lz = (p[2] + FOCUS[2] - oz) / pitch;
    const x = abs(lx - round(lx)), y = ly - floor(ly), z = abs(lz - round(lz)), storey = floor(ly);
    const shrink = (1 - clamp(finest - k)) * s.halfWidth, grow = 1 - shrink / s.halfWidth, ax = arch(z, y) + shrink, az = arch(x, y) + shrink, rr = hypot(x, z), yl = 0.9 - s.lantern;
    const lantern = (y > yl ? hypot(rr, y - yl) - s.lantern : max(rr - s.lantern, s.spring - y)) + shrink, side = min(ax, az), hall = max(side, -y), coarse = wall / pitch;
    const rib = s.rib * (1 + 0.7 * exp(-(((y - s.spring) / 0.014) ** 2)) + 0.9 * exp(-y / 0.012)) * grow;
    const along = (q: number): number => abs(q - s.halfWidth - round((q - s.halfWidth) * 3) / 3), mz = along(z), mx = along(x);
    const cluster = (a: number, m: number): number => min(hypot(a + rib * 0.6, m) - rib, hypot(a + rib * 0.3, abs(m - 1.9 * s.rib)) - rib * 0.6);
    const crown = y - (s.spring + Math.sqrt(radius ** 2 - (s.lantern * 0.7071 + c) ** 2)), px = abs(x - 0.5 + s.glassDepth), pz = abs(z - 0.5 + s.glassDepth);
    const o1 = max(side - 0.034 * grow, -coarse - 0.012), o2 = max(side - 0.017 * grow, -coarse - 0.03), roll = 0.0085 * grow;
    let t = max(min(abs(ax) - 0.05, abs(az) - 0.05, px - 0.012, pz - 0.012, max(abs(crown), rr - s.lantern) - 0.02), coarse - 0.02);
    if (t < 0.02) {
    t = min(cluster(az, mz), cluster(ax, mx), hypot(arch((x + z) / 2, y) + shrink + rib * 0.5, abs(x - z) * 0.7071) - rib * 0.9);
    const m0 = max(x, z), m1 = min(x, z);
    const holes = min(rr - 0.019, hypot(m0 - 0.0499, m1 - 0.0207) - 0.0165, hypot(m0 - 0.077, m1) - 0.0075, hypot(m0 - 0.0545, m1 - 0.0545) - 0.0075);
    t = min(t, hypot(rr - s.lantern, crown) - rib * 1.15, max(abs(crown - 0.012) - 0.004, rr - s.lantern - 0.004, -holes) + shrink);
    glass = min(glass, max(max(abs(crown - 0.012) - 0.003, rr - s.lantern - 0.004, 0.021 - rr) + shrink, coarse - s.rib * 1.5) * pitch);
    const sill = y - s.spring;
    t = min(t, max(hypot(x - s.halfWidth, sill) - s.rib * 0.8, -ax - s.rib), max(hypot(z - s.halfWidth, sill) - s.rib * 0.8, -az - s.rib));
    t = max(t, coarse - s.rib * 1.5);
    if (k > first) t = min(t, hypot(side - 0.034 * grow, coarse) - roll, hypot(side - 0.017 * grow, coarse + 0.012) - roll, hypot(side, coarse + 0.03) - roll);
    const glazed = storey - 3 * floor(storey / 3) > 0.5, bed = max(max(coarse, plumb / pitch) + s.glassDepth * 0.8, -pier / pitch);
    const bar = (glazed ? 0.0065 : 0.0075) * grow, foot = glazed ? -1 : s.spring - y;
    t = min(t, max(min(max(hypot(max(tracery(z, y), foot), px) - bar, ax), max(hypot(max(tracery(x, y), foot), pz) - bar, az)), bed));
    if (glazed) glass = min(glass, min(max(ax, px - 0.004, bed), max(az, pz - 0.004, bed)) * pitch);
    else t = min(t, max(min(max(hypot(sill, px) - bar * 1.5, ax), max(hypot(sill, pz) - bar * 1.5, az)), bed));
    }
    t = max(t, 0.02 - shield / pitch, -pier / pitch);
    trim = min(trim, max(t, -y) * pitch * 0.9);
    const carved = min(-min(hall, lantern, max(1 - y, min(x, z) - s.halfWidth), max(min(o1, o2), -y)) * pitch, pier);
    stone = max(stone, carved);
    shield = min(shield, max(web, carved)); trim = min(trim, shield * 0.9);
    web = max(-side, side - 0.03, VAULT - y, -lantern, coarse) * pitch;
    wall = max(wall, -min(side, lantern) * pitch); plumb = max(plumb, (s.halfWidth - min(x, z)) * pitch); pier = min(pier, min(hypot(x - s.halfWidth, z - s.halfWidth) - 0.031, max(side - 0.030, -coarse - 0.030)) * pitch);
  }
  return { stone, trim, glass, rest };
}
export const cathedralDistance = (p: Vec3, s: CathedralShape): number => { const f = cathedralField(p, s); return Math.min(f.stone, f.trim, f.glass, f.rest); };
