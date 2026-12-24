/**
 * A fixed amount of work that resembles path tracing: dependent reads all over a 16 MB buffer, mixed with arithmetic
 * and unpredictable branches. Never change it. Every stored budget is a multiple of its duration.
 */
export const REFERENCE_WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> data: array<u32>;
@group(0) @binding(1) var<storage, read_write> result: array<u32>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  var x = g.x * 7919u + g.y * 104729u + 1u; var v = vec3f(f32(g.x), f32(g.y), 1.0) * 0.01; var s = 0.0;
  for (var i = 0u; i < 384u; i++) {
    x = data[(x ^ (x >> 9u)) & 0x3fffffu] + i;
    if ((x & 3u) == 0u) { v = normalize(v.yzx * 1.7 + vec3f(f32(x & 255u) * 0.01, 0.3, 0.1)); s += sqrt(abs(v.x * v.y) + 0.01); }
    else { v = cross(v, vec3f(0.3, f32(x & 1023u) * 0.001, 0.9)) + 0.2; s += min(v.x, max(v.y, v.z)) * 0.01; }
  }
  result[(g.y * 256u + g.x) & 0xffffu] = x ^ bitcast<u32>(s);
}`;
