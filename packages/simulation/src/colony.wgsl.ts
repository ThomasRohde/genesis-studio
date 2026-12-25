import { BODY_WGSL } from './cloud.ts';

/** Per-step uniform. The TypeScript side writes the fields in this order, see COLONY_FIELDS. */
export const COLONY_FIELDS = [
  'dt', 'time', 'half', 'radius', 'speed', 'turn', 'reach', 'spread', 'trail', 'align', 'chemistry', 'level', 'pressure', 'packing', 'wander', 'wander_scale',
  'swirl', 'hold', 'deposit', 'decay', 'feed', 'kill', 'inoculate', 'period', 'threshold', 'spark', 'body', 'per_cell', 'sharpness', 'flash', 'gather', 'shine', 'shells', 'shell_width', 'lobes', 'coarse', 'torch', 'torch_x', 'torch_y', 'torch_z', 'attack', 'spark_size',
] as const;

const HEAD = /* wgsl */ `
struct U { n: u32, grid: u32, step: u32, seed: u32, ${COLONY_FIELDS.map((f) => `${f}: f32`).join(', ')} }
@group(0) @binding(0) var<uniform> u: U;
struct Agent { p: vec3f, phase: f32, h: vec3f, seed: f32 }  // position, seconds since firing + 1 (0 = at rest), heading, constant random number
const TAU = 6.28318530718;
const FIXED = 256.0;                                        // fixed point keeps sums independent of thread order
fn hash3(x: vec3u) -> vec3f {
  var v = x * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v >> vec3u(8u)) / 16777216.0;
}
// Where the chemistry may live: everywhere, or in two nested shells with soft lobes. Returns the signed distance to the nearest shell's middle.
fn shell(p: vec3f) -> f32 {
  let l = max(length(p), 1e-3); let d = p / l;
  let lobe = 1.0 + u.lobes * (sin(d.x * 3.1 + 1.7) * sin(d.y * 2.7 + 0.4) + sin(d.z * 3.7 - d.x * 2.1) * 0.6);
  let outer = l - u.radius * 0.86 * lobe; let inner = l - u.radius * 0.4 * (2.0 - lobe);
  return select(inner, outer, abs(outer) < abs(inner));
}
fn on_sphere(r: vec2f) -> vec3f { let z = r.x * 2.0 - 1.0; let s = sqrt(max(0.0, 1.0 - z * z)); return vec3f(s * cos(TAU * r.y), s * sin(TAU * r.y), z); }
`;

