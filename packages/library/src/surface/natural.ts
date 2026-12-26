import type { FourNumbers, Material, SurfaceProgram } from '@genesis/sdk';

/**
 * Finishes for the things of a home and of nature. They live in the room of the object, so a body looks cut from one piece
 * and needs no layout. `a.x` is always how many units of the object make one millimetre. Detail that is finer than a pixel
 * fades into its mean, so nothing flickers in motion.
 */

/** Smooth noise with its slope: xyz is the slope and w the value, 0 to 1. The hash works on whole numbers, so every card draws the same. */
export const solidNoise = (id: string): string => /* wgsl */ `
fn ${id}_h(p: vec3i) -> f32 {
  var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u) ^ (bitcast<u32>(p.z) * 0xcb1ab31fu);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u;
  return f32(h >> 8u) / 16777216.0;
}
fn ${id}_n(p: vec3f) -> vec4f {
  let c = vec3i(floor(p)); let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = ${id}_h(c); let b = ${id}_h(c + vec3i(1, 0, 0)); let d = ${id}_h(c + vec3i(0, 1, 0)); let e = ${id}_h(c + vec3i(1, 1, 0));
  let g = ${id}_h(c + vec3i(0, 0, 1)); let h = ${id}_h(c + vec3i(1, 0, 1)); let i = ${id}_h(c + vec3i(0, 1, 1)); let j = ${id}_h(c + vec3i(1, 1, 1));
  let k1 = b - a; let k2 = d - a; let k3 = g - a; let k4 = a - b - d + e; let k5 = a - d - g + i; let k6 = a - b - g + h; let k7 = -a + b + d - e + g - h - i + j;
  return vec4f(du * vec3f(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y),
    a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z);
}
/** 1 while a detail of this size can be seen, 0 when it is smaller than a pixel. */
fn ${id}_see(size: f32, pixel: f32) -> f32 { return 1.0 - smoothstep(0.3, 0.9, pixel / size); }
/** Round specks, at most one in each cell and wholly inside it: how much of one covers the point, 0 to 1. The share says how many cells hold one. */
fn ${id}_dot(p: vec3f, share: f32, pixel: f32) -> f32 {
  let c = vec3i(floor(p)); let h = ${id}_h(c + 401); if (h > share) { return 0.0; }
  let r = 0.10 + 0.30 * ${id}_h(c + 503) * ${id}_h(c + 509); let m = r + (1.0 - 2.0 * r) * vec3f(${id}_h(c + 601), ${id}_h(c + 607), ${id}_h(c + 613));
  return (1.0 - smoothstep(r * 0.75, r + pixel, length(fract(p) - m))) * ${id}_see(r * 2.0, pixel);
}
/** Tilts the surface by the slope of a height, both in the same units. */
fn ${id}_tilt(s: ptr<function, Surface>, g: vec3f) { let n = (*s).shade_n; (*s).shade_n = normalize(n - (g - n * dot(g, n))); }`;

/**
 * Wood with year rings, fibres and pores, cut from a trunk whose axis lies beside the piece. So ends show arcs and faces show flames.
 * a = [units per mm, ring width in mm, contrast, direction of the grain: 0 x, 1 y, 2 z], b = [colour of the late wood, pores 0 to 1].
 */
