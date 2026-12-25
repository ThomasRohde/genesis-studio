import type { Environment, Medium, SurfaceProgram, TracedShape } from '@genesis/sdk';
import { dissolves, sceneWgsl, TANGENT_WGSL } from './pathtracer.wgsl.ts';

/** Photons per pass and events per photon are limited so that the integer picture cannot overflow, see SPLAT_WGSL. */
export const MAX_PHOTONS = 1 << 20;
export const MAX_EVENTS = 12;
const HAZE_POINTS = 2;
const GRID_POINTS = 4;
/** Splats that one photon can write into one word: into a pixel its haze points and one surface point per event, into a cell of the grid its grid points. */
export const MAX_SPLATS = MAX_EVENTS * Math.max(HAZE_POINTS + 1, GRID_POINTS);
/** Radiance of one integer step, and the most that a single splat may add. */
export const SPLAT_UNIT = 1 / 1024;
export const SPLAT_LIMIT = 64;

/**
 * WGSL has no atomic floats, so photons add up as integers. Each value is rounded up or down at random with the right
 * odds, which has no bias and an error of at most half a unit per splat (one standard deviation). A sum that passes 2³² carries into
 * ten bits per channel of a fourth word. The merge pass empties the integers after every pass.
 */
const SPLAT_WGSL = /* wgsl */ `
fn splat_add(at: u32, v: vec3f, limit: f32) {
  let r = rand2(); let q = vec3u(min(v, vec3f(limit)) * ${1 / SPLAT_UNIT}.0 + vec3f(r, fract(r.x + r.y)));
  for (var c = 0u; c < 3u; c++) {
    if (q[c] == 0u) { continue; }
    let old = atomicAdd(&splats[at * 4u + c], q[c]);
    if (old + q[c] < old) { atomicAdd(&splats[at * 4u + 3u], 1u << (10u * c)); }
  }
}`;

export const BEAM_FLOATS = 28;
export const JOB_BYTES = 64;
const JOB_WGSL = /* wgsl */ `
// lo, cell and dims describe the grid of the beam region. Its cells follow the pixels in the buffer of splats, and from
// soft_at on come the pixels again, for light that a rough surface has scattered before.
struct Job { first: u32, count: u32, total: u32, beam_count: u32, lo: vec3f, cell: f32, dims: vec3u, cells_at: u32, reach: f32, soft_at: u32, p1: f32, p2: f32 }
struct Beam { pos: vec3f, half_u: f32, u: vec3f, half_v: f32, v: vec3f, disc: f32, n: vec3f, spread: f32, flux: vec3f, upto: f32, share: f32, falloff: f32, lead: f32, rest: f32, speed: f32, spacing: f32, width: f32, pad: f32 }`;

/** Adds the integers of one pass to the running sums and empties them. The first part is the picture, the rest is the grid. */
export const mergeWgsl = (region: boolean): string => /* wgsl */ `
${JOB_WGSL}
@group(0) @binding(0) var<uniform> job: Job;
@group(0) @binding(1) var<storage, read_write> splats: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> guide: array<vec4f>;
${region ? '@group(0) @binding(3) var<storage, read_write> cells: array<vec4f>;' : ''}
fn take(i: u32) -> vec4f {
  let carry = atomicExchange(&splats[i * 4u + 3u], 0u);
  let low = vec3f(f32(atomicExchange(&splats[i * 4u], 0u)), f32(atomicExchange(&splats[i * 4u + 1u], 0u)), f32(atomicExchange(&splats[i * 4u + 2u], 0u)));
  return vec4f((low + 4294967296.0 * vec3f(vec3u(carry, carry >> 10u, carry >> 20u) & vec3u(1023u))) * ${SPLAT_UNIT}, 0.0);
}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  let i = g.x + g.y * n.x * 256u;
  if (i < job.cells_at) { guide[job.cells_at * 3u + i] += take(i); }
${region ? '  else if (i < job.cells_at + job.dims.x * job.dims.y * job.dims.z) { cells[i - job.cells_at] += take(i); }' : ''}
  else if (i >= job.soft_at && i < job.soft_at + job.cells_at) { guide[job.cells_at * 4u + i - job.soft_at] = take(i); }
}`;