export const SCATTER = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let a = hash3(vec3u(g.x, u.seed, 1u)); let b = hash3(vec3u(g.x, u.seed, 2u));
  agents[g.x] = Agent(on_sphere(a.xy) * u.radius * pow(a.z, 1.0 / 3.0), 0.0, on_sphere(b.xy), hash3(vec3u(g.x, u.seed, 3u)).x);
}`;

/** Every body senses, turns, moves and leaves its mark. It reads fields only, never another body. */
export const MOVE = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> grid: array<atomic<i32>>;
@group(0) @binding(3) var flow: texture_3d<f32>;            // sum of headings, mass (1 = evenly spread colony)
@group(0) @binding(4) var marks: texture_3d<f32>;           // trail, firing mass, unused, mass, all blurred
@group(0) @binding(5) var chem: texture_3d<f32>;            // substrate, activator
@group(0) @binding(6) var smp: sampler;
@group(0) @binding(7) var<storage, read_write> firings: array<atomic<i32>>;
fn at(p: vec3f) -> vec3f { return p / (2.0 * u.half) + 0.5; }
fn wave(p: vec3f) -> vec3f { return sin(p.yzx * vec3f(1.0, 1.13, 0.91) + u.time * vec3f(0.31, -0.23, 0.19)) + 0.6 * cos(p.zxy * 1.93 - u.time * vec3f(0.17, 0.29, -0.13)); }
// Divergence-free, so wandering stirs the colony without compressing it.
fn curl(p: vec3f) -> vec3f {
  let e = 0.02; let x = vec3f(e, 0.0, 0.0); let y = x.yxy; let z = x.yyx;
  let dx = wave(p + x) - wave(p - x); let dy = wave(p + y) - wave(p - y); let dz = wave(p + z) - wave(p - z);
  return vec3f(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x) / (2.0 * e);
}
fn slope(t: texture_3d<f32>, c: vec3f, pick: vec4f) -> vec3f {
  let e = 1.0 / f32(u.grid); let k = vec2f(1.0, -1.0);
  return k.xyy * dot(textureSampleLevel(t, smp, c + k.xyy * e, 0.0), pick) + k.yyx * dot(textureSampleLevel(t, smp, c + k.yyx * e, 0.0), pick)
    + k.yxy * dot(textureSampleLevel(t, smp, c + k.yxy * e, 0.0), pick) + k.xxx * dot(textureSampleLevel(t, smp, c + k.xxx * e, 0.0), pick);
}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  var s = agents[g.x]; let c = at(s.p); let h = s.h;
  let near = textureSampleLevel(flow, smp, c, 0.0); let mark = textureSampleLevel(marks, smp, c, 0.0);
  var want = vec3f(0.0);

  // Follow trails: compare the mark ahead with three marks around it.
  if (u.trail > 0.0) {
    let side = normalize(cross(h, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(h.y) > 0.9))); let up = cross(side, h);
    let roll = hash3(vec3u(bitcast<u32>(s.seed), u.seed, u.step + 16u)).x * TAU; let ca = cos(u.spread); let sa = sin(u.spread);
    var sum = h * 1e-4; var total = 1e-4;
    for (var k = 0; k < 4; k++) {
      let r = roll + f32(k) * TAU / 3.0;
      let d = select(h * ca + (side * cos(r) + up * sin(r)) * sa, h, k == 3);
      let w = pow(textureSampleLevel(marks, smp, at(s.p + d * u.reach), 0.0).r + 1e-3, u.sharpness);
      sum += d * w; total += w;
    }
    want += (sum / total - h * 0.5) * u.trail;
  }
  // Fly like the neighbours do.
  let order = length(near.xyz) / max(near.a, 1e-3);
  want += (near.xyz / max(near.a, 1e-3) - h * order) * u.align;
  // Keep a distance where it is crowded.
  let crowd = slope(flow, c, vec4f(0.0, 0.0, 0.0, 1.0));
  want -= crowd * u.pressure * smoothstep(u.packing * 0.5, u.packing * 2.0, near.a) / max(near.a, 0.5);
  // Settle on the skin of the chemical pattern.
  let activator = textureSampleLevel(chem, smp, c, 0.0).g;
  if (u.chemistry > 0.0) {
    let rise = slope(chem, c, vec4f(0.0, 1.0, 0.0, 0.0));
    let l = length(rise); 
    if (l > 1e-4) { let n = rise / l; want += (n * clamp((u.level - activator) * 14.0, -1.0, 1.0) - n * dot(n, h) * 0.8 * smoothstep(0.2, 0.0, abs(activator - u.level))) * u.chemistry; }
  }
  if (u.shells > 0.0) { // too far from any chemistry to smell it: drift back
    let away = shell(s.p) / u.shell_width;
    want -= s.p / max(length(s.p), 1e-3) * clamp(away * 0.8, -1.0, 1.0) * smoothstep(0.6, 1.3, abs(away)) * u.shells * u.chemistry * 0.6;
  }
  want += curl(s.p * u.wander_scale) * u.wander;
  want += cross(vec3f(0.0, 1.0, 0.0), s.p / u.radius) * u.swirl;
  // The colony has no wall. It only gets lonely outside.
  let far = length(s.p);
  want -= s.p / max(far, 1e-3) * (smoothstep(u.radius * 0.92, u.radius * 1.12, far) * u.hold + u.gather);

  let turned = h + want * u.turn * u.dt;
  s.h = turned / max(length(turned), 1e-4);
  let pace = u.speed * mix(0.65, 1.35, s.seed);
  let to = s.p + s.h * pace * u.dt;
  s.p = clamp(to, vec3f(-u.half * 0.985), vec3f(u.half * 0.985));

  // Light: a rested body fires when enough of its neighbours do, then it needs time to recover.
  // That is all it takes for fronts, rings and spirals. Now and then a small zone fires by itself.
  // The zones form a lattice, but what lights up in one is a ragged ball somewhere inside it, so no straight edge ever shows.
  let q = at(s.p) * f32(u.grid) / 6.0; let zone = vec3u(q);
  let luck = hash3(vec3u(zone.x + zone.y * 512u + zone.z * 262144u, u.seed + 7u, u.step / 4u)); let spot = hash3(vec3u(bitcast<u32>(luck.x), zone.x, zone.y + zone.z * 512u));
  let spark = luck.x < u.spark * u.dt * 4.0 && distance(q - vec3f(zone), 0.35 + 0.3 * spot) < u.spark_size * (0.2 + 0.15 * fract(s.seed * 193.3));
  if (s.phase > 0.0) { s.phase += u.dt * mix(0.94, 1.06, fract(s.seed * 57.31)); if (s.phase - 1.0 > u.period) { s.phase = 0.0; } }
  else if (spark || distance(s.p, vec3f(u.torch_x, u.torch_y, u.torch_z)) < u.torch || mark.y > u.threshold * max(mark.w, 0.05)) { s.phase = 1.0; }
  let firing = s.phase > 0.0 && s.phase - 1.0 < 0.1 * u.period;
  agents[g.x] = s;

  let cell = vec3u(clamp(at(s.p), vec3f(0.0), vec3f(0.9999)) * f32(u.grid));
  let i = ((cell.z * u.grid + cell.y) * u.grid + cell.x) * 4u;
  atomicAdd(&grid[i], i32(FIXED)); 
  atomicAdd(&grid[i + 1u], i32(round(s.h.x * FIXED))); atomicAdd(&grid[i + 2u], i32(round(s.h.y * FIXED))); atomicAdd(&grid[i + 3u], i32(round(s.h.z * FIXED)));
  atomicAdd(&firings[i / 4u], select(0, i32(FIXED), firing));
}`;

