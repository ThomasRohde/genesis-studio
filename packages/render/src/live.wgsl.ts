import { EDGE_WGSL } from './pathtracer.wgsl.ts';

/**
 * Filters of a moving picture. Every picture has one path per pixel, or a few, at a part of the size of the window. Light is followed
 * from picture to picture along the surfaces that it lies on (after Schied et al. 2017), and a second, quicker memory bounds how long
 * old light stays (after Zhdan 2021). What is left of the noise is smoothed along the surfaces. At last all pictures so far together
 * fill in the full size, because each of them samples another place inside its pixels.
 */
const COMMON = /* wgsl */ `
struct U {
  size: vec2u, was: vec2u,               // traced size now and in the picture before
  shown: vec2u, planes: u32, flags: u32,  // planes of the guides before the moving ones. Flags: 1 nothing before, 2 a volume, 4 a medium, 8 beams
  jitter: vec2f, samples: f32, strength: f32,
  pos: vec3f, lens: f32, right: vec3f, focus: f32, up: vec3f, most: f32, forward: vec3f, still: f32,
  o_pos: vec3f, o0: f32, o_right: vec3f, o1: f32, o_up: vec3f, o2: f32, o_forward: vec3f, o3: f32,
}
@group(0) @binding(0) var<uniform> u: U;
struct Skin { slow: vec4f, quick: vec4f, face: vec4f, colour: vec4f }  // light and its mean square, quick light and length, normal and depth, colour and log depth
struct Veil { slow: vec4f, quick: vec4f, more: vec4f }                 // light and cover, the same quickly, then length, depth, mean squares of both
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn inside(q: vec2i, size: vec2u) -> bool { return all(q >= vec2i(0)) && all(q < vec2i(size)); }
fn at(q: vec2i) -> u32 { let s = clamp(q, vec2i(0), vec2i(u.size) - 1); return u32(s.y) * u.size.x + u32(s.x); }
fn way(p: vec2f) -> vec3f { let n = (p - vec2f(u.size) * 0.5) * 2.0 / f32(u.size.x); return u.forward + u.right * n.x - u.up * n.y; }
fn way_was(p: vec2f) -> vec3f { let n = (p - vec2f(u.was) * 0.5) * 2.0 / f32(u.was.x); return u.o_forward + u.o_right * n.x - u.o_up * n.y; }
// A place seen from the camera before: pixel and depth. Depth 0 stands for infinitely far.
fn before(p: vec2f, z: f32, moved: vec3f) -> vec4f {
  let d = way(p); var q = d; if (z > 0.0) { q = d * z + (u.pos - u.o_pos) - moved; }
  let deep = dot(q, u.o_forward); if (deep <= 1e-9) { return vec4f(-1e3, -1e3, 0.0, 0.0); }
  let n = vec2f(dot(q, u.o_right) / dot(u.o_right, u.o_right), -dot(q, u.o_up) / dot(u.o_up, u.o_up)) / deep;
  return vec4f(n * 0.5 * f32(u.was.x) + vec2f(u.was) * 0.5, deep, 1.0);
}
// From traced pixels to places in the window, 0 to 1. The traced picture may be a fraction of a pixel taller, which must not stretch it.
fn placed(p: vec2f, size: vec2u) -> vec2f { return (p - vec2f(size) * 0.5) / (f32(size.x) * vec2f(1.0, f32(u.shown.y) / f32(u.shown.x))) + 0.5; }
// Radius of the blur disc of the lens in traced pixels.
fn disc(z: f32) -> f32 { return u.lens * abs(1.0 / u.focus - select(0.0, 1.0 / z, z > 0.0)); }
`;

