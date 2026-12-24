import type { Material, MeshData, SurfaceProgram, Vec3 } from '@genesis/sdk';
import { lathe } from '@genesis/geometry';
import { F0 } from '../surface/metals.ts';

/** Fired glaze: it pools in the groove, runs thin on the rim and has a few iron specks. a = [radius of the piece, specks, spread of tone, pooling]. */
export const GLAZE: SurfaceProgram = {
  id: 'fin_glaze',
  wgsl: /* wgsl */ `
fn fin_glaze_h(p: vec3f) -> f32 { let q = fract(p * vec3f(0.1031, 0.1030, 0.0973)); let r = q + dot(q, q.yzx + 33.33); return fract((r.x + r.y) * r.z); }
fn fin_glaze(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let r = length((*s).p.xz) / a.x; let fine = smoothstep(0.35, 0.05, (*s).footprint);
  let pool = exp(-pow((r - 0.665) / 0.05, 2.0)); let thin = smoothstep(0.80, 0.90, r);
  let tone = 1.0 + a.z * ((*s).seed - 0.5);
  (*s).base = (*s).base * tone * (1.0 - a.w * pool * fine);
  (*s).base = mix((*s).base, vec3f(0.62, 0.50, 0.38), 0.45 * thin * fine);
  let cell = floor((*s).p.xz * 2.6 + (*s).seed * 311.0); let c = fract((*s).p.xz * 2.6 + (*s).seed * 311.0) - 0.5;
  let speck = step(1.0 - a.y, fin_glaze_h(vec3f(cell, (*s).seed * 97.0))) * smoothstep(0.42, 0.25, length(c)) * fine;
  (*s).base *= 1.0 - 0.7 * speck;
}`,
};

/**
 * One piece, in shares of the spacing: 0.96 across and 0.28 thick, so that it fits between its neighbours while it turns
 * over, and passes them in an exchange. Up is the glazed side.
 */
export function pieceMeshes(spacing: number, segments = 56): { cap: MeshData; cup: MeshData } {
  const k = (q: readonly (readonly [number, number])[]): [number, number][] => q.map(([r, y]) => [r * spacing, y * spacing]);
  const cup = lathe(k([[0, -0.125], [0.055, -0.12], [0.085, -0.10], [0.115, -0.10], [0.135, -0.14], [0.40, -0.14], [0.445, -0.118], [0.472, -0.08], [0.48, -0.045], [0.48, 0.02], [0.472, 0.042], [0.452, 0.052], [0.434, 0.046], [0.43, 0.02], [0, 0.02]]), segments);
  const cap = lathe(k([[0, 0.01], [0.424, 0.01], [0.424, 0.05], [0.415, 0.078], [0.39, 0.098], [0.355, 0.106], [0.335, 0.102], [0.32, 0.09], [0.305, 0.1], [0.28, 0.113], [0.2, 0.129], [0.1, 0.138], [0, 0.14]]), segments, 0.6);
  return { cap, cup };
}

/** OKLab to linear Rec.709 (Ottosson 2020). */
export function oklab(l: number, a: number, b: number): Vec3 {
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z].map((v) => Math.min(0.95, Math.max(0.002, v))) as unknown as Vec3;
}
/** Lightness, chroma and hue in degrees. From night over sea and cream to embers, and dark again, so the ends meet. */
export const TIDE = [[0.24, 0.07, 285], [0.36, 0.13, 266], [0.52, 0.13, 245], [0.68, 0.10, 205], [0.83, 0.065, 170], [0.93, 0.035, 95], [0.86, 0.09, 78], [0.75, 0.145, 58], [0.62, 0.18, 38], [0.45, 0.155, 25], [0.28, 0.09, 12]] as const;
/** A smooth curve through the stops. Straight pieces between them would show as edges in a field of small steps. */
export function tide(x: number, chroma = 1): Vec3 {
  const last = TIDE.length - 1, at = Math.min(1, Math.max(0, x)) * last, i = Math.min(last - 1, Math.floor(at)), f = at - i;
  const lab = (k: number): Vec3 => { const q = TIDE[Math.min(last, Math.max(0, k))], h = (q[2] * Math.PI) / 180; return [q[0], q[1] * chroma * Math.cos(h), q[1] * chroma * Math.sin(h)]; };
  const [p, q, r, s] = [lab(i - 1), lab(i), lab(i + 1), lab(i + 2)];
  const [l, a, b] = [0, 1, 2].map((c) => q[c] + 0.5 * f * (r[c] - p[c] + f * (2 * p[c] - 5 * q[c] + 4 * r[c] - s[c] + f * (3 * (q[c] - r[c]) + s[c] - p[c]))));
  return oklab(l, a, b);
}
export const glaze = (index: number, colour: Vec3, spacing: number): Material => ({
  name: `glaze ${index + 1}`, baseColor: colour, metallic: 0, roughness: 0.5, coat: 1, coatRoughness: 0.09,
  finish: { program: GLAZE, a: [spacing * 0.48, 0.035, 0.16, 0.45] },
});
export const GILT: Vec3 = [F0.gold[0], F0.gold[1] * 0.98, F0.gold[2] * 1.12];