export const RESOLVE = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> grid: array<i32>;
@group(0) @binding(2) var old: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var flow: texture_storage_3d<rgba16float, write>;
@group(0) @binding(5) var marks: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var<storage, read> firings: array<i32>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.grid))) { return; }
  let i = ((g.z * u.grid + g.y) * u.grid + g.x) * 4u; let k = 1.0 / (FIXED * u.per_cell);
  let mass = f32(grid[i]) * k;
  textureStore(flow, g, vec4f(f32(grid[i + 1u]) * k, f32(grid[i + 2u]) * k, f32(grid[i + 3u]) * k, mass));
  var blurred = vec4f(0.0); let c = (vec3f(g) + 0.5) / f32(u.grid); let e = 0.5 / f32(u.grid);
  for (var j = 0u; j < 8u; j++) { blurred += textureSampleLevel(old, smp, c + (vec3f(vec3u(j, j >> 1u, j >> 2u) & vec3u(1u)) * 2.0 - 1.0) * e, 0.0) * 0.125; }
  let fresh = vec3f(f32(firings[i / 4u]), 0.0, f32(grid[i])) * k;
  textureStore(marks, g, vec4f(blurred.r * exp(-u.decay * u.dt) + min(mass, 24.0) * u.deposit * u.dt, mix(blurred.yzw, fresh, 0.25)));
}`;

export const BLUR = /* wgsl */ `
@group(0) @binding(0) var src: texture_3d<f32>;
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var dst: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  let n = textureDimensions(dst); if (any(g >= n)) { return; }
  let c = (vec3f(g) + 0.5) / vec3f(n); let e = 0.5 / vec3f(n); var sum = vec4f(0.0);
  for (var j = 0u; j < 8u; j++) { sum += textureSampleLevel(src, smp, c + (vec3f(vec3u(j, j >> 1u, j >> 2u) & vec3u(1u)) * 2.0 - 1.0) * e, 0.0) * 0.125; }
  textureStore(dst, g, sum);
}`;

/** Gray-Scott in three dimensions. The colony inoculates it. It reaches beyond the colony, so that the colony's edge cuts the pattern open. */
export const REACT = /* wgsl */ `${HEAD}
@group(0) @binding(1) var src: texture_3d<f32>;
@group(0) @binding(2) var marks: texture_3d<f32>;
@group(0) @binding(3) var dst: texture_storage_3d<rg32float, write>;
fn cell(p: vec3i) -> vec2f { return textureLoad(src, clamp(p, vec3i(0), vec3i(i32(u.grid) - 1)), 0).xy; }
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= vec3u(u.grid))) { return; }
  let q = ((vec3f(g) + 0.5) / f32(u.grid) * 2.0 - 1.0) * u.half;
  let away = max(smoothstep(1.22, 1.32, length(q) / u.radius), u.shells * smoothstep(0.8, 1.2, abs(shell(q)) / u.shell_width));
  if (away >= 1.0) { textureStore(dst, g, vec4f(1.0, 0.0, 0.0, 0.0)); return; } // nothing lives here, so most of the volume costs almost nothing
  let p = vec3i(g); let s = cell(p); let k = vec3i(1, 0, -1);
  let lap = cell(p + k.xyy) + cell(p + k.zyy) + cell(p + k.yxy) + cell(p + k.yzy) + cell(p + k.yyx) + cell(p + k.yyz) - 6.0 * s;
  let r = s.x * s.y * s.y;
  let seedling = u.inoculate * smoothstep(1.5, 6.0, textureLoad(marks, p, 0).r) * s.x;
  let next = s + vec2f(0.12, 0.06) * lap + vec2f(u.feed * (1.0 - s.x) - r, r - (u.feed + u.kill + away * 0.1) * s.y + seedling) / (u.coarse * u.coarse);
  textureStore(dst, g, vec4f(clamp(next, vec2f(0.0), vec2f(1.0)), 0.0, 0.0));
}
@compute @workgroup_size(4, 4, 4) fn rest(@builtin(global_invocation_id) g: vec3u) { if (all(g < vec3u(u.grid))) { textureStore(dst, g, vec4f(1.0, 0.0, 0.0, 0.0)); } }`;

/** Bodies that are neighbours in space become neighbours in memory. That changes no result, but it keeps the caches warm. */
export const REORDER = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> arranged: array<Agent>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) { if (g.x < u.n) { arranged[g.x] = agents[pairs[g.x].y]; } }`;

