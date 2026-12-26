import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, DepthTexture, DoubleSide, ExternalTexture, FloatType, FrontSide, HalfFloatType, LessEqualCompare, LinearFilter, Matrix4, Mesh, NodeMaterial, OrthographicCamera, PerspectiveCamera, RenderTarget, RepeatWrapping, Scene, SphereGeometry, StorageBufferAttribute, Vector2, Vector3, Vector4, WebGPURenderer, type Node, type Texture } from 'three/webgpu';
import { attribute as meshData, viewportMipTexture, bool, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, context, frontFacing, instanceIndex, normalGeometry, positionGeometry, sampler, samplerComparison, screenCoordinate, storage, texture, uniform, varying, vec4, wgsl, wgslFn } from 'three/tsl';
import { SURFACE_WGSL, type AreaLight, type CameraPose, type InstanceSet, type SceneValue, type Shape } from '@genesis/sdk';
import type { Gpu } from '@genesis/gpu';
import { liesFlat, LOOKS, surroundingsAt, type FrameView } from './frame.ts';
import { FILM_WGSL } from './film.wgsl.ts';
import { lightFrame, packSpread, sheetOf } from './pathtracer.ts';
import { lend, type ThreeStore } from './lend.ts';
import { mapFlags, mapped, MapStore, type Atlas } from './maps.ts';
import { MAPS_WGSL } from './maps.wgsl.ts';
import { unlitOf } from './unlit.ts';
import { sameSet } from './alike.ts';
import { brightestSun, hasSun, SHADOW_SIZE, shadowView, SUN_WGSL } from './sunshadow.ts';
import { bulkOf, isClear } from './bulk.ts';
import { Ceiling } from './ceiling.ts';
import { AROUND_WGSL, SkyPicture, skyTexture } from './skypicture.ts';
import { CONE_WGSL, DEFAULT_ENVIRONMENT, dissolves, environmentWgsl, hasSoft } from './pathtracer.wgsl.ts';

/**
 * Real-time preview with Three.js, TSL and WGSL on the device that the path tracer uses.
 *
 * It keeps what makes metal look like metal: the same surface programs, the same anisotropic lobes and mirror images of
 * the real area lights, found analytically. It leaves out what needs rays between objects: soft shadows of large lamps, and objects that
 * mirror each other. Clear things show the picture of what stands behind them, bent and tinted by how thick they are. The strongest small lamp, such as the sun, throws shadows from a map. The surroundings are seen behind everything, as in the tracer. An implicit shape is marched inside its box, with the same function as in the tracer. Traced shapes are not drawn, and
 * `skipped` names them. Only wide water has a flat surface here, which stands in until its waves can be traced (`standsIn`). `needsTracing` is true for every scene that has one, and whoever shows a picture traces it then.
 */
const commonWgsl = (suns: boolean): string => /* wgsl */ `
const PI = 3.14159265359;
fn pow5(x: f32) -> f32 { let y = x * x; return y * y * x; }
${FILM_WGSL}
${SURFACE_WGSL}
// Share of the surroundings that gets past walls, from what faces the axes and what looks against them.
fn open_share(d: vec3f, ahead: vec3f, back: vec3f) -> f32 { return dot(d * d, select(back, ahead, d >= vec3f(0.0))); }
fn row_vec(m0: vec4f, m1: vec4f, m2: vec4f, v: vec3f) -> vec3f { return vec3f(dot(m0.xyz, v), dot(m1.xyz, v), dot(m2.xyz, v)); }
// Mirror direction for one of a fixed set of visible normals (Dupuy & Benyoub 2023). A fixed set cannot shimmer.
fn lobe_dir(wo: vec3f, ax: f32, ay: f32, u: vec2f) -> vec3f {
  let w = normalize(vec3f(wo.x * ax, wo.y * ay, wo.z));
  let phi = 2.0 * PI * u.x; let z = (1.0 - u.y) * (1.0 + w.z) - w.z;
  let s = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  let h = vec3f(s * cos(phi), s * sin(phi), z) + w;
  return reflect(-wo, normalize(vec3f(h.x * ax, h.y * ay, max(h.z, 1e-6))));
}
// The looks that show data, in the order of LOOKS. The result is display-encoded.
fn data_look(look: i32, p: vec3f, n: vec3f, wo: vec3f, base: vec3f, roughness: f32, depth: f32, part: f32) -> vec3f {
  // Derivatives need uniform control flow, and the caller branches on a uniform.
  let flat_n = normalize(cross(dpdx(p), dpdy(p)));
  switch look {
    case 1: { return vec3f(0.16 + 0.5 * saturate(dot(n, wo)) + 0.2 * (0.5 + 0.5 * n.y)); }
    case 2: { return vec3f(0.16 + 0.5 * abs(dot(flat_n, wo)) + 0.2 * (0.5 + 0.5 * flat_n.y * sign(dot(flat_n, wo)))); }
    case 3: { return n * 0.5 + 0.5; }
    case 4: { return pow(saturate(base), vec3f(1.0 / 2.2)); }
    case 5: { return vec3f(roughness); }
    case 6: { return vec3f(saturate(0.5 - 0.5 * log2(max(depth, 1e-6)))); }
    default: { return (0.35 + 0.65 * saturate(dot(n, wo))) * (0.55 + 0.4 * cos(6.2831853 * (part + vec3f(0.0, 0.33, 0.67)))); }
  }
}
${CONE_WGSL}${suns ? SUN_WGSL : ''}
// Light seen along a cone. c.w packs the spread, and its sign says disc or rectangle. The edges are as soft as the cone is wide.
fn lights_along(lights: ptr<storage, array<vec4f>, read>, count: i32, p: vec3f, d: vec3f, cone: f32) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0; i < count; i++) {
    let c = lights[i * 4]; let u = lights[i * 4 + 1]; let v = lights[i * 4 + 2]; ${suns ? 'var' : 'let'} e = lights[i * 4 + 3];${suns ? '\n    if (sun_apart && sun_small(c.xyz, u, v, p)) { continue; } if (f32(i) == sun_seen.x) { e = vec4f(e.rgb * sun_seen.y, e.w); }' : ''}
    let n = cross(u.xyz, v.xyz);                       // u and v are unit vectors, and n faces the subject
    let facing = -dot(d, n);
    if (facing <= 0.0) { continue; }
    let t = dot(p - c.xyz, n) / facing;
    if (t <= 0.0) { continue; }
    let q = p + d * t - c.xyz;
    let a = vec2f(dot(q, u.xyz) / u.w, dot(q, v.xyz) / v.w);
    let soft = vec2f(cone * t) / vec2f(u.w, v.w) + 0.01;
    var k = 0.0;
    if (c.w > 0.5) { k = (1.0 - smoothstep(1.0 - soft.x, 1.0 + soft.x, length(a))) * min(1.0, 5.0 / (soft.x * soft.x)); }
    else { let m = 1.0 - smoothstep(max(vec2f(0.0), 1.0 - soft), 1.0 + soft, abs(a)); k = m.x * m.y * min(1.0, 1.0 / soft.x) * min(1.0, 1.0 / soft.y); }
    let r = select(max(abs(a.x), abs(a.y)), length(a), c.w > 0.5);
    sum += e.rgb * k * cone_share(c.w, facing) * mix(1.0, 0.12 + 0.88 * (1.0 - smoothstep(0.15, 1.0, r)), e.w);
  }
  return sum;
}
`;