export const WOOD: SurfaceProgram = { id: 'fin_wood', wgsl: /* wgsl */ `${solidNoise('fin_wood')}
fn fin_wood(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  var q = (*s).p / a.x; let pixel = (*s).footprint / a.x;
  if (a.w > 1.5) { q = q.zxy; } else if (a.w > 0.5) { q = q.yzx; }
  let own = floor((*s).seed * 512.0); q += vec3f(own * 137.0, 0.0, 0.0);
  let sway = fin_wood_n(vec3f(q.x * 0.0045, q.yz * 0.009)); let sway2 = fin_wood_n(vec3f(q.x * 0.013 + 40.0, q.yz * 0.03));
  let heart = vec2f(-46.0 - 40.0 * fract(own * 0.377), 22.0 - 50.0 * fract(own * 0.713));
  let sway3 = fin_wood_n(vec3f(q.x * 0.03 + 90.0, q.yz * 0.11));
  let away = q.yz - heart + (vec2f(sway.w, sway.x * 0.4 + 0.5) - 0.5) * 34.0 + (sway2.w - 0.5) * 9.0 + (sway3.w - 0.5) * 1.6;
  var r = length(away) / a.y; r += (fin_wood_n(vec3f(3.0, r * 0.31, 5.0 + own)).w - 0.5) * 2.6; let year = floor(r); let f = r - year;
  let wide = fin_wood_h(vec3i(i32(year), 7, i32(own)));
  // Early wood grows pale and wide, late wood dark and narrow, and winter ends it at once.
  let e = max(pixel / a.y, 0.03);
  let late = smoothstep(0.35 + 0.3 * wide, 0.93, f) * (1.0 - smoothstep(1.0 - e, 1.0, f));
  let see = fin_wood_see(a.y, pixel);
  let fibre = fin_wood_n(vec3f(q.x * 0.035, q.yz * 2.6)); let fine = fin_wood_n(vec3f(q.x * 0.12 + 9.0, q.yz * 7.0));
  let fs = fin_wood_see(0.4, pixel); let gs = fin_wood_see(0.15, pixel);
  let cloud = fin_wood_n(vec3f(q.x * 0.006 + 5.0, q.yz * 0.022)).w;
  let tone = mix(0.24, late * (0.30 + 0.75 * wide) + 0.10, see) * a.z + (fibre.w - 0.5) * 0.62 * a.z * fs + (fine.w - 0.5) * 0.42 * a.z * gs + (cloud - 0.5) * 0.35 * a.z;
  var c = mix((*s).base, b.xyz, clamp(tone, 0.0, 1.0));
  // Pores are short open vessels along the grain, most of them in the early wood.
  let hole = fin_wood_n(vec3f(q.x * 0.16 + 70.0, q.yz * 4.2)); let pore = smoothstep(0.66, 0.78, hole.w) * b.w * (1.0 - 0.6 * late) * fs;
  c *= 1.0 - 0.55 * pore;
  (*s).base = c;
  (*s).roughness = clamp((*s).roughness * (1.0 + 0.25 * (fibre.w - 0.5) * fs - 0.12 * late * see) + 0.2 * pore, 0.03, 1.0);
  var along = vec3f(1.0, 0.0, 0.0); var g = vec3f(0.0, fibre.yz * 0.02 * fs + fine.yz * 0.012 * gs - hole.yz * 0.10 * pore);
  if (a.w > 1.5) { along = along.yzx; g = g.yzx; } else if (a.w > 0.5) { along = along.zxy; g = g.zxy; }
  (*s).tangent = along; fin_wood_tilt(s, g);
}` };

/** Matt sheet with fibres and a soft cloudiness. a = [units per mm, strength of the relief, flecks 0 to 1, cloudiness], b = [colour of the flecks, _]. */
export const PAPER: SurfaceProgram = { id: 'fin_paper', wgsl: /* wgsl */ `${solidNoise('fin_paper')}
fn fin_paper(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x + floor((*s).seed * 512.0) * 31.0; let pixel = (*s).footprint / a.x;
  var g = vec3f(0.0); var v = 0.0;
  // Fibres lie in all directions, so three stretched layers are turned against each other.
  for (var i = 0; i < 3; i++) {
    let t = f32(i) * 1.13 + 0.3; let c = cos(t); let k = sin(t);
    let m = mat3x3f(vec3f(c, k * 0.6, k * 0.8), vec3f(-k, c * 0.6, c * 0.8), vec3f(0.0, -0.8, 0.6));
    let n = fin_paper_n((m * q) * vec3f(0.55, 3.2, 3.2) + f32(i) * 17.0);
    g += (n.xyz * vec3f(0.55, 3.2, 3.2)) * m; v += n.w / 3.0;
  }
  let see = fin_paper_see(0.35, pixel); let tooth = fin_paper_n(q * 1.1 + 3.0); let cloud = fin_paper_n(q * 0.07).w * 0.6 + fin_paper_n(q * 0.23 + 8.0).w * 0.4;
  (*s).base *= 1.0 + (v - 0.5) * 0.10 * see + (cloud - 0.5) * a.w;
  let turned = mat3x3f(vec3f(0.36, 0.48, -0.8), vec3f(-0.8, 0.6, 0.0), vec3f(0.48, 0.64, 0.6)) * q;
  let dark = max(fin_paper_dot(turned * vec3f(0.55, 1.3, 1.3), 0.22, pixel), fin_paper_dot(turned.zxy * vec3f(1.1, 2.9, 2.9) + 9.0, 0.3, pixel * 2.0) * 0.7) * a.z;
  (*s).base = mix((*s).base, b.xyz, dark * 0.7);
  fin_paper_tilt(s, (g * 0.013 * see + tooth.xyz * 0.05 * fin_paper_see(0.9, pixel)) * a.y);
}` };

