import { SURFACE_WGSL, type Environment, type Medium, type SurfaceProgram, type TracedShape } from '@genesis/sdk';
import { FILM_WGSL } from './film.wgsl.ts';
import { MAPS_WGSL } from './maps.wgsl.ts';
import { opticsWgsl } from './optics.wgsl.ts';

export const DEFAULT_ENVIRONMENT: Environment = {
  wgsl: /* wgsl */ `fn environment(d: vec3f) -> vec3f { return mix(vec3f(0.012, 0.013, 0.016), vec3f(0.05, 0.055, 0.065), smoothstep(-0.2, 1.0, d.y)); }`,
};

/** Whether a scene also tells how its surroundings look to rough surfaces and to fog. */
export const hasSoft = (e: Environment): boolean => /\bfn\s+environment_soft\s*\(/.test(e.wgsl);
/** Shared by all backends: `surroundings` calls the scene's `environment`, which may or may not take its numbers. */
export const environmentWgsl = (e: Environment): string => `${e.wgsl}
fn surroundings(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return environment(d${/\bfn\s+environment\s*\([^)]*,\s*\w/.test(e.wgsl) ? ', a, b' : ''}); }${hasSoft(e) ? `
fn surroundings_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f { return environment_soft(d${/\bfn\s+environment_soft\s*\([^)]*,\s*\w/.test(e.wgsl) ? ', a, b' : ''}); }` : ''}`;

/** Whether a finish lets the surroundings show through. Scenes without one keep their shaders as they were. */
export const dissolves = (q: SurfaceProgram): boolean => /\.sky\b/.test(q.wgsl);

/** Shared by both backends: maps a program slot to its call. Slot 0 means no finish. */
export const surfaceDispatch = (programs: readonly SurfaceProgram[]): string => /* wgsl */ `
${programs.map((q) => q.wgsl).join('\n')}
fn apply_finish(slot: u32, s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  switch slot {
${programs.map((q, i) => `    case ${i + 1}u: { ${q.id}(s, a, b); }`).join('\n')}
    default: {}
  }
}`;

/**
 * The cone of a light with a spread, packed by packSpread: size 1 without a cone, otherwise 2 + the cosine of its half
 * angle. The sign is free for another flag. The path tracer and the raster preview share these functions.
 */
export const CONE_WGSL = /* wgsl */ `fn cone_limits(packed: f32) -> bool { return abs(packed) > 1.5; }
fn cone_edge(packed: f32) -> f32 { return abs(packed) - 2.0; }
fn cone_share(packed: f32, c: f32) -> f32 {
  if (!cone_limits(packed)) { return 1.0; }
  let e = cone_edge(packed); return smoothstep(e, mix(e, 1.0, 0.25), c);
}`;

/** Ray marching for implicit shapes. Scenes without any compile a stub, which keeps their kernel small. */
const implicitWgsl = (shapes: readonly SurfaceProgram[], live: boolean): string => shapes.length === 0 ? `
fn march(root: u32, o: vec3f, d: vec3f, tmax: f32) -> f32 { return INF; }
fn implicit_normal(root: u32, p: vec3f, h: f32) -> vec3f { return vec3f(0.0, 1.0, 0.0); }
fn implicit_size(m: Mat, p: vec3f) -> f32 { return 1.0; }${live ? '\nvar<private> loose: f32 = 1.0;' : ''}` : /* wgsl */ `${live ? '\nvar<private> loose: f32 = 1.0;   // a moving picture finds out less exactly where shadows and reflections end' : ''}
${shapes.map((q) => q.wgsl).join('\n')}
fn implicit_distance(slot: u32, p: vec3f, a: vec4f, b: vec4f) -> f32 {
  switch slot {
${shapes.map((q, i) => `    case ${i}u: { return ${q.id}(p, a, b); }`).join('\n')}
    default: { return INF; }
  }
}
// Parameters of an implicit shape live in one row of the material table:
// base = box minimum, absorption = box maximum, finish = program slot, film = maximum steps, roughness = relaxation,
// anisotropy = thinnest wall, or 0 to derive it from the box. All tolerances are fractions of the size that this returns.
fn implicit_size(m: Mat, p: vec3f) -> f32 {
  return select(length(m.absorption - m.base), max(m.anisotropy / 3e-5, 0.2 * max(abs(p.x), max(abs(p.y), abs(p.z)))), m.anisotropy > 0.0);
}
fn march(root: u32, o: vec3f, d: vec3f, tmax: f32) -> f32 {
  let m = mat_at(root); let inv = safe_inv(d);
  let q0 = (m.base - o) * inv; let q1 = (m.absorption - o) * inv;
  let lo = min(q0, q1); let hi = max(q0, q1);
  let t1 = min(min(hi.x, hi.y), min(hi.z, tmax));
  var t = max(max(lo.x, lo.y), max(lo.z, 0.0));
  if (t >= t1) { return INF; }
  let speed = length(d); let size = implicit_size(m, o);
  let floor_eps = size * 2e-6;
${live ? '  let b = select(m.b, vec4f(m.emission, m.coat_roughness), loose > 1.0);\n' : ''}  // A ray that starts on the surface first leaves its own neighbourhood.
  if (t == 0.0) { t = 4.0 * max(floor_eps, 3e-5 * size) / speed; }
  for (var i = 0u; i < u32(m.film); i++) {
    let dist = abs(implicit_distance(m.finish, o + d * t, m.a, ${live ? 'b' : 'm.b'}));
    let eps = max(floor_eps, frame.pixel_angle * t * speed * 0.35${live ? ' * loose' : ''});
    if (dist < eps) { return t; }
    t += max(dist * m.roughness, eps * 0.5) / speed;
    if (t >= t1) { return INF; }
  }
  return INF;
}
fn implicit_normal(root: u32, p: vec3f, h: f32) -> vec3f {
  let m = mat_at(root); let k = vec2f(1.0, -1.0);
  return normalize(k.xyy * implicit_distance(m.finish, p + k.xyy * h, m.a, m.b) + k.yyx * implicit_distance(m.finish, p + k.yyx * h, m.a, m.b)
    + k.yxy * implicit_distance(m.finish, p + k.yxy * h, m.a, m.b) + k.xxx * implicit_distance(m.finish, p + k.xxx * h, m.a, m.b) + 1e-20);
}`;

/** Rows of four numbers that one entry takes in the table of the kernel. Instances come first, then materials, then lights. */
export const INST_ROWS = 4, LIGHT_ROWS = 5;
export const matRows = (maps: boolean): number => (maps ? 9 : 7);

/** The buffers of all traced shapes, each one once, also when several shapes read it. `names` are all names that the shapes have for it. */
export function tracedBuffers(shapes: readonly TracedShape[]): { readonly type: string; readonly buffer: GPUBuffer; readonly names: readonly string[] }[] {
  const all: { type: string; buffer: GPUBuffer; names: string[] }[] = [];
  for (const s of shapes) for (const { name, type, buffer } of s.storage) {
    const same = all.find((x) => x.buffer === buffer && x.type === type);
    if (same) same.names.push(`${s.program.id}_${name}`); else all.push({ type, buffer, names: [`${s.program.id}_${name}`] });
  }
  return all;
}

/** Shapes that bring their own buffers and intersection. Scenes without any compile neither the calls nor the branches. */
const tracedWgsl = (shapes: readonly TracedShape[], buffers = tracedBuffers(shapes)): string => shapes.length === 0 ? '' : /* wgsl */ `
struct TracedHit { t: f32, prim: u32 }
struct TracedPoint { n: vec3f, data: vec4f }
${buffers.map((b, i) => `@group(1) @binding(${i}) var<storage, read> ${b.names[0]}: array<${b.type}>;`).join('\n')}
${buffers.reduce((code, b) => b.names.slice(1).reduce((c, name) => c.replace(new RegExp(`\\b${name}\\b`, 'g'), b.names[0]), code), shapes.map((s) => s.program.wgsl).join('\n'))}
// The box and the parameters share the row layout of implicit shapes, see march().
fn traced_hit(root: u32, o: vec3f, d: vec3f, tmax: f32, any_hit: bool) -> TracedHit {
  let m = mat_at(root);
  if (slab(m.base, m.absorption, o, safe_inv(d), tmax) >= INF) { return TracedHit(INF, 0u); }
  switch m.finish {
${shapes.map((s, i) => `    case ${i}u: { return ${s.program.id}(o, d, tmax, frame.time, any_hit, m.a, m.b); }`).join('\n')}
    default: { return TracedHit(INF, 0u); }
  }
}
fn traced_point(root: u32, prim: u32, p: vec3f) -> TracedPoint {
  let m = mat_at(root);
  switch m.finish {
${shapes.map((s, i) => `    case ${i}u: { return ${s.program.id}_at(prim, p, frame.time, m.a, m.b); }`).join('\n')}
    default: { return TracedPoint(vec3f(0.0, 1.0, 0.0), vec4f(0.0)); }
  }
}`;

const MEDIUM_STEPS = 12;
const MEDIUM_SHADOW_STEPS = 5;
/**
 * Participating medium. Its parameters are the last row of the material table: base = albedo, metallic = g, film =
 * reach. Optical depth is marched in a few jittered steps, so transmittance carries a small bias where the density
 * changes quickly. Each segment scatters light once, from one light, with one shadow ray.
 */
const knows = (m: Medium, what: 'depth' | 'reach'): boolean => new RegExp(`\\bfn\\s+${m.program.id}_${what}\\s*\\(`).test(m.program.wgsl);
const mediumWgsl = (medium: Medium, maps: boolean, soft: boolean): string => /* wgsl */ `
${medium.program.wgsl}
struct Segment { through: f32, light: vec3f }
fn medium_row() -> Mat { return mat_row(frame.lights_at - ${matRows(maps)}u); }
fn medium_depth(o: vec3f, d: vec3f, t: f32) -> f32 {
${knows(medium, 'depth') ? `  let m = medium_row(); return ${medium.program.id}_depth(o, d, t, m.a, m.b);
}` : /* wgsl */ `  let m = medium_row(); let step = min(t, m.film) / ${MEDIUM_SHADOW_STEPS}.0; let j = rand1(); var tau = 0.0;
  for (var i = 0; i < ${MEDIUM_SHADOW_STEPS}; i++) { tau += ${medium.program.id}(o + d * (f32(i) + j) * step, m.a, m.b); }
  return tau * step;
}`}
// The part of a segment that the cone of a grid can light. Empty when y <= x. A disc or rectangle of radius r lights
// what a point lights that sits r / tan(half angle) behind it.
fn light_span(l: Light, o: vec3f, d: vec3f, t1: f32) -> vec2f {
  if (!light_has_grid(l)) { return vec2f(0.0, t1); }
  let cs = light_edge(l); let r = length(vec2f(l.half_u, l.half_v)); let apex = l.pos - l.n * (r * cs / sqrt(1.0 - cs * cs));
  let e = o - apex; let a = dot(d, l.n); let b = dot(e, l.n); let c2 = cs * cs;
  let k2 = a * a - c2; let k1 = a * b - c2 * dot(e, d); let k0 = b * b - c2 * dot(e, e); let disc = k1 * k1 - k2 * k0;
  if (disc <= 0.0 || abs(k2) < 1e-7) { return select(vec2f(0.0), vec2f(0.0, t1), k2 >= -1e-7); }
  let s = sqrt(disc) / abs(k2); let mid = -k1 / k2;
  if (k2 < 0.0) { return select(vec2f(0.0), vec2f(max(mid - s, 0.0), min(mid + s, t1)), b + a * mid > 0.0); }
  return select(vec2f(0.0, min(mid - s, t1)), vec2f(max(mid + s, 0.0), t1), a > 0.0);
}
fn medium_segment(o: vec3f, d: vec3f, t_hit: f32, scatter: bool) -> Segment {
  let m = medium_row(); let t1 = min(${knows(medium, 'reach') ? `min(t_hit, ${medium.program.id}_reach(o, d, m.a, m.b))` : 't_hit'}, m.film); let step = t1 / ${MEDIUM_STEPS}.0; let j = rand1();
  var sigma: array<f32, ${MEDIUM_STEPS}>; var total = 0.0;
  for (var i = 0; i < ${MEDIUM_STEPS}; i++) { sigma[i] = max(${medium.program.id}(o + d * (f32(i) + j) * step, m.a, m.b), 0.0); total += sigma[i] * step; }
  let through = exp(-total); var out = Segment(through, vec3f(0.0));
  if (!scatter || total < 1e-5) { return out; }
${medium.sky ? /* wgsl */ `
  // Light of the surroundings, met at one point and from one direction, which follows the phase function. Thick haze hands light on
  // many times, and this ray counts only the first. So the haze on its way takes less of it, the more so the whiter it is, and
  // what is scattered again comes on top. A thick white fog is then about as bright as the sky round it, as it is outside.
  { let u = rand2(); let v = rand2(); let goal = -log(1.0 - u.x * (1.0 - through)); var tau = 0.0; var t = t1;
    for (var i = 0; i < ${MEDIUM_STEPS}; i++) { let more = sigma[i] * step; if (tau + more >= goal && more > 0.0) { t = (f32(i) + (goal - tau) / more) * step; break; } tau += more; }
    let g = m.metallic; var c = 2.0 * u.y - 1.0; if (abs(g) > 1e-3) { let q = (1.0 - g * g) / (1.0 + g * c); c = (1.0 + g * g - q * q) / (2.0 * g); }
    let s = sqrt(max(0.0, 1.0 - c * c)); let wi = basis(d, vec3f(0.0)) * vec3f(s * cos(2.0 * PI * v.x), s * sin(2.0 * PI * v.x), c); let p = o + d * t;
    out.light = m.base * ((1.0 - through) * exp(-medium_depth(p, wi, INF) * (1.0 - 0.8 * min(lum(m.base), 1.0)))) * surroundings${soft ? '_soft' : ''}(wi, frame.env_a, frame.env_b) * visibility(p, wi, INF) / (1.0 - 0.62 * m.base * (1.0 - through)); }
