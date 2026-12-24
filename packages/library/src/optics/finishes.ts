import type { SurfaceProgram } from '@genesis/sdk';

/** Bead-blasted and anodised aluminium: fine speckle, and edges that are worn a little brighter. a = [roughness, _, _, _]. */
export const ANODISED: SurfaceProgram = {
  id: 'fin_anodised',
  wgsl: /* wgsl */ `
fn fin_anodised_h(p: vec3f) -> f32 { let q = fract(p * 0.3183099 + vec3f(0.71, 0.113, 0.419)); let r = q * 17.0; return fract(r.x * r.y * r.z * (r.x + r.y + r.z)); }
fn fin_anodised_n(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fin_anodised_h(i), fin_anodised_h(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(fin_anodised_h(i + vec3f(0.0, 1.0, 0.0)), fin_anodised_h(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(fin_anodised_h(i + vec3f(0.0, 0.0, 1.0)), fin_anodised_h(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(fin_anodised_h(i + vec3f(0.0, 1.0, 1.0)), fin_anodised_h(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y), u.z);
}
fn fin_anodised(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let p = (*s).p; let fine = smoothstep(0.35, 0.08, (*s).footprint);
  let grain = mix(0.5, fin_anodised_n(p * 5.0 + (*s).seed * 91.0), fine); let cloud = fin_anodised_n(p * 0.21 + (*s).seed * 37.0);
  (*s).roughness = a.x * (0.86 + 0.2 * grain + 0.1 * cloud);
  (*s).base *= 0.75 + 0.35 * grain + 0.25 * cloud;
  (*s).coat *= 0.8 + 0.2 * cloud;
}`,
};

/**
 * Soap film in an upright round frame. Gravity thins it from the bottom (+Z of the disc) to the top, until a black film
 * is left there, and slow eddies fold the bands. a = [radius, thinnest nm, thickest nm, strength of the eddies].
 */
export const SOAP: SurfaceProgram = {
  id: 'fin_soap',
  wgsl: /* wgsl */ `
fn fin_soap(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  var q = (*s).p.xz / a.x; let edge = 1.0 - dot(q, q);
  // Folding the plane a few times gives eddies inside eddies. They fade slowly towards the frame, because a steep fade shows as an edge.
  var w = q * 1.7 + vec2f(0.3, 1.1); var k = a.w * smoothstep(0.0, 1.0, edge);
  for (var i = 0; i < 7; i++) { let f = f32(i); w += k * vec2f(sin(w.y * (1.6 + f * 0.9) + f * 1.7 + b.x), cos(w.x * (1.4 + f * 0.8) - f * 2.3 + b.y)) / (1.0 + f * 0.6); }
  let drain = clamp(0.5 + 0.5 * (q.y + (w.y - q.y * 1.7 - 1.1) * 0.22), 0.0, 1.0);
  (*s).film = mix(a.y, a.z, pow(drain, 1.35)) * (1.0 + 0.1 * smoothstep(0.12, 0.0, edge));
}`,
};