/**
 * Woven threads. The weave lies on whichever of the three planes the surface faces most.
 * a = [units per mm, thread width in mm, 0 linen to 1 twill, unevenness of the threads], b = [colour of the crossing threads, _].
 */
export const WEAVE: SurfaceProgram = { id: 'fin_weave', wgsl: /* wgsl */ `${solidNoise('fin_weave')}
fn fin_weave(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x; let pixel = (*s).footprint / a.x; let m = abs((*s).n); let own = i32((*s).seed * 512.0);
  var side = 0; if (m.y >= m.x && m.y >= m.z) { side = 1; } else if (m.z > m.x) { side = 2; }
  var uv = q.zy; if (side == 1) { uv = q.xz; } else if (side == 2) { uv = q.xy; }
  // Threads wander a little, as in cloth that lived.
  let w1 = fin_weave_n(vec3f(uv * 0.05, 3.0)); let w2 = fin_weave_n(vec3f(uv * 0.05, 9.0));
  let t = (uv + (vec2f(w1.w, w2.w) - 0.5) * 2.2 * a.w) / a.y; let c = floor(t); let f = t - c - 0.5; let i = vec2i(c);
  let plain = ((i.x + i.y) & 1) == 0; let twill = (((i.x + i.y) % 4 + 4) % 4) < 3;
  let warp = select(plain, twill, a.z > 0.5); // the thread along v is on top
  let across = select(f.y, f.x, warp); let along = select(f.x, f.y, warp);
  let number = select(i.y, i.x, warp); let place = select(c.x + 0.5 + f.x, c.y + 0.5 + f.y, warp);
  let slub = fin_weave_n(vec3f(place * 0.22, f32(number) * 7.3, select(2.0, 11.0, warp))).w; let tone = fin_weave_h(vec3i(number, select(1, 2, warp), own));
  let see = fin_weave_see(a.y * 1.4, pixel); let colour = select(b.xyz, (*s).base, warp); let mean = mix(b.xyz, (*s).base, select(0.5, 0.75, a.z > 0.5));
  let deep = 1.0 - 0.55 * smoothstep(0.28, 0.5, abs(across)) - 0.25 * smoothstep(0.25, 0.5, abs(along));
  let ply = 0.5 + 0.5 * sin((place * 3.2 + across * 2.2) * 6.2831853); let fine = fin_weave_see(a.y * 0.3, pixel);
  (*s).base = mix(mean * 0.80, colour * deep * (1.0 + (tone - 0.5) * 0.28 * a.w + (slub - 0.5) * 0.4 * a.w) * (1.0 - 0.16 * ply * fine), see);
  let slope = vec2f(across * 2.1, along * 0.9) * see + vec2f(0.0, cos((place * 3.2 + across * 2.2) * 6.2831853) * 0.18) * fine;
  let d = -vec2f(select(slope.y, slope.x, warp), select(slope.x, slope.y, warp));
  var g = vec3f(0.0, d.y, d.x); if (side == 1) { g = vec3f(d.x, 0.0, d.y); } else if (side == 2) { g = vec3f(d, 0.0); }
  fin_weave_tilt(s, g * 0.75); (*s).roughness = 0.9;
}` };