/** Images look longer across than along where a surface leans away, so a pixel reads several places in a row. */
const PICTURED = /* wgsl */ `${MAPS_WGSL}
fn map_seen(maps: ptr<storage, array<u32>, read>, map: u32, uv: vec2f, dx: vec2f, dy: vec2f, light: bool) -> vec4f {
  let a = length(dx); let b = length(dy); let long = max(a, b); let short = max(min(a, b), long / 8.0); let n = i32(clamp(ceil(long / max(short, 1e-12)), 1.0, 8.0)); let axis = select(dy, dx, a > b);
  var sum = vec4f(0.0);
  for (var i = 0; i < n; i++) { sum += map_read(maps, map, uv + axis * ((f32(i) + 0.5) / f32(n) - 0.5), short, light); }
  return sum / f32(n);
}
// Leaves and grates would melt away in the distance, because the mean of their holes is a half. Smaller sizes therefore count for more.
fn map_hole(maps: ptr<storage, array<u32>, read>, map: u32, uv: vec2f, dx: vec2f, dy: vec2f, cutoff: f32) -> bool {
  let spread = min(length(dx), length(dy)); return cutoff > 0.0 && map_read(maps, map, uv, spread, false).a * (1.0 + 0.15 * max(0.0, log2(max(spread * 1024.0, 1e-6)))) < cutoff;
}`;
const HOLES = /* wgsl */ `
fn raster_hole(maps: ptr<storage, array<u32>, read>, map: vec4f, hold: vec4f, uv: vec2f) -> vec4f {
  if (map_hole(maps, u32(map.x), uv, dpdx(uv), dpdy(uv), hold.y)) { discard; }
  return vec4f(0.0, 0.0, 0.0, 1.0);
}`;
const DRESS = /* wgsl */ `
  { let dx = dpdx(uv); let dy = dpdy(uv); let ox = dpdx(op); let oy = dpdy(op);
    if (map_hole(maps, u32(map.x), uv, dx, dy, hold.y)) { discard; }
    if (map.x > 0.0) { s.base *= map_seen(maps, u32(map.x), uv, dx, dy, true).rgb; }
    if (map.y > 0.0) { let q = map_seen(maps, u32(map.y), uv, dx, dy, false); s.roughness *= q.g; metal *= q.b; }
    if (map.w > 0.0) { s.emission *= map_seen(maps, u32(map.w), uv, dx, dy, true).rgb; }
    if (map.z > 0.0) { s.n = map_turn(s.n, map_frame(s.n, ox, oy, dx, dy), map_seen(maps, u32(map.z), uv, dx, dy, false).xyz, hold.x); s.shade_n = s.n; } }`;

/** Light of the sky and of the ground on a dull surface. One direction alone would jump at the horizon, and every bump of a wall would show that. */
const ON_WGSL = /* wgsl */ `fn surroundings_on(n: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let up = normalize(vec3f(n.x, abs(n.y) + 0.35, n.z)); return mix(surroundings_soft(vec3f(up.x, -up.y, up.z), a, b), surroundings_soft(up, a, b), 0.5 + 0.5 * n.y);
}`;
/** What lies behind a place of the picture. Surroundings with a soft form are drawn before everything else. */
const beyond = (soft: boolean): string => (soft ? 'textureLoad(sky_here, vec2i(at_pixel), 0).rgb' : 'surroundings(-wo, env_a, env_b)');
const behind = (fades: boolean, light: string, soft: boolean): string => (fades ? `mix(${light}, ${beyond(soft)}, clamp(s.sky, 0.0, 1.0))` : light);
/** What is seen past everything: one triangle over the whole picture, at the far end. */
const BEHIND_DRAWN = /* wgsl */ `
fn raster_behind(sky_here: texture_2d<f32>, at_pixel: vec2f, view_look: vec2f) -> vec4f {
  if (view_look.x > 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  return vec4f(min(textureLoad(sky_here, vec2i(at_pixel), 0).rgb, vec3f(200.0)), 1.0);
}`;
const BEHIND = /* wgsl */ `
fn raster_behind(at: vec2f, right: vec3f, up: vec3f, ahead: vec3f, env_a: vec4f, env_b: vec4f, view_look: vec2f) -> vec4f {
  if (view_look.x > 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  return vec4f(min(surroundings(normalize(ahead + right * at.x + up * at.y), env_a, env_b), vec3f(200.0)), 1.0);
}`;