export const FOLLOW_SKIN = /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> accum: array<vec4f>;
@group(0) @binding(2) var<storage, read> guide: array<vec4f>;
@group(0) @binding(3) var<storage, read> old: array<Skin>;
@group(0) @binding(4) var<storage, read_write> next: array<Skin>;
fn light(i: u32) -> vec3f {
  var c = accum[i].rgb; if ((u.flags & 4u) != 0u) { c = max(c - guide[u.size.x * u.size.y * 2u + i].rgb, vec3f(0.0)); }
  if ((u.flags & 8u) != 0u) { c += guide[u.size.x * u.size.y * 3u + i].rgb; }   // light of beams, from the photons
  return c / max(guide[i * 2u].rgb, vec3f(0.03) * u.samples);
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let g0 = guide[i * 2u] / u.samples; let g1 = guide[i * 2u + 1u] / u.samples; let m = guide[u.size.x * u.size.y * u.planes + i];
  let z = abs(m.w); let glass = m.w < 0.0; var x = light(i); let soft = smoothstep(0.7, 1.6, select(0.0, disc(z), z > 0.0));
  // Where the picture before had this place.
  let b = before(vec2f(q) + 0.5, z, m.xyz); var h = Skin(vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0)); var ws = 0.0;
  if ((u.flags & 1u) == 0u && b.w > 0.0) {
    let f = b.xy - 0.5; let base = floor(f); let r = f - base; let here = way_was(b.xy) * b.z; let n = normalize(g1.xyz + 1e-9);
    for (var ring = 0; ring < 2 && ws < 0.01; ring++) {
      for (var k = 0; k < 4 + ring * 5; k++) {
        let o = select(vec2i(k & 1, k >> 1u), vec2i(k % 3, k / 3) - 1 + vec2i(round(r)), ring == 1); let p = vec2i(base) + o; if (!inside(p, u.was)) { continue; }
        let s = old[u32(p.y) * u.was.x + u32(p.x)]; let zs = abs(s.face.w);
        if ((zs == 0.0) != (z == 0.0) || (s.face.w < 0.0) != glass) { continue; }
        if (z > 0.0) {
          let gap = way_was(vec2f(p) + 0.5) * zs - here; let off = select(abs(dot(gap, n)), abs(zs - b.z), glass || soft > 0.5);
          if (off > b.z * mix(0.012, 0.15, soft) || (soft < 0.5 && !glass && dot(normalize(s.face.xyz + 1e-9), n) < 0.6)) { continue; }
        }
        let w = select(mix(1.0 - r.x, r.x, f32(o.x)) * mix(1.0 - r.y, r.y, f32(o.y)), 0.02, ring == 1);
        h.slow += s.slow * w; h.quick += s.quick * w; h.face += vec4f(s.face.xyz, 0.0) * w; h.colour += s.colour * w; ws += w;
      }
    }
  }
  var length_ = 0.0;
  if (ws > 0.004) { h.slow /= ws; h.quick /= ws; h.face /= ws; h.colour /= ws; length_ = h.quick.w; }
  // One path that found something very bright would stay visible for a long time. It may be some times brighter than what is around it now or was here before.
  // Tighter bounds would darken small bright things, such as the light on a crowd of grains.
  var around = 0.0; var many = 0.0;
  for (var k = 0; k < 24; k++) { let c = select(k, k + 1, k >= 12); let p = q + vec2i(c % 5, c / 5) - 2; if (inside(p, u.size)) { around += lum(light(at(p))); many += 1.0; } }
  let cap = 10.0 * max(around / max(many, 1.0), lum(h.slow.rgb)) + 1e-4; let lx = lum(x); if (lx > cap) { x *= cap / lx; }
  let y = lum(x); length_ = min(length_ + 1.0, u.most); let a = 1.0 / length_;
  var s: Skin;
  s.slow = vec4f(mix(h.slow.rgb, x, a), mix(h.slow.a, y * y, max(a, 0.08)));
  s.quick = vec4f(mix(h.quick.rgb, x, max(a, 0.28)), length_);
  // The lens blurs what the guides say as well, so there they are averaged like light. Elsewhere they are exact in every picture.
  let keep = mix(1.0, a, soft);
  s.face = vec4f(mix(h.face.xyz, g1.xyz, keep), m.w); s.colour = mix(h.colour, g0, keep);
  next[i] = s;
}`;

export const SETTLE_SKIN = /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read_write> skin: array<Skin>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let face = skin[i].face; let slow = skin[i].slow; let long = skin[i].quick.w; let n = normalize(face.xyz + 1e-9);
  if (face.w == 0.0) { dst[i] = vec4f(slow.rgb, 0.0); return; }
  var m = vec3f(0.0); var mm = vec3f(0.0); var ws = 0.0;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) {
    let p = q + vec2i(x, y); if (!inside(p, u.size)) { continue; } let j = at(p); let f = skin[j].face; if (f.w * face.w <= 0.0) { continue; }
    let w = max(select(pow(max(dot(normalize(f.xyz + 1e-9), n), 0.0), 8.0) * exp(-abs(abs(f.w) - abs(face.w)) / abs(face.w) * 20.0), 1.0, all(p == q)), 1e-3); let c = skin[j].quick.rgb;
    m += c * w; mm += c * c * w; ws += w;
  } }
  m /= ws; let dev = sqrt(max(mm / ws - m * m, vec3f(0.0)));
  // Old light may differ from the quick one by what noise explains, not more. This is what lets shadows and reflections move.
  let room = dev * 2.0 + 0.02 * m; let kept = select(slow.rgb, clamp(slow.rgb, m - room, m + room), long > 3.0);
  let shift = saturate(length(kept - slow.rgb) / (length(room) + 1e-6)); let l = lum(kept);
  var v = max(slow.a - lum(slow.rgb) * lum(slow.rgb), 0.0) / long; let spread = lum(dev); 
  if (long < 5.0) { v = max(v, spread * spread * 4.0 / long); }
  skin[i].slow = vec4f(kept, max(slow.a, l * l)); skin[i].quick.w = mix(long, min(long, 6.0), shift);
  dst[i] = vec4f(kept, v);
}`;