` : ''}
  // Pick a light by what it could send to the segment at most: power times the integral of 1 / distance².
  var chosen = 0xffffffffu; var chosen_w = 0.0; var sum = 0.0;
  for (var i = 0u; i < frame.light_count; i++) {
    let l = light_at(i); let pick = rand1(); let to = l.pos - o; let c = dot(to, d);
    let h = max(length(to - d * c), 0.5 * (l.half_u + l.half_v));
    let span = light_span(l, o, d, t1);
    let w = lum(l.radiance) * light_area(l) * (atan((span.y - c) / h) - atan((span.x - c) / h)) / h;
    if (max(dot(l.n, o - l.pos), dot(l.n, o + d * t1 - l.pos)) <= 0.0 || w <= 0.0) { continue; }
    sum += w; if (pick * sum < w) { chosen = i; chosen_w = w; }
  }
  if (chosen == 0xffffffffu) { return out; }
  let l = light_at(chosen); let u = rand2(); let c = dot(l.pos - o, d);
  let h = max(length(l.pos - o - d * c), 0.25 * (l.half_u + l.half_v));
  let span = light_span(l, o, d, t1); let a0 = atan((span.x - c) / h); let a1 = atan((span.y - c) / h); let grid = light_has_grid(l);

  // Half the points follow the light (equiangular), half follow the transmittance. The balance heuristic joins them.
  // Inside the cone of a grid the first kind is enough.
  var t = 0.0;
  if (grid || u.x < 0.5) { t = clamp(c + h * tan(mix(a0, a1, u.y)), span.x, span.y); }
  else {
    let goal = -log(1.0 - u.y * (1.0 - through)); var tau = 0.0; t = t1;
    for (var i = 0; i < ${MEDIUM_STEPS}; i++) { let more = sigma[i] * step; if (tau + more >= goal && more > 0.0) { t = (f32(i) + (goal - tau) / more) * step; break; } tau += more; }
  }
  let k = min(u32(t / step), ${MEDIUM_STEPS - 1}u); var tau = 0.0;
  for (var i = 0u; i < k; i++) { tau += sigma[i] * step; }
  tau += sigma[k] * (t - f32(k) * step);
  let tr = exp(-tau); let s = sigma[k];
  let equiangular = h / ((a1 - a0) * (h * h + (t - c) * (t - c)));
  let pdf = select(0.5 * equiangular + 0.5 * s * tr / (1.0 - through), equiangular, grid);

  let v = rand2(); var q = v * 2.0 - 1.0;
  if (l.disc > 0.5) { let r = sqrt(v.x); q = vec2f(r * cos(2.0 * PI * v.y), r * sin(2.0 * PI * v.y)); }
  let p = o + d * t; let to = l.pos + l.u * q.x * l.half_u + l.v * q.y * l.half_v - p;
  let d2 = dot(to, to); let dist = sqrt(d2); let wi = to / dist; let cl = -dot(wi, l.n);
  if (cl <= 1e-5 || pdf <= 0.0) { return out; }
  let g = m.metallic; let f = 1.0 + g * g - 2.0 * g * dot(d, wi);
  let phase = (1.0 - g * g) / (4.0 * PI * f * sqrt(f));
  let e = light_radiance(l, q.x, q.y) * light_grid(l, cl) * (cl * light_area(l) / d2) * exp(-medium_depth(p, wi, dist));
  let value = m.base * (s * tr * phase / pdf * (sum / chosen_w)) * e;
  if (max(value.x, max(value.y, value.z)) > 1e-6) { out.light ${medium.sky ? '+=' : '='} value * visibility(p, wi, dist * 0.9999); }
  return out;
}`;

export interface KernelOptions {
  /** Number of the sample that a random number belongs to. A kernel that does not work pixel by pixel brings its own. */
  readonly sampleIndex?: string;
  /** Dispersion, thin sheets and gratings, see optics.wgsl.ts. */
  readonly optics?: boolean;
  /** Paths that were turned read the light of beams in haze from the grid of the beam region. */
  readonly glow?: boolean;
  /** Adds what the photon pass found behind rough surfaces, one plane of the guides that holds the light of this sample. */
  readonly beams?: boolean;
  /** Camera rays that meet nothing leave the pixel uncovered instead of showing the environment. */
  readonly transparent?: boolean;
  /** Some material is `unlit`: a path that hits it takes its emission and ends. */
  readonly unlit?: boolean;
  /** Some material `mirrors` although it is no metal. */
  readonly mirrors?: boolean;
  /** Some material has images. `holes`: some of them cut holes. */
  readonly maps?: boolean;
  readonly holes?: boolean;
  /** Some material is a thin sheet that light shines through, see `sheetOf`. */
  readonly sheets?: boolean;
  /** Some clear material is rough, see `FROSTED`. */
  readonly frosted?: boolean;
  /** Also writes what a moving picture needs to follow its surfaces, see LIVE_WGSL. `frame.live.z` switches it on. */
  readonly live?: boolean;
  /** Some traced shape is a volume. A live kernel keeps what it shows apart from the surfaces behind it. */
  readonly volumes?: boolean;
  /** A finish lets the surroundings show through. Found from the programs. */
  readonly fades?: boolean;
  /** Binding 5 holds the outlines of `edgesWgsl` and not the guides. */
  readonly outlines?: boolean;
}
/**
 * What a live kernel adds behind the other planes of the guides, for the sample it takes now. `first` is the number of planes before.
 * Moved: how far the first surface went since the picture before, and its depth along the view, negative when it is clear or a mirror.
 * Clean: light that must not be smoothed along the first surface, because it comes straight from there without any chance in it or
 * because it is a mirror or glass that shows other things. Then the sum of the depths in the volume.
 * Volume: light of the volume in front of it, and how much it covers. The last two are sums over the samples of the picture.
 */
const LIVE_WGSL = (volumes: boolean, first: number): string => /* wgsl */ `
  if (frame.live.z > 0.5) {
    let all = frame.size.x * frame.size.y;
    guide[all * ${first}u + index] = vec4f(l_moved, l_depth);
    guide[all * ${first + 1}u + index] += vec4f(l_clean, ${volumes ? 'l_cover * l_far' : '0.0'});${volumes ? `
    guide[all * ${first + 2}u + index] += vec4f(l_volume * l_cover, l_cover);` : ''}
  }
`;
/**
 * What a moving picture knows of the first surface at its full size, while its light is traced at a fraction of it. Look: root of the
 * colour, and 0 for glass or 1. Turn: the normal. Depth along the view, negative when the surface is clear or a mirror, 0 for the surroundings. Glow: light that
 * comes straight from there. Moved: how far the place went since the picture before. Shine: lamps that a smooth surface would mirror if
 * nothing stood in the way.
 */
/** Clear things rougher than this are lit by lamps like dull ones. Through smoother glass a ray finds the lamp by itself. */
export const FROSTED = 0.25;
/** Metal and lacquer smoother than this count as mirrors in motion. */
const SHARP = 0.16;
export const EDGE_WGSL = /* wgsl */ `struct Edge { look: u32, turn: u32, depth: f32, glow: u32, moved: vec3f, shine: u32 }`;
/**
 * Images of materials. They change the row of the material, which the caller holds as a copy, and return the normal. The meshes that
 * show images come first among the triangles, so a triangle finds its three places by its own number.
 */
