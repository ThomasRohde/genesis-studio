import { BODY_WGSL } from './cloud.ts';

/** Per-step uniform of the liquid. The TypeScript side writes the fields in this order. */
export const LIQUID_FIELDS = [
  'h', 'time', 'cell', 'radius', 'rest', 'stiffness', 'viscosity_a', 'viscosity_b', 'tension_a', 'tension_b', 'gather', 'weight', 'stir', 'stir_scale', 'swirl', 'drag', 'metal',
  'knot', 'knot_radius', 'knot_turn', 'knot_tilt', 'orbit', 'orbit_radius', 'orbit_angle', 'pulse', 'limit', 'sparks', 'spark_size', 'spark_speed',
] as const;

const HEAD = /* wgsl */ `
struct U { n: u32, grid: u32, seed: u32, fine: u32, ${LIQUID_FIELDS.map((f) => `${f}: f32`).join(', ')} }
@group(0) @binding(0) var<uniform> u: U;
struct Drop { p: vec3f, kind: f32, v: vec3f, spark: f32, c0: vec4f, c1: vec4f, c2: vec4f }   // cells, 0 = first liquid, cells per second, number of its spark or -1, velocity gradient by rows with the density in c0.w
const FIXED = 1048576.0;
fn weights(d: vec3f) -> array<vec3f, 3> { return array<vec3f, 3>(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d)); }
fn node(c: vec3i) -> u32 { let g = i32(u.grid); let q = clamp(c, vec3i(0), vec3i(g - 1)); return u32((q.z * g + q.y) * g + q.x); }
`;

/** Fills a ball evenly with a low-discrepancy sequence. The first liquid is the core. */
export const POUR = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read_write> drops: array<Drop>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  // Kronecker sequence in 32-bit integers, because floats lose the fraction of large multiples.
  let s = vec3f(vec3u(3518319155u, 2882110345u, 2360945575u) * (g.x + 1u) + u.seed) / 4294967296.0;
  let z = s.x * 2.0 - 1.0; let w = sqrt(max(0.0, 1.0 - z * z)); let r = pow(s.z, 1.0 / 3.0);
  let p = vec3f(w * cos(6.28318530718 * s.y), z, w * sin(6.28318530718 * s.y)) * r * u.radius / u.cell + 0.5 * f32(u.grid);
  drops[g.x] = Drop(p, select(1.0, 0.0, s.z < u.metal), vec3f(0.0), select(-1.0, f32(g.x), g.x < u32(u.sparks)), vec4f(0.0, 0.0, 0.0, 1.0), vec4f(0.0), vec4f(0.0));
}`;

/** Drops that share nodes should share memory, so the drops are sorted along a Morton curve now and then. */
export const RANK = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read_write> pairs: array<vec2u>;
fn part(x: u32) -> u32 { var v = x; v = (v | (v << 16u)) & 0x030000ffu; v = (v | (v << 8u)) & 0x0300f00fu; v = (v | (v << 4u)) & 0x030c30c3u; return (v | (v << 2u)) & 0x09249249u; }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let c = vec3u(drops[g.x].p); pairs[g.x] = vec2u(part(c.x) | (part(c.y) << 1u) | (part(c.z) << 2u), g.x);
}`;
export const REARRANGE = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> arranged: array<Drop>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) { if (g.x < u.n) { arranged[g.x] = drops[pairs[g.x].y]; } }`;

/** Drops to grid: mass, momentum with pressure and viscosity, and the mass of the second liquid. */
export const SCATTER_DROPS = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read_write> nodes: array<atomic<i32>>;
// Drops of one workgroup are neighbours, so they first add up in a block of 8 x 8 x 8 nodes of their own. Whole numbers make the order irrelevant.
var<workgroup> low: array<atomic<i32>, 3>;                  // 4096 minus the lowest corner of the block
var<workgroup> tile: array<atomic<i32>, 2560>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(local_invocation_index) l: u32) {
  let there = g.x < u.n; let s = drops[min(g.x, u.n - 1u)]; let c = vec3i(floor(s.p));
  if (there) { for (var k = 0; k < 3; k++) { atomicMax(&low[k], 4096 - (c[k] - 1)); } }
  workgroupBarrier();
  let base = 4096 - vec3i(atomicLoad(&low[0]), atomicLoad(&low[1]), atomicLoad(&low[2]));
  if (there) {
    let w = weights(s.p - vec3f(c) - 0.5); let m = 1.0 / u.rest; let density = s.c0.w;
    let grad = mat3x3f(s.c0.xyz, s.c1.xyz, s.c2.xyz); // its columns are the rows of the gradient
    var t = (grad + transpose(grad)) * mix(u.viscosity_a, u.viscosity_b, s.kind);
    // The second part calms sound waves, almost as strongly as an explicit step allows.
    let push = 0.06 / u.h * (s.c0.x + s.c1.y + s.c2.z) * min(density, 1.0) - u.stiffness * clamp(density - 1.0, -0.02, 1.0);
    t[0].x += push; t[1].y += push; t[2].z += push;
    let affine = transpose(grad) - t * (4.0 * u.h / max(density, 0.2));
    for (var k = 0; k < 27; k++) {
      let o = vec3i(k % 3, (k / 3) % 3, k / 9); let q = c + o - 1; let d = vec3f(q) + 0.5 - s.p;
      let wm = w[o.x].x * w[o.y].y * w[o.z].z * m;
      let v = (s.v + affine * d) * wm * u.h;                  // momentum per step fits the fixed-point range
      let add = array<i32, 5>(i32(wm * FIXED), i32(round(v.x * FIXED)), i32(round(v.y * FIXED)), i32(round(v.z * FIXED)), i32(wm * s.kind * FIXED));
      let r = q - base;
      if (all(r < vec3i(8))) { let i = u32((r.z * 8 + r.y) * 8 + r.x) * 5u; for (var j = 0u; j < 5u; j++) { atomicAdd(&tile[i + j], add[j]); } }
      else { let i = node(q) * 5u; for (var j = 0u; j < 5u; j++) { atomicAdd(&nodes[i + j], add[j]); } }
    }
  }
  workgroupBarrier();
  for (var k = l; k < 2560u; k += 256u) {
    let x = atomicLoad(&tile[k]); if (x == 0) { continue; }
    let t = i32(k / 5u); atomicAdd(&nodes[node(base + vec3i(t % 8, (t / 8) % 8, t / 64)) * 5u + k % 5u], x);
  }
}`;