/** Smooths light along surfaces, in steps of growing size, as far as its noise explains the differences. */
export const SMOOTH_SKIN = (step: number): string => /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> skin: array<Skin>;
@group(0) @binding(2) var<storage, read> src: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> dst: array<vec4f>;
fn deep(q: vec2i) -> f32 { return skin[at(q)].colour.a; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let c = src[i]; let face = skin[i].face; let colour = skin[i].colour; if (face.w <= 0.0) { dst[i] = c; return; }
  var v = 0.0; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { v += src[at(q + vec2i(x, y))].a * f32((2 - abs(x)) * (2 - abs(y))) / 16.0; } }
  let sigma = u.strength * sqrt(max(v, 0.0)) + 1e-5; let lc = lum(c.rgb); let gn = face.xyz; let trust = pow(clamp(length(gn), 0.0, 1.0), 12.0);
  let dz = max(abs(deep(q + vec2i(1, 0)) - deep(q - vec2i(1, 0))), abs(deep(q + vec2i(0, 1)) - deep(q - vec2i(0, 1)))) * 0.5;
  var kernel = array<f32, 3>(0.375, 0.25, 0.0625); var sum = c.rgb * 0.140625; var ws = 0.140625; var vs = c.a * 0.140625 * 0.140625;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) {
    let o = vec2i(x, y) * ${step}; let p = q + o; if ((x == 0 && y == 0) || !inside(p, u.size)) { continue; }
    let j = at(p); let f = skin[j].face; if (f.w * face.w <= 0.0) { continue; } let s = src[j]; let k = skin[j].colour;
    let wn = pow(clamp(dot(normalize(f.xyz + 1e-6), normalize(gn + 1e-6)), 0.0, 1.0), mix(2.0, 64.0, trust)) * exp(-abs(length(f.xyz) - length(gn)) * mix(2.0, 10.0, trust));
    let wz = exp(-abs(k.a - colour.a) / (dz * length(vec2f(o)) + mix(0.05, 4e-4, trust))); let wl = exp(-abs(lum(s.rgb) - lc) / sigma);
    let w = kernel[abs(x)] * kernel[abs(y)] * wn * wz * wl; sum += s.rgb * w; ws += w; vs += s.a * w * w;
  } }
  dst[i] = vec4f(sum / ws, vs / (ws * ws));
}`;

// Light of a volume or of haze lies in front of the surfaces and knows nothing of them. It has its own memory and its own smoothing.
export const FOLLOW_VEIL = /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> guide: array<vec4f>;
@group(0) @binding(2) var<storage, read> old: array<Veil>;
@group(0) @binding(3) var<storage, read_write> next: array<Veil>;
fn now(i: u32) -> vec4f {
  let all_ = u.size.x * u.size.y; var c = vec4f(0.0);
  if ((u.flags & 4u) != 0u) { c = vec4f(guide[all_ * 2u + i].rgb, 0.0); }
  if ((u.flags & 2u) != 0u) { c += guide[all_ * (u.planes + 2u) + i]; }
  return c / u.samples;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let all_ = u.size.x * u.size.y; var x = now(i); let surface = abs(guide[all_ * u.planes + i].w);
  // Depth of the volume: the mean of the rays around that met it. Haze counts as half way to the surface.
  var z = select(surface * 0.5, 0.0, surface == 0.0);
  var far = 0.0; var hits = 0.0; var around = 0.0; var many = 0.0;
  for (var y = -2; y <= 2; y++) { for (var k = -2; k <= 2; k++) { let p = q + vec2i(k, y); if (!inside(p, u.size)) { continue; } let j = at(p); let c = now(j); if (j != i) { around += lum(c.rgb); many += 1.0; }
    if ((u.flags & 2u) != 0u) { far += guide[all_ * (u.planes + 1u) + j].w; hits += c.a * u.samples; } } }
  if (hits > 0.0) { z = far / hits / length(way(vec2f(q) + 0.5)); } else if ((u.flags & 2u) != 0u) { z = surface; }
  let b = before(vec2f(q) + 0.5, z, vec3f(0.0)); var h = Veil(vec4f(0.0), vec4f(0.0), vec4f(0.0)); var ws = 0.0;
  if ((u.flags & 1u) == 0u && b.w > 0.0) {
    let f = b.xy - 0.5; let base = floor(f); let r = f - base;
    for (var k = 0; k < 4; k++) { let o = vec2i(k & 1, k >> 1u); let p = vec2i(base) + o; if (!inside(p, u.was)) { continue; } let s = old[u32(p.y) * u.was.x + u32(p.x)]; let w = mix(1.0 - r.x, r.x, f32(o.x)) * mix(1.0 - r.y, r.y, f32(o.y)); h.slow += s.slow * w; h.quick += s.quick * w; h.more += s.more * w; ws += w; }
  }
  var long = 0.0; if (ws > 0.05) { h.slow /= ws; h.quick /= ws; h.more /= ws; long = h.more.x; }
  let cap = 4.0 * max(around / max(many, 1.0), lum(h.quick.rgb)) + 1e-4; let lx = lum(x.rgb); if (lx > cap && (u.flags & 2u) == 0u) { x = vec4f(x.rgb * cap / lx, x.a); }
  // Smoke rolls and nothing says where it went, so a memory would smear it, and where it is thick it has little noise to begin with.
  // Where it is thin only few rays meet it, and each of them would be a speck. Haze and beams stay where they are.
  long = min(long + 1.0, select(u.most, mix(4.0, 1.5, smoothstep(0.08, 0.4, hits / ((many + 1.0) * u.samples))), (u.flags & 2u) != 0u)); let a = 1.0 / long; let l = lum(x.rgb);
  next[i] = Veil(mix(h.slow, x, a), mix(h.quick, x, max(a, 0.2)), vec4f(long, z, mix(h.more.zw, vec2f(l * l, x.a * x.a), max(a, 0.06))));
}`;