const shade = (finish: string | null, unlit = false, maps = false, soft = false, fades = false, sheet = false, rough = false, suns = false, glass = false): string => /* wgsl */ `
fn raster_shade(lights: ptr<storage, array<vec4f>, read>, count: i32, rows: ptr<storage, array<vec4f>, read>, id: u32, op: vec3f, on: vec3f, eye: vec3f,
                base: vec4f, look: vec4f, film: vec4f, fa: vec4f, fb: vec4f, absorb: vec4f, glow: vec3f, pixel: f32, facing: bool, view_look: vec2f, part: f32, env_a: vec4f, env_b: vec4f, open_to: vec3f, open_from: vec3f${soft && (fades || sheet) ? ',\n                sky_here: texture_2d<f32>, at_pixel: vec2f' : ''}${soft && !rough && !unlit ? ',\n                sky_around: texture_2d<f32>, sky_smooth: sampler' : ''}${suns && !unlit ? ',\n                sun_map: texture_depth_2d, sun_compare: sampler_comparison, sun_to_map: mat4x4f, sun_k: vec4f, sun_which: vec4f' : ''}${maps ? ',\n                maps: ptr<storage, array<u32>, read>, map: vec4f, hold: vec4f, uv: vec2f' : ''}${glass ? ',\n                bulk: vec4f, seen: texture_2d<f32>, seen_smooth: sampler, right: vec3f, up: vec3f, ahead: vec3f' : ''}) -> vec4f {
  let m0 = rows[id * 3u]; let m1 = rows[id * 3u + 1u]; let m2 = rows[id * 3u + 2u];
  let h = vec4f(op, 1.0); let p = vec3f(dot(m0, h), dot(m1, h), dot(m2, h));
  let size = max(1e-6, length(vec3f(m0.x, m1.x, m2.x)));
  let dist = distance(eye, p);
  var s: Surface;
  s.p = op; s.n = normalize(on); s.shade_n = s.n; s.tangent = vec3f(1.0, 0.0, 0.0); s.base = base.rgb; s.roughness = look.x; s.anisotropy = look.y; s.film = film.x; s.coat = look.z;
  s.footprint = dist * pixel / size; s.seed = fract(f32(id) * 0.61803398875); s.data = vec4f(0.0); s.emission = glow; s.sky = 0.0;${maps ? ` var metal = base.w;${DRESS}` : ''}
  ${finish ? `${finish}(&s, fa, fb);` : ''}
  let wo = normalize(eye - p);
  // Instances scale uniformly enough that the direct transform serves normals too.
  var n = normalize(row_vec(m0, m1, m2, s.shade_n)); if (!facing) { n = -n; }
  if (dot(n, wo) < 0.02) { n = normalize(n + wo * (0.02 - dot(n, wo))); }
  var t = row_vec(m0, m1, m2, s.tangent); t -= n * dot(n, t);
  if (dot(t, t) < 1e-8) { t = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.9); t -= n * dot(n, t); }
  t = normalize(t); let b = cross(n, t);
  if (view_look.x > 0.5) { return vec4f(data_look(i32(view_look.x), p, n, wo, s.base, s.roughness, dist / view_look.y, fract(part * 0.7548776662 + f32(id) * 0.61803398875)), 1.0); }
${unlit ? `  return vec4f(min(${behind(fades, 's.emission', soft)}, vec3f(200.0)), 1.0);` : /* wgsl */ `  let wl = vec3f(dot(wo, t), dot(wo, b), dot(wo, n));
${suns ? `  sun_apart = false; sun_seen = vec2f(-1.0, 1.0);
  if (sun_which.w >= 0.0) { let g = normalize(row_vec(m0, m1, m2, on)); sun_seen = vec2f(sun_which.w, sun_visible(sun_map, sun_compare, sun_to_map, sun_k, p, select(-g, g, facing), normalize(sun_which.xyz - p))); }
` : ''}  // Widen the lobe where a pixel covers many normals, so that small parts do not sparkle.
  let bend = min(0.18, 0.5 * dot(fwidth(n), fwidth(n)));
  let alpha = sqrt(s.roughness * s.roughness * s.roughness * s.roughness + bend); let aspect = sqrt(max(0.05, 1.0 - 0.9 * s.anisotropy));
  let ax = clamp(alpha / aspect, 0.002, 1.0); let ay = clamp(alpha * aspect, 0.002, 1.0);
  ${maps ? '' : 'let metal = base.w; '}let f0 = mix(vec3f(pow((look.w - 1.0) / (look.w + 1.0), 2.0)), s.base, metal);
  let taps = select(16, 4, ax < 0.02);
  var spec = vec3f(0.0); let day = open_share(n, open_to, open_from);
  for (var i = 0; i < taps; i++) {
    let u = fract(vec2f(0.5) + f32(i + 1) * vec2f(0.7548776662, 0.5698402910));
    let dl = lobe_dir(wl, ax, ay, u);
    if (dl.z <= 0.0) { continue; }
    let d = t * dl.x + b * dl.y + n * dl.z;
    let c = max(0.001, dot(normalize(wl + dl), wl));
    var f = f0 + (max(metal, min(1.0, 60.0 * f0.x)) - f0) * pow5(1.0 - c);
    if (s.film > 0.0) { f = film_fresnel(c, s.film, film.y, f0); }
    // Below the horizon a reflection meets other parts, not the studio. They are mostly dark and a little warm.
    let open = smoothstep(-0.35, 0.25, d.y);
    spec += f * (lights_along(lights, count, p, d, 0.02 + 1.1 * ay) * open + open_share(d, open_to, open_from) * ${rough ? 'surroundings_soft(d, env_a, env_b)' : soft ? 'around(sky_around, sky_smooth, d, ay, env_a, env_b)' : 'surroundings(d, env_a, env_b)'} + mix(vec3f(0.055, 0.047, 0.04), vec3f(0.0), open));
  }
  spec /= f32(taps);
  var body = vec3f(0.0);
  if (metal < 0.5) {
${glass ? /* wgsl */ `    // Clear: one way through, tinted by its length, and the picture of what stands behind it.
    let r = refract(-wo, n, 1.0 / look.w); let ball = bulk.w < 0.0;
    let turned = normalize(vec3f(dot(n, vec3f(m0.x, m1.x, m2.x)), dot(n, vec3f(m0.y, m1.y, m2.y)), dot(n, vec3f(m0.z, m1.z, m2.z))));
    let chord = size * min(length(turned * bulk.xyz) * abs(dot(n, r)), abs(bulk.w)); let leaves = p + r * chord;
    // A ball bends the way again where it ends. Other shapes let it out as it came, like a pane.
    var on_way = -wo; if (ball) { let q = refract(r, normalize(p - n * size - leaves), look.w); if (dot(q, q) > 0.5) { on_way = q; } }
    let reach = size * max(bulk.x, max(bulk.y, bulk.z)); let q = leaves + on_way * reach - eye; let deep = dot(q, ahead);
    let place = vec2f(0.5) + vec2f(0.5, -0.5) * vec2f(dot(q, right) / dot(right, right), dot(q, up) / dot(up, up)) / max(deep, 1e-6);
    let inside = smoothstep(vec2f(0.0), vec2f(0.05), place) * smoothstep(vec2f(0.0), vec2f(0.05), vec2f(1.0) - place);
    let there = select(0.0, inside.x * inside.y, deep > 0.0) * smoothstep(0.05, 0.3, dot(on_way, ahead));
    var past = open_share(on_way, open_to, open_from) * ${rough ? 'surroundings_soft(on_way, env_a, env_b)' : soft ? 'around(sky_around, sky_smooth, on_way, ay, env_a, env_b)' : 'surroundings(on_way, env_a, env_b)'};
    if (there > 0.0) {
      // Rough glass spreads what is behind it over a disc.
      let spread = alpha * (chord + reach) / max(deep * pixel, 1e-9); let sides = vec2f(textureDimensions(seen)); var sum = vec3f(0.0);
      if (spread < 0.7) { sum = textureSampleLevel(seen, seen_smooth, place, 0.0).rgb; }
      else { for (var i = 0; i < 12; i++) { let w = sqrt((f32(i) + 0.5) / 12.0) * spread; let v = f32(i) * 2.39996; sum += textureSampleLevel(seen, seen_smooth, place + w * vec2f(cos(v), sin(v)) / sides, max(0.0, log2(spread * 0.6))).rgb / 12.0; } }
      past = mix(past, sum, there);
    }
    // Cut stones are bright from the lamps that they mirror inside.
    let gem = smoothstep(1.55, 1.75, look.w);
    body = ((lights_along(lights, count, p, r, 0.7) * 0.35 + lights_along(lights, count, p, reflect(r, n), 0.5) * 0.4 + 0.12) * gem + past * (1.0 - f0) * (1.0 - pow5(1.0 - max(0.0, dot(n, wo))))) * exp(-absorb.rgb * chord);
` : /* wgsl */ `${suns ? '      body = 6.0 * sun_light(lights, count, p, n); sun_apart = true;\n' : ''}      for (var i = 0; i < 6; i++) {                     // cosine-weighted, wide cones
        let u = fract(vec2f(0.5) + f32(i + 1) * vec2f(0.7548776662, 0.5698402910)); let r = sqrt(u.x); let a = 2.0 * PI * u.y;
        body += lights_along(lights, count, p, normalize(t * r * cos(a) + b * r * sin(a) + n * sqrt(1.0 - u.x)), 0.45);
      }
${sheet ? /* wgsl */ `      var far = ${suns ? '6.0 * sun_light(lights, count, p, -n)' : 'vec3f(0.0)'};                              // a thin sheet: light from behind shines through, and its gaps show the surroundings
      for (var i = 0; i < 6; i++) {
        let u = fract(vec2f(0.5) + f32(i + 1) * vec2f(0.7548776662, 0.5698402910)); let r = sqrt(u.x); let a = 2.0 * PI * u.y;
        far += lights_along(lights, count, p, normalize(t * r * cos(a) + b * r * sin(a) - n * sqrt(1.0 - u.x)), 0.45);
      }
      body = mix(s.base * mix(body / 6.0 + surroundings${soft ? '_on' : ''}(n, env_a, env_b) * day, far / 6.0 + surroundings${soft ? '_on' : ''}(-n, env_a, env_b) * open_share(-n, open_to, open_from), absorb.x), ${beyond(soft)}, absorb.y);
` : `      body = s.base * (body / 6.0 + surroundings${soft ? '_on' : ''}(n, env_a, env_b) * day);
`}`}  }
  return vec4f(min(${behind(fades, 'spec + body + s.emission', soft)}, vec3f(200.0)), 1.0);`}
}`;