/**
 * Amount of the first liquid and of both together, for the capillary force. With tension on these two, a bare metal surface
 * costs as much as a coated one, so the second liquid can cover the first. With tension on each liquid alone it would bead up.
 */
export const COLOUR = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> nodes: array<i32>;
@group(0) @binding(2) var colour: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.grid))) { return; }
  let i = node(vec3i(g)) * 5u; let m = f32(nodes[i]) / FIXED; let b = f32(nodes[i + 4u]) / FIXED;
  textureStore(colour, g, vec4f(m - b, m, 0.0, 0.0));
}`;

/** Momentum becomes velocity, and the choreography acts here. */
export const PUSH = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> nodes: array<i32>;
@group(0) @binding(2) var<storage, read_write> flow: array<vec4f>;
@group(0) @binding(3) var colour: texture_3d<f32>;               // blurred amounts: first liquid, both
@group(0) @binding(4) var smp: sampler;
fn wave(p: vec3f) -> vec3f { return sin(p.yzx * vec3f(1.0, 1.13, 0.91) + u.time * vec3f(0.7, -0.53, 0.44)) + 0.6 * cos(p.zxy * 1.93 - u.time * vec3f(0.39, 0.67, -0.3)) + 0.3 * sin(p.yzx * 4.1 + u.time * vec3f(-0.9, 0.8, 1.1)); }
fn curl(p: vec3f) -> vec3f {
  let e = 0.02; let x = vec3f(e, 0.0, 0.0); let y = x.yxy; let z = x.yyx;
  let dx = wave(p + x) - wave(p - x); let dy = wave(p + y) - wave(p - y); let dz = wave(p + z) - wave(p - z);
  return vec3f(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x) / (2.0 * e);
}
/** Trefoil on a torus, turned about its own axis, which then leans towards +z. */
fn knot(a: f32) -> vec3f {
  let r = 1.0 + 0.42 * cos(3.0 * a); let q = vec3f(r * cos(2.0 * a), 0.55 * sin(3.0 * a), r * sin(2.0 * a)) * u.knot_radius / 1.42;
  let c = cos(u.knot_turn); let s = sin(u.knot_turn);
  let e = vec3f(c * q.x + s * q.z, q.y, c * q.z - s * q.x); let k = cos(u.knot_tilt); let l = sin(u.knot_tilt);
  return vec3f(e.x, k * e.y - l * e.z, k * e.z + l * e.y);
}
/**
 * Capillary force of one liquid, divided by its tension: curvature times the gradient of the amount. The curvature comes
 * from the bend of the amount along two tangents, which is exactly zero on a flat surface of any direction.
 */
fn capillary(c: vec3f, which: vec4f) -> vec3f {
  let e = 1.0 / f32(u.grid); var slope = vec3f(0.0);
  for (var j = 0u; j < 8u; j++) { let k = vec3f(vec3u(j, j >> 1u, j >> 2u) & vec3u(1u)) * 2.0 - 1.0; slope += k * dot(textureSampleLevel(colour, smp, c + k * e, 0.0), which); }
  let l = length(slope); if (l < 0.04) { return vec3f(0.0); }
  let n = slope / l; let t = normalize(cross(n, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(n.y) > 0.7))) * 2.0 * e; let b = cross(n, t);
  let around = textureSampleLevel(colour, smp, c + t, 0.0) + textureSampleLevel(colour, smp, c - t, 0.0) + textureSampleLevel(colour, smp, c + b, 0.0) + textureSampleLevel(colour, smp, c - b, 0.0) - 4.0 * textureSampleLevel(colour, smp, c, 0.0);
  return n * dot(around, which) * -0.25;
}
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.grid))) { return; }
  let i = node(vec3i(g)); let m = f32(nodes[i * 5u]) / FIXED;
  if (m < 1e-5) { flow[i] = vec4f(0.0); return; }
  var v = vec3f(f32(nodes[i * 5u + 1u]), f32(nodes[i * 5u + 2u]), f32(nodes[i * 5u + 3u])) / (FIXED * m * u.h);
  let b = saturate(f32(nodes[i * 5u + 4u]) / (FIXED * m)); let n = f32(u.grid);
  let p = (vec3f(g) + 0.5 - 0.5 * n) * u.cell; let far = length(p);
  let c = (vec3f(g) + 0.5) / n;
  var push = (capillary(c, vec4f(1.0, 0.0, 0.0, 0.0)) * u.tension_a + capillary(c, vec4f(0.0, 1.0, 0.0, 0.0)) * u.tension_b) / max(m, 0.4);     // cells per second squared
  var a = -p * u.gather * (1.0 + u.weight * (1.0 - b)) + curl(p * u.stir_scale) * u.stir + cross(vec3f(0.12, 1.0, 0.05), p) * u.swirl;
  a += p / max(far, 1e-3) * u.pulse * sin(far / u.radius * 9.0 - u.time * 7.0);
  if (u.knot > 0.0) { // the second liquid feels it less, so it becomes the sleeve
    var nearest = vec3f(0.0); var least = 1e9;
    for (var j = 0; j < 54; j++) { let q = knot(f32(j) * 6.28318530718 / 54.0) - p; let l = dot(q, q); if (l < least) { least = l; nearest = q; } }
    a += nearest * u.knot * (1.0 - 0.5 * b);
  }
  if (u.orbit > 0.0) {
    for (var j = 0; j < 3; j++) {
      let t = u.orbit_angle + f32(j) * 2.09439510239; let q = vec3f(cos(t), 0.45 * sin(t * 2.0 + 0.6), sin(t)) * u.orbit_radius - p; let l = length(q) / u.radius;
      a += q * u.orbit * exp(-l * l * 2.5);
    }
  }
  push += a / u.cell;
  v = (v + push * u.h) * exp(-u.drag * u.h);
  let speed = length(v); v *= min(1.0, u.limit / max(speed, 1e-6));
  let low = vec3f(g) < vec3f(3.0); let high = vec3f(g) > vec3f(n - 4.0);
  v = select(v, max(v, vec3f(0.0)), low); v = select(v, min(v, vec3f(0.0)), high);
  flow[i] = vec4f(v, m);
}`;

