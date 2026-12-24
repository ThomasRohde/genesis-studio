/**
 * One wavelength per path. A path stays white until it meets something that treats wavelengths differently. Then it picks
 * one and takes its colour. The colours of all wavelengths average to exactly white, so light that is split and joined
 * again is white again.
 */
export const LAMBDA_MIN = 400;
export const LAMBDA_MAX = 700;

const lobe = (l: number, mu: number, below: number, above: number): number => Math.exp(-0.5 * ((l - mu) / (l < mu ? below : above)) ** 2);
/** CIE 1931 colour matching functions, multi-lobe fit of Wyman, Sloan and Shirley 2013. Wavelengths in nanometres. */
export const cieXyz = (l: number): [number, number, number] => [
  1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8),
];
/**
 * Pure colours lie outside Rec.709. Most of what a channel lacks is added to all three as white, and the rest is cut off.
 * Cutting off everything would make one flat green of all that lies between 500 and 545 nm.
 */
export const SPECTRUM_LIFT = 0.7;
const cut = (l: number): [number, number, number] => {
  const [x, y, z] = cieXyz(l);
  const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z, g = -0.969266 * x + 1.8760108 * y + 0.041556 * z, b = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  const lift = Math.max(0, -Math.min(r, g, b)) * SPECTRUM_LIFT;
  return [Math.max(0, r + lift), Math.max(0, g + lift), Math.max(0, b + lift)];
};
const STEPS = 3000;
/** One over the mean of each channel, so that equal energy at all wavelengths is white. */
export const SPECTRUM_WHITE = ((): [number, number, number] => {
  const sum = [0, 0, 0];
  for (let i = 0; i < STEPS; i++) cut(LAMBDA_MIN + ((i + 0.5) / STEPS) * (LAMBDA_MAX - LAMBDA_MIN)).forEach((v, k) => (sum[k] += v / STEPS));
  return [1 / sum[0], 1 / sum[1], 1 / sum[2]];
})();
/** Linear Rec.709 colour of one wavelength. Its mean over the visible range is (1, 1, 1). */
export const wavelengthRgb = (l: number): [number, number, number] => { const c = cut(l); return [c[0] * SPECTRUM_WHITE[0], c[1] * SPECTRUM_WHITE[1], c[2] * SPECTRUM_WHITE[2]]; };

/** The yellow d line, where the index of a glass is quoted, and the distance between the F and C lines in 1/λ². */
export const SPECTRUM_D = 587.6;
const LINE_F = 486.1, LINE_C = 656.3;
export const SPECTRUM_SPAN = 1 / LINE_F ** 2 - 1 / LINE_C ** 2;
/** Cauchy's equation, fixed by the index at the yellow d line and by the Abbe number. */
export const refractiveIndex = (nd: number, abbe: number, l: number): number => nd + ((nd - 1) / (abbe * SPECTRUM_SPAN)) * (1 / l ** 2 - 1 / SPECTRUM_D ** 2);