/**
 * Follows light forwards from the beams. Every point where it scatters, in haze or on a surface, is joined to a random
 * point of the lens. That draws shafts and focused caustics, which a path from the camera would never find.
 */
export const lightTracerWgsl = (programs: readonly SurfaceProgram[], environment: Environment, implicits: readonly SurfaceProgram[], traced: readonly TracedShape[], medium: Medium | undefined, region: boolean, unlit = false, maps = false, holes = false): string => /* wgsl */ `
// All photons share one sequence, so they fill the beam evenly instead of clumping.
var<private> photon: u32;
var<private> soft: bool;
${sceneWgsl(programs, environment, implicits, traced, medium, { sampleIndex: 'photon', optics: true, maps, holes })}
${JOB_WGSL}
@group(2) @binding(0) var<uniform> job: Job;
@group(2) @binding(1) var<storage, read> beams: array<Beam>;
@group(2) @binding(2) var<storage, read_write> splats: array<atomic<u32>>;
${SPLAT_WGSL}

// Share of its light that a beam sends at the moment when what is now "way" along the path left the lamp.
fn pulse_at(b: Beam, way: f32) -> f32 { return (b.speed * frame.time + b.lead - way) / b.spacing; }
fn pulse_gate(b: Beam, way: f32) -> f32 {
  if (b.spacing <= 0.0) { return 1.0; }
  let x = pulse_at(b, way); let q = abs(x - round(x)) / b.width;
  return b.rest + (1.0 - b.rest) * select(0.0, 0.5 + 0.5 * cos(2.0 * PI * q), q < 0.5);
}

struct Link { pixel: u32, dir: vec3f, dist: f32, weight: f32 }
// Joins a point to the lens. The weight turns flux times BSDF into the radiance of the pixel that the ray meets, with the
// lens and the pixel filter of the path tracer: 1 / distance² over the solid angle of a pixel.
fn link_to_lens(p: vec3f) -> Link {
  var out = Link(0xffffffffu, vec3f(0.0), 0.0, 0.0);
  let q = rand2(); let rl = sqrt(q.x) * frame.lens_radius; let phi = q.y * 2.0 * PI;
  let r2 = dot(frame.cam_right, frame.cam_right);
  let eye = frame.cam_pos + (frame.cam_right * (rl * cos(phi)) + frame.cam_up * (rl * sin(phi))) / sqrt(r2);
  let to = p - eye; let z = dot(to, frame.cam_forward);
  if (z <= 1e-3 * frame.focus) { return out; }
  let f = eye - frame.cam_pos + to * (frame.focus / z);
  let at = vec2f(dot(f, frame.cam_right), -dot(f, frame.cam_up)) / (2.0 * frame.focus * r2) * f32(frame.size.x) + vec2f(frame.size) * 0.5 - 0.5;
  let base = floor(at); let e = at - base; let near = max(vec2f(0.0), 1.0 - e / 0.9) / 0.9; let far = max(vec2f(0.0), 1.0 - (1.0 - e) / 0.9) / 0.9;
  let sum = near + far; let u = rand2(); let px = base + select(vec2f(0.0), vec2f(1.0), u * sum >= near);
  if (any(px < vec2f(0.0)) || any(px >= vec2f(frame.size))) { return out; }
  out.dist = length(to); out.dir = -to / out.dist; let c = z / out.dist;
  out.weight = sum.x * sum.y / (out.dist * out.dist * frame.pixel_angle * frame.pixel_angle * c * c * c);
  out.pixel = u32(px.y) * frame.size.x + u32(px.x);
  return out;
}
// Faint contributions survive by chance, so that shadow rays go where they matter.
fn deliver(link: Link, start: vec3f, value: vec3f) {
  let top = max(value.x, max(value.y, value.z)); var v = value;
  if (!(top > 0.0)) { return; }
  if (top < 0.004) { if (rand1() * 0.004 >= top) { return; } v *= 0.004 / top; }
  // What stands behind glass is not reached this way. The grid of the beam region covers it.
  if (visibility(start, link.dir, link.dist * 0.9999).x < 0.999) { return; }
  splat_add(link.pixel + select(0u, job.soft_at, soft), v, ${SPLAT_LIMIT}.0);
}

${medium ? /* wgsl */ `
fn haze_phase(g: f32, c: f32) -> f32 { let f = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (4.0 * PI * f * sqrt(f)); }
// Part of a ray that the camera can see, blur of the lens included.
fn in_view(o: vec3f, d: vec3f, t1: f32) -> vec2f {
  let q = o - frame.cam_pos; let r2 = dot(frame.cam_right, frame.cam_right); let blur = frame.lens_radius / sqrt(r2);
  let zq = dot(q, frame.cam_forward); let zd = dot(d, frame.cam_forward); let k = 1.01 + blur / frame.focus; let tall = f32(frame.size.y) / f32(frame.size.x);
  var span = vec2f(0.0, t1);
  for (var i = 0; i < 5; i++) {
    var a = zq; var b = zd;                                                       // in front of the lens
    if (i > 0) {
      let axis = select(frame.cam_up, frame.cam_right, i < 3) * select(1.0, -1.0, (i & 1) == 0) / r2; let edge = select(tall, 1.0, i < 3);
      a = zq * (edge + k - 1.0) + blur - dot(q, axis); b = zd * (edge + k - 1.0) - dot(d, axis);
    }
    if (abs(b) < 1e-9) { if (a < 0.0) { return vec2f(0.0); } continue; }
    if (b > 0.0) { span.x = max(span.x, -a / b); } else { span.y = min(span.y, -a / b); }
  }
  return span;
}
fn light_haze(b: Beam, o: vec3f, d: vec3f, t1: f32, way: f32, flux: vec3f) {
  let m = medium_row(); let span = in_view(o, d, t1); let len = span.y - span.x;
  if (len > 0.0) {
    // One point anywhere, one inside a pulse. Together they serve a bright pulse and the faint light between pulses.
    let x0 = pulse_at(b, way); let half = b.width * 0.5;
    let k0 = ceil(x0 - span.y / b.spacing - half); let k1 = floor(x0 - span.x / b.spacing + half); let pulses = select(0.0, max(k1 - k0 + 1.0, 0.0), b.spacing > 0.0);
    for (var i = 0u; i < ${HAZE_POINTS}u; i++) {
      let u = rand2(); var t = span.x + len * u.x;
      if (pulses > 0.0 && i == 1u) { t = (x0 - (k0 + floor(u.x * pulses) + b.width * (u.y - 0.5))) * b.spacing; }
      if (t <= span.x || t >= span.y) { continue; }
      var pdf = 2.0 / len;
      if (pulses > 0.0) { let x = x0 - t / b.spacing; pdf = 1.0 / len + select(0.0, 1.0 / (pulses * b.width * b.spacing), abs(x - round(x)) < half); }
      let p = o + d * t; let link = link_to_lens(p);
      if (link.pixel == 0xffffffffu) { continue; }
      let sigma = max(${medium.program.id}(p, m.a, m.b), 0.0);
      if (sigma <= 0.0) { continue; }
      deliver(link, p, flux * m.base * (pulse_gate(b, way + t) * sigma * haze_phase(m.metallic, dot(d, link.dir)) * link.weight / pdf * exp(-medium_depth(o, d, t) - medium_depth(p, link.dir, link.dist))));
    }
  }
${region ? /* wgsl */ `
  // The grid holds the light that passes each cell, from any side: flux times length over volume.
  let inv = safe_inv(d); let hi = job.lo + vec3f(job.dims) * job.cell; let a = (job.lo - o) * inv; let c = (hi - o) * inv;
  let near = min(a, c); let far = max(a, c); let g0 = max(max(near.x, near.y), max(near.z, 0.0)); let g1 = min(min(far.x, far.y), min(far.z, t1));
  if (g1 > g0) {
    let j = rand1(); let dt = (g1 - g0) / ${GRID_POINTS}.0; var depth = medium_depth(o, d, g0);
    for (var i = 0; i < ${GRID_POINTS}; i++) {
      let t = g0 + (f32(i) + j) * dt; let p = o + d * t; let q = vec3u(clamp((p - job.lo) / job.cell, vec3f(0.0), vec3f(job.dims) - 1.0)); let slab = max(${medium.program.id}(p, m.a, m.b), 0.0) * dt;
      splat_add(job.cells_at + (q.z * job.dims.y + q.y) * job.dims.x + q.x, flux * (pulse_gate(b, way + t) * exp(-depth - 0.5 * slab) * dt / (job.cell * job.cell * job.cell)), ${SPLAT_LIMIT}.0); depth += slab;
    }
  }` : ''}
}` : ''}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= job.count) { return; }
  photon = frame.sample_index * job.total + job.first + gid.x;
  px_seed = hash_u(frame.seed ^ 0x5bd1e995u); dim = 0u;

  let pick = rand2(); var bi = 0u;
  while (bi + 1u < job.beam_count && pick.x >= beams[bi].upto) { bi++; }
  let b = beams[bi]; let e = rand2(); var q = e * 2.0 - 1.0;
  // Falloff draws points towards the axis without losing any.
  if (b.disc > 0.5) { let r = pow(e.x, mix(0.5, 1.0, b.falloff)); q = vec2f(r * cos(2.0 * PI * e.y), r * sin(2.0 * PI * e.y)); }
  else { q = sign(q) * pow(abs(q), vec2f(1.0 + b.falloff)); }
  var o = b.pos + b.u * q.x * b.half_u + b.v * q.y * b.half_v;
  let w = rand2(); let c = 1.0 - w.x * (1.0 - cos(b.spread)); let s = sqrt(max(0.0, 1.0 - c * c));
  var d = normalize(b.u * (s * cos(2.0 * PI * w.y)) + b.v * (s * sin(2.0 * PI * w.y)) + b.n * c);

  let start = b.flux / (b.share * f32(job.total));
  var beta = vec3f(1.0); var lambda = 0.0; var solid = false; var absorb = vec3f(0.0); var ior = 1.0; var way = 0.0; var cone = 0.0;
  for (var event = 0u; event < ${MAX_EVENTS}u; event++) {
    let hit = trace(o, d, INF);
${medium ? `    if (!solid) {
      light_haze(b, o, d, min(hit.t, job.reach), way, start * beta);
      if (hit.inst != 0xffffffffu) { beta *= exp(-medium_depth(o, d, hit.t)); }
    }` : ''}
    if (hit.inst == 0xffffffffu) { break; }
    if (solid) { beta *= exp(-absorb * hit.t); }
    way += hit.t * ior;

    let it = inst_at(hit.inst); ${maps ? 'var' : 'let'} m = mat_at(it.material); let p = o + d * hit.t;
${unlit ? '    if ((it.flags & 16u) != 0u) { break; }   // an unlit surface takes light in and sends none on\n' : ''}    let away = length(p - frame.cam_pos) * frame.pixel_angle; let p_obj = to_object_p(it, o) + to_object_d(it, d) * hit.t;
    var ng: vec3f; var ns: vec3f; var data = vec4f(0.0);
    if ((it.flags & 1u) != 0u) { ng = normalize(p_obj); ns = ng; }
    else if ((it.flags & 4u) != 0u) { ng = implicit_normal(it.root, p_obj, max(implicit_size(mat_at(it.root), p_obj) * 1e-5, away * length(it.r0.xyz) * 0.5)); ns = ng; }
${traced.length ? '    else if ((it.flags & 8u) != 0u) { let h = traced_point(it.root, hit.tri, p_obj); ng = h.n; ns = ng; data = h.data; }' : ''}
    else {
      let tr = tris[hit.tri]; ng = normalize(cross(tr.e1, tr.e2));
      ns = normalize(oct(tr.n0) * (1.0 - hit.u - hit.v) + oct(tr.n1) * hit.u + oct(tr.n2) * hit.v);${maps ? '\n      if ((it.flags & 32u) != 0u) { ns = dress(&m, hit, ns, away * length(it.r0.xyz)); }' : ''}
    }
    var sf = Surface(p_obj, ns, ns, vec3f(1.0, 0.0, 0.0), m.base, m.roughness, m.anisotropy, m.film, m.coat, away * length(it.r0.xyz), it.seed, data, m.emission, 0.0);
    if (m.finish > 0u) { apply_finish(m.finish, &sf, m.a, m.b); }
${programs.some(dissolves) ? '    beta *= 1.0 - clamp(sf.sky, 0.0, 1.0);\n' : ''}    var gn = to_world_n(it, ng); var n = to_world_n(it, sf.shade_n); let entering = dot(d, gn) < 0.0;
    gn = select(-gn, gn, entering); if (dot(n, gn) < 0.0) { n = -n; }
    // Marched hits stop short of the surface by up to a pixel of the march, which measures from the start of the ray.
    let eps = select(0.0, hit.t * frame.pixel_angle, (it.flags & 4u) != 0u) + 0.25e-4 * max(1.0, max(abs(p.x), max(abs(p.y), abs(p.z))));
    let tangent = to_world_t(it, sf.tangent);

    if (m.transmission > 0.5) {
      let bend = optic_bend(m, sf.film, sf.roughness * sf.roughness, d, n, gn, tangent, entering, &lambda, &beta);
      d = bend.d; o = p + gn * select(eps, -eps, bend.through);
      if (bend.through && !optic_thin(m)) { solid = entering; absorb = m.absorption; ior = select(1.0, optic_ior(m, lambda), entering); }
    } else {
      let facing = dot(n, -d); if (facing < 0.02) { n = normalize(n - d * (0.02 - facing)); }
      let fr = basis(n, normalize(tangent)); let wo = transpose(fr) * -d;
      // The same lobes as in the path tracer.
      var l: Lobe; let alpha = max(sf.roughness * sf.roughness, 0.0012); let asp = sqrt(1.0 - 0.95 * clamp(sf.anisotropy, 0.0, 1.0));
      l.ax = max(alpha * asp, 0.0012); l.ay = min(1.0, alpha / asp); l.metal = m.metallic;
      l.f0 = mix(vec3f(pow((m.ior - 1.0) / (m.ior + 1.0), 2.0)), sf.base, m.metallic); l.diffuse = sf.base * (1.0 - m.metallic);
      l.coat = sf.coat; l.coat_a = max(m.coat_roughness * m.coat_roughness, 0.0012); l.film = sf.film; l.film_ior = m.film_ior;
      let fv = lum(fresnel(l, clamp(wo.z, 0.0, 1.0)));
      l.p_spec = select(clamp(fv / max(1e-4, fv + lum(l.diffuse)), 0.15, 0.95), 1.0, m.metallic > 0.999);
      l.p_coat = select(0.0, clamp(l.coat * (0.04 + 0.96 * pow5(1.0 - wo.z)) + 0.1, 0.1, 0.8), l.coat > 0.0);
      let off = p + gn * eps;
      let link = link_to_lens(off);
      if (link.pixel != 0xffffffffu && dot(link.dir, gn) > 0.0) {
        var unused = 0.0; let f = eval_bsdf(l, wo, transpose(fr) * link.dir, &unused);
        deliver(link, off, start * beta * f * (pulse_gate(b, way) * link.weight)${medium ? ' * exp(-medium_depth(off, link.dir, link.dist))' : ''});
      }
      let wi = sample_bsdf(l, wo, rand2(), rand2()); if (wi.z <= 0.0) { break; }
      var pdf = 0.0; let f = eval_bsdf(l, wo, wi, &pdf); if (pdf <= 0.0) { break; }
      d = normalize(fr * wi); if (dot(d, gn) <= 0.0) { break; }
      beta *= f / pdf; o = off;
      // What a rough surface sends on lands anywhere, a few bright photons at a time. The path tracer takes it from here,
      // so that the denoiser and the limit on indirect light treat it like all other indirect light.
      if (pdf < 20.0) { soft = true; }
    }
    if (event >= 1u) {
      let keep = clamp(max(beta.x, max(beta.y, beta.z)), 0.0, 1.0);
      if (rand1() >= keep) { break; }
      beta /= keep;
    }
  }
}
${TANGENT_WGSL}`;