export const MOVE_DROPS = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read_write> drops: array<Drop>;
@group(0) @binding(2) var<storage, read> flow: array<vec4f>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  var s = drops[g.x]; let c = vec3i(floor(s.p)); let w = weights(s.p - vec3f(c) - 0.5);
  var v = vec3f(0.0); var c0 = vec3f(0.0); var c1 = vec3f(0.0); var c2 = vec3f(0.0); var density = 0.0;
  for (var k = 0; k < 27; k++) {
    let o = vec3i(k % 3, (k / 3) % 3, k / 9); let q = c + o - 1; let d = vec3f(q) + 0.5 - s.p;
    let f = flow[node(q)] * (w[o.x].x * w[o.y].y * w[o.z].z); let x = f.xyz;
    density += f.w; v += x; c0 += x.x * d; c1 += x.y * d; c2 += x.z * d;
  }
  // The grid knows the density before the move, and the divergence says how the move changes it.
  s.v = v; s.c0 = vec4f(c0 * 4.0, density * (1.0 - 4.0 * u.h * (c0.x + c1.y + c2.z))); s.c1 = vec4f(c1 * 4.0, 0.0); s.c2 = vec4f(c2 * 4.0, 0.0);
  s.p = clamp(s.p + v * u.h, vec3f(2.0), vec3f(f32(u.grid) - 2.0));
  drops[g.x] = s;
}`;

/** Some drops shine. data = light from speed, random. Those in the first liquid stay hidden, because it is opaque. */
export const SPARKLE = /* wgsl */ `${HEAD}
${BODY_WGSL}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read_write> bodies: array<Body>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let s = drops[g.x]; if (s.spark < 0.0) { return; }
  let rank = fract(s.spark * 0.61803398875); let size = u.spark_size * (0.5 + 0.6 * rank + 1.6 * smoothstep(0.97, 1.0, rank));
  // They stand still while the shutter is open, like the surface around them.
  bodies[u32(s.spark)] = Body((s.p - 0.5 * f32(u.grid)) * u.cell, size, vec3f(0.0), pack4x8unorm(vec4f(saturate(length(s.v) * u.cell / u.spark_speed), rank, 0.0, 0.0)));
}`;

/** Amounts on the fine lattice that the renderer sees. */
export const SPLAT = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> drops: array<Drop>;
@group(0) @binding(2) var<storage, read_write> sums: array<atomic<u32>>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let s = drops[g.x]; let n = i32(u.fine); let p = s.p * f32(u.fine) / f32(u.grid); let c = vec3i(floor(p)); let w = weights(p - vec3f(c) - 0.5);
  for (var k = 0; k < 27; k++) {
    let o = vec3i(k % 3, (k / 3) % 3, k / 9); let q = c + o - 1;
    if (any(q < vec3i(0)) || any(q >= vec3i(n))) { continue; }
    atomicAdd(&sums[u32((q.z * n + q.y) * n + q.x) * 2u + u32(s.kind)], u32(w[o.x].x * w[o.y].y * w[o.z].z * 4096.0));
  }
}`;
export const SPREAD = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> sums: array<u32>;
@group(0) @binding(2) var dst: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.fine))) { return; }
  let i = ((g.z * u.fine + g.y) * u.fine + g.x) * 2u; let r = f32(u.fine) / f32(u.grid); let k = r * r * r / (4096.0 * u.rest);
  textureStore(dst, g, vec4f(f32(sums[i]) * k, f32(sums[i + 1u]) * k, 0.0, 0.0));
}`;
/** Packs both amounts into one word per cell, and keeps the largest amount of every block of 8³ cells and its rim, so that rays cross empty space quickly. */
export const PACK = /* wgsl */ `${HEAD}
@group(0) @binding(1) var src: texture_3d<f32>;
@group(0) @binding(2) var<storage, read_write> field: array<u32>;
@group(0) @binding(3) var<storage, read_write> blocks: array<vec2f>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.fine))) { return; }
  field[(g.z * u.fine + g.y) * u.fine + g.x] = pack2x16unorm(saturate(textureLoad(src, g, 0).xy * 0.5));
}
@compute @workgroup_size(4, 4, 4) fn largest(@builtin(global_invocation_id) g: vec3u) {
  let n = u.fine / 8u; if (any(g >= vec3u(n))) { return; }
  var m = vec2f(0.0); let b = vec3i(g) * 8; let last = vec3i(i32(u.fine) - 1);
  for (var z = -1; z < 10; z++) { for (var y = -1; y < 10; y++) { for (var x = -1; x < 10; x++) { m = max(m, textureLoad(src, clamp(b + vec3i(x, y, z), vec3i(0), last), 0).xy); } } }
  blocks[(g.z * n + g.y) * n + g.x] = m * 0.5;
}`;

/**
 * Ray program for one of the two liquids. a = [level, box minimum], b = [cells per unit, cells, 0, 0]. Rays walk block by
 * block, step through blocks that may hold the surface and close in on a crossing from either side, so refraction works.
 * The normal comes from a cubic B-spline, because a reflection shows every kink of a trilinear one.
 */
export const surfaceProgram = (id: string, channel: 'x' | 'y'): string => /* wgsl */ `
fn ${id}_v(c: vec3i, n: i32) -> f32 { let q = clamp(c, vec3i(0), vec3i(n - 1)); return unpack2x16unorm(${id}_field[u32((q.z * n + q.y) * n + q.x)]).${channel}; }
fn ${id}_f(q: vec3f, n: i32) -> f32 {
  let p = q - 0.5; let c = vec3i(floor(p)); let f = p - floor(p); let e = vec2i(0, 1);
  return mix(mix(mix(${id}_v(c, n), ${id}_v(c + e.yxx, n), f.x), mix(${id}_v(c + e.xyx, n), ${id}_v(c + e.yyx, n), f.x), f.y),
    mix(mix(${id}_v(c + e.xxy, n), ${id}_v(c + e.yxy, n), f.x), mix(${id}_v(c + e.xyy, n), ${id}_v(c + e.yyy, n), f.x), f.y), f.z);
}
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  let n = i32(b.y); let size = b.y; let level = a.x;
  let q = (o - a.yzw) * b.x; let v = d * b.x; let inv = 1.0 / select(v, vec3f(1e-20), abs(v) < vec3f(1e-20));
  let t0 = (vec3f(0.0) - q) * inv; let t1 = (vec3f(size) - q) * inv; let lo = min(t0, t1); let hi = max(t0, t1);
  let speed = length(v); let step = 0.6 / speed;
  let end = min(min(hi.x, hi.y), min(hi.z, tmax));
  var t = max(max(lo.x, lo.y), max(lo.z, 0.0)) + 0.35 / speed;              // a ray that starts on the surface leaves it first
  if (t >= end) { return TracedHit(INF, 0u); }
  var before = ${id}_f(q + v * t, n) - level; let bn = n / 8;
  for (var k = 0; k < 900 && t < end; k++) {
    let p = q + v * t; let c = clamp(vec3i(floor(p / 8.0)), vec3i(0), vec3i(bn - 1));
    let top = ${id}_blocks[u32((c.z * bn + c.y) * bn + c.x)].${channel};
    if (top < level && before < 0.0) {
      let far = max((vec3f(c) * 8.0 - q) * inv, (vec3f(c + 1) * 8.0 - q) * inv);
      t = max(min(far.x, min(far.y, far.z)), t) + 0.02 / speed;
      continue;                                                            // before stays negative: the rim of the block is empty too
    }
    let next = min(t + step, end); let now = ${id}_f(q + v * next, n) - level;
    if ((now < 0.0) != (before < 0.0)) {
      var x0 = t; var x1 = next; var f0 = before; var f1 = now;
      for (var j = 0; j < 5; j++) { let x = mix(x0, x1, clamp(f0 / (f0 - f1), 0.05, 0.95)); let f = ${id}_f(q + v * x, n) - level; if ((f < 0.0) == (f0 < 0.0)) { x0 = x; f0 = f; } else { x1 = x; f1 = f; } }
      return TracedHit(mix(x0, x1, clamp(f0 / (f0 - f1), 0.0, 1.0)), 0u);
    }
    before = now; t = next;
    if (next >= end) { break; }
  }
  return TracedHit(INF, 0u);
}
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  let n = i32(b.y); let q = (p - a.yzw) * b.x - 0.5; let c = vec3i(floor(q)); let f = q - floor(q); let g = 1.0 - f;
  let w = array<vec3f, 4>(g * g * g / 6.0, (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, (4.0 - 6.0 * g * g + 3.0 * g * g * g) / 6.0, f * f * f / 6.0);
  let s = array<vec3f, 4>(-g * g * 0.5, (-4.0 * f + 3.0 * f * f) * 0.5, (4.0 * g - 3.0 * g * g) * 0.5, f * f * 0.5);
  var grad = vec3f(0.0); var lap = 0.0; var mean = 0.0;
  for (var k = 0; k < 64; k++) {
    let i = vec3i(k & 3, (k >> 2) & 3, k >> 4); let x = ${id}_v(c + i - 1, n);
    grad += x * vec3f(s[i.x].x * w[i.y].y * w[i.z].z, w[i.x].x * s[i.y].y * w[i.z].z, w[i.x].x * w[i.y].y * s[i.z].z);
    mean += x * w[i.x].x * w[i.y].y * w[i.z].z; lap += x / 64.0;
  }
  let l = length(grad);
  return TracedPoint(select(vec3f(0.0, 1.0, 0.0), -grad / l, l > 1e-9), vec4f(saturate(0.5 + (mean - lap) * 12.0), saturate(l * 6.0), 0.0, 0.0)); // curvature, steepness
}`;
