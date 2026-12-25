import { noiseWgsl, num as f } from './day.ts';

/** Seconds between two starts of one drift. A day holds a whole number of them. */
const BEAT = 0.4;

/** half = half width of the box, tall = its height. n × m cells of air, f × fh of finished cloud, c × ch of light, b × bh blocks of 8 cloud cells. */
export interface Sizes { readonly half: number; readonly tall: number; readonly n: number; readonly m: number; readonly f: number; readonly fh: number; readonly c: number; readonly ch: number; readonly b: number; readonly bh: number; readonly radius: number }

const UNIFORMS = /* wgsl */ `
struct U {
  t: f32, dt: f32, peak: f32, crater: f32,   jet: f32, heat: f32, ash: f32, lift: f32,   layers: f32, swirl: f32, damp: f32, rain: f32,   fall: f32, fade: f32, density: f32, carve: f32,
  dir: vec3f, night: f32,   sun: vec3f, sky: f32,   fair: f32, haze: f32, ember: f32, flash: f32,   spare: vec4f,
  entries: array<vec4f, 4>, strikes: array<vec4f, 4>,
}`;

/**
 * Air on a grid with everything stored in the middle of a cell. motion = velocity and warmth, load = cloud, ash, rain and
 * vapour, drift = how far the air at a place has come, which carries the fine pattern of the cloud along. A fast jet would
 * stretch that pattern to nothing, so there are two drifts that start over in turn while the other one shows.
 */
