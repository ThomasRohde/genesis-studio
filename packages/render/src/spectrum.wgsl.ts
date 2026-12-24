import { LAMBDA_MAX, LAMBDA_MIN, SPECTRUM_D, SPECTRUM_LIFT, SPECTRUM_SPAN, SPECTRUM_WHITE } from '@genesis/sdk';

/** The spectrum of `spectrum.ts` in the SDK, for kernels. A path stays white until `spec_pick` gives it a wavelength. */
const f = (x: number): string => (Number.isInteger(x) ? x.toFixed(1) : x.toPrecision(9));
export const SPECTRUM_WGSL = /* wgsl */ `
fn spec_lobe(l: f32, mu: f32, below: f32, above: f32) -> f32 { let q = (l - mu) / select(above, below, l < mu); return exp(-0.5 * q * q); }
fn spec_rgb(l: f32) -> vec3f {
  let x = 1.056 * spec_lobe(l, 599.8, 37.9, 31.0) + 0.362 * spec_lobe(l, 442.0, 16.0, 26.7) - 0.065 * spec_lobe(l, 501.1, 20.4, 26.2);
  let y = 0.821 * spec_lobe(l, 568.8, 46.9, 40.5) + 0.286 * spec_lobe(l, 530.9, 16.3, 31.1);
  let z = 1.217 * spec_lobe(l, 437.0, 11.8, 36.0) + 0.681 * spec_lobe(l, 459.0, 26.0, 13.8);
  let c = vec3f(3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.969266 * x + 1.8760108 * y + 0.041556 * z, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z);
  let lift = max(0.0, -min(c.x, min(c.y, c.z))) * ${f(SPECTRUM_LIFT)};
  return max(c + lift, vec3f(0.0)) * vec3f(${SPECTRUM_WHITE.map(f).join(', ')});
}
// Gives a white path its wavelength in nanometres. Later calls change nothing.
fn spec_pick(lambda: ptr<function, f32>, beta: ptr<function, vec3f>, u: f32) {
  if (*lambda > 0.0) { return; }
  *lambda = mix(${f(LAMBDA_MIN)}, ${f(LAMBDA_MAX)}, u); *beta *= spec_rgb(*lambda);
}
fn spec_ior(nd: f32, abbe: f32, l: f32) -> f32 { return nd + (nd - 1.0) * ${f(1 / SPECTRUM_SPAN)} / abbe * (1.0 / (l * l) - ${f(1 / SPECTRUM_D ** 2)}); }
`;