/** Turns bodies into spheres for the renderer. data = glow, agreement with the neighbours, activator near the heart, random. */
export const PRESENT = /* wgsl */ `${HEAD}
${BODY_WGSL}
@group(0) @binding(1) var<storage, read> agents: array<Agent>;
@group(0) @binding(2) var<storage, read_write> bodies: array<Body>;
@group(0) @binding(3) var flow: texture_3d<f32>;
@group(0) @binding(4) var chem: texture_3d<f32>;
@group(0) @binding(5) var smp: sampler;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let s = agents[g.x]; let c = s.p / (2.0 * u.half) + 0.5;
  let near = textureSampleLevel(flow, smp, c, 0.0);
  let order = saturate(length(near.xyz) / max(near.a, 1e-3));
  let since = (s.phase - 1.0) / u.period;
  let light = select(0.0, smoothstep(0.0, u.attack, since) * exp(-max(since, 0.0) * u.flash), s.phase > 0.0);
  let rank = fract(s.seed * 91.7);                          // a few bodies are much larger than the rest
  let r = u.body * (0.7 + 0.55 * rank + 1.4 * smoothstep(0.985, 1.0, rank));
  bodies[g.x] = Body(s.p, r, s.h * u.speed * mix(0.65, 1.35, s.seed), pack4x8unorm(vec4f(u.shine * light, order, saturate(textureSampleLevel(chem, smp, c, 0.0).g * 2.0) * smoothstep(0.68, 0.5, length(s.p) / u.radius), rank)));
}`;