export const SETTLE_VEIL = /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read_write> veil: array<Veil>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> noise: array<vec2f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let slow = veil[i].slow; let more = veil[i].more; var m = vec4f(0.0); var mm = vec4f(0.0); var ws = 0.0;
  for (var y = -3; y <= 3; y++) { for (var x = -3; x <= 3; x++) { let p = q + vec2i(x, y); if (!inside(p, u.size)) { continue; } let c = veil[at(p)].quick; m += c; mm += c * c; ws += 1.0; } }
  m /= ws; let dev = sqrt(max(mm / ws - m * m, vec4f(0.0))); let room = dev * 1.6 + 0.02 * m; let kept = select(slow, clamp(slow, m - room, m + room), more.x > 3.0);
  veil[i].slow = kept; veil[i].more.x = mix(more.x, min(more.x, 6.0), saturate(length(kept - slow) / (length(room) + 1e-6)));
  let l = lum(kept.rgb); var v = max(more.zw - vec2f(l * l, kept.a * kept.a), vec2f(0.0)) / more.x; if (more.x < 5.0) { v = max(v, vec2f(pow(lum(dev.rgb), 2.0), dev.a * dev.a) * 4.0 / more.x); }
  dst[i] = kept; noise[i] = v;
}`;

export const SMOOTH_VEIL = (step: number): string => /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> skin: array<Skin>;
@group(0) @binding(2) var<storage, read> src: array<vec4f>;
@group(0) @binding(3) var<storage, read> noise: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> dst: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let c = src[i]; let deep = skin[i].colour.a; let l = lum(c.rgb);
  var v = vec2f(0.0); var thick = 0.0; for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let j = at(q + vec2i(x, y)); let w = f32((2 - abs(x)) * (2 - abs(y))) / 16.0; v += noise[j] * w; thick += src[j].a * w; } }
  let sigma = u.strength * select(1.0, mix(1.0, 0.15, smoothstep(0.08, 0.4, thick)), (u.flags & 2u) != 0u) * sqrt(v) * ${(1 / Math.sqrt(step)).toFixed(3)} + vec2f(1e-5, 1e-3); var kernel = array<f32, 3>(0.375, 0.25, 0.0625); var sum = vec4f(0.0); var ws = 0.0;
  let dz = max(abs(skin[at(q + vec2i(1, 0))].colour.a - skin[at(q - vec2i(1, 0))].colour.a), abs(skin[at(q + vec2i(0, 1))].colour.a - skin[at(q - vec2i(0, 1))].colour.a)) * 0.5;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) {
    let o = vec2i(x, y) * ${step}; let p = q + o; if (!inside(p, u.size)) { continue; } let j = at(p); let s = src[j]; let d = abs(vec2f(lum(s.rgb) - l, s.a - c.a)) / sigma;
    let w = kernel[abs(x)] * kernel[abs(y)] * exp(-d.x - d.y - abs(skin[j].colour.a - deep) / (dz * length(vec2f(o)) + 0.12)); sum += s * w; ws += w;
  } }
  dst[i] = sum / ws;
}`;