const dressWgsl = (holes: boolean): string => /* wgsl */ `
${MAPS_WGSL}
fn place_on(tri: u32, u: f32, v: f32) -> vec2f { return places[tri * 3u] * (1.0 - u - v) + places[tri * 3u + 1u] * u + places[tri * 3u + 2u] * v; }
fn dress(m: ptr<function, Mat>, hit: Hit, n: vec3f, footprint: f32) -> vec3f {
  let tr = tris[hit.tri]; let uv = place_on(hit.tri, hit.u, hit.v);
  let d1 = places[hit.tri * 3u + 1u] - places[hit.tri * 3u]; let d2 = places[hit.tri * 3u + 2u] - places[hit.tri * 3u];
  // How much of uv lies under a pixel. Rays already spread over the pixel, so a little sharper than that is right.
  let spread = 0.7 * footprint * sqrt(abs(d1.x * d2.y - d2.x * d1.y) / max(length(cross(tr.e1, tr.e2)), 1e-30));
  let map = (*m).map;
  if (map.x != 0u) { (*m).base *= map_read(&maps, map.x, uv, spread, true).rgb; }
  if (map.y != 0u) { let s = map_read(&maps, map.y, uv, spread, false); (*m).roughness *= s.g; (*m).metallic *= s.b; }
  if (map.w != 0u) { (*m).emission *= map_read(&maps, map.w, uv, spread, true).rgb; }
  if (map.z == 0u) { return n; }
  return map_turn(n, map_frame(n, tr.e1, tr.e2, d1, d2), map_read(&maps, map.z, uv, spread, false).xyz, (*m).map_normal);
}${holes ? /* wgsl */ `
fn is_hole(material: u32, tri: u32, u: f32, v: f32) -> bool { return map_level(&maps, mat_at(material).map.x, place_on(tri, u, v), 0u, false).a < mat_at(material).map_cutoff; }` : ''}`;
const GLOW_STEPS = 40;
/**
 * Haze that beams light, for all paths that do not come straight from the camera. The photon pass joins its points to the
 * lens, and that cannot reach anything in a mirror or behind glass. The grid holds fluence, summed over the samples so far.
 */
const glowWgsl = (medium: Medium, live: boolean): string => /* wgsl */ `
struct Region { lo: vec3f, cell: f32, dims: vec3u, pad: u32 }
@group(2) @binding(0) var<uniform> region: Region;
@group(2) @binding(1) var<storage, read> cells: array<vec4f>;
fn beam_glow(o: vec3f, d: vec3f, tmax: f32) -> vec3f {
  let inv = safe_inv(d); let a = (region.lo - o) * inv; let b = (region.lo + vec3f(region.dims) * region.cell - o) * inv;
  let near = min(a, b); let far = max(a, b); let t0 = max(max(near.x, near.y), max(near.z, 0.0)); let t1 = min(min(far.x, far.y), min(far.z, tmax));
  if (t1 <= t0) { return vec3f(0.0); }
  let m = medium_row(); let steps = clamp(ceil((t1 - t0) / region.cell), 1.0, ${GLOW_STEPS}.0); let dt = (t1 - t0) / steps; let j = rand1(); let blur = vec3f(rand2(), rand1()) - 0.5; var sum = vec3f(0.0); var depth = medium_depth(o, d, t0);
  for (var i = 0.0; i < steps; i += 1.0) {
    let p = o + d * (t0 + (i + j) * dt); let q = vec3u(clamp((p - region.lo) / region.cell + blur, vec3f(0.0), vec3f(region.dims) - 1.0));
    let light = cells[(q.z * region.dims.y + q.y) * region.dims.x + q.x].rgb;
    let sigma = max(${medium.program.id}(p, m.a, m.b), 0.0); let slab = sigma * dt;
    sum += light * (sigma * exp(-depth - 0.5 * slab)); depth += slab;
  }
  return sum * m.base * (dt / (4.0 * PI * ${live ? 'select(f32(frame.sample_index + 1u), frame.since.y, frame.live.z > 0.5)' : 'f32(frame.sample_index + 1u)'}));
}`;
/**
 * Everything that a kernel needs to follow light through a scene: bindings, sampling, traversal, shading, lights and fog.
 * The path tracer and other kernels put their own entry point behind it. `TANGENT_WGSL` completes it.
 */
