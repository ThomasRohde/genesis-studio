import type { AreaLight, CameraPose, SceneValue, Vec3 } from '@genesis/sdk';

/** Lamps that look smaller than this from their target, as the tangent of half their angle, throw shadows with an outline. A softbox does not. */
const SMALL = 0.1;
/** Pixels along one side of the shadow map. */
export const SHADOW_SIZE = 2048;
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const isSun = (l: AreaLight): boolean => Math.max(...l.size) / 2 < SMALL * Math.hypot(...sub(l.target, l.position));
export const hasSun = (scene: SceneValue): boolean => scene.lights.some(isSun);
/** The small lamp that gives a place the most light, or -1. */
export function brightestSun(lights: readonly AreaLight[], at: readonly number[]): number {
  let best = -1, most = 0;
  lights.forEach((l, i) => {
    if (!isSun(l)) return;
    const d = sub(at, l.position), r2 = dot(d, d), facing = dot(unit(d), unit(sub(l.target, l.position))), light = (Math.max(...l.radiance) * l.size[0] * l.size[1] * Math.max(0, facing)) / r2;
    if (light > most) { most = light; best = i; }
  });
  return best;
}

/** Where the shadow map looks: a square around what the camera sees, from the side of the lamp. */
export interface ShadowView {
  readonly eye: Vec3; readonly target: Vec3; readonly up: Vec3; readonly near: number; readonly far: number;
  /** Half the width of what the map covers, at the distance of the target. */ readonly half: number;
  /** Rays that run side by side. Close lamps have rays that spread. */ readonly parallel: boolean;
  /** Tangent of half the angle of the lamp. */ readonly spread: number;
}
/** `reach` is how far things lie from the target of the camera at most. Steps of whole pixels keep the edges of the shadows still while the camera moves. */
export function shadowView(l: AreaLight, pose: CameraPose, reach: number): ShadowView {
  const d = Math.hypot(...sub(pose.target, pose.position)), wide = Math.min(reach, 3 * d * Math.min(1, 50 / pose.focalLength)), half = 2 ** (Math.ceil(Math.log2(Math.max(wide, d * 0.05)) * 2) / 2);
  const from = sub(l.position, pose.target), dist = Math.hypot(...from), spread = Math.max(...l.size) / 2 / dist, parallel = dist > 20 * half;
  if (!parallel) return { eye: l.position, target: pose.target, up: upFor(unit(from)), near: Math.max(dist * 0.02, dist - 60 * half), far: dist + 2 * half, half, parallel, spread };
  const to = unit(sub(l.position, l.target)), up = upFor(to), side = unit([up[1] * to[2] - up[2] * to[1], up[2] * to[0] - up[0] * to[2], up[0] * to[1] - up[1] * to[0]]), top: Vec3 = [to[1] * side[2] - to[2] * side[1], to[2] * side[0] - to[0] * side[2], to[0] * side[1] - to[1] * side[0]];
  const step = (2 * half) / SHADOW_SIZE, x = Math.round(dot(pose.target, side) / step) * step, y = Math.round(dot(pose.target, top) / step) * step, z = dot(pose.target, to), at = (k: number): Vec3 => [0, 1, 2].map((i) => side[i] * x + top[i] * y + to[i] * (z + k)) as unknown as Vec3;
  return { eye: at(20 * half), target: at(0), up: top, near: 0, far: 22 * half, half, parallel, spread };
}
const upFor = (d: Vec3): Vec3 => (Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);

/**
 * Share of the lamp that a place sees. `k` holds near and far of the map, half its width, and the spread of the lamp, which is negative for a close one.
 * The further away what stands before the lamp, the softer the edge.
 */
export const SUN_WGSL = /* wgsl */ `
var<private> sun_seen: vec2f;     // number of the lamp with a shadow, and how much of it is seen from here
var<private> sun_apart: bool;     // light of small lamps is worked out on its own, because a few wide cones would miss them or hit them by chance
fn sun_far(z: f32, k: vec4f) -> f32 { if (k.w >= 0.0) { return mix(k.x, k.y, z); } return k.x * k.y / (k.y - z * (k.y - k.x)); }
fn sun_visible(shadow: texture_depth_2d, compare: sampler_comparison, to_map: mat4x4f, k: vec4f, p0: vec3f, n: vec3f, towards: vec3f) -> f32 {
  let size = f32(textureDimensions(shadow).x); let texel = 2.0 * k.z / size; let c = dot(n, towards); if (c <= 0.0) { return 1.0; }
  let h = to_map * vec4f(p0 + n * texel * 2.0, 1.0); let q = h.xyz / h.w; let at = vec2f(q.x, -q.y) * 0.5 + 0.5; let edge = max(abs(q.x), abs(q.y));
  if (edge >= 1.0 || q.z >= 1.0 || q.z <= 0.0) { return 1.0; }
  let here = sun_far(q.z, k); let spread = abs(k.w); let steep = min(sqrt(max(0.0, 1.0 - c * c)) / c, 5.0);
  // How far away is what stands before the lamp?
  let look = clamp(spread * 6.0 * k.z, 3.0 * texel, 40.0 * texel); var sum = 0.0; var count = 0.0;
  for (var i = 0; i < 20; i++) {
    let r = sqrt((f32(i) + 0.5) / 20.0); let o = r * look * vec2f(cos(f32(i) * 2.3999632), sin(f32(i) * 2.3999632));
    let z = sun_far(textureLoad(shadow, clamp(vec2i((at + o / (2.0 * k.z)) * size), vec2i(0), vec2i(i32(size) - 1)), 0), k);
    if (z < here - r * look * steep - texel) { sum += z; count += 1.0; }
  }
  // Something thin, such as a leaf, can slip through this search. Then the widest edge decides, or it would leave bright spots.
  let soft = clamp(select(look, (here - sum / max(count, 1.0)) * spread, count > 0.0), 1.5 * texel, 40.0 * texel); var seen = 0.0;
  for (var i = 0; i < 20; i++) {
    let r = sqrt((f32(i) + 0.5) / 20.0); let o = r * soft * vec2f(cos(f32(i) * 2.3999632), sin(f32(i) * 2.3999632)); let z = here - r * soft * steep * 0.7 - texel;
    let d = select((k.y - k.x * k.y / z) / (k.y - k.x), (z - k.x) / (k.y - k.x), k.w >= 0.0);
    seen += textureSampleCompareLevel(shadow, compare, at + o / (2.0 * k.z), d);
  }
  return mix(seen / 20.0, 1.0, smoothstep(0.9, 1.0, edge));
}
fn sun_small(c: vec3f, u: vec4f, v: vec4f, p: vec3f) -> bool { let o = c - p; return max(u.w, v.w) * max(u.w, v.w) < ${SMALL * SMALL} * dot(o, o); }
/** Light of the small lamps on a dull surface that faces n. */
fn sun_light(lights: ptr<storage, array<vec4f>, read>, count: i32, p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0; i < count; i++) {
    let c = lights[i * 4]; let u = lights[i * 4 + 1]; let v = lights[i * 4 + 2]; if (!sun_small(c.xyz, u, v, p)) { continue; }
    let o = c.xyz - p; let far = dot(o, o); let d = o / sqrt(far); let facing = -dot(d, cross(u.xyz, v.xyz)); let share = dot(n, d); if (facing <= 0.0 || share <= 0.0) { continue; }
    sum += lights[i * 4 + 3].rgb * cone_share(c.w, facing) * facing * share * u.w * v.w * select(1.27323954, 1.0, c.w > 0.5) / far * select(1.0, sun_seen.y, f32(i) == sun_seen.x);
  }
  return sum;
}`;
