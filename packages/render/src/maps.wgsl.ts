/** Numbers that the table in front of the texels keeps for each image: where it starts, its width and height, and how many sizes there are. */
export const MAP_ROW = 4;

/**
 * Reads images out of one buffer. Both renderers use these functions, so an image looks the same in both. A map is one number:
 * the image counted from 1, then the way it goes on beyond its edges (0 repeats, 1 mirrors, 2 stays) for u and v, then whether
 * single pixels show as squares. 0 is no map. Colours come back as light, everything else as it is stored.
 */
export const MAPS_WGSL = /* wgsl */ `
fn map_side(i: i32, n: i32, how: u32) -> i32 {
  if (how == 2u) { return clamp(i, 0, n - 1); }
  if (how == 1u) { let k = ((i % (2 * n)) + 2 * n) % (2 * n); return select(k, 2 * n - 1 - k, k >= n); }
  return ((i % n) + n) % n;
}
fn map_light(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn map_level(maps: ptr<storage, array<u32>, read>, map: u32, uv: vec2f, level: u32, light: bool) -> vec4f {
  let row = ((map & 0xffffu) - 1u) * ${MAP_ROW}u; var at = (*maps)[row]; var w = (*maps)[row + 1u]; var h = (*maps)[row + 2u];
  for (var i = 0u; i < level; i++) { at += w * h; w = max(1u, w >> 1u); h = max(1u, h >> 1u); }
  let size = vec2i(i32(w), i32(h)); let how = vec2u((map >> 16u) & 3u, (map >> 18u) & 3u);
  let square = ((map >> 20u) & 1u) == 1u && level == 0u;
  let p = uv * vec2f(size) - select(0.5, 0.0, square); let base = floor(p); let f = select(p - base, vec2f(0.0), square); let q = vec2i(base);
  let x0 = map_side(q.x, size.x, how.x); let x1 = map_side(q.x + 1, size.x, how.x); let y0 = map_side(q.y, size.y, how.y) * size.x; let y1 = map_side(q.y + 1, size.y, how.y) * size.x;
  var a = unpack4x8unorm((*maps)[at + u32(y0 + x0)]); var b = unpack4x8unorm((*maps)[at + u32(y0 + x1)]);
  var c = unpack4x8unorm((*maps)[at + u32(y1 + x0)]); var d = unpack4x8unorm((*maps)[at + u32(y1 + x1)]);
  if (light) { a = vec4f(map_light(a.rgb), a.a); b = vec4f(map_light(b.rgb), b.a); c = vec4f(map_light(c.rgb), c.a); d = vec4f(map_light(d.rgb), d.a); }
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// One place on an image. spread is how much of uv the eye takes in at once.
fn map_read(maps: ptr<storage, array<u32>, read>, map: u32, uv: vec2f, spread: f32, light: bool) -> vec4f {
  let row = ((map & 0xffffu) - 1u) * ${MAP_ROW}u; let size = f32(max((*maps)[row + 1u], (*maps)[row + 2u]));
  let lod = clamp(log2(max(spread * size, 1e-6)), 0.0, f32((*maps)[row + 3u] - 1u)); let low = floor(lod);
  let near = map_level(maps, map, uv, u32(low), light);
  if (lod == low) { return near; }
  return mix(near, map_level(maps, map, uv, u32(low) + 1u, light), lod - low);
}
// Sides of a triangle that follow u and v. ok is false where the uvs of the triangle are one line or one point.
struct MapFrame { ok: bool, u: vec3f, v: vec3f }
fn map_frame(n: vec3f, e1: vec3f, e2: vec3f, d1: vec2f, d2: vec2f) -> MapFrame {
  let area = d1.x * d2.y - d2.x * d1.y; let along = (e1 * d2.y - e2 * d1.y) * sign(area); let down = (e2 * d1.x - e1 * d2.x) * sign(area);
  let u = along - n * dot(n, along); let side = cross(n, u);
  if (area == 0.0 || dot(u, u) < 1e-30) { return MapFrame(false, vec3f(0.0), vec3f(0.0)); }
  return MapFrame(true, normalize(u), normalize(side) * select(-1.0, 1.0, dot(side, down) >= 0.0));
}
// Turns a normal the way an image says. Green points up, and v counts downwards.
fn map_turn(n: vec3f, f: MapFrame, texel: vec3f, scale: f32) -> vec3f {
  let t = texel * 2.0 - 1.0; let turned = f.u * (t.x * scale) - f.v * (t.y * scale) + n * max(t.z, 0.0);
  return select(n, normalize(turned), f.ok && dot(turned, turned) > 1e-12);
}`;

/** Writes an unpacked picture into the buffer, then every smaller size from the one before. */
export const FILL_WGSL = /* wgsl */ `
struct Step { from_at: u32, from_w: u32, from_h: u32, to_at: u32, to_w: u32, to_h: u32, light: u32, first: u32 }
@group(0) @binding(0) var<uniform> job: Step;
@group(0) @binding(1) var<storage, read_write> maps: array<u32>;
@group(0) @binding(2) var picture: texture_2d<f32>;
fn to_light(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn from_light(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308)); }
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= job.to_w || id.y >= job.to_h) { return; }
  let to = job.to_at + id.y * job.to_w + id.x;
  if (job.first == 1u && job.from_w == job.to_w && job.from_h == job.to_h) { maps[to] = pack4x8unorm(textureLoad(picture, id.xy, 0)); return; }
  // The mean of all pixels that this one covers. Colours are averaged as light.
  let a = id.xy * vec2u(job.from_w, job.from_h) / vec2u(job.to_w, job.to_h); let b = max(a + 1u, ((id.xy + 1u) * vec2u(job.from_w, job.from_h) + vec2u(job.to_w, job.to_h) - 1u) / vec2u(job.to_w, job.to_h));
  var sum = vec4f(0.0); var weight = 0.0; var n = 0.0;
  for (var y = a.y; y < min(b.y, job.from_h); y++) { for (var x = a.x; x < min(b.x, job.from_w); x++) {
    var c: vec4f; if (job.first == 1u) { c = textureLoad(picture, vec2u(x, y), 0); } else { c = unpack4x8unorm(maps[job.from_at + y * job.from_w + x]); } let k = select(1.0, c.a + 1e-3, job.light == 1u);
    sum += vec4f(select(c.rgb, to_light(c.rgb), job.light == 1u) * k, c.a); weight += k; n += 1.0;
  } }
  let mean = sum.rgb / weight;
  maps[to] = pack4x8unorm(vec4f(select(mean, from_light(mean), job.light == 1u), sum.a / n));
}`;
