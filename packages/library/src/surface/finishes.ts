import type { SurfaceProgram } from '@genesis/sdk';

/**
 * Watchmaking finishes. Scratches far smaller than a pixel are not drawn. They are expressed as anisotropic
 * roughness with a tangent field, which is how brushed metal really reflects. Every program keeps bevels and walls
 * polished by looking at the object-space normal. Plates lie in the XZ plane with +Y up.
 */

/** Turned on a lathe: brushing runs around the Y axis. a = [centre x, centre z, flat roughness, bevel roughness]. */
export const CIRCULAR: SurfaceProgram = {
  id: 'fin_circular',
  wgsl: /* wgsl */ `
fn fin_circular(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p.xz - a.xy;
  (*s).tangent = vec3f(q.y, 0.0, -q.x);
  if (abs((*s).n.y) > 0.95) {
    let r = length(q);
    let ring = fract(sin(floor(r * 9.0) * 12.9898) * 43758.5453);
    (*s).roughness = a.z * mix(1.0, 0.8 + 0.4 * ring, smoothstep(0.12, 0.03, (*s).footprint));
  } else if (abs((*s).n.y) > 0.25) { (*s).roughness = a.w; (*s).anisotropy = 0.0; }
}`,
};

/** Snailing: arcs that spiral out of the centre. a = [arcs, lean in radians, flat roughness, bevel roughness]. */
export const SNAIL: SurfaceProgram = {
  id: 'fin_snail',
  wgsl: /* wgsl */ `
fn fin_snail(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  if (abs((*s).n.y) > 0.95) {
    let p = (*s).p; let r = max(length(p.xz), 1e-4); let e = p.xz / r;
    let t = vec2f(e.y, -e.x); let c = cos(a.y); let k = sin(a.y);
    let band = fract((atan2(-p.z, p.x) / 6.2831853 + log(r) * 0.16) * a.x);
    let lean = (band - 0.5) * 0.5;
    let d = t * cos(a.y + lean) + e * sin(a.y + lean);
    (*s).tangent = vec3f(d.x, 0.0, d.y);
    (*s).shade_n = normalize((*s).shade_n + vec3f(e.x, 0.0, e.y) * (band - 0.5) * 0.045);
    (*s).roughness = a.z;
  } else if (abs((*s).n.y) > 0.25) { (*s).roughness = a.w; (*s).anisotropy = 0.0; }
}`,
};

/** Overlapping spots from a rotating peg. a = [spot diameter, spacing, flat roughness, bevel roughness]. */
export const PERLAGE: SurfaceProgram = {
  id: 'fin_perlage',
  wgsl: /* wgsl */ `
fn fin_perlage_h(i: vec2f) -> vec2f { return fract(sin(vec2f(dot(i, vec2f(127.1, 311.7)), dot(i, vec2f(269.5, 183.3)))) * 43758.5453); }
fn fin_perlage(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  if (abs((*s).n.y) < 0.95) { if (abs((*s).n.y) > 0.25) { (*s).roughness = a.w; } (*s).anisotropy = 0.0; return; }
  // Concentric rows, as a finisher works round a main plate.
  let r = length((*s).p.xz); let ang = atan2(-(*s).p.z, (*s).p.x) + 3.14159265;
  let row0 = floor(r / a.y);
  var best = -1.0; var q = vec2f(0.0);
  for (var k = 1; k >= -1; k--) {
    let row = row0 + f32(k); if (row < 1.0) { continue; }
    let rr = (row + 0.5) * a.y; let n = floor(6.2831853 * rr / a.y); let step = 6.2831853 / n;
    let shift = fract(row * 0.5) * step; let c0 = floor((ang - shift) / step);
    for (var j = 1; j >= -1; j--) {
      let c = c0 + f32(j); let j2 = (fin_perlage_h(vec2f(row, (c + n) - n * floor((c + n) / n))) - 0.5) * 0.06 * a.y;
      let th = (c + 0.5) * step + shift - 3.14159265;
      let centre = vec2f(cos(th), -sin(th)) * (rr + j2.x) + j2.yx * 0.5;
      let d = (*s).p.xz - centre;
      let order = row * 8.0 + f32(j);
      if (dot(d, d) < a.x * a.x * 0.25 && order > best) { best = order; q = d; }
    }
  }
  if (best > 0.0) {
    (*s).tangent = vec3f(q.y, 0.0, -q.x);
    let e = length(q) / (a.x * 0.5);
    (*s).shade_n = normalize((*s).shade_n + vec3f(q.x, 0.0, q.y) / a.x * 0.10 * e);
    (*s).roughness = a.z * (0.85 + 0.3 * e);
  } else { (*s).roughness = a.z; }
}`,
};