/**
 * Finds the surface of an implicit shape behind a pixel of its box: the place in object space, and in w how far away it is, or 0 for a miss. The tolerances are those of
 * `march` in the tracer, except that a pixel is one size here. Rays start at the eye, so there is no surface to leave first.
 */
const march = (id: string): string => /* wgsl */ `
fn raster_march(rows: ptr<storage, array<vec4f>, read>, id: u32, corner: vec3f, eye: vec3f, lo: vec4f, hi: vec4f, a: vec4f, b: vec4f, pixel: f32) -> vec4f {
  let m0 = rows[id * 3u]; let m1 = rows[id * 3u + 1u]; let m2 = rows[id * 3u + 2u];
  let c0 = vec3f(m0.x, m1.x, m2.x); let c1 = vec3f(m0.y, m1.y, m2.y); let c2 = vec3f(m0.z, m1.z, m2.z);
  let q = eye - vec3f(m0.w, m1.w, m2.w); let x = cross(c1, c2);
  let o = vec3f(dot(x, q), dot(cross(c2, c0), q), dot(cross(c0, c1), q)) / dot(c0, x);
  let d = normalize(corner - o); let inv = 1.0 / select(d, vec3f(1e-20), abs(d) < vec3f(1e-20));
  let q0 = (lo.xyz - o) * inv; let q1 = (hi.xyz - o) * inv; let near = min(q0, q1); let far = max(q0, q1);
  let end = min(far.x, min(far.y, far.z)); var t = max(0.0, max(near.x, max(near.y, near.z)));
  let least = 2e-6 * length(hi.xyz - lo.xyz);
  for (var i = 0; i < i32(hi.w); i++) {
    if (t >= end) { break; }
    let p = o + d * t; let dist = abs(${id}(p, a, b)); let eps = max(least, pixel * t * 0.35);
    if (dist < eps) { return vec4f(p, max(t, 1e-9)); }
    t += max(dist * lo.w, eps * 0.5);
  }
  return vec4f(corner, 0.0);
}`;
const marchedNormal = (id: string): string => /* wgsl */ `
fn raster_normal(hit: vec4f, lo: vec4f, hi: vec4f, a: vec4f, b: vec4f, pixel: f32) -> vec3f {
  if (hit.w == 0.0) { discard; }
  let p = hit.xyz; let k = vec2f(1.0, -1.0); let h = max(length(hi.xyz - lo.xyz) * 1e-5, hit.w * pixel * 0.5);
  return normalize(k.xyy * ${id}(p + k.xyy * h, a, b) + k.yyx * ${id}(p + k.yyx * h, a, b) + k.yxy * ${id}(p + k.yxy * h, a, b) + k.xxx * ${id}(p + k.xxx * h, a, b) + 1e-20);
}`;
/** Which side of a triangle is seen. A mirrored instance turns its triangles around, so their backs lie outside. */
const OUTER_SIDE = /* wgsl */ `
fn raster_outer(rows: ptr<storage, array<vec4f>, read>, id: u32, front: bool) -> bool {
  return front != (dot(cross(rows[id * 3u].xyz, rows[id * 3u + 1u].xyz), rows[id * 3u + 2u].xyz) < 0.0);
}`;
const isMirrored = (m: Float32Array, o: number): boolean => m[o] * (m[o + 5] * m[o + 10] - m[o + 6] * m[o + 9]) - m[o + 1] * (m[o + 4] * m[o + 10] - m[o + 6] * m[o + 8]) + m[o + 2] * (m[o + 4] * m[o + 9] - m[o + 5] * m[o + 8]) < 0;
const MARCHED_DEPTH = /* wgsl */ `
fn raster_depth(rows: ptr<storage, array<vec4f>, read>, id: u32, hit: vec4f, view: mat4x4f, projection: mat4x4f) -> f32 {
  let h = vec4f(hit.xyz, 1.0); let c = projection * view * vec4f(dot(rows[id * 3u], h), dot(rows[id * 3u + 1u], h), dot(rows[id * 3u + 2u], h), 1.0);
  return clamp(c.z / c.w, 0.0, 1.0);
}`;