export const AIR = (z: Sizes): string => /* wgsl */ `${UNIFORMS}${noiseWgsl('q')}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var motion: texture_3d<f32>;
@group(0) @binding(2) var load: texture_3d<f32>;
@group(0) @binding(3) var drift: texture_3d<f32>;
@group(0) @binding(4) var smp: sampler;
@group(0) @binding(5) var<storage, read> ground: array<f32>;
@group(0) @binding(6) var gap: texture_3d<f32>;
@group(0) @binding(7) var out_motion: texture_storage_3d<rgba16float, write>;
@group(0) @binding(8) var out_load: texture_storage_3d<rgba16float, write>;
@group(0) @binding(9) var out_drift: texture_storage_3d<rgba16float, write>;
@group(0) @binding(10) var out_one: texture_storage_3d<r32float, write>;
@group(0) @binding(11) var press: texture_3d<f32>;
@group(0) @binding(12) var drift_b: texture_3d<f32>;
@group(0) @binding(13) var out_drift_b: texture_storage_3d<rgba16float, write>;
const N = vec3i(${z.n}, ${z.m}, ${z.n}); const CELL = ${f((2 * z.half) / z.n)};
fn place(i: vec3i) -> vec3f { return (vec3f(i) + 0.5) * CELL - vec3f(${f(z.half)}, 0.0, ${f(z.half)}); }
fn uvw(p: vec3f) -> vec3f { return (p + vec3f(${f(z.half)}, 0.0, ${f(z.half)})) / vec3f(${f(2 * z.half)}, ${f(z.tall)}, ${f(2 * z.half)}); }
fn solid(i: vec3i) -> bool { if (i.y < 0) { return true; } if (any(i.xz < vec2i(0)) || any(i.xz >= N.xz)) { return false; } return (f32(i.y) + 0.5) * CELL < ground[i.z * N.x + i.x]; }
fn outside(i: vec3i) -> bool { return any(i.xz < vec2i(0)) || any(i.xz >= N.xz) || i.y >= N.y; }

@compute @workgroup_size(4, 4, 4) fn carry(@builtin(global_invocation_id) g: vec3u) {
  let i = vec3i(g); if (any(i >= N)) { return; }
  let p = place(i); let v = textureLoad(motion, i, 0).xyz; let mid = textureSampleLevel(motion, smp, uvw(p - 0.5 * u.dt * v), 0.0).xyz; let back = p - u.dt * mid;
  textureStore(out_motion, i, textureSampleLevel(motion, smp, uvw(back), 0.0));
  var s = textureSampleLevel(load, smp, uvw(back), 0.0); s.z = textureSampleLevel(load, smp, uvw(back + vec3f(0.0, u.fall * u.dt, 0.0)), 0.0).z;
  if (back.y > ${f(z.tall - 1)}) { s = vec4f(0.0); }
  textureStore(out_load, i, s);
  let beat = u.t / ${f(BEAT)}; let fresh = u.dt / ${f(BEAT)};
  textureStore(out_drift, i, vec4f(select(textureSampleLevel(drift, smp, uvw(back), 0.0).xyz, vec3f(0.0), fract(beat) < fresh) + back - p, 0.0));
  textureStore(out_drift_b, i, vec4f(select(textureSampleLevel(drift_b, smp, uvw(back), 0.0).xyz, vec3f(0.0), fract(beat + 0.5) < fresh) + back - p, 0.0));
}

fn curl(i: vec3i) -> vec3f {
  let a = textureLoad(motion, i + vec3i(1, 0, 0), 0).xyz - textureLoad(motion, i - vec3i(1, 0, 0), 0).xyz; let b = textureLoad(motion, i + vec3i(0, 1, 0), 0).xyz - textureLoad(motion, i - vec3i(0, 1, 0), 0).xyz; let c = textureLoad(motion, i + vec3i(0, 0, 1), 0).xyz - textureLoad(motion, i - vec3i(0, 0, 1), 0).xyz;
  return vec3f(b.z - c.y, c.x - a.z, a.y - b.x) * (0.5 / CELL);
}
@compute @workgroup_size(4, 4, 4) fn force(@builtin(global_invocation_id) g: vec3u) {
  let i = vec3i(g); if (any(i >= N)) { return; }
  let p = place(i); var m = textureLoad(motion, i, 0); var s = max(textureLoad(load, i, 0), vec4f(0.0)); let r = length(p.xz);
  if (solid(i)) { textureStore(out_motion, i, vec4f(0.0)); textureStore(out_load, i, vec4f(0.0)); return; }
  // Vapour condenses in the cold above and warms the air. Cloud in dry air dries up.
  let most = 0.5 * exp(-p.y / 21.0); let wet = max(s.w - most, 0.0) * min(1.0, 6.0 * u.dt); s.w -= wet; s.x += wet; m.w += 17.0 * wet;
  let dry = s.x * min(1.0, 0.16 * u.dt) * step(s.w, most * 0.8); s.x -= dry; s.w += dry * 0.5;
  let drops = max(s.x - 0.14, 0.0) * min(1.0, 1.5 * u.rain * u.dt); s.x -= drops; s.z += drops;
  // Forces: warmth lifts, load pulls down, layers push back, and swirls keep the turn that the grid would lose.
  m.y += u.dt * u.lift * (m.w - 5.0 * s.y - 9.0 * s.z - 1.5 * s.x); 
  m.w -= u.dt * u.layers * m.y * (1.0 + 11.0 * smoothstep(48.0, 66.0, p.y)); m.w *= exp(-0.06 * u.dt);   // a lid of warm air, under which the plume spreads
  if (all(i > vec3i(1)) && all(i < N - 2)) {
    let c = curl(i); let e = vec3f(length(curl(i + vec3i(1, 0, 0))) - length(curl(i - vec3i(1, 0, 0))), length(curl(i + vec3i(0, 1, 0))) - length(curl(i - vec3i(0, 1, 0))), length(curl(i + vec3i(0, 0, 1))) - length(curl(i - vec3i(0, 0, 1))));
    m = vec4f(m.xyz + u.dt * u.swirl * CELL * cross(e / max(length(e), 1e-4), c), m.w);
  }
  // The vent.
  let from_vent = vec3f(p.x, (p.y - u.peak - 1.0) * 1.2, p.z); let vent = smoothstep(u.crater * 1.45, u.crater * 0.6, length(from_vent));
  if (vent > 0.0 && u.jet > 0.0) {
    let shake = vec3f(q_noise(vec3f(p.xz * 0.5, u.t * 7.0)), q_noise(vec3f(p.zx * 0.5 + 9.0, u.t * 9.0)), q_noise(vec3f(p.xz * 0.5 + 21.0, u.t * 7.0)));
    let k = vent * min(1.0, 14.0 * u.dt); m = mix(m, vec4f(vec3f(0.0, u.jet * (1.0 + 0.3 * shake.y), 0.0) + shake * u.jet * 0.34 + vec3f(p.x, 0.0, p.z) * 1.4, u.heat), k); s = vec4f(mix(s.x, 0.35, k), mix(s.y, u.ash, k), s.z, mix(s.w, 0.5, k));
  }
  for (var j = 0; j < 4; j++) {
    let e = u.entries[j]; if (e.z <= 0.0) { continue; }
    let sea = e.xy / max(length(e.xy), 1.0); let source = p - vec3f(e.x + 3.0 * sea.x, 1.0, e.y + 3.0 * sea.y); let w = smoothstep(5.0, 2.0, length(vec3f(1.7 * dot(source.xz, sea), source.y, 0.75 * dot(source.xz, vec2f(-sea.y, sea.x)))) + 3.0 * q_noise(vec3f(p.xz * 0.42, u.t * 1.9))) * e.z * clamp(0.35 + 1.5 * q_noise(vec3f(p.xz * 0.3 + 5.0, u.t * 1.3)), 0.0, 1.0);
    if (w > 0.0) { let k = min(1.0, 7.0 * u.dt * w); s.x = mix(s.x, 0.7, k); s.w = mix(s.w, 0.8, k); m.w = mix(m.w, 13.0, k); m.y = mix(m.y, 11.0, k); }
    // Air streams in from the sea to the hot mountain and carries the steam up the slope into the storm.
    let inward = -sea; let axis = p.xz - e.xy - inward * max(p.y - 16.0, 0.0) * 1.1; let gust = 0.7 + 0.9 * q_noise(vec3f(p.xz * 0.09, u.t * 0.8 + p.y * 0.06));
    let blow = u.dt * 26.0 * gust * e.z * smoothstep(20.0, 7.0, length(axis)) * (smoothstep(16.0, 26.0, p.y) - 0.12 * smoothstep(12.0, 4.0, p.y)) * smoothstep(44.0, 30.0, p.y); m.x += blow * inward.x; m.z += blow * inward.y;
  }
  // Moist air from the warm sea feeds the storm. It gathers around the column first, spreads from there with a ragged front, and is tallest over the mountain.
  let front = mix(14.0, ${f(z.radius * 0.84)}, smoothstep(10.6, 15.2, u.t)) + 26.0 * q_noise(vec3f(p.xz * 0.024, 3.0 + u.t * 0.1)); let foot = 29.0 + 9.0 * q_noise(vec3f(p.xz * 0.045 + 20.0, u.t * 0.15)); let head = foot + mix(46.0, 9.0, smoothstep(10.0, 74.0, r + 16.0 * q_noise(vec3f(p.xz * 0.05, 40.0))));
  if (u.damp > 0.0 && p.y > foot && p.y < head && r < front) { let patchy = smoothstep(0.0, 0.7, q_noise(vec3f(p.xz * 0.055, u.t * 0.35)) + 0.5 * q_noise(vec3f(p.xz * 0.14 + 7.0, u.t * 0.5))); let band = smoothstep(foot, foot + 6.0, p.y) * smoothstep(head, head - 6.0, p.y) * smoothstep(front, front - 10.0, r); s.w += u.damp * patchy * band * 0.6 * u.dt; m.w += u.damp * patchy * band * 3.0 * u.dt; }
  // Calm at the edges of the box, and everything clears when the day begins again.
  let rim = smoothstep(${f(z.radius * 0.82)}, ${f(z.radius * 1.02)}, r) + smoothstep(${f(z.tall * 0.8)}, ${f(z.tall * 0.98)}, p.y);
  m *= exp(-u.dt * (5.0 * rim + 0.5 * u.fade + 0.05)); s *= exp(-u.dt * (3.0 * rim + vec4f(u.fade, u.fade + 0.12, 0.5 * u.fade + 0.1, u.fade + 0.1)));
  textureStore(out_motion, i, clamp(m, vec4f(-120.0), vec4f(120.0))); textureStore(out_load, i, min(s, vec4f(4.0)));
}
fn speed(i: vec3i, me: vec3f) -> vec3f { if (solid(i)) { return vec3f(0.0); } if (outside(i)) { return me; } return textureLoad(motion, i, 0).xyz; }
@compute @workgroup_size(4, 4, 4) fn diverge(@builtin(global_invocation_id) g: vec3u) {
  let i = vec3i(g); if (any(i >= N)) { return; } let v = textureLoad(motion, i, 0).xyz; var d = 0.0;
  if (!solid(i)) { d = 0.5 * (speed(i + vec3i(1, 0, 0), v).x - speed(i - vec3i(1, 0, 0), v).x + speed(i + vec3i(0, 1, 0), v).y - speed(i - vec3i(0, 1, 0), v).y + speed(i + vec3i(0, 0, 1), v).z - speed(i - vec3i(0, 0, 1), v).z); }
  // Gas leaves the melt and expands at the vent, so more air has to flow out there than comes in.
  let q = place(i) - vec3f(0.0, u.peak + 2.0, 0.0); d -= CELL * 0.16 * u.jet * smoothstep(u.crater * 1.45, 0.0, length(q));
  textureStore(out_one, i, vec4f(d));
}
fn push(i: vec3i, me: f32) -> f32 { if (solid(i)) { return me; } if (outside(i)) { return 0.0; } return textureLoad(press, i, 0).x; }
@compute @workgroup_size(8, 4, 4) fn relax(@builtin(global_invocation_id) g: vec3u) {
  let i = vec3i(g); if (any(i >= N)) { return; }
  // Most cells have nothing but air around them, so one question answers for all six sides. The highest ground around a column stands behind the ground itself.
  if (all(i > vec3i(0)) && all(i < N - 1) && (f32(i.y) - 0.5) * CELL >= ground[(N.z + i.z) * N.x + i.x]) {
    let s = textureLoad(press, i + vec3i(1, 0, 0), 0).x + textureLoad(press, i - vec3i(1, 0, 0), 0).x + textureLoad(press, i + vec3i(0, 1, 0), 0).x + textureLoad(press, i - vec3i(0, 1, 0), 0).x + textureLoad(press, i + vec3i(0, 0, 1), 0).x + textureLoad(press, i - vec3i(0, 0, 1), 0).x;
    textureStore(out_one, i, vec4f((s - textureLoad(gap, i, 0).x) / 6.0)); return;
  }
  let c = textureLoad(press, i, 0).x;
  let s = push(i + vec3i(1, 0, 0), c) + push(i - vec3i(1, 0, 0), c) + push(i + vec3i(0, 1, 0), c) + push(i - vec3i(0, 1, 0), c) + push(i + vec3i(0, 0, 1), c) + push(i - vec3i(0, 0, 1), c);
  textureStore(out_one, i, vec4f((s - textureLoad(gap, i, 0).x) / 6.0));
}
@compute @workgroup_size(4, 4, 4) fn project(@builtin(global_invocation_id) g: vec3u) {
  let i = vec3i(g); if (any(i >= N)) { return; } let c = textureLoad(press, i, 0).x; var m = textureLoad(motion, i, 0);
  if (solid(i)) { m = vec4f(0.0); } else { m = vec4f(m.xyz - 0.5 * vec3f(push(i + vec3i(1, 0, 0), c) - push(i - vec3i(1, 0, 0), c), push(i + vec3i(0, 1, 0), c) - push(i - vec3i(0, 1, 0), c), push(i + vec3i(0, 0, 1), c) - push(i - vec3i(0, 0, 1), c)), m.w); }
  textureStore(out_motion, i, m);
}`;