/** Puts the parts together and says where each pixel was before, from 0 to 1. */
export const JOIN = (veiled: boolean): string => /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> guide: array<vec4f>;
@group(0) @binding(2) var<storage, read> skin: array<Skin>;
@group(0) @binding(3) var<storage, read_write> light: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> flow: array<vec4f>;
${veiled ? '@group(0) @binding(6) var<storage, read> air: array<vec4f>;\n@group(0) @binding(7) var<storage, read> veil: array<Veil>;' : ''}
fn clean(q: vec2i) -> vec3f { return guide[u.size.x * u.size.y * (u.planes + 1u) + at(q)].rgb / u.samples; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let all_ = u.size.x * u.size.y; let s = skin[i]; var pure = clean(q);
  if (s.face.w < 0.0) {
    // Mirrors and glass show other things, which smoothing along the surface would smear. Only single dots go, brighter or darker than everything around them.
    var lo = 1e9; var hi = 0.0; var lo2 = 1e9; var hi2 = 0.0; let l = lum(pure);
    for (var k = 0; k < 9; k++) { let p = q + vec2i(k % 3, k / 3) - 1; if (k == 4 || !inside(p, u.size)) { continue; } if (skin[at(p)].face.w >= 0.0) { continue; } let c = lum(clean(p));
      if (c < lo) { lo2 = lo; lo = c; } else { lo2 = min(lo2, c); } if (c > hi) { hi2 = hi; hi = c; } else { hi2 = max(hi2, c); } }
    if (hi2 > 0.0 && lo2 < 1e9) { pure *= clamp(l, min(lo2, hi2), max(lo2, hi2)) / max(l, 1e-6); }
  }
  let mirrored = pure / max(s.colour.rgb, vec3f(0.03));
  let m = guide[all_ * u.planes + i]; var z = abs(m.w); var moved = m.xyz;
  var c = select(vec3f(0.0), light[i].rgb * max(s.colour.rgb, vec3f(0.03)), z > 0.0) + pure;
${veiled ? '  let a = air[i]; c = c * saturate(1.0 - a.a) + a.rgb; if (a.a > 0.5) { z = veil[i].more.y; moved = vec3f(0.0); }' : ''}
  if (z == 0.0 && (u.flags & 8u) != 0u) { c += guide[all_ * 3u + i].rgb / u.samples; }
  dst[i] = vec4f(min(c, vec3f(60000.0)), ${veiled ? 'select(0.0, -1.0, (u.flags & 2u) != 0u && a.a > 0.02)' : '0.0'}); if (s.face.w < 0.0) { light[i] = vec4f(mirrored, 0.0); }   // DRESS hangs it on the sharp outlines
  let b = before(vec2f(q) + 0.5, z, moved); flow[i] = vec4f(placed(b.xy, u.was) - placed(vec2f(q) + 0.5, u.size), select(z, 1e20, z == 0.0), b.w);
}`;

/**
 * Hangs the light of the small picture on the outlines of the large one. Each large pixel takes the light of the small ones around it that
 * lie on the same surface. Where the lens blurs, the small picture is as good and shows the blur, so it is taken as it is.
 */
export const DRESS = (veiled: boolean): string => /* wgsl */ `${COMMON}${EDGE_WGSL}
@group(0) @binding(1) var<storage, read> edges: array<Edge>;
@group(0) @binding(2) var<storage, read> skin: array<Skin>;
@group(0) @binding(3) var<storage, read> light: array<vec4f>;
@group(0) @binding(4) var<storage, read> plain: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(6) var<storage, read_write> flow: array<vec4f>;
${veiled ? '@group(0) @binding(7) var<storage, read> air: array<vec4f>;\n@group(0) @binding(8) var<storage, read> veil: array<Veil>;' : ''}
fn unfold(e: u32) -> vec3f { let f = unpack2x16snorm(e); var n = vec3f(f, 1.0 - abs(f.x) - abs(f.y)); let t = max(-n.z, 0.0); n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0); return normalize(n); }
fn glow_of(v: u32) -> vec3f { return vec3f(vec3u(v, v >> 9u, v >> 18u) & vec3u(511u)) / 511.0 * exp2(f32(v >> 27u) - 15.0) * select(1.0, 0.0, v == 0u); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.size)) { return; }
  let q = vec2i(g.xy); let i = at(q); let e = edges[i]; let z = abs(e.depth); let n = unfold(e.turn); let few = vec2i(vec2f(u.o0, u.o1)); let tall = vec2f(1.0, f32(u.shown.y) / f32(u.shown.x));
  let uv = placed(vec2f(q) + 0.5 + u.jitter, u.size); let p = (uv - 0.5) * u.o0 * tall + vec2f(few) * 0.5 - vec2f(u.o2, u.o3); let base = vec2i(floor(p)); let ray = way(vec2f(q) + 0.5 + u.jitter);
  let reach = z * 2.0 * length(u.right) / u.o0;   // what a small pixel covers there
  let few_ = vec2u(few); let mirrored = e.depth < 0.0; let glass = mirrored && (e.look >> 24u) < 128u;
  var l = vec3f(0.0); var ws = 0.0; var ll = 0.0; var c0 = vec3f(0.0); var cw = 0.0; var blur = 0.0; var met = vec3f(0.0); var low = vec3f(0.0); var gs = 0.0;${veiled ? ' var a = vec4f(0.0); var deep = 0.0;' : ''}
  for (var k = 0; k < 9; k++) {
    let o = base + vec2i(k % 3, k / 3) - 1; if (any(o < vec2i(0)) || any(o >= few)) { continue; }
    let j = u32(o.y * few.x + o.x); let f = skin[j].face; let zs = abs(f.w); let d = vec2f(o) + 0.5 - p; let w = exp(-dot(d, d) * 1.6);
    c0 += plain[j].rgb * w; cw += w;${veiled ? ' a += air[j] * w; deep += veil[j].more.y * w;' : ''}
    if (zs > 0.0 && (z == 0.0 || zs < z * 1.02)) { blur = max(blur, smoothstep(0.7, 1.6, disc(zs) * u.o0 / f32(u.size.x))); }
    if (z == 0.0 || zs == 0.0) { continue; }
    let there = u.forward + u.right * (((vec2f(o) + 0.5 + vec2f(u.o2, u.o3)).x - 0.5 * u.o0) * 2.0 / u.o0) - u.up * (((vec2f(o) + 0.5 + vec2f(u.o2, u.o3)).y - 0.5 * u.o1) * 2.0 / u.o0);
    let gap = abs(dot(there * zs - ray * z, n)) / max(reach, 1e-9); let turn = max(dot(n, normalize(f.xyz + 1e-9)), 0.0);
    let y = lum(light[j].rgb); let alike = select(0.02, 1.0, (f.w < 0.0) == (e.depth < 0.0));
    // What glass shows has little to do with where its surface lies, and single sparks in it would look like dirt.
    let same = select(w * (exp(-gap * 3.0) * pow(turn, 12.0) * alike + 1e-5), exp(-dot(d, d) * 0.9) * alike, glass); let v = same / (select(4.0, 0.5, glass) + y); l += light[j].rgb * v; ll += y * y * v; ws += v;
    // Mirrored lamps have outlines of their own. How much of them the small pixels see is smooth, so they are taken off here and put back sharp.
    if (e.shine != 0u || mirrored) {
      let at_ = (placed(vec2f(o) + 0.5 + vec2f(u.o2, u.o3), few_) - 0.5) * f32(u.size.x) * tall + vec2f(u.size) * 0.5; let near = edges[at(vec2i(floor(at_)))]; let s = glow_of(near.shine);
      low += s * v; let m = lum(s); if (m > 0.0) { met += min(light[j].rgb / max(s, vec3f(1e-5)), vec3f(1.0)) * m * same; gs += m * same; }
    }
  }
  c0 /= max(cw, 1e-6);
  var spread = 0.0;
  if (blur > 0.0) {
    // The lens spreads what lies here over some small pixels, and each of them saw only one place of the lens. So the pictures before count more here.
    var s = vec3f(0.0); var sw = 0.0; var t = 0.0; var tt = 0.0; var tw = 0.0;
    for (var k = 0; k < 25; k++) { let o = base + vec2i(k % 5, k / 5) - 2; if (any(o < vec2i(0)) || any(o >= few)) { continue; } let d = vec2f(o) + 0.5 - p; let near = max(1.0 - dot(d, d) / 6.25, 0.0); let c = plain[u32(o.y * few.x + o.x)].rgb; let w = near * near / (2.0 + lum(c)); s += c * w; sw += w; let v = lum(c) / (4.0 + lum(c)); t += v * near; tt += v * v * near; tw += near; }
    c0 = s / max(sw, 1e-6); spread = blur * 0.8 * sqrt(max(tt / max(tw, 1e-6) - t * t / max(tw * tw, 1e-6), 0.0));
  }
  var c = c0; var loose = 0.0;
  // Small parts fit between the small pixels, so nothing says what stands before their lamps. Most of the time nothing does.
  let own = lum(glow_of(e.shine)) * 0.12; if (own > 0.0) { met += vec3f(0.75 * own); gs += own; }
  if (ws > 0.0) {
    l /= ws; if (gs > 0.0) { let seen = clamp(met / gs, vec3f(0.0), vec3f(1.0)); l = max(l - seen * low / ws, vec3f(0.0)) + seen * glow_of(e.shine); }
    let look = unpack4x8unorm(e.look).rgb; c = l * max(look * look, vec3f(0.03)) + glow_of(e.glow); let m = 4.0 + max(c.r, max(c.g, c.b));
    loose = sqrt(max(ll / ws - lum(l) * lum(l), 0.0)) * lum(look * look) * 4.0 / (m * m); if (mirrored) { loose = 0.0; }   // glass sparkles, and every spark would stay
  } else if (z == 0.0 && (u.flags & 8u) == 0u) { c = glow_of(e.glow); }
  var far = z; var moved = e.moved;