export const sceneWgsl = (programs: readonly SurfaceProgram[], environment: Environment, implicits: readonly SurfaceProgram[] = [], traced: readonly TracedShape[] = [], medium?: Medium, { sampleIndex = 'frame.sample_index', optics = false, maps = false, holes = false, sheets = false, live = false, volumes = false, outlines = false, frosted = false }: KernelOptions = {}): string => /* wgsl */ `
const PI = 3.14159265359;
const INF = 1e30;
const LEAF = 0x80000000u;

struct Frame {
  cam_pos: vec3f, sample_index: u32,
  cam_right: vec3f, light_count: u32,
  cam_up: vec3f, max_bounces: u32,
  cam_forward: vec3f, seed: u32,
  size: vec2u, tile: vec2u,            // tile = first row, row count
  lens_radius: f32, focus: f32, clamp_indirect: f32, pixel_angle: f32,
  time: f32,                           // instant of this sample, seconds
  knob: f32,                           // a number that somebody drags in the studio's editor, 0 everywhere else
  mats_at: u32, lights_at: u32,        // where materials and lights begin in the table, in rows
  env_a: vec4f, env_b: vec4f,          // numbers of the surroundings${live ? '\n  live: vec4f,                         // place in the pixel, and 1 while the picture moves\n  since: vec4f,                        // seconds since the picture before, samples of this picture' : ''}
}
struct Node { lo0: vec3f, c0: u32, hi0: vec3f, p0: u32, lo1: vec3f, c1: u32, hi1: vec3f, p1: u32 }
struct Tri { v0: vec3f, n0: u32, e1: vec3f, n1: u32, e2: vec3f, n2: u32 }
struct Inst { r0: vec4f, r1: vec4f, r2: vec4f, root: u32, material: u32, seed: f32, flags: u32 }  // world → object rows
struct Mat {
  base: vec3f, metallic: f32,
  roughness: f32, anisotropy: f32, ior: f32, transmission: f32,
  absorption: vec3f, coat: f32,
  emission: vec3f, coat_roughness: f32,
  film: f32, film_ior: f32, finish: u32, ${optics ? 'optic: f32' : 'pad: u32'},
  a: vec4f, b: vec4f,${maps ? '\n  map: vec4u, map_normal: f32, map_cutoff: f32, map_pad: vec2f,' : ''}
}
struct Light { pos: vec3f, half_u: f32, u: vec3f, half_v: f32, v: vec3f, disc: f32, n: vec3f, grid: f32, radiance: vec3f, falloff: f32 }
// Light.grid holds two things. Its sign says whether camera rays see the light. Its size is the packed cone.
${CONE_WGSL}
fn light_seen(l: Light) -> bool { return l.grid > 0.0; }
fn light_has_grid(l: Light) -> bool { return cone_limits(l.grid); }
fn light_edge(l: Light) -> f32 { return cone_edge(l.grid); }
// Share of the radiance that leaves at an angle with cosine c to the axis.
fn light_grid(l: Light, c: f32) -> f32 { return cone_share(l.grid, c); }

@group(0) @binding(0) var<uniform> frame: Frame;
// WebGPU promises only 8 storage buffers, and shapes bring some of their own. So related data shares a buffer.
@group(0) @binding(1) var<storage, read> nodes: array<Node>;           // the tree over the instances, then those of the meshes
@group(0) @binding(2) var<storage, read> tris: array<Tri>;
@group(0) @binding(3) var<storage, read> table: array<vec4u>;          // instances, materials, lights
@group(0) @binding(4) var<storage, read_write> accum: array<vec4f>;   // sum of radiance, sum of luminance²
${outlines ? `${EDGE_WGSL}\n@group(0) @binding(5) var<storage, read_write> edges: array<Edge>;` : '@group(0) @binding(5) var<storage, read_write> guide: array<vec4f>;   // sum of [albedo, log depth] then [normal, coverage]'}${maps ? `
@group(0) @binding(6) var<storage, read> maps: array<u32>;
@group(0) @binding(7) var<storage, read> places: array<vec2f>;` : ''}
fn table_f(row: u32) -> vec4f { return bitcast<vec4f>(table[row]); }
fn inst_at(i: u32) -> Inst {
  let o = i * 4u; let r = table[o + 3u];
  return Inst(table_f(o), table_f(o + 1u), table_f(o + 2u), r.x, r.y, bitcast<f32>(r.z), r.w);
}
fn mat_row(o: u32) -> Mat {
  let q0 = table_f(o); let q1 = table_f(o + 1u); let q2 = table_f(o + 2u); let q3 = table_f(o + 3u); let q4 = table[o + 4u];
  return Mat(q0.xyz, q0.w, q1.x, q1.y, q1.z, q1.w, q2.xyz, q2.w, q3.xyz, q3.w, bitcast<f32>(q4.x), bitcast<f32>(q4.y), q4.z, ${optics ? 'bitcast<f32>(q4.w)' : 'q4.w'}, table_f(o + 5u), table_f(o + 6u)${maps ? ', table[o + 7u], table_f(o + 8u).x, table_f(o + 8u).y, vec2f(0.0)' : ''});
}
fn mat_at(i: u32) -> Mat { return mat_row(frame.mats_at + i * ${matRows(maps)}u); }
fn light_at(i: u32) -> Light {
  let o = frame.lights_at + i * ${LIGHT_ROWS}u; let q0 = table_f(o); let q1 = table_f(o + 1u); let q2 = table_f(o + 2u); let q3 = table_f(o + 3u); let q4 = table_f(o + 4u);
  return Light(q0.xyz, q0.w, q1.xyz, q1.w, q2.xyz, q2.w, q3.xyz, q3.w, q4.xyz, q4.w);
}

${SURFACE_WGSL}
${surfaceDispatch(programs)}
${environmentWgsl(environment)}${hasSoft(environment) ? `
fn surroundings_for(d: vec3f, rough: bool) -> vec3f { if (rough) { return surroundings_soft(d, frame.env_a, frame.env_b); } return surroundings(d, frame.env_a, frame.env_b); }` : ''}

// ---------------------------------------------------------------- sampling
// Shuffled, Owen-scrambled Sobol (0,2) points, padded per dimension pair. The hash lk is listed in Burley 2020, after Laine and
// Karras 2011. The hash hash_u is from hash-prospector by Chris Wellons. Links are in THIRD_PARTY_NOTICES.md.
var<private> px_seed: u32;
var<private> dim: u32;
fn hash_u(x: u32) -> u32 { var h = x; h = (h ^ (h >> 16u)) * 0x7feb352du; h = (h ^ (h >> 15u)) * 0x846ca68bu; return h ^ (h >> 16u); }
fn lk(x0: u32, seed: u32) -> u32 {
  var x = x0 + seed; x ^= x * 0x6c50b47cu; x ^= x * 0xb82f1e52u; x ^= x * 0xc7afe638u; x ^= x * 0x8d22f6e6u; return x;
}
fn owen(x: u32, seed: u32) -> u32 { return reverseBits(lk(reverseBits(x), seed)); }
fn sobol_y(i: u32) -> u32 {
  var v = i; v ^= v << 16u; v ^= (v & 0x00ff00ffu) << 8u; v ^= (v & 0x0f0f0f0fu) << 4u; v ^= (v & 0x33333333u) << 2u; v ^= (v & 0x55555555u) << 1u; return v;
}
fn unit(x: u32) -> f32 { return min(f32(x) * 2.3283064365386963e-10, 0.99999994); }
${live ? `var<private> strand: u32; var<private> forks: bool;
// Which share of four paths follows a mirror image, where 'f' of the light goes. At least one goes each way, so nothing is left to luck.
fn fork(f: f32) -> f32 { return select(f, clamp(ceil(f * 4.0 - 0.25), 1.0, 3.0) * 0.25, forks && f < 0.999); }
` : ''}fn rand2() -> vec2f {
  dim += 1u;
  let s = hash_u(px_seed ^ (dim * 0x9e3779b9u));
  let i = owen(${sampleIndex}, s);
  ${live ? 'let v =' : 'return'} vec2f(unit(lk(i, hash_u(s ^ 0xa511e9b3u))), unit(lk(sobol_y_rev(i), hash_u(s ^ 0x63d83595u))));${live ? `
  // The paths of one pixel share their numbers, but each stands in a quarter of its own.
  var part = array<vec2f, 4>(vec2f(0.0), vec2f(0.5, 0.25), vec2f(0.25, 0.75), vec2f(0.75, 0.5));
  return min(fract(v + part[strand & 3u] * select(vec2f(1.0), vec2f(3.0), vec2<bool>((s & 64u) != 0u, (s & 128u) != 0u))), vec2f(0.99999994));` : ''}
}
// reverseBits(sobol) cancels the outer reversal of the Owen scramble, so both axes stay in reversed form until here.
fn sobol_y_rev(i: u32) -> u32 { return sobol_y(i); }
fn rand1() -> f32 { return rand2().x; }

// ---------------------------------------------------------------- traversal
struct Hit { t: f32, u: f32, v: f32, tri: u32, inst: u32 }
${live && volumes ? 'var<private> only: u32;   // which instances rays meet: 0 all, 1 volumes, 2 everything else\n' : ''}var<private> stack: array<u32, 64>;
${maps ? dressWgsl(holes) : ''}
fn slab(lo: vec3f, hi: vec3f, o: vec3f, inv: vec3f, tmax: f32) -> f32 {
  let a = (lo - o) * inv; let b = (hi - o) * inv;
  let n = min(a, b); let f = max(a, b);
  let t0 = max(max(n.x, n.y), max(n.z, 0.0));
  let t1 = min(min(f.x, f.y), min(f.z, tmax));
  return select(INF, t0, t0 <= t1 * 1.0000004);
}
fn safe_inv(d: vec3f) -> vec3f { return 1.0 / select(d, vec3f(1e-20), abs(d) < vec3f(1e-20)); }

fn sphere_hit(o: vec3f, d: vec3f, tmin: f32) -> f32 {
  let a = dot(d, d); let b = dot(o, d);
  let q = o - (b / a) * d;                       // closest approach keeps precision far away
  let disc = 1.0 - dot(q, q);
  if (disc < 0.0) { return INF; }
  let s = sqrt(disc / a); let m = -b / a;
  if (m - s > tmin) { return m - s; }
  if (m + s > tmin) { return m + s; }
  return INF;
}

fn hit_blas(root: u32, o: vec3f, d: vec3f, base: u32, inst: u32, any: bool, hit: ptr<function, Hit>) -> bool {
  let inv = safe_inv(d);
  var sp = base;
  var cur = root;${holes ? '\n  let holed = (inst_at(inst).flags & 64u) != 0u;' : ''}
  loop {
    if ((cur & LEAF) == 0u) {
      let n = nodes[cur];
      let t0 = slab(n.lo0, n.hi0, o, inv, (*hit).t);
      let t1 = slab(n.lo1, n.hi1, o, inv, (*hit).t);
      let near0 = t0 <= t1;
      let tn = min(t0, t1); let tf = max(t0, t1);
      if (tn < INF) {
        if (tf < INF && sp < 64u) { stack[sp] = select(n.c0, n.c1, near0); sp += 1u; }
        cur = select(n.c1, n.c0, near0);
        continue;
      }
    } else {
      let count = (cur >> 24u) & 0x3fu; let first = cur & 0xffffffu;
      for (var i = first; i < first + count; i++) {
        let tr = tris[i];
        let p = cross(d, tr.e2); let det = dot(tr.e1, p);
        if (abs(det) < 1e-20) { continue; }
        let f = 1.0 / det; let s = o - tr.v0;
        let u = f * dot(s, p); if (u < 0.0 || u > 1.0) { continue; }
        let q = cross(s, tr.e1); let v = f * dot(d, q); if (v < 0.0 || u + v > 1.0) { continue; }
        let t = f * dot(tr.e2, q);
        if (t > 0.0 && t < (*hit).t${holes ? ' && !(holed && is_hole(inst_at(inst).material, i, u, v))' : ''}) { *hit = Hit(t, u, v, i, inst); if (any) { return true; } }
      }
    }
    if (sp == base) { break; }
    sp -= 1u; cur = stack[sp];
  }
  return false;
}

${implicitWgsl(implicits, live)}
${tracedWgsl(traced)}

fn to_object_p(i: Inst, p: vec3f) -> vec3f { let q = vec4f(p, 1.0); return vec3f(dot(i.r0, q), dot(i.r1, q), dot(i.r2, q)); }
fn to_object_d(i: Inst, d: vec3f) -> vec3f { return vec3f(dot(i.r0.xyz, d), dot(i.r1.xyz, d), dot(i.r2.xyz, d)); }
fn to_world_n(i: Inst, n: vec3f) -> vec3f { return normalize(i.r0.xyz * n.x + i.r1.xyz * n.y + i.r2.xyz * n.z); }

fn trace(o: vec3f, d: vec3f, tmax: f32) -> Hit {
  var hit = Hit(tmax, 0.0, 0.0, 0u, 0xffffffffu);
  let inv = safe_inv(d);
  var sp = 0u; var cur = 0u;
  loop {
    if ((cur & LEAF) == 0u) {
      let n = nodes[cur];
      let t0 = slab(n.lo0, n.hi0, o, inv, hit.t);
      let t1 = slab(n.lo1, n.hi1, o, inv, hit.t);
      let near0 = t0 <= t1;
      let tn = min(t0, t1); let tf = max(t0, t1);
      if (tn < INF) {
        if (tf < INF && sp < 32u) { stack[sp] = select(n.c0, n.c1, near0); sp += 1u; }
        cur = select(n.c1, n.c0, near0);
        continue;
      }
    } else {
      let count = (cur >> 24u) & 0x3fu; let first = cur & 0xffffffu;
      for (var k = first; k < first + count; k++) {
        let it = inst_at(k);${live && volumes ? '\n        if (only != 0u && ((it.flags & 128u) != 0u) != (only == 1u)) { continue; }' : ''}
        let oo = to_object_p(it, o); let od = to_object_d(it, d);
        if ((it.flags & 1u) != 0u) {
          let t = sphere_hit(oo, od, 0.0);
          if (t < hit.t) { hit = Hit(t, 0.0, 0.0, 0u, k); }
        } else if ((it.flags & 4u) != 0u) {
          let t = march(it.root, oo, od, hit.t);
          if (t < hit.t) { hit = Hit(t, 0.0, 0.0, 0u, k); }
        }${traced.length ? ` else if ((it.flags & 8u) != 0u) {
          let q = traced_hit(it.root, oo, od, hit.t, false);
          if (q.t < hit.t) { hit = Hit(q.t, 0.0, 0.0, q.prim, k); }
        }` : ''} else { _ = hit_blas(it.root, oo, od, sp, k, false, &hit); }
      }
    }
    if (sp == 0u) { break; }
    sp -= 1u; cur = stack[sp];
  }
  return hit;
}

${sheets && live ? /* wgsl */ `// Which pixels look between the threads: spread evenly over neighbours (after Jimenez 2014) and over time, so few pictures are enough.
// All paths of a pixel must go the same way, because they share one first surface.
fn gap_chance(px: vec2u, fold: u32) -> f32 { return fract(52.9829189 * fract(dot(vec2f(px), vec2f(0.06711056, 0.00583715))) + f32(frame.sample_index) * 0.618034 + f32(fold) * 0.754878); }
` : ''}${sheets ? /* wgsl */ `// A sheet of threads looks denser at a slant.
fn sheet_gap(open: f32, c: f32) -> f32 { return pow(max(open, 1e-6), 1.0 / max(c, 0.12)); }
// What the folds of a cloth let straight through, fold by fold.
fn sheet_through(it: Inst, k: u32, o: vec3f, d: vec3f, tmax: f32, base: u32) -> f32 {
  let open = mat_at(it.material).absorption.y; var q = o; var left = tmax; var share = 1.0; let step = 0.5e-4 * max(1.0, max(abs(o.x), max(abs(o.y), abs(o.z)))) / length(d);
  for (var i = 0; i < 12; i++) {
    var h = Hit(left, 0.0, 0.0, 0u, 0u); _ = hit_blas(it.root, q, d, base, k, false, &h);
    if (h.t >= left) { break; }
    share *= sheet_gap(open, abs(dot(normalize(cross(tris[h.tri].e1, tris[h.tri].e2)), normalize(d))));
    if (share < 0.002) { return 0.0; }
    q += d * (h.t + step); left -= h.t + step;
  }
  return share;
}
` : ''}// Fraction of light that survives. Refractive objects tint the shadow instead of blocking it (no focused caustics).
fn visibility(o: vec3f, d: vec3f, tmax: f32) -> vec3f {
  let inv = safe_inv(d);
  var through = vec3f(1.0);
  var sp = 0u; var cur = 0u;
  loop {
    if ((cur & LEAF) == 0u) {
      let n = nodes[cur];
      let t0 = slab(n.lo0, n.hi0, o, inv, tmax);
      let t1 = slab(n.lo1, n.hi1, o, inv, tmax);
      if (min(t0, t1) < INF) {
        let near0 = t0 <= t1;
        if (max(t0, t1) < INF && sp < 32u) { stack[sp] = select(n.c0, n.c1, near0); sp += 1u; }
        cur = select(n.c1, n.c0, near0);
        continue;
      }
    } else {
      let count = (cur >> 24u) & 0x3fu; let first = cur & 0xffffffu;
      for (var k = first; k < first + count; k++) {
        let it = inst_at(k);
        let oo = to_object_p(it, o); let od = to_object_d(it, d);
        var h = Hit(tmax, 0.0, 0.0, 0u, 0u);
        var blocked = false;
        ${sheets ? 'if ((it.flags & 512u) != 0u) { through *= sheet_through(it, k, oo, od, tmax, sp); if (through.x + through.y + through.z <= 0.0) { return vec3f(0.0); } continue; }\n        ' : ''}if ((it.flags & 1u) != 0u) { blocked = sphere_hit(oo, od, 0.0) < tmax; }
        else if ((it.flags & 4u) != 0u) { blocked = march(it.root, oo, od, tmax) < tmax; }
${traced.length ? '        else if ((it.flags & 8u) != 0u) { blocked = traced_hit(it.root, oo, od, tmax, true).t < tmax; }' : ''}
        else { blocked = hit_blas(it.root, oo, od, sp, k, true, &h); }
        if (blocked) {
          if ((it.flags & 2u) == 0u) { return vec3f(0.0); }
          through *= 0.85 * exp(-mat_at(it.material).absorption * 0.3);
        }
      }
    }
    if (sp == 0u) { break; }
    sp -= 1u; cur = stack[sp];
  }
  return through;
}

// ---------------------------------------------------------------- shading
fn oct(e: u32) -> vec3f {
  let f = unpack2x16snorm(e);
  var n = vec3f(f, 1.0 - abs(f.x) - abs(f.y));
  let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0); n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn pow5(x: f32) -> f32 { let y = x * x; return y * y * x; }

struct Lobe {
  f0: vec3f, ax: f32,
  diffuse: vec3f, ay: f32,
  coat: f32, coat_a: f32, film: f32, film_ior: f32,
  p_spec: f32, p_coat: f32, metal: f32,
}

${FILM_WGSL}
fn ggx_d(h: vec3f, ax: f32, ay: f32) -> f32 { let k = vec3f(h.x / ax, h.y / ay, h.z); let l = dot(k, k); return 1.0 / (PI * ax * ay * l * l); }
fn lambda(v: vec3f, ax: f32, ay: f32) -> f32 { let q = (v.x * v.x * ax * ax + v.y * v.y * ay * ay) / max(1e-12, v.z * v.z); return (sqrt(1.0 + q) - 1.0) * 0.5; }
// Dupuy & Benyoub 2023: visible normals by sampling a spherical cap.
fn vndf(wi: vec3f, ax: f32, ay: f32, u: vec2f) -> vec3f {
  let w = normalize(vec3f(wi.x * ax, wi.y * ay, wi.z));
  let phi = 2.0 * PI * u.x; let z = (1.0 - u.y) * (1.0 + w.z) - w.z;
  let s = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  let h = vec3f(s * cos(phi), s * sin(phi), z) + w;
  return normalize(vec3f(h.x * ax, h.y * ay, max(h.z, 1e-7)));
}

fn fresnel(l: Lobe, c: f32) -> vec3f {
  // The mirror at the edge fades out with the surface: full from an index of 1.3, none at 1. Loose ground has no sheen.
  var f = l.f0 + (max(l.metal, min(1.0, 60.0 * l.f0.x)) - l.f0) * pow5(1.0 - c);
  if (l.film > 0.0) { f = film_fresnel(max(c, 0.001), l.film, l.film_ior, l.f0); }
  return f;
}
// Value includes the cosine. All vectors in the local frame with z along the normal.
fn eval_bsdf(l: Lobe, wo: vec3f, wi: vec3f, pdf: ptr<function, f32>) -> vec3f {
  *pdf = 0.0;
  if (wi.z <= 0.0 || wo.z <= 0.0) { return vec3f(0.0); }
  let h = normalize(wo + wi); let c = max(dot(wo, h), 0.0);
  let d = ggx_d(h, l.ax, l.ay); let lo = lambda(wo, l.ax, l.ay); let li = lambda(wi, l.ax, l.ay);
  let f = fresnel(l, c);
  // Turquin 2019 style compensation for energy lost between microfacets.
  // The polynomial fits a Monte Carlo of the lost part with a mean error of 0.008. tools/quality.ts physics checks it in a white furnace.
  let a = sqrt(l.ax * l.ay); let mu = vec4f(1.0, wo.z, wo.z * wo.z, wo.z * wo.z * wo.z);
  let lost = a * (dot(vec4f(0.4483, 2.8665, -7.4641, 4.1527), mu) + a * (dot(vec4f(-1.0096, -1.7014, 12.4607, -7.9635), mu) + a * dot(vec4f(0.6656, 0.4462, -6.8474, 4.6372), mu)));
  let ms = 1.0 + l.f0 * (1.0 / clamp(1.0 - lost, 0.25, 1.0) - 1.0);
  var value = f * ms * d / (4.0 * wo.z * (1.0 + lo + li));
  let p_spec = d / (4.0 * wo.z * (1.0 + lo));
  value += l.diffuse * (1.0 - f * (1.0 - l.metal)) * wi.z / PI;
  var out_pdf = l.p_spec * p_spec + (1.0 - l.p_spec) * wi.z / PI;
  if (l.coat > 0.0) {
    let fc = (0.04 + 0.96 * pow5(1.0 - c)) * l.coat;
    let dc = ggx_d(h, l.coat_a, l.coat_a); let lco = lambda(wo, l.coat_a, l.coat_a); let lci = lambda(wi, l.coat_a, l.coat_a);
    value = value * (1.0 - fc) + vec3f(fc * dc / (4.0 * wo.z * (1.0 + lco + lci)));
    out_pdf = mix(out_pdf, dc / (4.0 * wo.z * (1.0 + lco)), l.p_coat);
  }
  *pdf = out_pdf;
  return value;
}
fn sample_bsdf(l: Lobe, wo: vec3f, u: vec2f, pick: vec2f) -> vec3f {
  if (l.coat > 0.0 && pick.y < l.p_coat) { return reflect(-wo, vndf(wo, l.coat_a, l.coat_a, u)); }
  if (pick.x < l.p_spec) { return reflect(-wo, vndf(wo, l.ax, l.ay, u)); }
  let r = sqrt(u.x); let phi = 2.0 * PI * u.y;
  return vec3f(r * cos(phi), r * sin(phi), sqrt(max(0.0, 1.0 - u.x)));
}

fn light_radiance(l: Light, a: f32, b: f32) -> vec3f {
  let r = select(max(abs(a), abs(b)), length(vec2f(a, b)), l.disc > 0.5);
  return l.radiance * mix(1.0, 0.12 + 0.88 * (1.0 - smoothstep(0.15, 1.0, r)), l.falloff);
}
fn light_area(l: Light) -> f32 { return select(4.0, PI, l.disc > 0.5) * l.half_u * l.half_v; }

struct LightHit { t: f32, index: u32, radiance: vec3f, pdf: f32 }
fn hit_lights(o: vec3f, d: vec3f, tmax: f32, camera: bool) -> LightHit {
  var best = LightHit(tmax, 0xffffffffu, vec3f(0.0), 0.0);
  for (var i = 0u; i < frame.light_count; i++) {
    let l = light_at(i);
    let c = -dot(d, l.n);
    if (c <= 1e-5 || (camera && !light_seen(l))) { continue; }
    let t = dot(o - l.pos, l.n) / c;
    if (t <= 1e-4 || t >= best.t) { continue; }
    let q = o + d * t - l.pos;
    let a = dot(q, l.u) / l.half_u; let b = dot(q, l.v) / l.half_v;
    if (select(abs(a) > 1.0 || abs(b) > 1.0, a * a + b * b > 1.0, l.disc > 0.5)) { continue; }
    let grid = light_grid(l, c);
    if (grid <= 0.0) { continue; }
    best = LightHit(t, i, light_radiance(l, a, b) * grid, t * t / (c * light_area(l)));
  }
  return best;
}
${medium ? mediumWgsl(medium, maps, hasSoft(environment)) : ''}
fn basis(n: vec3f, t: vec3f) -> mat3x3f {
  var x = t - n * dot(n, t);
  if (dot(x, x) < 1e-8) { x = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.9); x -= n * dot(n, x); }
  x = normalize(x);
  return mat3x3f(x, cross(n, x), n);
}

fn dielectric(c: f32, eta: f32) -> f32 {   // eta = n_incident / n_transmitted
  let s2 = eta * eta * (1.0 - c * c); if (s2 >= 1.0) { return 1.0; }
  let ct = sqrt(1.0 - s2);
  let a = (eta * c - ct) / (eta * c + ct); let b = (c - eta * ct) / (c + eta * ct);
  return 0.5 * (a * a + b * b);
}

${frosted ? /* wgsl */ `// How likely a ray that comes in along -wo leaves a rough clear surface along wi, for both sides. The same number is its share of the light. eta = n_incident / n_transmitted
fn frosted_pdf(wo: vec3f, wi: vec3f, a: f32, eta: f32) -> f32 {
  if (wo.z <= 0.0) { return 0.0; }
  let back = wi.z > 0.0; var h = select(-(eta * wo + wi), wo + wi, back); let k = dot(h, h); if (k < 1e-10) { return 0.0; } h /= sqrt(k); if (h.z < 0.0) { h = -h; }
  let c = dot(wo, h); let e = dot(wi, h); if (c <= 0.0 || (e > 0.0) != back) { return 0.0; }
  let seen = ggx_d(h, a, a) * c / ((1.0 + lambda(wo, a, a)) * wo.z); let f = dielectric(c, eta);
  if (back) { return f * seen / (4.0 * c); } let j = eta * c + e; return (1.0 - f) * seen * abs(e) / max(j * j, 1e-9);
}
` : ''}fn clamp_lum(c: vec3f, m: f32) -> vec3f { let l = lum(c); return select(c, c * (m / l), l > m); }
${optics ? opticsWgsl(live) : ''}`;

