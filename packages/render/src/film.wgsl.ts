/** Interference colour of a dielectric film over a metal, shared by both backends. Needs `PI` and `pow5`. */
export const FILM_WGSL = /* wgsl */ `
fn film_sensitivity(opd: f32, shift: vec3f) -> vec3f {
  let phase = 2.0 * PI * opd * 1e-9;
  let val = vec3f(5.4856e-13, 4.4201e-13, 5.2481e-13); let pos = vec3f(1.6810e+06, 1.7953e+06, 2.2084e+06); let vr = vec3f(4.3278e+09, 9.3046e+09, 6.6121e+09);
  var xyz = val * sqrt(2.0 * PI * vr) * cos(pos * phase + shift) * exp(-(phase * phase) * vr);
  xyz.x += 9.7470e-14 * sqrt(2.0 * PI * 4.5282e+09) * cos(2.2399e+06 * phase + shift.x) * exp(-4.5282e+09 * phase * phase);
  xyz /= 1.0685e-7;
  return vec3f(dot(xyz, vec3f(3.2404542, -1.5371385, -0.4985314)), dot(xyz, vec3f(-0.9692660, 1.8760108, 0.0415560)), dot(xyz, vec3f(0.0556434, -0.2040259, 1.0572252)));
}
// Belcour & Barla 2017: interference in a dielectric film over a conductor.
fn film_fresnel(cos1: f32, thickness: f32, eta2: f32, base: vec3f) -> vec3f {
  let s2 = (1.0 - cos1 * cos1) / (eta2 * eta2);
  let cos2 = sqrt(max(0.0, 1.0 - s2));
  let r0 = pow((1.0 - eta2) / (1.0 + eta2), 2.0);
  let r12 = r0 + (1.0 - r0) * pow5(1.0 - cos1);
  let t121 = 1.0 - r12;
  let bs = sqrt(clamp(base, vec3f(0.0), vec3f(0.9999)));
  let base_ior = (1.0 + bs) / (1.0 - bs);
  let r1 = pow((base_ior - eta2) / (base_ior + eta2), vec3f(2.0));
  let r23 = r1 + (1.0 - r1) * pow5(1.0 - cos2);
  let phi23 = select(vec3f(0.0), vec3f(PI), base_ior < vec3f(eta2));
  let opd = 2.0 * eta2 * thickness * cos2;
  let phi = vec3f(PI) + phi23 - vec3f(PI) + vec3f(select(0.0, PI, eta2 < 1.0));
  let r123 = clamp(r12 * r23, vec3f(1e-5), vec3f(0.9999)); let rs = sqrt(r123);
  let rsum = t121 * t121 * r23 / (1.0 - r123);
  var i = r12 + rsum;
  var cm = rsum - t121;
  for (var m = 1; m <= 2; m++) { cm *= rs; i += cm * 2.0 * film_sensitivity(f32(m) * opd, f32(m) * (phi + PI)); }
  return max(i, vec3f(0.0));
}
`;