type Rows = { attribute: StorageBufferAttribute; set: InstanceSet };
interface Stage {
  value: SceneValue;
  readonly scene: Scene; readonly sets: Rows[]; readonly shapes: Set<Shape>; readonly skipped: string[];
  readonly lights: StorageBufferAttribute; readonly count: { value: number };
  /** Numbers of the surroundings. */
  readonly around: { readonly a: { value: Vector4 }; readonly b: { value: Vector4 } };
  readonly behind: Mesh;
  /** Surroundings with a soft form, and where the shaders find what lies behind them. */
  readonly sky: SkyPicture | null; readonly here: { value: Texture } | null;
  /** What stands in the light of a small lamp, or null without one, and how far it lies from the origin at most. */
  readonly walls: Ceiling; open: { key: string; share: readonly number[] };
  readonly shadows: Scene | null; readonly reach: number;
  /** How far flat water reaches that stands in for waves, or 0. */
  readonly water: number;
  /** Its shaders are compiled. */
  compiled: boolean;
  readonly atlas: Atlas | null; giveBack(): void;
}
/** Lamps that move or change colour make a new scene value in every frame. Everything else in it is still the same. */
const fits = (s: Stage, scene: SceneValue): boolean => s.value === scene || (environmentOf(s.value) === environmentOf(scene) && (s.shadows !== null || !hasSun(scene)) && scene.lights.length * 16 <= s.lights.array.length
  && s.value.instances.length === scene.instances.length && scene.instances.every((set, i) => sameSet(set, s.value.instances[i])));
const environmentOf = (scene: SceneValue): string => (scene.environment ?? DEFAULT_ENVIRONMENT).wgsl;
const setSurroundings = ({ a, b }: Stage['around'], scene: SceneValue, t: number): void => { const [x, y] = surroundingsAt(scene, t); a.value.set(...x); b.value.set(...y); };
/** Both passes must land on exactly the same depth. */
const SAME_POSITION = context({ invariant: true }) as never;
/** A triangle that covers the picture. */
const FULL = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
/** Three reads a texture that belongs to the studio, and never destroys it. */
const lentTexture = (t: GPUTexture): ExternalTexture => { const x = new ExternalTexture(t); x.wrapS = RepeatWrapping; return x; };
/** Triangles of one kind of object that are drawn a second time for its shadow at most. */
const MOST_IN_SHADOWS = 9e6;
/** How far from the origin the objects reach at most. */
function reachOf(g: BufferGeometry, rows: Float32Array, count: number): number {
  if (!g.boundingSphere) g.computeBoundingSphere();
  const { center: c, radius } = g.boundingSphere!; let far = 0;
  for (let o = 0; o < count * 12; o += 12) far = Math.max(far, Math.hypot(...[0, 4, 8].map((k) => rows[o + k] * c.x + rows[o + k + 1] * c.y + rows[o + k + 2] * c.z + rows[o + k + 3])) + radius * Math.hypot(rows[o], rows[o + 4], rows[o + 8]));
  return far;
}
const KEPT_STAGES = 3, KEPT_SIZES = 3;
/** A use of Three's internals, for which its version is pinned: the texture behind a target. The other use is in `lend.ts`. */
interface Native extends ThreeStore { get(t: unknown): { texture: GPUTexture; buffer?: unknown } }

export class RasterPreview {
  private readonly gpu: Gpu;
  private readonly maps: MapStore;
  private readonly renderer: WebGPURenderer;
  private readonly camera = new PerspectiveCamera();
  private readonly targets = new Map<string, RenderTarget>();
  private readonly skies = new Map<string, { readonly drawn: GPUTexture; readonly lent: ExternalTexture }>();
  private readonly pixel = uniform(0.001);
  /** Number of the look, and the distance that counts as the middle of the depth look. */
  private readonly look = uniform(new Vector2(0, 1));
  /** Axes of the camera, as long as half the picture is wide and high at a distance of 1. */
  private readonly right = uniform(new Vector3()); private readonly up = uniform(new Vector3()); private readonly ahead = uniform(new Vector3());
  private readonly sunDepth = new DepthTexture(SHADOW_SIZE, SHADOW_SIZE, FloatType); private readonly sunTarget = new RenderTarget(SHADOW_SIZE, SHADOW_SIZE, { count: 0, depthTexture: this.sunDepth });
  private readonly sunMap = texture(this.sunDepth); private readonly sunTo = uniform(new Matrix4()); private readonly sunNumbers = uniform(new Vector4()); private readonly sunWhich = uniform(new Vector4());
  private readonly sunClose = new PerspectiveCamera(); private readonly sunFar = new OrthographicCamera();
  /** Share of the surroundings that gets past the walls, from +x, +y, +z and from -x, -y, -z. */
  private readonly openTo = uniform(new Vector3(1, 1, 1)); private readonly openFrom = uniform(new Vector3(1, 1, 1));
  /** What is drawn already, for clear things that show it. It comes in smaller sizes too, for rough glass. */
  private readonly seen = viewportMipTexture();
  /** Differs from mesh to mesh without a pipeline of its own. */
  private readonly part = uniform(0).onObjectUpdate(({ object }) => object?.id ?? 0);
  private readonly geometries = new Map<Shape, BufferGeometry>();
  /** Least recently used first. The studio switches between the open scene and thumbnails all the time. */
  private stages: Stage[] = [];

  private constructor(gpu: Gpu, renderer: WebGPURenderer, maps: MapStore) { this.gpu = gpu; this.maps = maps; this.renderer = renderer; this.camera.matrixAutoUpdate = true; this.sunDepth.compareFunction = LessEqualCompare; this.sunDepth.minFilter = this.sunDepth.magFilter = LinearFilter; }

  static async create(gpu: Gpu, maps = new MapStore(gpu)): Promise<RasterPreview> {
    const renderer = new WebGPURenderer({ device: gpu.device, canvas: document.createElement('canvas'), antialias: false });
    await renderer.init();
    // Three would fall back to WebGL without a word. Genesis never does.
    if (!(renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend) throw new Error('the preview needs WebGPU');
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 1);
    return new RasterPreview(gpu, renderer, maps);
  }