/** Polished marble. a = [units per mm, size of the clouds in mm, width of the veins, strength], b = [colour of the veins, _]. */
export const MARBLE: SurfaceProgram = { id: 'fin_marble', wgsl: /* wgsl */ `${solidNoise('fin_marble')}
fn fin_marble_f(p: vec3f, first: f32) -> f32 { var v = 0.0; var w = 0.5; var q = p; for (var i = 0; i < 4; i++) { v += (fin_marble_n(q).w - 0.5) * w * mix(1.0, first, f32(i == 0)); q = vec3f(q.y * 1.6 + q.x * 1.2, q.x * -1.6 + q.y * 1.2, q.z * 2.0) + 11.0; w *= 0.5; } return v; }
fn fin_marble(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / (a.x * a.y) + floor((*s).seed * 512.0) * 3.7; let pixel = (*s).footprint / (a.x * a.y);
  let bend = vec3f(fin_marble_f(q * 0.9, 1.0), fin_marble_f(q * 0.9 + 21.0, 1.0), fin_marble_f(q * 0.9 + 43.0, 1.0));
  let e = q + bend * 2.1; let slant = vec3f(0.62, 0.38, -0.69);
  let line = abs(fin_marble_f(vec3f(dot(e, slant) * 1.15, dot(e, slant.yzx) * 0.42, e.z * 0.42), 1.5)); let thin = abs(fin_marble_f(e * 1.9 + 70.0, 1.4));
  let w = a.z * (0.4 + 1.3 * fin_marble_n(q * 1.3 + 5.0).w);
  let vein = exp(-line / (0.034 * w + pixel)) * 0.034 * w / (0.034 * w + pixel); let hair = exp(-thin / (0.008 * w + pixel)) * 0.008 * w / (0.008 * w + pixel);
  let fog = smoothstep(-0.12, 0.26, bend.x) * 0.24 + smoothstep(0.10, 0.0, line) * 0.22;
  let k = clamp((vein * 1.0 + hair * 0.6 + fog) * a.w, 0.0, 1.0);
  (*s).base = mix((*s).base, b.xyz, k);
}` };

/** Speckled hard stone of three kinds of crystal. a = [units per mm, size of the crystals in mm, dark share, _], b = [colour of the second crystal, _]. */
export const GRANITE: SurfaceProgram = { id: 'fin_granite', wgsl: /* wgsl */ `${solidNoise('fin_granite')}
fn fin_granite(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / (a.x * a.y) + floor((*s).seed * 512.0) * 3.7; let pixel = (*s).footprint / (a.x * a.y);
  let w = q + (vec3f(fin_granite_n(q * 2.3).w, fin_granite_n(q * 2.3 + 19.0).w, fin_granite_n(q * 2.3 + 37.0).w) - 0.5) * 0.7; let c = vec3i(floor(w)); let f = fract(w);
  var near = 9.0; var id = vec3i(0);
  for (var x = -1; x <= 1; x++) { for (var y = -1; y <= 1; y++) { for (var z = -1; z <= 1; z++) {
    let o = vec3i(x, y, z); let k = c + o; let h = vec3f(fin_granite_h(k), fin_granite_h(k + 57), fin_granite_h(k + 113));
    let d = vec3f(o) + h - f; let l = dot(d, d) * (0.7 + 0.6 * h.x); if (l < near) { near = l; id = k; }
  } } }
  let pick = fin_granite_h(id + 211); let shade = fin_granite_h(id + 307); let dark = vec3f(0.018, 0.017, 0.018);
  let grain = select(select((*s).base, b.xyz, pick < 0.45) * (0.72 + 0.5 * shade), dark, pick > 1.0 - a.z);
  let mean = mix(mix((*s).base, b.xyz, 0.45 / (1.0 - a.z)) * 0.97, dark, a.z); let see = fin_granite_see(1.0, pixel);
  (*s).base = mix(mean, grain, see); (*s).roughness *= 1.0 + (shade - 0.5) * 0.3 * see;
}` };

/**
 * Broken or worn stone, sandstone, fired clay, concrete and plaster. a = [units per mm, size of the largest bumps in mm, height of
 * the relief, layers 0 to 1], b = [second colour, grit 0 to 1].
 */