/** Côtes de Genève. a = [stripe width, direction in radians, flat roughness, bevel roughness]. */
export const GENEVA: SurfaceProgram = {
  id: 'fin_geneva',
  wgsl: /* wgsl */ `
fn fin_geneva(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  if (abs((*s).n.y) < 0.95) { if (abs((*s).n.y) > 0.25) { (*s).roughness = a.w; } (*s).anisotropy = 0.0; return; }
  let along = vec2f(cos(a.y), -sin(a.y)); let across = vec2f(-along.y, along.x);
  let v = dot((*s).p.xz, across) / a.x; let f = fract(v) - 0.5;
  // Each pass of the wheel leaves shallow arcs, so the tangent fans across the stripe.
  let t = across * cos(f * 1.1) + along * sin(f * 1.1);
  (*s).tangent = vec3f(t.x, 0.0, t.y);
  let seam = smoothstep(0.42, 0.5, abs(f));
  (*s).shade_n = normalize((*s).shade_n + vec3f(along.x, 0.0, along.y) * 0.012 + vec3f(across.x, 0.0, across.y) * f * 0.06);
  (*s).roughness = a.z * (1.0 + seam * 0.25);
}`,
};

/** Straight brushing along a direction in object space. a = [direction xyz, bevel roughness]. */
export const BRUSHED: SurfaceProgram = {
  id: 'fin_brushed',
  wgsl: /* wgsl */ `
fn fin_brushed(s: ptr<function, Surface>, a: vec4f, b: vec4f) { (*s).tangent = a.xyz; }`,
};

/** Polished sphere with an inlaid great circle. a = [normal of the circle, half width], b = [inlay colour, roughness]. */
export const INLAY: SurfaceProgram = {
  id: 'fin_inlay',
  wgsl: /* wgsl */ `
fn fin_inlay(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = abs(dot((*s).p, a.xyz));
  let w = max((*s).footprint, 1e-4);
  let k = 1.0 - smoothstep(a.w - w, a.w + w, d);
  (*s).base = mix((*s).base, b.xyz, k); (*s).roughness = mix((*s).roughness, b.w, k);
  let groove = exp(-pow((d - a.w) / 0.006, 2.0)) * smoothstep(0.01, 0.002, w);
  (*s).base *= 1.0 - 0.7 * groove;
}`,
};

/** Matt stone or graphite with faint cloudiness and grain. a = [scale, strength, _, _]. */
export const MINERAL: SurfaceProgram = {
  id: 'fin_mineral',
  wgsl: /* wgsl */ `
fn fin_mineral_n(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  let h = fract(sin(vec4f(dot(i, vec2f(127.1, 311.7)), dot(i + vec2f(1.0, 0.0), vec2f(127.1, 311.7)), dot(i + vec2f(0.0, 1.0), vec2f(127.1, 311.7)), dot(i + 1.0, vec2f(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y);
}
fn fin_mineral(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  var v = 0.0; var w = 0.5; var q = (*s).p.xz * a.x;
  for (var i = 0; i < 5; i++) { v += fin_mineral_n(q) * w; q = vec2f(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8) * 2.07; w *= 0.5; }
  (*s).base *= 1.0 + (v - 0.5) * a.y; (*s).roughness *= 1.0 + (v - 0.5) * a.y * 0.7;
}`,
};