  private geometryOf(shape: Shape): BufferGeometry | null {
    const known = this.geometries.get(shape);
    if (known) return known;
    let g: BufferGeometry;
    if (shape.kind === 'sphere') g = new SphereGeometry(1, 96, 64);
    else if (shape.kind === 'mesh') {
      g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(shape.positions, 3));
      g.setAttribute('normal', new BufferAttribute(shape.normals, 3));
      if (shape.uvs) g.setAttribute('uv', new BufferAttribute(shape.uvs, 2));
      g.setIndex(new BufferAttribute(shape.indices, 1));
    } else if (shape.kind === 'implicit') {
      const { min, max } = shape;
      g = new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]).translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    } else if (liesFlat(shape)) {
      const { min: [x0, , z0], max: [x1, , z1] } = shape;
      g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([x0, 0, z0, x0, 0, z1, x1, 0, z1, x1, 0, z0]), 3)).setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)).setIndex([0, 1, 2, 0, 2, 3]);
    } else return null;
    this.geometries.set(shape, g);
    return g;
  }

  /** Names of instance sets that this backend cannot draw. */
  skipped(scene: SceneValue): readonly string[] { return this.stages.find((s) => fits(s, scene))?.skipped ?? []; }

  private get native(): Native { return this.renderer.backend as unknown as Native; }

  private drop(old: Stage): void {
    this.stages = this.stages.filter((s) => s !== old);
    for (const m of old.scene.children) ((m as Mesh).material as NodeMaterial).dispose();
    // Three frees a storage buffer with its attribute, not with the material that reads it.
    for (const a of [old.lights, ...old.sets.map((s) => s.attribute)]) a.dispose();
    old.giveBack(); old.sky?.dispose();
  }
  /** Prepared scenes may keep images only as long as all of them fit, together with those of the next scene. */
  private roomFor(scene: SceneValue): void {
    const next = this.maps.plan(scene);
    if (!next) return;
    for (;;) {
      const held = new Map(this.stages.flatMap((s) => (s.atlas && s.atlas.key !== next.key ? [[s.atlas.key, s.atlas.buffer.size] as const] : [])));
      if (held.size === 0 || [...held.values()].reduce((n, b) => n + b, next.bytes) <= this.maps.room) return;
      this.drop(this.stages.find((s) => s.atlas !== null && s.atlas.key !== next.key)!);
    }
  }

  /** Builds draw calls for a scene, or finds the ones it built before. */
  async prepare(scene: SceneValue): Promise<Stage> {
    const known = this.stages.find((s) => s.value === scene) ?? this.stages.find((s) => fits(s, scene));
    if (known) {
      this.stages = [...this.stages.filter((s) => s !== known), known];
      if (known.value !== scene) { (known.lights.array as Float32Array).set(packLights(scene.lights)); known.lights.needsUpdate = true; known.count.value = scene.lights.length; known.value = scene; }
      return known;
    }
    this.roomFor(scene);
    const atlas = await this.maps.take(scene), lent = atlas && lend(this.native, atlas.buffer), images = lent && storage(lent.attribute, 'uint').toReadOnly();
    // Room for lamps that are dark now, so that lighting them does not build the stage again.
    const room = new Float32Array(16 * 2 ** Math.ceil(Math.log2(Math.max(16, scene.lights.length))));
    room.set(packLights(scene.lights));
    const lights = new StorageBufferAttribute(room, 4), count = uniform(scene.lights.length, 'int'), around = { a: uniform(new Vector4()), b: uniform(new Vector4()) };
    const environment = scene.environment ?? DEFAULT_ENVIRONMENT, soft = hasSoft(environment), suns = hasSun(scene), shadows = suns ? new Scene() : null;
    const common = wgsl(`${commonWgsl(suns)}\n${environmentWgsl(environment)}${soft ? `${AROUND_WGSL}\n${ON_WGSL}\nfn around(sky: texture_2d<f32>, smooth_: sampler, d: vec3f, rough: f32, a: vec4f, b: vec4f) -> vec3f { if (rough > 0.1) { return surroundings_soft(d, a, b); } return around_seen(sky, smooth_, d); }` : ''}`);
    // A rough thing shows no sharp reflection. Everything else mirrors a picture of the sky, because clouds take seconds to compile, once for each finish.
    const dull = (m: InstanceSet['material']): boolean => soft && !m.openness && m.roughness >= 0.5 && !m.coat, sky = soft ? new SkyPicture(this.gpu, environment, scene.instances.some((s) => !dull(s.material) && !unlitOf(s.material))) : null;
    const here = sky && texture(new ExternalTexture()), aroundNode = sky?.around ? texture(lentTexture(sky.around)) : null, pixelAt = screenCoordinate.xy;
    const behind = new Mesh(FULL, new NodeMaterial());
    behind.material.vertexNode = vec4(positionGeometry.xy as never, 1, 1) as never; behind.material.depthWrite = false; behind.material.side = DoubleSide; behind.frustumCulled = false; behind.renderOrder = 1;
    behind.material.fragmentNode = here ? (wgslFn(BEHIND_DRAWN) as unknown as (...a: unknown[]) => Node)(here, pixelAt, this.look) as never : (wgslFn(BEHIND, [common]) as unknown as (...a: unknown[]) => Node)(varying(positionGeometry.xy as never), this.right, this.up, this.ahead, around.a, around.b, this.look) as never;
    const stage: Stage & { reach: number; water: number } = { value: scene, behind, sky, here: here as Stage['here'], shadows, walls: new Ceiling(scene), open: { key: '', share: [] }, reach: 0, water: 0, compiled: false, scene: new Scene(), sets: [], shapes: new Set(), skipped: [], lights, count, around, atlas, giveBack: () => { lent?.takeBack(); atlas?.release(); } };
    const lightNode = storage(lights, 'vec4').toReadOnly();
    stage.scene.add(behind);
    const programs = new Map<string, unknown>(), once = (key: string, make: () => unknown): ((...a: unknown[]) => Node) => { if (!programs.has(key)) programs.set(key, make()); return programs.get(key) as (...a: unknown[]) => Node; };
    for (const set of scene.instances) {
      const geometry = this.geometryOf(set.shape);
      if (!geometry) { stage.skipped.push(set.name); continue; }
      if (set.count === 0) continue;
      stage.shapes.add(set.shape);
      const data = new Float32Array(set.count * 12);
      set.sample(0, data, 0);
      const water = set.shape.kind === 'traced', reach = reachOf(geometry, data, set.count);
      if (water) stage.water = Math.max(stage.water, reach); else stage.reach = Math.max(stage.reach, reach);
      const attribute = new StorageBufferAttribute(data, 4), rows = storage(attribute, 'vec4').toReadOnly();
      const m = set.material, f = m.finish, id = f?.program.id ?? '', unlit = unlitOf(m), flags = mapped(set) ? mapFlags(m, atlas) : 0, sheet = !unlit && sheetOf(m) !== 0, fades = f ? dissolves(f.program) : false, rough = dull(m), glass = !unlit && isClear(m), key = `${id}${unlit ? ' unlit' : ''}${flags ? ' maps' : ''}${sheet ? ' sheet' : ''}${rough ? ' rough' : ''}${glass ? ' glass' : ''}`;
      const fn = once(key, () => wgslFn(shade(f ? id : null, unlit, flags !== 0, soft, fades, sheet, rough, suns, glass), [common, ...(flags ? [once('images', () => wgsl(PICTURED)) as never] : []), ...(f ? [wgsl(f.program.wgsl)] : [])]));
      const at = instanceIndex.mul(3), h = vec4(positionGeometry, 1);
      const material = new NodeMaterial();
      let mirrored = false;
      for (let i = 0; i < set.count && !mirrored; i++) mirrored = isMirrored(data, i * 12);
      material.side = m.transmission && !mirrored ? FrontSide : DoubleSide;
      const world = (k: number): Node<'float'> => (rows.element(at.add(k)) as unknown as Node<'vec4'>).dot(h) as unknown as Node<'float'>;
      material.positionNode = vec4(world(0) as never, world(1) as never, world(2) as never, 1).xyz as never;
      // Uniforms and not constants: a constant would become part of the shader, and every material would compile one of its own.
      const c = (x: readonly number[], w = 0): Node => uniform(new Vector4(x[0], x[1], x[2], x[3] ?? w)) as unknown as Node;
      const row = varying(instanceIndex).toUint(), solid = set.shape.kind === 'implicit' ? set.shape : null;
      let place: unknown = varying(positionGeometry), normal: unknown = varying(normalGeometry), front: unknown = once('outer', () => wgslFn(OUTER_SIDE))(rows, row, frontFacing);
      if (solid) {
        const { program: { id: of, wgsl: code }, min, max } = solid, lo = c(min, solid.relaxation ?? 1), hi = c(max, solid.maxSteps ?? 192), a = c(solid.a ?? [0, 0, 0, 0]), b = c(solid.b ?? [0, 0, 0, 0]), body = once(`body ${of}`, () => wgsl(code));
        const hit = (once(`march ${of}`, () => wgslFn(march(of), [body as never]))(rows, row, place, cameraPosition, lo, hi, a, b, this.pixel) as unknown as Node<'vec4'>).toVar();
        // The far side of the box, so that the shape is there with the camera inside it too.
        material.side = mirrored ? DoubleSide : BackSide;
        material.depthNode = once('depth', () => wgslFn(MARCHED_DEPTH))(rows, row, hit, cameraViewMatrix, cameraProjectionMatrix) as never;
        place = hit.xyz; normal = once(`normal ${of}`, () => wgslFn(marchedNormal(of), [body as never]))(hit, lo, hi, a, b, this.pixel); front = bool(true);
      }
      const seen = flags ? atlas!.read(m) : null, onImages = seen ? [images, c(seen.maps), c([seen.normal, seen.cutoff, 0, 0]), varying(meshData('uv', 'vec2') as never)] : [];
      material.fragmentNode = fn(
        lightNode, count, rows, row, place, normal, cameraPosition,
        c(m.baseColor, m.metallic), c([m.roughness, m.anisotropy ?? 0, m.coat ?? 0, m.ior ?? 1.5]), c([m.filmThickness ?? 0, m.filmIor ?? 1.5, 0, 0]),
        c(f?.a ?? [0, 0, 0, 0]), c(f?.b ?? [0, 0, 0, 0]), c(sheet ? [m.translucency ?? 0, m.openness ?? 0, 0] : (m.absorption ?? [0, 0, 0]), m.transmission ?? 0), c(m.emission ?? [0, 0, 0]), this.pixel, front, this.look, this.part, around.a, around.b, this.openTo, this.openFrom, ...(here && (fades || sheet) ? [here, pixelAt] : []), ...(aroundNode && !rough && !unlit ? [aroundNode, sampler(aroundNode)] : []), ...(suns && !unlit ? [this.sunMap, samplerComparison(this.sunMap), this.sunTo, this.sunNumbers, this.sunWhich] : []), ...onImages,
        ...(glass ? [c(bulkOf(set.shape, m.thin ?? false)), this.seen, sampler(this.seen as unknown as Parameters<typeof sampler>[0]), this.right, this.up, this.ahead] : []),
      ) as never;
      const mesh = new Mesh(geometry, material);
      if (glass) mesh.renderOrder = 3;   // after everything that is seen through it
      mesh.count = set.count; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
      stage.sets.push({ attribute, set });
      if (solid) { stage.scene.add(mesh); continue; } // marching twice would cost more than it saves
      // Depth first, so that the long shader above runs once for a pixel and not once for every part behind it.
      const depth = new NodeMaterial();
      depth.side = material.side; depth.positionNode = material.positionNode; depth.fragmentNode = (flags & 64 ? once('holes', () => wgslFn(HOLES, [once('images', () => wgsl(PICTURED)) as never]))(...onImages) : vec4(0, 0, 0, 1)) as never; depth.colorWrite = false;
      material.contextNode = depth.contextNode = SAME_POSITION;
      const first = new Mesh(geometry, depth);
      first.count = set.count; first.frustumCulled = false; first.matrixAutoUpdate = false; first.renderOrder = glass ? 2 : -1;
      stage.scene.add(mesh, first);
      if (shadows && !water && !unlit && !((m.transmission ?? 0) > 0.3) && !((m.openness ?? 0) > 0.3) && set.count * (geometry.index?.count ?? 0) < MOST_IN_SHADOWS) {
        const cast = new Mesh(geometry, depth);
        cast.count = set.count; cast.frustumCulled = false; cast.matrixAutoUpdate = false; shadows.add(cast);
      }
    }
    this.stages.push(stage);
    while (this.stages.length > KEPT_STAGES) this.drop(this.stages[0]);
    for (const [shape, g] of this.geometries) if (!this.stages.some((s) => s.shapes.has(shape))) { g.dispose(); this.geometries.delete(shape); }
    return stage;
  }

  private targetFor(w: number, h: number): RenderTarget {
    const key = `${w}x${h}`;
    const target = this.targets.get(key) ?? new RenderTarget(w, h, { type: HalfFloatType, samples: 4 });
    this.targets.delete(key); this.targets.set(key, target);
    if (this.targets.size > KEPT_SIZES) { const [old, t] = this.targets.entries().next().value!; t.dispose(); this.targets.delete(old); }
    return target;
  }

  private skyFor(w: number, h: number): { readonly drawn: GPUTexture; readonly lent: ExternalTexture } {
    const key = `${w}x${h}`, known = this.skies.get(key), drawn = known?.drawn ?? skyTexture(this.gpu, 'sky behind', w, h), sky = known ?? { drawn, lent: lentTexture(drawn) };
    this.skies.delete(key); this.skies.set(key, sky);
    if (this.skies.size > KEPT_SIZES) { const [old, s] = this.skies.entries().next().value!; s.lent.dispose(); this.gpu.free(s.drawn); this.skies.delete(old); }
    return sky;
  }
  /** Draws what the strongest small lamp sees. Without one nothing throws a shadow. */
  private async castShadows(stage: Stage, pose: CameraPose): Promise<void> {
    const which = brightestSun(stage.value.lights, pose.target), l = stage.value.lights[which], v = l && shadowView(l, pose, stage.reach + Math.hypot(...pose.target));
    this.sunWhich.value.w = -1;
    if (!v || !stage.shadows?.children.length || (!v.parallel && Math.hypot(...v.eye.map((x, i) => x - v.target[i])) < v.half)) return;
    const c = v.parallel ? this.sunFar : this.sunClose;
    if (c instanceof OrthographicCamera) { c.left = c.bottom = -v.half; c.right = c.top = v.half; } else c.fov = (Math.atan(v.half / Math.hypot(...v.eye.map((x, i) => x - v.target[i]))) * 360) / Math.PI;
    c.near = v.near; c.far = v.far; c.position.set(...v.eye); c.up.set(...v.up); c.lookAt(...v.target); c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.renderer.setRenderTarget(this.sunTarget);
    if (!stage.compiled) { await this.renderer.compileAsync(stage.shadows, c); this.renderer.setRenderTarget(this.sunTarget); }
    this.renderer.render(stage.shadows, c);
    this.sunTo.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); this.sunNumbers.value.set(v.near, v.far, v.half, v.parallel ? v.spread : -v.spread); this.sunWhich.value.set(...l.position, which);
  }
  /** Compiles what takes longest in a scene, while the card is free for others. */
  async compile(scene: SceneValue): Promise<void> { const e = scene.environment ?? DEFAULT_ENVIRONMENT; if (hasSoft(e)) await SkyPicture.compile(this.gpu, e); }

  /**
   * Draws into `out`, an rgba16float texture of the view's size. Somebody who waits for the first picture passes `patient` as false. Then a simple sky stands in
   * while that of the scene is compiled, and `better` says when a finer picture can be drawn.
   */
  async render(view: FrameView, out: GPUTexture, transparent = false, patient = true): Promise<{ readonly better: Promise<unknown> | null }> {
    const stage = await this.prepare(view.scene);
    const { width: w, height: h, time } = view;
    const target = this.targetFor(w, h);
    for (const { attribute, set } of stage.sets) if (set.dynamic) { set.sample(time, attribute.array as Float32Array, 0); attribute.needsUpdate = true; }
    const pose = view.camera(time), c = this.camera, d = Math.hypot(...pose.position.map((x, i) => x - pose.target[i]));
    c.fov = (2 * Math.atan((18 / pose.focalLength) * (h / w)) * 180) / Math.PI;
    c.aspect = w / h; c.near = d / 200; c.far = Math.max(d * 60, stage.water && stage.water + Math.hypot(...pose.position));
    c.position.set(...pose.position); c.up.set(...(pose.up ?? [0, 1, 0])); c.lookAt(...pose.target);
    c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.pixel.value = 36 / pose.focalLength / w;
    const half = Math.tan((c.fov * Math.PI) / 360);
    c.matrixWorld.extractBasis(this.right.value, this.up.value, this.ahead.value);
    this.right.value.multiplyScalar(half * c.aspect); this.up.value.multiplyScalar(half); this.ahead.value.negate();
    setSurroundings(stage.around, stage.value, time);
    const places = [pose.target.map((x, i) => x + 0.12 * (pose.position[i] - x)), pose.target.map((x, i) => (x + pose.position[i]) / 2)], key = places.flat().map((x) => (x / d).toFixed(2)).join();
    if (stage.open.key !== key) stage.open = { key, share: stage.walls.open(places) };
    const [px, nx, py, ny, pz, nz] = stage.open.share; this.openTo.value.set(px, py, pz); this.openFrom.value.set(nx, ny, nz);
    const sky = stage.sky && this.skyFor(w, h);
    if (sky) stage.here!.value = sky.lent;
    stage.behind.visible = !transparent;
    this.look.value.set(LOOKS.indexOf(view.look ?? 'picture'), d);
    this.renderer.setClearColor(0x000000, transparent ? 0 : 1);
    const [a, b] = surroundingsAt(stage.value, time), waits = sky ? stage.sky!.draw(sky.drawn, { right: this.right.value.toArray(), up: this.up.value.toArray(), ahead: this.ahead.value.toArray() }, a, b, patient && (view.look ?? 'picture') === 'picture') : null;
    if (stage.shadows && (view.look ?? 'picture') === 'picture') await this.castShadows(stage, pose);
    this.renderer.setRenderTarget(target);
    // All shaders at the same time, and beside the work of the window.
    if (!stage.compiled) { await Promise.all([this.renderer.compileAsync(stage.scene, c), waits]); stage.compiled = true; }
    const better = (await waits)?.better ?? null;
    this.renderer.setRenderTarget(target);
    this.renderer.render(stage.scene, c);
    const native = this.native.get(target.texture).texture;
    const e = this.gpu.device.createCommandEncoder({ label: 'preview copy' });
    e.copyTextureToTexture({ texture: native }, { texture: out }, [w, h]);
    this.gpu.device.queue.submit([e.finish()]);
    return { better };
  }

  dispose(): void { while (this.stages.length) this.drop(this.stages[0]); for (const g of this.geometries.values()) g.dispose(); for (const t of this.targets.values()) t.dispose(); for (const s of this.skies.values()) { s.lent.dispose(); this.gpu.free(s.drawn); } (this.seen as unknown as { dispose(): void }).dispose(); this.sunTarget.dispose(); this.sunDepth.dispose(); this.renderer.dispose(); }
}

function packLights(lights: readonly AreaLight[]): Float32Array {
  const out = new Float32Array(Math.max(16, lights.length * 16));
  lights.forEach((l, i) => {
    const { u, v } = lightFrame(l);
    out.set([...l.position, packSpread(l) * (l.shape === 'disc' ? 1 : -1), ...u, l.size[0] / 2, ...v, l.size[1] / 2, ...l.radiance, l.falloff ?? 0], i * 16);
  });
  return out;
}