export const ROUGH: SurfaceProgram = { id: 'fin_rough', wgsl: /* wgsl */ `${solidNoise('fin_rough')}
fn fin_rough(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x + floor((*s).seed * 512.0) * 31.0; let pixel = (*s).footprint / a.x;
  var g = vec3f(0.0); var v = 0.0; var w = 0.5; var f = 1.0 / a.y; var r = q;
  for (var i = 0; i < 6; i++) {
    let see = fin_rough_see(0.7 / f, pixel); if (see <= 0.0) { break; }
    let n = fin_rough_n(r * f + f32(i) * 13.0); g += n.xyz * w * see; v += (n.w - 0.5) * w * see; w *= 0.62; f *= 2.1;
  }
  let bed = dot(q, vec3f(0.30, 0.90, 0.32)) / (a.y * 0.42) + (fin_rough_n(q / a.y * 0.3).w - 0.5) * 3.0; let band = fin_rough_n(vec3f(1.0, bed, 4.0)); let fine = fin_rough_n(vec3f(2.0, bed * 5.0, 8.0)).w;
  let mixed = clamp(0.5 + v * 1.1 + ((band.w - 0.5) * 1.6 + (fine - 0.5) * 0.5) * a.w, 0.0, 1.0);
  let sand = fin_rough_n(q * 1.9 + 71.0); let gs = fin_rough_see(0.5, pixel) * b.w; let pit = fin_rough_dot(q * 0.32 + 5.0, 0.35 * b.w, pixel * 0.32) + fin_rough_dot(q * 0.9 + 25.0, 0.30 * b.w, pixel * 0.9);
  (*s).base = mix((*s).base, b.xyz, smoothstep(0.25, 0.85, mixed)) * (1.0 + (sand.w - 0.5) * 0.7 * gs) * (1.0 + v * min(a.z * 1.8, 0.8)) * (1.0 - 0.45 * min(pit, 1.0) * (1.0 - a.w));
  fin_rough_tilt(s, g * a.z + sand.xyz * 0.34 * gs + vec3f(0.30, 0.90, 0.32) * band.y * a.w * a.z * 0.9);
}` };

/** Hand-thrown pottery under its glaze. a = [units per mm, specks 0 to 1, height of the marks of the fingers, thin glaze on edges 0 to 1], b = [colour of specks and thin places, _]. */
export const GLAZE: SurfaceProgram = { id: 'fin_pottery', wgsl: /* wgsl */ `${solidNoise('fin_pottery')}
fn fin_pottery(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let own = floor((*s).seed * 512.0); let q = (*s).p / a.x + own * 31.0; let pixel = (*s).footprint / a.x;
  let wave = fin_pottery_n(q * 0.05); let turn = q.y * 1.15 + wave.w * 3.0; let ring = sin(turn) * 0.6 + sin(turn * 0.43 + 1.0) * 0.4;
  let up = vec3f(0.0, (cos(turn) * 0.69 + cos(turn * 0.43 + 1.0) * 0.2) * 0.075 * a.z * fin_pottery_see(4.0, pixel), 0.0);
  let cloud = fin_pottery_n(q * 0.11 + 7.0).w; let turned = mat3x3f(vec3f(0.36, 0.48, -0.8), vec3f(-0.8, 0.6, 0.0), vec3f(0.48, 0.64, 0.6)) * q;
  let speck = max(fin_pottery_dot(turned * 0.24, 0.45 * a.y, pixel * 0.24), max(fin_pottery_dot(turned.zxy * 0.6 + 9.0, 0.35 * a.y, pixel * 0.6), fin_pottery_dot(turned.yzx * 1.4 + 29.0, 0.22 * a.y, pixel * 1.4) * 0.7));
  let bare = clamp(ring * 0.5 * a.w * a.z + (cloud - 0.5) * 0.7 * a.w, 0.0, 1.0);
  (*s).base = mix((*s).base * (0.93 + 0.14 * cloud), b.xyz, clamp(speck * 0.8 + bare * 0.6, 0.0, 1.0));
  fin_pottery_tilt(s, up * max(0.0, 1.0 - abs((*s).n.y) * 1.2) + wave.xyz * 0.012);
}` };

/**
 * A leaf that lies in the xz plane: its stalk ends at the origin and the middle rib runs along +x.
 * a = [units per mm, length of the leaf in units, pairs of side veins, autumn 0 to 1], b = [autumn colour, _].
 */