/** The finished cloud: the simulated load, cut by noise that travels with the air, plus rain and the small clouds of a fine day. */
export const BLOCKS = (z: Sizes): { bake: string; block: string; busy: string } => ({
  /*
   * Most of the box is clear air, where the cloud needs none of its many reads. The first pass takes the greatest load of every 4 x 4 x 4 cells
   * of air, the second one asks for each group of the bake whether any load comes near enough to matter. Its bounds are generous on purpose.
   */
  busy: /* wgsl */ `${UNIFORMS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var load: texture_3d<f32>;
@group(0) @binding(2) var<storage, read_write> most_of: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> near_by: array<u32>;
const Q = vec3i(${Math.ceil(z.n / 4)}, ${Math.ceil(z.m / 4)}, ${Math.ceil(z.n / 4)}); const G = vec3u(${Math.ceil(z.f / 16)}u, ${Math.ceil(z.fh / 4)}u, ${Math.ceil(z.f / 4)}u); const PER = ${f(z.n / z.f)}; const CELL = ${f((2 * z.half) / z.n)};
@compute @workgroup_size(4, 4, 4) fn most(@builtin(global_invocation_id) g: vec3u) {
  let q = vec3i(g); if (any(q >= Q)) { return; } var top = vec4f(0.0);
  for (var k = 0; k < 64; k++) { let i = q * 4 + vec3i(k & 3, (k >> 2u) & 3, k >> 4u); if (all(i < vec3i(${z.n}, ${z.m}, ${z.n}))) { top = max(top, textureLoad(load, i, 0)); } }
  most_of[(q.z * Q.y + q.y) * Q.x + q.x] = top;
}
@compute @workgroup_size(4, 4, 4) fn near(@builtin(global_invocation_id) g: vec3u) {
  if (any(g >= G)) { return; }
  // The cloud reads up to three cells away, and the young jet pushes the place itself about.
  let reach = 4.0 + select(0.0, 14.0 / CELL, u.jet > 0.0 && u.t < 8.7); let size = vec3f(16.0, 4.0, 4.0) * PER;
  let lo = clamp(vec3i(floor((vec3f(g) * size - reach) / 4.0)), vec3i(0), Q - 1); let hi = clamp(vec3i(floor((vec3f(g + 1u) * size + reach) / 4.0)), vec3i(0), Q - 1);
  var top = vec4f(0.0);
  for (var c = lo.z; c <= hi.z; c++) { for (var b = lo.y; b <= hi.y; b++) { for (var a = lo.x; a <= hi.x; a++) { top = max(top, most_of[(c * Q.y + b) * Q.x + a]); } } }
  near_by[(g.z * G.y + g.y) * G.x + g.x] = select(0u, 1u, top.x + top.y > 0.0039 || top.z > select(0.003, 1e-5, u.t > 18.7 && u.t < 23.1));
}`,
  bake: /* wgsl */ `${UNIFORMS}${noiseWgsl('q')}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var load: texture_3d<f32>;
@group(0) @binding(2) var drift: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;
@group(0) @binding(4) var<storage, read_write> fine: array<u32>;
@group(0) @binding(5) var thin: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var<storage, read> done: array<u32>;
@group(0) @binding(7) var drift_b: texture_3d<f32>;
@group(0) @binding(8) var<storage, read> near_by: array<u32>;
var<private> clear_air: bool;
fn uvw(p: vec3f) -> vec3f { return (p + vec3f(${f(z.half)}, 0.0, ${f(z.half)})) / vec3f(${f(2 * z.half)}, ${f(z.tall)}, ${f(2 * z.half)}); }
fn billow(p: vec3f) -> f32 { var q = p; var s = 0.0; var a = 0.52; for (var k = 0; k < 5; k++) { s += a * (1.0 - abs(q_noise(q)) * 1.7); q = q_turn(q) * 2.07 + 11.0; a *= 0.52; } return s; }
// Heaps with sharp creases between them, as in a cauliflower.
fn puff(p: vec3f) -> f32 { var q = p; var s = 0.0; var a = 0.5; for (var k = 0; k < 5; k++) { s += a * min(abs(q_noise(q)) * 2.6, 1.0); q = q_turn(q) * 2.07 + 11.0; a *= 0.52; } return s; }
// The edge of a jet is one cell of air wide, too thin for the noise to shape and steep enough to show the grid. This spreads it over four cells.
fn soft(p: vec3f) -> vec4f {
  const C = ${f((2 * z.half) / z.n)}; var s = 2.0 * textureSampleLevel(load, smp, uvw(p), 0.0);
  for (var k = 0; k < 8; k++) { s += textureSampleLevel(load, smp, uvw(p + C * (vec3f(f32(k & 1), f32((k >> 1u) & 1), f32(k >> 2u)) * 2.0 - 1.0)), 0.0); }
  for (var k = 0; k < 3; k++) { var e = vec3f(0.0); e[k] = 2.0 * C; s += textureSampleLevel(load, smp, uvw(p + e), 0.0) + textureSampleLevel(load, smp, uvw(p - e), 0.0); }
  return max(s / 16.0, vec4f(0.0));
}
fn storm() -> f32 { return smoothstep(5.3, 7.0, u.t) * (1.0 - smoothstep(20.5, 23.4, u.t)); }
fn fair(p: vec3f) -> f32 {
  let keep = u.fair * (1.0 - storm()); if (keep <= 0.0 || p.y < 21.0 || p.y > 39.0) { return 0.0; }
  var best = 0.0;
  for (var k = 0; k < 6; k++) {
    let h = vec3f(q_hash(vec3i(k, 1, 0)), q_hash(vec3i(k, 2, 0)), q_hash(vec3i(k, 3, 0))) * 0.5 + 0.5; let ang = 6.2831853 * ((f32(k) + 1.3 * h.x) / 6.0 + u.t / 24.0); let far = mix(52.0, 82.0, h.y);
    let c = vec3f(cos(ang) * far, 26.0 + 4.0 * h.z, sin(ang) * far); let size = mix(7.0, 17.0, pow(fract(h.x * 7.7), 1.3));
    let d = p - c; if (dot(d.xz, d.xz) > size * size * 2.6) { continue; }
    let q = vec3f(cos(ang) * d.x + sin(ang) * d.z, d.y, cos(ang) * d.z - sin(ang) * d.x) + vec3f(h.y, h.z, h.x) * 90.0;   // the pattern rides along with its cloud
    // Three heaps of different height on one flat base.
    var r = 9.0; for (var j = 0; j < 3; j++) { let w = vec3f(q_hash(vec3i(k, j, 5)), q_hash(vec3i(k, j, 6)), q_hash(vec3i(k, j, 7))) * 0.5 + 0.5; let e = d - vec3f(w.x - 0.5, 0.0, w.y - 0.5) * size * 1.1; let wide = size * mix(0.4, 0.8, w.z); r = min(r, length(vec3f(e.x, select(e.y * 1.15, e.y * 5.0, e.y < 0.0), e.z)) / wide); }
    // None passes in front of the cut, where the magma rises.
    best = max(best, (1.0 - smoothstep(0.35, 0.7, c.z / far)) * smoothstep(1.0, 0.35, r + 1.0 * (0.72 - billow(q * mix(0.3, 0.17, size / 13.0)))));
  }
  return best * keep;
}
// The last shower waits until the sun is so high that the whole bow finds room in the air above the island.
fn shelf_at() -> f32 { return mix(60.0, 92.0, smoothstep(17.4, 20.4, u.t)); }
fn shower(p: vec3f) -> f32 { let high = shelf_at() + 7.0 * q_noise(vec3f(p.xz * 0.03, 2.0 + u.t * 0.2)); let w = smoothstep(18.8, 20.6, u.t) * (1.0 - smoothstep(21.8, 23.0, u.t)); if (w <= 0.0) { return 0.0; } let r = length(p.xz); let out = max(abs(r - 60.0) - 14.0, 0.0) / 21.0; let gap = 0.55 + 0.35 * q_noise(vec3f(p.xz * 0.03, 5.0 + u.t * 0.15)) + 0.6 * q_noise(vec3f(p.xz * 0.34, 9.0 + p.y * 0.02 + u.t * 1.3)); return w * gap * exp(-3.0 * out * out) * smoothstep(-0.75, 0.0, dot(p.xz, vec2f(-0.99, 0.14)) / max(r, 1.0)) * smoothstep(high - 4.0, high - 11.0, p.y); }
// The cloud from which it falls.
fn shelf(p: vec3f) -> f32 {
  let w = smoothstep(16.8, 18.4, u.t) * (1.0 - smoothstep(20.7, 22.7, u.t)); if (w <= 0.0 || abs(p.y - shelf_at()) > 16.0) { return 0.0; }
  let high = shelf_at() + 7.0 * q_noise(vec3f(p.xz * 0.03, 2.0 + u.t * 0.2)) + 4.0 * q_noise(vec3f(p.xz * 0.085, 6.0));
  let r = length(p.xz); let out = max(abs(r - 58.0) - 12.0, 0.0) / 24.0; let y = (p.y - high) / mix(5.0, 8.5, 0.5 + 0.9 * q_noise(vec3f(p.xz * 0.04, 8.0)));
  let body = exp(-2.0 * out * out) * smoothstep(-0.7, 0.05, dot(p.xz, vec2f(-0.99, 0.14)) / max(r, 1.0)) * (1.0 - y * y); return w * clamp(2.2 * (body - 1.15 * (1.0 - puff(p * 0.065 + vec3f(u.t * 0.12, 0.0, 0.0)))), 0.0, 0.7);
}
fn streaks(p: vec3f) -> f32 { let y = (p.y + u.fall * u.t) * 0.05; return smoothstep(-0.25, 0.8, q_noise(vec3f(p.x * 0.75 + p.y * 0.1, y, p.z * 0.75)) + 0.6 * q_noise(vec3f(p.x * 0.21, y * 0.4, p.z * 0.21))); }
struct Mix { cloud: f32, ash: f32, rain: f32, fair: f32 }
fn parts(p: vec3f) -> Mix {
  let edge = smoothstep(${f(z.radius + 1.5)}, ${f(z.radius - 9)}, length(p.xz)) * smoothstep(${f(z.tall)}, ${f(z.tall - 6)}, p.y); var m = Mix(0.0, 0.0, 0.0, 0.0); if (edge <= 0.0) { return m; }
  // Where the jet is young, noise pushes the whole shape about, because its skin alone is too thin to look torn.
  var spot = p; let far = length(p.xz);
  if (!clear_air && u.jet > 0.0 && far < 34.0 && p.y > u.peak - 1.0) { let q = vec3f(p.x, p.y - 34.0 * (u.t - 5.2), p.z) * 0.13; let k = 4.4 * smoothstep(34.0, 24.0, far) * smoothstep(u.peak, u.peak + 7.0, p.y) * smoothstep(8.6, 6.8, u.t); spot += k * (vec3f(q_noise(q), q_noise(q + 31.0), q_noise(q + 67.0)) + 0.55 * vec3f(q_noise(q * 2.3 + 5.0), q_noise(q * 2.3 + 36.0), q_noise(q * 2.3 + 72.0)) + 0.32 * vec3f(q_noise(q * 5.1 + 9.0), q_noise(q * 5.1 + 41.0), q_noise(q * 5.1 + 77.0))) * 1.6; }
  var s = vec4f(0.0); if (!clear_air) { s = soft(spot); } let thick = s.x + s.y;
  if (thick > 0.004) {
    let beat = u.t / ${f(BEAT)}; let wa = 1.0 - abs(2.0 * fract(beat) - 1.0); let wb = 1.0 - wa;
    let na = puff((p + textureSampleLevel(drift, smp, uvw(p), 0.0).xyz) * 0.115); let nb = puff((p + textureSampleLevel(drift_b, smp, uvw(p), 0.0).xyz) * 0.115 + 40.0);
    // The first blast grows faster than any pattern can follow. Its heaps are laid out around its middle and grow with it.
    let ball = p - vec3f(0.0, u.peak + 26.0 * max(u.t - 5.2, 0.0), 0.0); let blast = smoothstep(6.7, 5.9, u.t) * step(5.0, u.t); let nc = puff(normalize(ball + 1e-3) * 2.7 + vec3f(0.0, 3.0 - 0.9 * (u.t - 5.2), 0.0));
    let nm = clamp(0.5 + ((na - 0.5) * wa + (nb - 0.5) * wb) / sqrt(wa * wa + wb * wb), 0.0, 1.0); 
    // The same holds for the root of the column, where the jet is fastest.
    let stem = step(0.001, u.jet) * smoothstep(16.0, 10.0, length(p.xz)) * smoothstep(u.peak + 34.0, u.peak + 14.0, p.y); let ns = puff(vec3f(p.x, p.y - 48.0 * u.t, p.z) * 0.15 + 70.0);
    let n = mix(mix(nm, ns, stem), nc, blast);
    let body = 1.0 - exp(-1.9 * thick); let v = clamp(1.7 * (body - u.carve * (1.0 - n) * mix(0.6, 1.0, smoothstep(0.1, 0.6, thick))), 0.0, 1.0) * edge; m.ash = v * s.y / thick; m.cloud = v - m.ash;
  }
  let wet = s.z * 0.55 + 0.035 * shower(p); if (wet > 0.002) { m.rain = min(wet, 0.5) * streaks(p) * 0.35 * edge; }
  m.fair = max(fair(p), shelf(p)) * edge; return m;
}
@compute @workgroup_size(4, 4, 4) fn bake(@builtin(global_invocation_id) g: vec3u, @builtin(workgroup_id) w: vec3u) {
  if (g.x * 4u >= ${z.f}u || g.y >= ${z.fh}u || g.z >= ${z.f}u) { return; }
  clear_air = near_by[(w.z * ${Math.ceil(z.fh / 4)}u + w.y) * ${Math.ceil(z.f / 16)}u + w.x] == 0u;
  var v = vec4f(0.0); for (var k = 0u; k < 4u; k++) { let m = parts((vec3f(vec3u(g.x * 4u + k, g.y, g.z)) + 0.5) * ${f((2 * z.half) / z.f)} - vec3f(${f(z.half)}, 0.0, ${f(z.half)})); v[k] = sqrt(clamp(m.cloud + m.ash + m.rain + m.fair, 0.0, 1.0)); }
  fine[(g.z * ${z.fh}u + g.y) * ${z.f / 4}u + g.x] = pack4x8unorm(v);
}
fn value(i: vec3u) -> f32 { let q = min(i, vec3u(${z.f - 1}u, ${z.fh - 1}u, ${z.f - 1}u)); let v = unpack4x8unorm(done[(q.z * ${z.fh}u + q.y) * ${z.f / 4}u + (q.x >> 2u)])[q.x & 3u]; return v * v; }
@compute @workgroup_size(4, 4, 4) fn coarse(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= ${z.c}u || g.y >= ${z.ch}u || g.z >= ${z.c}u) { return; }
  let k = ${f(z.f / z.c)}; var sum = 0.0; for (var j = 0u; j < 27u; j++) { sum += value(vec3u((vec3f(g) + (vec3f(f32(j % 3u), f32((j / 3u) % 3u), f32(j / 9u)) + 0.5) / 3.0) * k)); }
  let p = (vec3f(g) + 0.5) * ${f((2 * z.half) / z.c)} - vec3f(${f(z.half)}, 0.0, ${f(z.half)}); let m = parts(p); let s = max(textureSampleLevel(load, smp, uvw(p), 0.0), vec4f(0.0));
  let all = s.x + s.y + s.z * 0.3 + 0.035 * shower(p) + m.fair + 1e-4;
  textureStore(thin, g, vec4f(sum / 27.0 * u.density, clamp(s.y / all, 0.0, 1.0), clamp((s.z * 0.3 + 0.035 * shower(p)) / all, 0.0, 1.0), 0.0));
}`,
  block: /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> fine: array<u32>;   // only read, but it shares a buffer with what is written
@group(0) @binding(1) var<storage, read_write> blocks: array<f32>;
fn row(x: i32, y: i32, z: i32) -> vec4f { return unpack4x8unorm(fine[(u32(clamp(z, 0, ${z.f - 1})) * ${z.fh}u + u32(clamp(y, 0, ${z.fh - 1}))) * ${z.f / 4}u + u32(clamp(x, 0, ${z.f / 4 - 1}))]); }
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= ${z.b}u || g.y >= ${z.bh}u || g.z >= ${z.b}u) { return; }
  let o = vec3i(g) * 8; var top = 0.0;
  for (var k = -1; k <= 8; k++) { for (var j = -1; j <= 8; j++) { for (var i = -1; i <= 2; i++) {
    var v = row(o.x / 4 + i, o.y + j, o.z + k); if (i == -1) { v = vec4f(0.0, 0.0, 0.0, v.w); } if (i == 2) { v = vec4f(v.x, 0.0, 0.0, 0.0); } top = max(top, max(max(v.x, v.y), max(v.z, v.w)));
  } } }
  blocks[(g.z * ${z.bh}u + g.y) * ${z.b}u + g.x] = top * top;
}`,
});

/** Where the finished cloud lies in its one buffer, in bytes: density of every cell, then the greatest density of each block, then the light. */
export function place(z: Sizes): { readonly fine: number; readonly blocks: number; readonly light: number; readonly size: number } {
  const up = (n: number): number => Math.ceil(n / 256) * 256, blocks = up(z.f * z.f * z.fh), light = blocks + up(z.b * z.b * z.bh * 4);
  return { fine: 0, blocks, light, size: light + up(z.c * z.c * z.ch * 32 + 32) };
}

/** Light that reaches each place of a coarse grid: sun, open sky, glare of the fire and lightning. Two vec4f per cell, and a header behind them. */
export const LIGHT = (z: Sizes): string => /* wgsl */ `${UNIFORMS}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var thin: texture_3d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var<storage, read_write> light: array<vec4f>;
@group(0) @binding(4) var<storage, read> ground: array<f32>;
fn uvw(p: vec3f) -> vec3f { return (p + vec3f(${f(z.half)}, 0.0, ${f(z.half)})) / vec3f(${f(2 * z.half)}, ${f(z.tall)}, ${f(2 * z.half)}); }
fn sigma(p: vec3f) -> f32 { let q = uvw(p); if (any(q <= vec3f(0.0)) || any(q >= vec3f(1.0))) { return 0.0; } return textureSampleLevel(thin, smp, q, 0.0).x; }
fn floor_at(p: vec3f) -> f32 { let q = uvw(p); if (any(q.xz <= vec2f(0.0)) || any(q.xz >= vec2f(1.0))) { return -9.0; } let i = vec2u(q.xz * ${f(z.n)}); return ground[i.y * ${z.n}u + i.x]; }
fn depth(p: vec3f, d: vec3f, first: f32, grow: f32, steps: i32) -> f32 { var tau = 0.0; var h = first; var t = 0.5 * first; for (var k = 0; k < steps; k++) { tau += sigma(p + d * t) * h; t += 0.5 * h; h *= grow; t += 0.5 * h; } return tau; }
fn between(p: vec3f, q: vec3f) -> f32 { let d = q - p; let n = 9.0; var tau = 0.0; for (var k = 0.5; k < n; k += 1.0) { tau += sigma(p + d * (k / n)); } return tau * length(d) / n; }
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= ${z.c}u || g.y >= ${z.ch}u || g.z >= ${z.c}u) { return; }
  let p = (vec3f(g) + 0.5) * ${f((2 * z.half) / z.c)} - vec3f(${f(z.half)}, 0.0, ${f(z.half)}); let i = (g.z * ${z.ch}u + g.y) * ${z.c}u + g.x;
  var open = 0.0;
  if (max(u.sun.x, u.sun.y) > 0.0005) {
    open = 1.0; var t = 1.5; for (var k = 0; k < 40; k++) { let q = p + u.dir * t; if (q.y > u.peak + 2.0) { break; } open = min(open, clamp(0.5 + (q.y - floor_at(q)) / (0.05 * t + 0.8), 0.0, 1.0)); t *= 1.12; }
    var beam = 0.0; for (var k = 0; k < 5; k++) { let a = f32(k) * 2.513; let o = 0.055 * (0.4 + 0.3 * f32(k % 3)); beam += exp(-0.8 * depth(p, normalize(u.dir + vec3f(o * cos(a), 1.6 * (f32(k) - 2.0) * 0.045, o * sin(a))), 1.6, 1.13, 21)); }
    open *= beam / 5.0;
  }
  var sky = 0.0; for (var k = 0; k < 5; k++) { let a = f32(k) * 1.2566; let d = select(vec3f(0.75 * cos(a), 0.66, 0.75 * sin(a)), vec3f(0.0, 1.0, 0.0), k == 4); sky += exp(-0.45 * depth(p, d, 2.0, 1.5, 7)); }
  let fire = vec3f(0.0, u.peak + 5.0, 0.0); let e = fire - p; let ember = u.ember * exp(-0.55 * between(p, fire)) / (dot(e, e) + 24.0);
  var flash = 0.0; for (var k = 0; k < 4; k++) { let s = u.strikes[k]; if (s.w > 0.0) { let d = s.xyz - p; flash += u.flash * s.w * exp(-0.3 * between(p, s.xyz)) / (dot(d, d) + 40.0); } }
  // Where lava meets the sea, it lights the steam from below.
  var shore = 0.0; for (var k = 0; k < 4; k++) { let s = u.entries[k]; if (s.z > 0.0) { let at = vec3f(s.x, 2.0, s.y); let d = at - p; shore += 0.3 * u.spare.x * s.z * exp(-0.4 * between(p, at)) / (dot(d, d) + 14.0); } }
  light[i * 2u] = vec4f(open, sky / 5.0, ember + shore, flash); light[i * 2u + 1u] = vec4f(textureLoad(thin, g, 0).yzw, 0.0);
  if (i == 0u) { let h = ${z.c * z.c * z.ch * 2}u; light[h] = vec4f(u.dir, u.night); light[h + 1u] = vec4f(u.sun, u.sky); }
}`;

/**
 * Rays meet the weather by delta tracking: free flights through blocks of known greatest density, and a collision is real
 * with the chance that the density there gives. So one ray sees cloud or what lies behind, and many rays see both in the
 * right proportion. Shadow rays do the same, which makes shadows soft. A collision remembers the direction of its ray.
 */
export const traceWgsl = (id: string, z: Sizes): string => /* wgsl */ `
fn ${id}_dice(o: vec3f, d: vec3f) -> vec3u { var v = (bitcast<vec3u>(o) * vec3u(0x9e3779b9u, 0x85ebca6bu, 0xc2b2ae35u)) ^ bitcast<vec3u>(d.yzx); v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3u(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
fn ${id}_roll(v: ptr<function, vec3u>) -> f32 { var x = (*v).x; x ^= x << 13u; x ^= x >> 17u; x ^= x << 5u; (*v).x = x; let y = (x + (*v).y) * 0x2545f491u; return f32((y ^ (y >> 15u)) >> 8u) * 5.9604645e-8; }
fn ${id}_cell(x: i32, y: i32, z: i32) -> f32 { let q = clamp(vec3i(x, y, z), vec3i(0), vec3i(${z.f - 1}, ${z.fh - 1}, ${z.f - 1})); let k = u32((q.z * ${z.fh} + q.y) * ${z.f / 4} + (q.x >> 2u)); let v = unpack4x8unorm(${id}_air[k >> 2u][k & 3u])[u32(q.x & 3)]; return v * v; }
fn ${id}_thick(p: vec3f) -> f32 {
  let g = (p + vec3f(${f(z.half)}, 0.0, ${f(z.half)})) * ${f(z.f / (2 * z.half))} - 0.5; let i = vec3i(floor(g)); let q = g - vec3f(i);
  return mix(mix(mix(${id}_cell(i.x, i.y, i.z), ${id}_cell(i.x + 1, i.y, i.z), q.x), mix(${id}_cell(i.x, i.y + 1, i.z), ${id}_cell(i.x + 1, i.y + 1, i.z), q.x), q.y),
    mix(mix(${id}_cell(i.x, i.y, i.z + 1), ${id}_cell(i.x + 1, i.y, i.z + 1), q.x), mix(${id}_cell(i.x, i.y + 1, i.z + 1), ${id}_cell(i.x + 1, i.y + 1, i.z + 1), q.x), q.y), q.z);
}
fn ${id}_most(c: vec3i) -> f32 { let k = u32((c.z * ${z.bh} + c.y) * ${z.b} + c.x); return bitcast<f32>(${id}_air[${place(z).blocks / 16}u + (k >> 2u)][k & 3u]); }
fn ${id}_haze(p: vec3f, k: f32) -> f32 { return k * exp(-p.y / 13.0) * smoothstep(${f((z.radius + 1) ** 2)}, ${f((z.radius - 14) ** 2)}, dot(p.xz, p.xz)); }
fn ${id}_code(d: vec3f) -> u32 { var o = d.xy / (abs(d.x) + abs(d.y) + abs(d.z)); if (d.z < 0.0) { o = (1.0 - abs(o.yx)) * select(vec2f(-1.0), vec2f(1.0), o >= vec2f(0.0)); } return pack2x16snorm(o); }
fn ${id}_way(e: u32) -> vec3f { let o = unpack2x16snorm(e); var n = vec3f(o, 1.0 - abs(o.x) - abs(o.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0); return normalize(n); }
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  let lo = vec3f(${f(-z.half)}, 0.0, ${f(-z.half)}); let size = ${f((2 * z.half) / z.b)}; let v = select(d, vec3f(1e-12), abs(d) < vec3f(1e-12)); let inv = 1.0 / v; let long = length(d);
  let q0 = (lo - o) * inv; let q1 = (vec3f(${f(z.half)}, ${f(z.tall)}, ${f(z.half)}) - o) * inv; let lower = min(q0, q1); let upper = max(q0, q1);
  var t = max(max(lower.x, lower.y), max(lower.z, 0.0)); let end = min(min(upper.x, upper.y), min(upper.z, tmax)); if (t >= end) { return TracedHit(INF, 0u); }
  var dice = ${id}_dice(o, d); let haze = select(a.y, 0.0, any_hit); let n = vec3i(${z.b}, ${z.bh}, ${z.b});
  var c = clamp(vec3i(floor((o + v * t - lo) / size)), vec3i(0), n - 1); let dir = vec3i(sign(v)); let step_t = abs(size * inv); var next = (lo + (vec3f(c) + step(vec3f(0.0), v)) * size - o) * inv;
  for (var k = 0u; k < 160u; k++) {
    let out = min(min(next.x, next.y), min(next.z, end));
    let most = (${id}_most(c) * a.x + haze * exp(-f32(c.y) * size / 13.0)) * long;
    if (most > 1e-7) {
      for (var j = 0u; j < 256u; j++) {
        t -= log(1.0 - ${id}_roll(&dice)) / most; if (t >= out) { break; }
        let p = o + v * t; if (${id}_roll(&dice) * most < (${id}_thick(p) * a.x + ${id}_haze(p, haze)) * long) { return TracedHit(t, ${id}_code(d / long)); }
      }
    }
    t = out; if (t >= end) { break; }
    if (next.x <= next.y && next.x <= next.z) { c.x += dir.x; next.x += step_t.x; } else if (next.y <= next.z) { c.y += dir.y; next.y += step_t.y; } else { c.z += dir.z; next.z += step_t.z; }
    if (any(c < vec3i(0)) || any(c >= n)) { break; }
  }
  return TracedHit(INF, 0u);
}
fn ${id}_lobe(c: f32, g: f32) -> f32 { let k = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (12.5663706 * k * sqrt(k)); }
fn ${id}_lit(i: vec3i, k: u32) -> vec4f { let q = clamp(i, vec3i(0), vec3i(${z.c - 1}, ${z.ch - 1}, ${z.c - 1})); return bitcast<vec4f>(${id}_air[${place(z).light / 16}u + u32((q.z * ${z.ch} + q.y) * ${z.c} + q.x) * 2u + k]); }
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  let d = ${id}_way(prim); let g = (p + vec3f(${f(z.half)}, 0.0, ${f(z.half)})) * ${f(z.c / (2 * z.half))} - 0.5; let i = vec3i(floor(g)); let q = g - vec3f(i); var l = vec4f(0.0); var m = vec4f(0.0);
  for (var k = 0; k < 8; k++) { let o = vec3i(k & 1, (k >> 1u) & 1, k >> 2u); let w = mix(1.0 - q, q, vec3f(o)); let f = w.x * w.y * w.z; l += f * ${id}_lit(i + o, 0u); m += f * ${id}_lit(i + o, 1u); }
  let h = ${place(z).light / 16 + z.c * z.c * z.ch * 2}u; let sun = bitcast<vec4f>(${id}_air[h]); let shine = bitcast<vec4f>(${id}_air[h + 1u]); let c = dot(d, sun.xyz); let day = 1.0 - sun.w;
  let haze = ${id}_haze(p, a.y); let cloud = ${id}_thick(p) * a.x;
  let blue = mix(vec3f(0.26, 0.47, 1.0), vec3f(0.05, 0.08, 0.17), sun.w) * shine.w; let fire = vec3f(1.0, 0.25, 0.035) * l.z; let bolt = vec3f(0.62, 0.7, 1.0) * l.w; let moon = vec3f(0.35, 0.5, 0.8) * 0.12 * sun.w * l.y;
  // Thick cloud passes light on many times, so its dark side is lifted by light that has lost its direction.
  let white = mix(vec3f(0.98, 0.98, 0.98), vec3f(0.34, 0.3, 0.275), m.x); let deep = pow(l.x, 0.28);
  let sheen = 0.62 * ${id}_lobe(c, 0.72) + 0.38 * ${id}_lobe(c, -0.22); var glow = white * (shine.xyz * (l.x * sheen * 1.25 + deep * mix(0.052, 0.024, m.x)) + blue * l.y * 0.34 + moon + (fire + bolt) * 0.28);
  // Drops send a bow back at 42 degrees and a fainter one at 51, with the colours turned round.
  if (m.y > 0.01) {
    let angle = degrees(acos(clamp(-c, -1.0, 1.0))); let first = exp(-pow((vec3f(angle) - vec3f(42.35, 41.6, 40.85)) / 0.62, vec3f(2.0))); let second = exp(-pow((vec3f(angle) - vec3f(50.5, 51.7, 53.0)) / 1.1, vec3f(2.0)));
    let bow = a.z * (0.55 * first + 0.045 * second) + 0.012 + 0.03 * smoothstep(41.0, 20.0, angle) + 0.25 * ${id}_lobe(c, 0.8);
    glow = mix(glow, shine.xyz * l.x * bow * 1.6 + blue * l.y * 0.2 + moon * 0.7 + (fire + bolt) * 0.12, m.y);
  }
  let air = shine.xyz * l.x * (vec3f(0.2, 0.42, 1.0) * 0.0597 * (1.0 + c * c) * 1.5 + vec3f(0.9, 0.8, 0.7) * 0.4 * ${id}_lobe(c, 0.7)) + blue * l.y * 0.2 + moon * 0.5 + (fire + bolt) * 0.09;
  return TracedPoint(-d, vec4f((air * haze + glow * cloud) / max(haze + cloud, 1e-9), 1.0));
}`;
export const skinWgsl = (id: string): string => /* wgsl */ `
fn ${id}(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).base = vec3f(0.0); (*s).emission = (*s).data.xyz; }`;
