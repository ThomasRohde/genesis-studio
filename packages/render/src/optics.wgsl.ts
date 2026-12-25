import { SPECTRUM_WGSL } from './spectrum.wgsl.ts';

/**
 * What a transmissive surface does to a path when wavelengths matter. The path tracer and the photon pass share it, and
 * scenes without such materials do not compile it. Mat.optic is the Abbe number of a solid, 0 for a solid without
 * dispersion, and −1 − lines per millimetre for a thin sheet.
 */
/** A live kernel spreads the four paths of a pixel over both ways, see `fork`. */
export const opticsWgsl = (live = false): string => /* wgsl */ `
${SPECTRUM_WGSL}
struct Bend { d: vec3f, through: bool }
fn optic_thin(m: Mat) -> bool { return m.optic < 0.0; }
fn optic_ior(m: Mat, lambda: f32) -> f32 { if (m.optic > 0.0 && lambda > 0.0) { return spec_ior(m.ior, m.optic, lambda); } return m.ior; }
// Share of the light that a grating sends into its orders 0, +1, −1 and +2, like a blazed one.
fn optic_order(u: f32) -> f32 { if (u < 0.2) { return 0.0; } if (u < 0.8) { return 1.0; } if (u < 0.9) { return -1.0; } return 2.0; }

// gn faces the side that the light comes from, n is the shading normal on the same side, a = roughness².
fn optic_bend(m: Mat, film: f32, a: f32, d: vec3f, n: vec3f, gn: vec3f, tangent: vec3f, entering: bool, lambda: ptr<function, f32>, beta: ptr<function, vec3f>) -> Bend {
  let u = rand2();
  if (optic_thin(m)) {
    let c = clamp(dot(-d, n), 0.001, 1.0); var r: vec3f;
    if (film > 0.0) { r = clamp(film_fresnel(c, film, m.film_ior, vec3f(0.0)), vec3f(0.0), vec3f(1.0)); }
    else { let f = dielectric(c, 1.0 / m.ior); r = vec3f(2.0 * f / (1.0 + f)); }   // both faces, all echoes
    // A film sends back a few percent, and these make its colours. Paths follow them more often than the light does.
    let q = ${live ? 'fork(' : ''}clamp(lum(r), select(0.02, 0.4, film > 0.0), 0.98)${live ? ')' : ''};
    if (u.x < q) { *beta *= r / q; return Bend(reflect(d, n), false); }
    *beta *= (1.0 - r) / (1.0 - q);
    let lines = -1.0 - m.optic; let order = optic_order(u.y);
    if (lines < 0.5 || order == 0.0) { return Bend(d, true); }
    spec_pick(lambda, beta, rand1());
    // The part of the direction along the sheet grows by order × wavelength / period. What would exceed 1 does not leave.
    let along = d - gn * dot(d, gn) + normalize(tangent - gn * dot(tangent, gn)) * (order * *lambda * lines * 1e-6); let s2 = dot(along, along);
    if (s2 >= 1.0) { *beta = vec3f(0.0); return Bend(d, true); }
    return Bend(along - gn * sqrt(1.0 - s2), true);
  }
  var h = n;
  if (a > 0.0005) { let b = basis(n, vec3f(0.0)); let wo = transpose(b) * -d; if (wo.z > 0.0) { h = b * vndf(wo, a, a, rand2()); } }
  // A white path is reflected for the index of the middle, and takes its wavelength only when it goes through.
  let before = optic_ior(m, *lambda); let c = clamp(dot(-d, h), 0.0, 1.0);
  ${live ? 'let f = dielectric(c, select(before, 1.0 / before, entering)); let q = fork(f); *beta *= select((1.0 - f) / max(1.0 - q, 1e-6), f / max(q, 1e-6), u.x < q);\n  if (u.x < q)' : 'if (u.x < dielectric(c, select(before, 1.0 / before, entering)))'} { return Bend(reflect(d, h), false); }
  if (m.optic > 0.0) { spec_pick(lambda, beta, rand1()); }
  let ior = optic_ior(m, *lambda); let r = refract(d, h, select(ior, 1.0 / ior, entering));
  if (dot(r, r) < 0.5) { return Bend(reflect(d, h), false); }
  return Bend(normalize(r), true);
}
`;