export const LEAF: SurfaceProgram = { id: 'fin_leaf', wgsl: /* wgsl */ `${solidNoise('fin_leaf')}
fn fin_leaf(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let own = floor((*s).seed * 512.0); let u = (*s).p.x / a.y; let v = (*s).p.z / a.y; let pixel = (*s).footprint / a.y; let m = abs(v);
  let rib = 0.011 * (1.15 - u); let middle = 1.0 - smoothstep(rib, rib + 0.006 + pixel, m);
  // Side veins leave the rib and bend towards the tip.
  let t = (u - m * 0.95 + m * m * 0.9) * a.z; let f = fract(t + select(0.0, 0.5, v > 0.0)) - 0.5; let see = fin_leaf_see(0.35 / a.z, pixel);
  let vein = (1.0 - smoothstep(0.03, 0.08 + pixel * a.z * 1.5, abs(f))) * see * step(u, 0.97);
  let q = vec3f(u * 60.0, 1.0 + own, v * 60.0); let net = fin_leaf_n(q); let cells = fin_leaf_n(q * 2.3 + 5.0); let ns = fin_leaf_see(0.012, pixel);
  let mood = fin_leaf_n(vec3f(u * 4.0 + own * 3.1, own, v * 4.0)).w; let age = clamp(a.w * (0.65 + 0.7 * mood) + a.w * smoothstep(0.05, 0.32, m) * 0.4, 0.0, 1.0);
  var c = (*s).base * (0.82 + 0.36 * mood) * (1.0 + (net.w - 0.5) * 0.25 * ns);
  c = mix(c, b.xyz * (0.7 + 0.6 * fract(own * 0.618)), smoothstep(0.15, 0.85, age));
  (*s).base = mix(c, c * 1.35 + vec3f(0.02, 0.026, 0.008), clamp(max(middle, vein * 0.55), 0.0, 1.0));
  let away = sign(v); let hill = f * see * 0.55;
  fin_leaf_tilt(s, vec3f(hill, 0.0, -hill * away * 0.9 - away * exp(-m * 60.0) * 0.5) * 0.45 + vec3f(cells.x, 0.0, cells.z) * 0.05 * ns);
  (*s).roughness = clamp((*s).roughness + (net.w - 0.5) * 0.12 * ns + 0.25 * age, 0.05, 1.0);
}` };

/**
 * Wax. A flame lights it from within: the glow is strongest at the height `a.y` and fades downwards.
 * a = [units per mm, height of the flame's foot in units, reach of the glow in units, strength of the glow], b = [colour of the glow, _].
 */
export const WAX: SurfaceProgram = { id: 'fin_wax', wgsl: /* wgsl */ `${solidNoise('fin_wax')}
fn fin_wax(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x + floor((*s).seed * 512.0) * 31.0; let pixel = (*s).footprint / a.x;
  let big = fin_wax_n(q * 0.06); let mid = fin_wax_n(q * vec3f(0.3, 0.12, 0.3) + 9.0); let fine = fin_wax_n(q * 1.3 + 27.0); let see = fin_wax_see(0.7, pixel);
  (*s).base *= 0.94 + 0.12 * big.w; (*s).roughness = clamp((*s).roughness + (mid.w - 0.5) * 0.22, 0.05, 1.0);
  fin_wax_tilt(s, big.xyz * 0.10 + mid.xyz * vec3f(0.3, 0.12, 0.3) * 0.16 + fine.xyz * 0.02 * see);
  if (a.w > 0.0) { (*s).emission += b.xyz * a.w * exp(-max(a.y - (*s).p.y, 0.0) / a.z) * (0.85 + 0.3 * big.w); }
}` };

/** Which numbers of `a` are lengths in units of the object. */
const LENGTHS = new Map<SurfaceProgram, readonly number[]>([...[WOOD, PAPER, WEAVE, MARBLE, GRANITE, ROUGH, GLAZE].map((x) => [x, [0]] as const), [LEAF, [0, 1]], [WAX, [0, 1, 2]]]);
/**
 * A material for a body that is built small and then made larger, such as a ball of radius 1. Finishes live in the room of the object, so without this the threads
 * of a cloth would grow with it. `grows` is how many times larger the body gets. Other finishes stay as they are.
 */
export function beforeGrowth(m: Material, grows: number): Material {
  const at = m.finish && LENGTHS.get(m.finish.program), a = m.finish?.a;
  return at && a ? { ...m, finish: { ...m.finish!, a: a.map((x, i) => (at.includes(i) ? x / grows : x)) as unknown as FourNumbers } } : m;
}