/** How far a point of an instance went since the picture before. Behind the instances stand their places in that picture, from object to world. */
const movedWgsl = (traced: readonly TracedShape[]): string => /* wgsl */ `
fn moved_since(it: Inst, hit: Hit, world: vec3f, p: vec3f) -> vec3f {
  if ((it.flags & 256u) == 0u) { return vec3f(0.0); }
  var q = p;${traced.some((s) => s.moves) ? `
  if ((it.flags & 8u) != 0u) { let m = mat_at(it.root); switch m.finish {
${traced.map((s, i) => (s.moves ? `    case ${i}u: { q -= ${s.program.id}_moved(hit.tri, p, frame.time, frame.since.x, m.a, m.b); }
` : '')).join('')}    default: {}
  } }` : ''}
  let was = inst_at(hit.inst + frame.mats_at / 8u);
  return world - to_object_p(was, q);
}
`;

export const TANGENT_WGSL = /* wgsl */ `
// World direction of an object-space tangent. Valid for rigid transforms with uniform scale.
fn to_world_t(i: Inst, t: vec3f) -> vec3f { return i.r0.xyz * t.x + i.r1.xyz * t.y + i.r2.xyz * t.z; }
`;

export const pathTracerWgsl = (programs: readonly SurfaceProgram[], environment: Environment, implicits: readonly SurfaceProgram[] = [], traced: readonly TracedShape[] = [], medium?: Medium, { optics = false, glow = false, beams = false, transparent = false, unlit = false, maps = false, holes = false, sheets = false, live = false, volumes = false, mirrors = false, frosted = false, fades = programs.some(dissolves) }: KernelOptions = {}): string => /* wgsl */ `${sceneWgsl(programs, environment, implicits, traced, medium, { optics, maps, holes, sheets, live, volumes, frosted })}${medium && glow ? glowWgsl(medium, live) : ''}${live ? `const LOOSE = 8.0; const SHARP = ${SHARP};\n${movedWgsl(traced)}` : ''}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let px = vec2u(gid.x, gid.y + frame.tile.x);
  if (px.x >= frame.size.x || px.y >= frame.size.y || gid.y >= frame.tile.y) { return; }
  let index = px.y * frame.size.x + px.x;
  px_seed = hash_u(index ^ hash_u(frame.seed)); dim = 0u;

${live ? `  // Mirrors and glass cannot be smoothed afterwards, so they get more paths.
  let first_seed = px_seed; var l_sum = vec3f(0.0); var l_paths = 1u; var l_path = 0u;
  loop { px_seed = first_seed; strand = l_path; dim = 0u;
` : ''}  // Tent-filtered pixel footprint, thin lens.
  let j = rand2(); let k = j * 2.0 - 1.0;
  ${live ? 'var' : 'let'} tent = sign(k) * (1.0 - sqrt(max(vec2f(0.0), 1.0 - abs(k)))) * 0.9;
${live ? '  if (frame.live.z > 0.5) { tent = frame.live.xy; }   // all pixels alike, so that the filter knows where each sample lies\n' : ''}  let ndc = (vec2f(px) + 0.5 + tent - vec2f(frame.size) * 0.5) / f32(frame.size.x);
  var d = normalize(frame.cam_forward + frame.cam_right * ndc.x * 2.0 - frame.cam_up * ndc.y * 2.0);
  var o = frame.cam_pos;
  let lens = rand2();
  if (frame.lens_radius > 0.0) {
    let focus_p = o + d * (frame.focus / dot(d, frame.cam_forward) * length(frame.cam_forward) );
    let r = sqrt(lens.x) * frame.lens_radius; let phi = lens.y * 2.0 * PI;
    o += normalize(frame.cam_right) * r * cos(phi) + normalize(frame.cam_up) * r * sin(phi);
    d = normalize(focus_p - o);
  }

  var radiance = vec3f(0.0); var beta = vec3f(1.0);
  var pdf_prev = 0.0; var specular = true; var medium = vec3f(0.0); var cone = 0.0; var travelled = 0.0;
  var g_albedo = vec3f(0.0); var g_normal = vec3f(0.0); var g_depth = 0.0; var guided = false;${optics ? ' var lambda = 0.0;' : ''}${medium ? ' var air = vec3f(0.0);' : ''}${transparent ? ' var cover = 1.0;' : ''}${sheets ? ' var gone = 0.0; var gaps = 0u;' : ''}
${live ? `  var l_moved = vec3f(0.0); var l_depth = 0.0; var l_clean = vec3f(0.0); var l_volume = vec3f(0.0); var l_cover = 0.0; var l_far = 0.0; var l_sharp = false;
` : ''}${live && volumes ? `
  // The first turn asks only the volumes and the second everything else. So the picture has a surface in every pixel, however thick the cloud.
  let ahead = select(0u, 1u, frame.live.z > 0.5);
  for (var turn = 0u; turn <= frame.max_bounces + ahead; turn++) {
    let bounce = max(turn, ahead) - ahead; let veil = turn < ahead; only = select(0u, select(2u, 1u, veil), turn <= ahead && ahead == 1u);` : `
  for (var bounce = 0u; bounce <= frame.max_bounces; bounce++) {`}
    ${live ? 'loose = select(1.0, LOOSE, bounce > 0u && frame.live.z > 0.5);\n    ' : ''}let hit = trace(o, d, INF);${live ? ' let near = loose; if (frame.live.z > 0.5) { loose = LOOSE; }' : ''}
    let lh = hit_lights(o, d, hit.t, bounce == 0u);
${medium ? `    var haze = 1.0;
    if (all(medium == vec3f(0.0))${live && volumes ? ' && !veil' : ''}) {
      let seg = medium_segment(o, d, min(min(hit.t, lh.t), 1e6), bounce <= ${live ? 'select(2u, 0u, frame.live.z > 0.5)' : '2u'}); haze = seg.through;
      let c = beta * seg.light; radiance += select(clamp_lum(c, frame.clamp_indirect), c, bounce == 0u);
      if (bounce == 0u) { air = c; }${glow ? `
      if (bounce > 0u && bounce <= 3u) { let g = beta * beam_glow(o, d, min(min(hit.t, lh.t), 1e6)); radiance += select(clamp_lum(g, frame.clamp_indirect), g, specular); }` : ''}
      beta *= haze;
    }` : ''}
    if (any(medium > vec3f(0.0))) { beta *= exp(-medium * min(min(hit.t, lh.t), 1e4)); }
${live && volumes ? `    if (veil && hit.inst == 0xffffffffu) { continue; }
    if (!veil && turn == ahead && ahead == 1u && l_cover > 0.0 && l_far >= min(hit.t, lh.t)) { l_cover = 0.0; }
` : ''}    if (lh.index != 0xffffffffu${live && volumes ? ' && !veil' : ''}) {
      ${sheets ? 'let far = (lh.t + gone) / lh.t; let lp = lh.pdf * far * far;   // the direction was chosen before the gaps in the cloth\n      ' : ''}let w = select(pdf_prev * pdf_prev / (pdf_prev * pdf_prev + ${sheets ? 'lp * lp' : 'lh.pdf * lh.pdf'}), 1.0, specular);
      let c = beta * lh.radiance * w;
      ${live ? 'if (bounce == 0u && frame.live.z > 0.5) { l_clean = c; break; }\n      ' : ''}radiance += select(clamp_lum(c, frame.clamp_indirect), c, bounce <= 1u);
      break;
    }
    if (hit.inst == 0xffffffffu) {
${transparent ? `      if (bounce == 0u) { cover = ${medium ? '1.0 - haze' : '0.0'}; break; }   // seen directly, the surroundings are what the picture leaves out
` : ''}      let c = beta * surroundings${hasSoft(environment) ? '_for(d, !specular && pdf_prev < 2.0)' : '(d, frame.env_a, frame.env_b)'};
${live ? '      if (bounce == 0u && frame.live.z > 0.5) { l_clean = c; break; }\n' : ''}      radiance += select(clamp_lum(c, frame.clamp_indirect), c, bounce <= 1u);
      break;
    }
    let it = inst_at(hit.inst); ${maps ? 'var' : 'let'} m = mat_at(it.material);
    ${live && volumes ? 'if (!veil) { travelled += hit.t; }' : 'travelled += hit.t; '}
    let p_obj = to_object_p(it, o) + to_object_d(it, d) * hit.t;
    var ng: vec3f; var ns: vec3f; var data = vec4f(0.0);
    if ((it.flags & 1u) != 0u) { ng = normalize(p_obj); ns = ng; }
    else if ((it.flags & 4u) != 0u) {
      let size = implicit_size(mat_at(it.root), p_obj);
      ng = implicit_normal(it.root, p_obj, max(size * 1e-5, travelled * frame.pixel_angle * length(it.r0.xyz) * 0.5)); ns = ng;
    }
${traced.length ? '    else if ((it.flags & 8u) != 0u) { let q = traced_point(it.root, hit.tri, p_obj); ng = q.n; ns = ng; data = q.data; }' : ''}
    else {
      let tr = tris[hit.tri];
      ng = normalize(cross(tr.e1, tr.e2));
      ns = normalize(oct(tr.n0) * (1.0 - hit.u - hit.v) + oct(tr.n1) * hit.u + oct(tr.n2) * hit.v);${maps ? '\n      if ((it.flags & 32u) != 0u) { ns = dress(&m, hit, ns, (travelled * frame.pixel_angle + cone) * length(it.r0.xyz)); }' : ''}
    }
    let scale = length(it.r0.xyz);
    var s = Surface(p_obj, ns, ns, vec3f(1.0, 0.0, 0.0), m.base, m.roughness, m.anisotropy, m.film, m.coat, (travelled * frame.pixel_angle + cone) * scale, it.seed, data, m.emission, 0.0);
    if (m.finish > 0u) { apply_finish(m.finish, &s, m.a, m.b); }
${fades ? '    s.sky = clamp(s.sky, 0.0, 1.0); s.emission *= 1.0 - s.sky;\n' : ''}${live ? `${volumes ? '    if (veil) { l_volume = s.emission; l_cover = 1.0; l_far = hit.t; continue; }\n' : ''}    if (bounce == 0u && frame.live.z > 0.5) {
      l_moved = moved_since(it, hit, o + d * hit.t, p_obj); l_depth = dot(o + d * hit.t - frame.cam_pos, frame.cam_forward);
      l_sharp = m.transmission > 0.5 || (m.metallic > 0.5 && s.roughness < SHARP) || (s.coat > 0.5 && m.coat_roughness < SHARP && lum(s.base) < 0.02)${mirrors ? ' || ((it.flags & 2048u) != 0u && s.roughness < 0.45)' : ''};
      l_depth = select(l_depth, -l_depth, l_sharp); if (l_sharp) { l_paths = select(2u, 4u, m.transmission > 0.5) >> select(0u, 1u, frame.live.w > 1.5); }
    }
` : ''}    var gn = to_world_n(it, ng);
    var n = to_world_n(it, s.shade_n);
    let p = o + d * hit.t;
    let entering = dot(d, gn) < 0.0;
    gn = select(-gn, gn, entering);${sheets ? /* wgsl */ `
    if ((it.flags & 512u) != 0u && gaps < 12u && ${live ? 'select(rand1(), gap_chance(px, gaps), bounce == 0u)' : 'rand1()'} < sheet_gap(m.absorption.y, abs(dot(d, gn)))) {   // between the threads: the same ray goes on
      let step = 0.5e-4 * max(1.0, max(abs(p.x), max(abs(p.y), abs(p.z)))); o = p + d * step; gone += hit.t + step; gaps += 1u; ${live && volumes ? 'turn' : 'bounce'} -= 1u; continue;
    }` : ''}
    if (dot(n, gn) < 0.0) { n = -n; }

    if (!guided && (bounce == 0u || specular)) {
      g_albedo = mix(s.base, vec3f(1.0), m.transmission);
${live && mirrors ? '      if (l_sharp && bounce == 0u && (it.flags & 2048u) != 0u) { g_albedo = vec3f(1.0); }   // the reflection has not its colour\n' : ''}${unlit ? '      if ((it.flags & 16u) != 0u) { g_albedo = vec3f(1.0); }   // its light is no reflection, so there is no colour to divide by\n' : ''}${medium ? '      g_albedo = mix(medium_row().base, g_albedo, haze);   // the fog in front is not textured by the surface behind' : ''}
${fades ? '      g_albedo = mix(g_albedo, vec3f(1.0), s.sky);\n' : ''}      g_normal = n; g_depth = log2(1.0 + travelled); guided = m.transmission < 0.5${frosted ? ` || s.roughness >= ${FROSTED}` : ''}${live ? ' || frame.live.z > 0.5' : ''};${live ? '   // in motion, clear glass is a surface of its own' : ''}
    }
    if (any(s.emission > vec3f(0.0)) && ${unlit ? '(entering || (it.flags & 16u) != 0u)' : 'entering'}) {
      let c = beta * s.emission;
      ${live ? `// Light of the first surface has no noise, except where the lens spreads it.
      if (bounce == 0u && frame.live.z > 0.5 && frame.lens_radius * abs(1.0 / frame.focus - 1.0 / max(abs(l_depth), 1e-6)) < 0.7 * frame.pixel_angle) { l_clean = c; } else {
      ` : ''}radiance += select(clamp_lum(c, frame.clamp_indirect), c, bounce <= 1u);${live ? '\n      }' : ''}
    }
${fades ? `    if (s.sky > 0.0) {
      let c = beta * s.sky * surroundings(d, frame.env_a, frame.env_b);
      ${live ? 'if (bounce == 0u && frame.live.z > 0.5) { l_clean += c; } else { ' : ''}radiance += select(clamp_lum(c, frame.clamp_indirect), c, bounce <= 1u);${live ? ' }' : ''}
      if (s.sky >= 1.0) { break; }
      beta *= 1.0 - s.sky;
    }
` : ''}${unlit ? '    if ((it.flags & 16u) != 0u) { break; }\n' : ''}    // Marched hits stop short of the surface by up to a pixel, so secondary rays start further out.
    let slack = select(0.0, travelled * frame.pixel_angle${live ? ' * near' : ''}, (it.flags & 4u) != 0u);
    let eps = slack + 1e-4 * max(1.0, max(abs(p.x), max(abs(p.y), abs(p.z)))) * 0.25;

    if (m.transmission > 0.5) {
${live ? '      forks = bounce == 0u && l_paths == 4u;\n' : ''}${optics ? `      let a = s.roughness * s.roughness;
      let b = optic_bend(m, s.film, a, d, n, gn, to_world_t(it, s.tangent), entering, &lambda, &beta);
      d = b.d; o = p + gn * select(eps, -eps, b.through);
      if (b.through && !optic_thin(m)) { medium = select(vec3f(0.0), m.absorption, entering); }
` : `      let eta = select(m.ior, 1.0 / m.ior, entering);
      let u = rand2();
      var h = n;
      let a = s.roughness * s.roughness;
${frosted ? /* wgsl */ `      let dim = s.roughness >= ${FROSTED}; let outer = select(-gn, gn, entering); let room = basis(n, vec3f(0.0)); let come = transpose(room) * -d;
      if (dim) {   // lamps on the outer side: mirrored on the way in, seen through on the way out
        var chosen_wi = vec3f(0.0); var chosen_t = 0.0; var chosen_c = vec3f(0.0); var total = 0.0; let start = p + outer * eps;
        for (var i = 0u; i < frame.light_count; i++) {
          let lt = light_at(i); let u = rand2(); let pick = rand1(); var q = u * 2.0 - 1.0;
          if (lt.disc > 0.5) { let r = sqrt(u.x); q = vec2f(r * cos(2.0 * PI * u.y), r * sin(2.0 * PI * u.y)); }
          let to = lt.pos + lt.u * q.x * lt.half_u + lt.v * q.y * lt.half_v - start; let d2 = dot(to, to); let dist = sqrt(d2); let wi = to / dist; let cl = -dot(wi, lt.n);
          if (cl <= 1e-5 || dot(wi, outer) <= 0.0) { continue; }
          let local = transpose(room) * wi; if ((local.z > 0.0) != entering) { continue; }
          let pb = frosted_pdf(come, local, a, eta); let pl = d2 / (cl * light_area(lt));
          let c = pb * light_radiance(lt, q.x, q.y) * light_grid(lt, cl) * (pl / (pl * pl + pb * pb)); let w = lum(c); if (w <= 0.0) { continue; }
          total += w; if (pick * total < w) { chosen_wi = wi; chosen_t = dist; chosen_c = c / w; }
        }
        if (total > 0.0) { let v = beta * chosen_c * total * visibility(start, chosen_wi, chosen_t * 0.9999)${medium ? ' * exp(-medium_depth(start, chosen_wi, chosen_t))' : ''}; radiance += select(clamp_lum(v, frame.clamp_indirect), v, bounce == 0u); }
      }
` : ''}      if (a > 0.0005) { let b = basis(n, vec3f(0.0)); let wo = transpose(b) * -d; if (wo.z > 0.0) { h = b * vndf(wo, a, a, rand2()); } }
      let c = clamp(dot(-d, h), 0.0, 1.0);
      let f = dielectric(c, eta);${live ? ' let q = fork(f); beta *= select((1.0 - f) / max(1.0 - q, 1e-6), f / max(q, 1e-6), u.x < q);' : ''}
      if (u.x < ${live ? 'q' : 'f'}) { d = reflect(d, h); o = p + gn * eps; }
      else {
        let r = refract(d, h, eta);
        if (dot(r, r) < 0.5) { d = reflect(d, h); o = p + gn * eps; }
        else { d = normalize(r); o = p - gn * eps; medium = select(vec3f(0.0), m.absorption, entering); }
      }
`}      specular = true;
${frosted && !optics ? '      if (dim && dot(d, outer) > 0.0) { let local = transpose(room) * d; pdf_prev = select(0.0, frosted_pdf(come, local, a, eta), (local.z > 0.0) == entering); specular = pdf_prev <= 0.0; }\n' : ''}      cone += a * hit.t;
    } else {
      // Bends the shading normal back where it would face away from the viewer.
      let facing = dot(n, -d);
      if (facing < 0.02) { n = normalize(n - d * (0.02 - facing)); }
      let tangent = normalize(to_world_t(it, s.tangent));
      let fr = basis(n, tangent);
      let wo = transpose(fr) * -d;
      var l: Lobe;
      let alpha = max(s.roughness * s.roughness, 0.0012);
      let asp = sqrt(1.0 - 0.95 * clamp(s.anisotropy, 0.0, 1.0));
      // Brushing runs along the tangent: smooth along it, rough across it.
      l.ax = max(alpha * asp, 0.0012); l.ay = min(1.0, alpha / asp);
      l.metal = m.metallic;
      let f0d = pow((m.ior - 1.0) / (m.ior + 1.0), 2.0);
      l.f0 = mix(vec3f(f0d), s.base, m.metallic);
      l.diffuse = s.base * (1.0 - m.metallic);
${sheets ? /* wgsl */ `      // What shines through leaves as evenly as what comes back, on the other side.
      let sheer = select(0.0, m.absorption.x, (it.flags & 1024u) != 0u); let beyond = l.diffuse * sheer / PI; l.diffuse *= 1.0 - sheer;
` : ''}      l.coat = s.coat; l.coat_a = max(m.coat_roughness * m.coat_roughness, 0.0012);
      l.film = s.film; l.film_ior = m.film_ior;
      let fv = lum(fresnel(l, clamp(wo.z, 0.0, 1.0)));
      l.p_spec = select(clamp(fv / max(1e-4, fv + lum(l.diffuse${sheets ? ' + beyond * PI' : ''})), 0.15, 0.95), 1.0, m.metallic > 0.999);
${live && mirrors ? `      // The two paths of water share the work: one reflects, the other takes the colour, where both matter. Chance would leave grain.
      let split = bounce == 0u && l_sharp && l_paths == 2u && (it.flags & 2048u) != 0u && l.p_spec < 0.92; if (split) { l.p_spec = 0.5; }
` : ''}      l.p_coat = select(0.0, clamp(l.coat * (0.04 + 0.96 * pow5(1.0 - wo.z)) + 0.1, 0.1, 0.8), l.coat > 0.0);
      let start = p + gn * eps;
${sheets ? '      let p_far = 0.9 * sheer * (1.0 - l.p_spec); let behind = p - gn * eps;\n' : ''}
      // One sample on every light, then a single shadow ray for one of them, chosen by contribution.
      var chosen_wi = vec3f(0.0); var chosen_t = 0.0; var chosen_c = vec3f(0.0); var total = 0.0;
      for (var i = 0u; i < frame.light_count; i++) {
        let lt = light_at(i);
        let u = rand2(); let pick = rand1();
        var q = u * 2.0 - 1.0;
        if (lt.disc > 0.5) { let r = sqrt(u.x); q = vec2f(r * cos(2.0 * PI * u.y), r * sin(2.0 * PI * u.y)); }
        let to = lt.pos + lt.u * q.x * lt.half_u + lt.v * q.y * lt.half_v - start;
        let d2 = dot(to, to); let dist = sqrt(d2); let wi = to / dist;
        let cl = -dot(wi, lt.n);
        if (cl <= 1e-5 || ${sheets ? '(dot(wi, gn) <= 0.0 && sheer <= 0.0)' : 'dot(wi, gn) <= 0.0'}) { continue; }
        var pb = 0.0;
        ${sheets ? 'var f = eval_bsdf(l, wo, transpose(fr) * wi, &pb); pb *= 1.0 - p_far;\n        if (dot(wi, gn) <= 0.0) { let z = max(-dot(wi, n), 0.0); f = beyond * z; pb = p_far * z / PI; }' : 'let f = eval_bsdf(l, wo, transpose(fr) * wi, &pb);'}
        let pl = d2 / (cl * light_area(lt));
        let c = f * light_radiance(lt, q.x, q.y) * light_grid(lt, cl) * (pl / (pl * pl + pb * pb));
        let w = lum(c);
        if (w <= 0.0) { continue; }
        total += w;
        if (pick * total < w) { chosen_wi = wi; chosen_t = dist; chosen_c = c / w; }
      }
      if (total > 0.0) {
        let c = beta * chosen_c * total;
        if (max(c.x, max(c.y, c.z)) > 1e-5) {
          let v = c * visibility(${sheets ? 'select(behind, start, dot(chosen_wi, gn) > 0.0)' : 'start'}, chosen_wi, chosen_t * 0.9999)${medium ? ' * exp(-medium_depth(start, chosen_wi, chosen_t))' : ''};
          radiance += select(clamp_lum(v, frame.clamp_indirect), v, bounce == 0u);
        }
      }

${sheets ? /* wgsl */ `      gone = 0.0;
      if (p_far > 0.0 && rand1() < p_far) {
        let u = rand2(); let r = sqrt(u.x); let phi = 2.0 * PI * u.y; let z = sqrt(max(0.0, 1.0 - u.x));
        d = normalize(fr * vec3f(r * cos(phi), r * sin(phi), -z)); if (dot(d, gn) >= 0.0 || z <= 0.0) { break; }
        beta *= beyond * PI / p_far; pdf_prev = p_far * z / PI; specular = false; o = behind; cone += alpha * hit.t;
        ${live ? '' : 'if (bounce >= 2u) { let q = clamp(max(beta.x, max(beta.y, beta.z)), 0.05, 0.98); if (rand1() > q) { break; } beta /= q; }\n        '}continue;
      }
` : ''}      ${live && mirrors ? 'let turn = rand2(); var choice = rand2(); if (split) { choice.x = f32(l_path); } let wi = sample_bsdf(l, wo, turn, choice);' : 'let wi = sample_bsdf(l, wo, rand2(), rand2());'}
      if (wi.z <= 0.0) { break; }
      var pdf = 0.0;
      let f = eval_bsdf(l, wo, wi, &pdf);${sheets ? ' pdf *= 1.0 - p_far;' : ''}
      if (pdf <= 0.0) { break; }
      d = normalize(fr * wi);
      if (dot(d, gn) <= 0.0) { break; }
      beta *= f / pdf;
      pdf_prev = pdf; 
      specular = false;
      o = start;
      cone += alpha * hit.t;
    }
${live ? `    // Half of the light paths, in blocks because a card works in blocks, count twice. The next picture takes the other half.
    if (bounce == 0u && frame.live.w > 0.5 && !l_sharp) { if ((((px.x >> 3u) + (px.y >> 2u) + frame.sample_index) & 1u) == 0u) { break; } beta *= 2.0; }
` : ''}    if (bounce >= 2u) {
      let q = clamp(max(beta.x, max(beta.y, beta.z)), 0.05, 0.98);
      if (rand1() > q) { break; }
      beta /= q;
    }
  }
${beams ? '  radiance += clamp_lum(guide[frame.size.x * frame.size.y * 4u + index].rgb, frame.clamp_indirect);\n' : ''}${live ? `  if (all(radiance < vec3f(INF)) && all(radiance >= vec3f(0.0))) { l_sum += radiance; }
  l_path++; if (l_path < l_paths) { continue; }
  radiance = l_sum / f32(l_paths);
  if (l_sharp) { l_clean += max(radiance - ${medium ? 'air' : '0.0'}, vec3f(0.0)); radiance = ${medium ? 'air' : 'vec3f(0.0)'}; }
` : ''}  if (all(radiance < vec3f(INF)) && all(radiance >= vec3f(0.0))) {
    let y = lum(radiance);
    accum[index] += vec4f(radiance, y * y);
    guide[index * 2u] += vec4f(g_albedo, g_depth);
    guide[index * 2u + 1u] += vec4f(g_normal, ${transparent ? 'cover' : 'select(0.0, 1.0, g_depth > 0.0)'});   // w: share of the samples that met something
${medium ? '    let ya = lum(air); guide[frame.size.x * frame.size.y * 2u + index] += vec4f(air, ya * ya);   // kept apart for the denoiser' : ''}
  }${live ? `${LIVE_WGSL(volumes, beams ? 5 : medium ? 3 : 2)}  break; }` : ''}
}
${TANGENT_WGSL}`;

/** The first surface in every pixel of the full size. It costs one ray per pixel and no light, so outlines and patterns stay sharp however small the light is traced. */
export const edgesWgsl = (programs: readonly SurfaceProgram[], environment: Environment, implicits: readonly SurfaceProgram[] = [], traced: readonly TracedShape[] = [], medium?: Medium, { optics = false, unlit = false, mirrors = false, maps = false, holes = false, sheets = false, volumes = false }: KernelOptions = {}): string => /* wgsl */ `${sceneWgsl(programs, environment, implicits, traced, medium, { optics, maps, holes, sheets, live: true, volumes, outlines: true })}
${movedWgsl(traced)}
const SHARP = ${SHARP};
fn folded(n: vec3f) -> u32 {
  let m = n / (abs(n.x) + abs(n.y) + abs(n.z)); var q = m.xy;
  if (m.z < 0.0) { q = (1.0 - abs(m.yx)) * select(vec2f(-1.0), vec2f(1.0), m.xy >= vec2f(0.0)); }
  return pack2x16snorm(q);
}
fn light_bits(c: vec3f) -> u32 {
  let m = max(c.r, max(c.g, c.b)); if (!(m > 1e-5)) { return 0u; }
  let e = clamp(ceil(log2(m)), -15.0, 16.0); let v = vec3u(clamp(round(c * exp2(-e) * 511.0), vec3f(0.0), vec3f(511.0)));
  return v.r | (v.g << 9u) | (v.b << 18u) | (u32(e + 15.0) << 27u);
}
// Lamps along a mirrored ray, with outlines as soft as the surface is rough.
fn lamps(o: vec3f, d: vec3f, a: f32) -> vec3f {
  var c = vec3f(0.0);
  for (var i = 0u; i < frame.light_count; i++) {
    let l = light_at(i); let k = -dot(d, l.n); if (k <= 1e-4) { continue; } let t = dot(o - l.pos, l.n) / k; if (t <= 1e-4) { continue; }
    let q = o + d * t - l.pos; let x = dot(q, l.u); let y = dot(q, l.v); let w = max(a * t * 1.5, 1e-4) / max(k, 0.2); let grid = light_grid(l, k); if (grid <= 0.0) { continue; }
    var far = max(abs(x) - l.half_u, abs(y) - l.half_v); if (l.disc > 0.5) { far = (length(vec2f(x / l.half_u, y / l.half_v)) - 1.0) * min(l.half_u, l.half_v); }
    // A lamp that is smaller than the lobe fills only a part of it.
    let part = min(1.0, l.half_u / w) * min(1.0, l.half_v / w);
    c += light_radiance(l, clamp(x / l.half_u, -1.0, 1.0), clamp(y / l.half_v, -1.0, 1.0)) * grid * part * (1.0 - smoothstep(-w, w, far));
  }
  return c;
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) px: vec3u) {
  if (any(px.xy >= frame.size)) { return; }
  let index = px.y * frame.size.x + px.x; px_seed = hash_u(index ^ hash_u(frame.seed)); dim = 0u; loose = 2.0;${volumes ? ' only = 2u;' : ''}
  let ndc = (vec2f(px.xy) + 0.5 + frame.live.xy - vec2f(frame.size) * 0.5) / f32(frame.size.x);
  let d = normalize(frame.cam_forward + frame.cam_right * ndc.x * 2.0 - frame.cam_up * ndc.y * 2.0); let o = frame.cam_pos;
  ${sheets ? 'var' : 'let'} hit = trace(o, d, INF);${sheets ? /* wgsl */ `
  // Of an open cloth some pixels show the threads and the others what stands behind, in new places in each picture. Together they are the cloth.
  var gone = 0.0;
  for (var k = 0u; k < 12u && hit.inst != 0xffffffffu; k++) {
    let cloth = inst_at(hit.inst); if ((cloth.flags & 512u) == 0u) { break; }
    let tr = tris[hit.tri]; if (gap_chance(px.xy, k) >= sheet_gap(mat_at(cloth.material).absorption.y, abs(dot(d, normalize(to_world_n(cloth, normalize(cross(tr.e1, tr.e2)))))))) { break; }
    let q = o + d * (gone + hit.t); gone += hit.t + 0.5e-4 * max(1.0, max(abs(q.x), max(abs(q.y), abs(q.z)))); hit = trace(o + d * gone, d, INF);
  }
  if (hit.inst != 0xffffffffu) { hit.t += gone; }
 ` : ''} let lh = hit_lights(o, d, hit.t, true);
  let haze = ${medium ? 'exp(-medium_depth(o, d, min(min(hit.t, lh.t), 1e6)))' : '1.0'};
  if (lh.index != 0xffffffffu) { edges[index] = Edge(0u, 0u, 0.0, light_bits(lh.radiance * haze), vec3f(0.0), 0u); return; }
  if (hit.inst == 0xffffffffu) { edges[index] = Edge(0u, 0u, 0.0, light_bits(surroundings(d, frame.env_a, frame.env_b) * haze), vec3f(0.0), 0u); return; }
  let it = inst_at(hit.inst); ${maps ? 'var' : 'let'} m = mat_at(it.material); let p_obj = to_object_p(it, o) + to_object_d(it, d) * hit.t; let scale = length(it.r0.xyz);
  var ng: vec3f; var ns: vec3f; var data = vec4f(0.0);
  if ((it.flags & 1u) != 0u) { ng = normalize(p_obj); ns = ng; }
  else if ((it.flags & 4u) != 0u) {
    let size = implicit_size(mat_at(it.root), p_obj); ng = implicit_normal(it.root, p_obj, max(size * 1e-5, hit.t * frame.pixel_angle * scale * 0.5)); ns = ng;
  }
${traced.length ? '  else if ((it.flags & 8u) != 0u) { let q = traced_point(it.root, hit.tri, p_obj); ng = q.n; ns = ng; data = q.data; }' : ''}
  else {
    let tr = tris[hit.tri]; ng = normalize(cross(tr.e1, tr.e2)); ns = normalize(oct(tr.n0) * (1.0 - hit.u - hit.v) + oct(tr.n1) * hit.u + oct(tr.n2) * hit.v);${maps ? '\n    if ((it.flags & 32u) != 0u) { ns = dress(&m, hit, ns, hit.t * frame.pixel_angle * scale); }' : ''}
  }
  var s = Surface(p_obj, ns, ns, vec3f(1.0, 0.0, 0.0), m.base, m.roughness, m.anisotropy, m.film, m.coat, hit.t * frame.pixel_angle * scale, it.seed, data, m.emission, 0.0);
  if (m.finish > 0u) { apply_finish(m.finish, &s, m.a, m.b); }
  let p = o + d * hit.t; let entering = dot(d, to_world_n(it, ng)) < 0.0; var n = to_world_n(it, s.shade_n); if (dot(n, to_world_n(it, ng)) * select(-1.0, 1.0, entering) < 0.0) { n = -n; }
  let mirror = m.transmission > 0.5 || (m.metallic > 0.5 && s.roughness < SHARP) || (s.coat > 0.5 && m.coat_roughness < SHARP && lum(s.base) < 0.02)${mirrors ? ' || ((it.flags & 2048u) != 0u && s.roughness < 0.45)' : ''};
  var look = mix(s.base, vec3f(1.0), ${mirrors ? 'select(m.transmission, 1.0, mirror && (it.flags & 2048u) != 0u)' : 'm.transmission'}); var glow = select(vec3f(0.0), s.emission, entering && !mirror);${unlit ? '\n  if ((it.flags & 16u) != 0u) { look = vec3f(1.0); glow = s.emission; }' : ''}${programs.some(dissolves) ? '\n  s.sky = clamp(s.sky, 0.0, 1.0); look = mix(look, vec3f(1.0), s.sky); glow = glow * (1.0 - s.sky) + surroundings(d, frame.env_a, frame.env_b) * s.sky;' : ''}${medium ? '\n  look = mix(medium_row().base, look, haze);' : ''}
  let z = dot(p - o, frame.cam_forward); var shine = vec3f(0.0); let cn = max(dot(n, -d), 0.0); let facing = pow(1.0 - cn, 5.0);
  if (m.transmission < 0.5 && m.metallic > 0.5 && s.roughness < 0.35) { shine = lamps(p, reflect(d, n), max(s.roughness * s.roughness, 0.0012)) * mix(s.base, vec3f(1.0), facing) / max(look, vec3f(0.03)); }
  else if (s.coat > 0.5 && mirror) { shine = lamps(p, reflect(d, n), max(m.coat_roughness * m.coat_roughness, 0.0012)) * (0.04 + 0.96 * facing) / max(look, vec3f(0.03)); }
${mirrors ? '  else if (mirror && (it.flags & 2048u) != 0u) { let f0 = pow((m.ior - 1.0) / (m.ior + 1.0), 2.0); shine = lamps(p, reflect(d, n), max(s.roughness * s.roughness, 0.0012)) * (f0 + (1.0 - f0) * facing); }\n' : ''}  shine *= haze;
  edges[index] = Edge(pack4x8unorm(vec4f(sqrt(max(look, vec3f(0.0))), select(1.0, 0.0, m.transmission > 0.5))), folded(n), select(z, -z, mirror), light_bits(glow * haze), moved_since(it, hit, p, p_obj), light_bits(shine));
}
${TANGENT_WGSL}`;