${veiled ? `  a /= max(cw, 1e-6); if (ws > 0.0 || (z == 0.0 && (u.flags & 8u) == 0u)) { c = c * saturate(1.0 - a.a) + a.rgb; } if (a.a > 0.5) { far = deep / max(cw, 1e-6); moved = vec3f(0.0); }` : ''}
  dst[i] = vec4f(min(mix(c, c0, blur), vec3f(60000.0)), ${veiled ? 'select(max(loose, spread), -1.0, (u.flags & 2u) != 0u && a.a > 0.02)' : 'max(loose, spread)'});
  let b = before(vec2f(q) + 0.5, far, moved); flow[i] = vec4f(placed(b.xy, u.was) - placed(vec2f(q) + 0.5, u.size), select(far, 1e20, far == 0.0), b.w);
}`;

/** Fills in the full size from all pictures so far. */
export const GROW = /* wgsl */ `${COMMON}
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read> flow: array<vec4f>;
@group(0) @binding(3) var old: texture_2d<f32>;
@group(0) @binding(4) var smp: sampler;
@group(0) @binding(5) var next: texture_storage_2d<rgba16float, write>;
@group(0) @binding(6) var dst: texture_storage_2d<rgba16float, write>;
fn squeeze(c: vec3f) -> vec3f { let d = c / (4.0 + max(c.r, max(c.g, c.b))); return vec3f(dot(d, vec3f(0.25, 0.5, 0.25)), 0.5 * (d.r - d.b), dot(d, vec3f(-0.25, 0.5, -0.25))); }
fn release(y: vec3f) -> vec3f { let t = y.x - y.z; let c = max(vec3f(t + y.y, y.x + y.z, t - y.y), vec3f(0.0)); return 4.0 * c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }
// Catmull-Rom in five reads (after Jimenez 2016). Plain reads would blur the picture a little more each time.
fn sharp(uv: vec2f) -> vec4f {
  let size = vec2f(textureDimensions(old)); let p = uv * size; let c = floor(p - 0.5) + 0.5; let f = p - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f)); let w1 = 1.0 + f * f * (-2.5 + 1.5 * f); let w2 = f * (0.5 + f * (2.0 - 1.5 * f)); let w3 = f * f * (-0.5 + 0.5 * f); let w12 = w1 + w2;
  let t0 = (c - 1.0) / size; let t3 = (c + 2.0) / size; let t12 = (c + w2 / w12) / size;
  var s = textureSampleLevel(old, smp, vec2f(t12.x, t12.y), 0.0) * w12.x * w12.y; var w = w12.x * w12.y;
  s += textureSampleLevel(old, smp, vec2f(t12.x, t0.y), 0.0) * w12.x * w0.y; w += w12.x * w0.y; s += textureSampleLevel(old, smp, vec2f(t0.x, t12.y), 0.0) * w0.x * w12.y; w += w0.x * w12.y;
  s += textureSampleLevel(old, smp, vec2f(t3.x, t12.y), 0.0) * w3.x * w12.y; w += w3.x * w12.y; s += textureSampleLevel(old, smp, vec2f(t12.x, t3.y), 0.0) * w12.x * w3.y; w += w12.x * w3.y;
  return max(s / w, vec4f(0.0));
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (any(g.xy >= u.shown)) { return; }
  let uv = (vec2f(g.xy) + 0.5) / vec2f(u.shown); let p = (uv - 0.5) * f32(u.size.x) * vec2f(1.0, f32(u.shown.y) / f32(u.shown.x)) + vec2f(u.size) * 0.5 - u.jitter; let base = vec2i(floor(p)); let ratio = f32(u.shown.x) / f32(u.size.x);
  // The way of the nearest thing around, so that outlines move with what they belong to.
  var near = 1e30; var go = vec4f(0.0); var m = vec3f(0.0); var mm = vec3f(0.0); var lo = vec3f(1e9); var hi = vec3f(-1e9); var ws = 0.0; var smoke = false; var some: array<vec3f, 9>; var gap: array<f32, 9>;
  for (var k = 0; k < 9; k++) {
    let o = base + vec2i(k % 3, k / 3) - 1; let j = at(o); let f = flow[j]; if (f.z < near) { near = f.z; go = f; }
    smoke = smoke || src[j].a < 0.0; let c = squeeze(src[j].rgb); let d = vec2f(o) + 0.5 - p; let d2 = dot(d, d); let w = exp(-d2 * 1.2); some[k] = c; gap[k] = d2; m += c * w; mm += c * c * w; ws += w; if (d2 < 2.3) { lo = min(lo, c); hi = max(hi, c); }
  }
  m /= ws; let dev = sqrt(max(mm / ws - m * m, vec3f(0.0)));
  let from_ = uv + go.xy; var h = vec4f(0.0); var long = 0.0;
  if ((u.flags & 1u) == 0u && go.w > 0.0 && all(from_ > vec2f(0.0)) && all(from_ < vec2f(1.0))) { h = sharp(from_); long = min(h.a, select(24.0, 3.0, smoke)); }   // smoke changes while nothing says how
  // Without a memory the samples around are blended softly. With one, only those count that lie close to this pixel.
  let tight = mix(1.5, 1.1 * ratio * ratio, saturate(long / 6.0)); var c = vec3f(0.0); var cw = 0.0; for (var k = 0; k < 9; k++) { let w = exp(-gap[k] * tight) + 1e-6; c += some[k] * w; cw += w; } c /= cw;
  var out = c; var weight = min(cw, 1.0); let slack = max(src[at(base)].a, 0.0);   // the light is known less exactly than the outlines
  if (long > 0.0) {
    let speed = length(go.xy * vec2f(u.shown)); let room = dev * mix(2.2, 1.25, saturate(speed * 0.25)) + 0.01 * abs(m) + 0.0001 + slack; let old_ = squeeze(h.rgb);
    let a = max(lo - 0.0001 - slack, m - room); let b = min(hi + 0.0001 + slack, m + room); let kept = clamp(old_, min(a, b), max(a, b));
    // Far from anything around here it is the memory of something else that stood in front, and would leave a trail.
    let odd = length(kept - old_) / length(room); long *= 1.0 - 0.5 * saturate(odd * 0.5) - 0.45 * saturate((odd - 4.0) * 0.125);
    out = mix(kept, c, max(weight / (long + weight), 0.02 * weight)); weight = long + weight;
  }
  let rgb = release(out); textureStore(next, g.xy, vec4f(min(rgb, vec3f(60000.0)), weight)); textureStore(dst, g.xy, vec4f(min(rgb, vec3f(60000.0)), 1.0));
}`;

/** Counts the pixels that differ from the picture kept before by more than an eye would see, and keeps this one. */
export const COMPARE = /* wgsl */ `
@group(0) @binding(0) var now: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> old: array<u32>;
@group(0) @binding(2) var<storage, read_write> found: atomic<u32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  let size = textureDimensions(now); if (any(g.xy >= size)) { return; }
  let c = textureLoad(now, g.xy, 0); let i = g.y * size.x + g.x; let d = abs(unpack4x8unorm(old[i]).rgb - c.rgb);
  if (max(d.r, max(d.g, d.b)) > 2.5 / 255.0) { atomicAdd(&found, 1u); }
  old[i] = pack4x8unorm(c);
}`;
