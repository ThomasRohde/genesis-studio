import type { Material, SurfaceProgram, Vec3 } from '@genesis/sdk';

/** Old paint laid on by hand: slow clouds of tone, faint strokes and edges that wore a little. a = [units per mm, clouds, strokes, _], b = [second colour, _]. */
const OLD_PAINT: SurfaceProgram = { id: 'int_paint', wgsl: /* wgsl */ `
fn int_paint_h(p: vec3i) -> f32 { var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u) ^ (bitcast<u32>(p.z) * 0xcb1ab31fu); h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u; return f32(h >> 8u) / 16777216.0; }
fn int_paint_n(p: vec3f) -> f32 {
  let c = vec3i(floor(p)); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(int_paint_h(c), int_paint_h(c + vec3i(1, 0, 0)), u.x), mix(int_paint_h(c + vec3i(0, 1, 0)), int_paint_h(c + vec3i(1, 1, 0)), u.x), u.y);
  let b = mix(mix(int_paint_h(c + vec3i(0, 0, 1)), int_paint_h(c + vec3i(1, 0, 1)), u.x), mix(int_paint_h(c + vec3i(0, 1, 1)), int_paint_h(c + vec3i(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
fn int_paint(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p / a.x + floor((*s).seed * 512.0) * 97.0; let pixel = (*s).footprint / a.x; let see = 1.0 - smoothstep(2.0, 9.0, pixel);
  let slow = int_paint_n(q / 620.0) * 0.6 + int_paint_n(q / 210.0 + 9.0) * 0.4; let hand = int_paint_n(q / vec3f(46.0, 130.0, 46.0) + 31.0);
  let stroke = int_paint_n(q * vec3f(0.16, 0.011, 0.16) + 57.0) - 0.5 + (int_paint_n(q * vec3f(0.42, 0.03, 0.42) + 77.0) - 0.5) * 0.6;
  let c = mix((*s).base, b.xyz, smoothstep(0.25, 0.8, slow));
  (*s).base = c * (1.0 + (hand - 0.5) * 0.10 * a.y + stroke * 0.09 * a.z * see);
  (*s).roughness = clamp((*s).roughness + (slow - 0.5) * 0.12, 0.1, 1.0);
}` };
export const oldPaint = ({ scale = 1, color = [0.53, 0.49, 0.465] as Vec3, second = color.map((c, i) => c * [0.86, 0.875, 0.945][i]) as unknown as Vec3, roughness = 0.72, strokes = 0.6 } = {}): Material => ({
  name: 'old paint', baseColor: color, metallic: 0, roughness, ior: 1.4, finish: { program: OLD_PAINT, a: [scale, 1, strokes, 0], b: [...second, 0] },
});
