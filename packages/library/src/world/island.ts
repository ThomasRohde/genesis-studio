import { defineGenerator, p, xform, type Material, type TracedShape } from '@genesis/sdk';
import { Store } from '@genesis/simulation';
import { fixed } from '../instances.ts';
import { DAY, dayTable, dayWgsl, ERUPTION, LAVA_SPEED, noiseWgsl, num as f, SPENT } from './day.ts';
import { NEVER, type Land } from './land.ts';

/** One number per grid point: nearness of a river (8 bits), distance to the coast in 1/40 unit (10), arrival of lava in 1/200 (14). */
export function packMarks(l: Land): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array(l.height.length);
  for (let i = 0; i < out.length; i++) {
    const river = Math.round((Math.min(1, Math.max(-1, l.river[i])) * 0.5 + 0.5) * 255), coast = Math.min(1023, Math.max(0, Math.round(l.coast[i] * 40 + 512)));
    const lava = l.lava[i] >= NEVER ? 16383 : Math.min(16382, Math.round(l.lava[i] * 200));
    out[i] = (river | (coast << 8) | (lava << 18)) >>> 0;
  }
  return out;
}

export const LEVELS = 9;
/** Highest ground of every square of 2^k cells, for k from 0. A ray above it can skip the square. */
export function summits(height: Float32Array, n: number): { data: Float32Array<ArrayBuffer>; first: number[] } {
  const sizes = Array.from({ length: LEVELS }, (_, k) => Math.ceil(n / 2 ** k)), first: number[] = []; let total = 0;
  for (const s of sizes) { first.push(total); total += s * s; }
  const data = new Float32Array(total).fill(-1e9);
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const k = j * n + i; data[k] = Math.max(height[k], height[k + 1], height[k + n], height[k + n + 1]); }
  for (let l = 1; l < LEVELS; l++) {
    const s = sizes[l], b = sizes[l - 1];
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      let top = -1e9; for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) { const x = i * 2 + u, y = j * 2 + v; if (x < b && y < b) top = Math.max(top, data[first[l - 1] + y * b + x]); }
      data[first[l] + j * s + i] = top;
    }
  }
  return { data, first };
}

/**
 * The land as a solid that rays can meet. Its top is the height map, which is walked through the summits of ever smaller
 * squares and met exactly, as a bilinear patch. Its side, its base and the two cut faces are planes and a cylinder.
 * Everything that colours it is found in `_at`, because only there the maps are at hand. The finish unpacks the answer.
 */
const landWgsl = (id: string, l: Land, first: readonly number[], top: number, base: number, wedge: number, days: number): string => {
  const n = l.cells, cell = (2 * l.extent) / (n - 1), s = Math.sin(wedge), c = Math.cos(wedge), crater = l.options.crater, peak = l.options.peak;
  return /* wgsl */ `${noiseWgsl(id)}${dayWgsl(id, `${id}_map`, 2 * n * n + days)}
const ${id}_first = array<u32, ${LEVELS}>(${first.map((x) => `${x}u`).join(', ')});
const ${id}_wide = array<u32, ${LEVELS}>(${first.map((_, k) => `${Math.ceil(n / 2 ** k)}u`).join(', ')});
fn ${id}_corner(i: vec2u) -> f32 { let q = min(i, vec2u(${n - 1}u)); return bitcast<f32>(${id}_map[q.y * ${n}u + q.x]); }
fn ${id}_grid(xz: vec2f) -> vec2f { return clamp((xz + ${f(l.extent)}) * ${f(1 / cell)}, vec2f(0.0), vec2f(${f(n - 1.01)})); }
fn ${id}_ground(xz: vec2f) -> f32 {
  let g = ${id}_grid(xz); let i = vec2u(g); let q = g - vec2f(i);
  return mix(mix(${id}_corner(i), ${id}_corner(i + vec2u(1u, 0u)), q.x), mix(${id}_corner(i + vec2u(0u, 1u)), ${id}_corner(i + vec2u(1u, 1u)), q.x), q.y);
}
// Slope from central differences, smooth across the cells.
fn ${id}_slope(xz: vec2f, wide: f32) -> vec2f {
  let e = ${f(cell)} * wide;
  return vec2f(${id}_ground(xz + vec2f(e, 0.0)) - ${id}_ground(xz - vec2f(e, 0.0)), ${id}_ground(xz + vec2f(0.0, e)) - ${id}_ground(xz - vec2f(0.0, e))) / (2.0 * e);
}
struct ${id}_Marks { river: f32, coast: f32, lava: f32, cover: f32 }
fn ${id}_marks_at(xz: vec2f) -> ${id}_Marks {
  let g = ${id}_grid(xz); let i = vec2u(g); let q = g - vec2f(i); var m = ${id}_Marks(0.0, 0.0, 0.0, 0.0);
  for (var k = 0u; k < 4u; k++) {
    let o = vec2u(k & 1u, k >> 1u); let w = mix(1.0 - q.x, q.x, f32(o.x)) * mix(1.0 - q.y, q.y, f32(o.y));
    let j = min(i + o, vec2u(${n - 1}u)); let u = ${id}_map[${n * n}u + j.y * ${n}u + j.x]; let lava = u >> 18u;
    m.river += w * (f32(u & 255u) / 127.5 - 1.0); m.coast += w * (f32((u >> 8u) & 1023u) - 512.0) / 40.0;
    if (lava < 16383u) { m.lava += w * f32(lava) / 200.0; m.cover += w; }
  }
  if (m.cover > 0.0) { m.lava /= m.cover; }
  return m;
}
fn ${id}_walk(o: vec3f, d: vec3f, from_t: f32, to_t: f32) -> f32 {
  let P = (o.xz + ${f(l.extent)}) * ${f(1 / cell)}; let D = select(d.xz, vec2f(1e-12), abs(d.xz) < vec2f(1e-12)) * ${f(1 / cell)}; let inv = 1.0 / D;
  let ahead = step(vec2f(0.0), D); let nudge = sign(D) * 1.5e-3; let tiny = 1e-3 / max(abs(D.x), abs(D.y));
  var t = from_t; var level = 5u;
  if (d.y < 0.0) { t = max(t, (${f(top)} - o.y) / d.y); } else if (o.y + d.y * t > ${f(top)}) { return 1e30; }
  for (var k = 0u; k < 420u; k++) {
    if (t >= to_t) { return 1e30; }
    let size = f32(1u << level); let c = floor((P + D * t + nudge) / size);
    if (any(c < vec2f(0.0)) || any(c >= vec2f(f32(${id}_wide[level])))) { return 1e30; }
    let e = ((c + ahead) * size - P) * inv; let te = min(max(min(e.x, e.y), t + tiny), to_t);
    let roof = bitcast<f32>(${id}_map[${2 * n * n}u + ${id}_first[level] + u32(c.y) * ${id}_wide[level] + u32(c.x)]);
    let y0 = o.y + d.y * t; let y1 = o.y + d.y * te;
    if (min(y0, y1) > roof) { t = te; if (d.y >= 0.0 && y1 > ${f(top)}) { return 1e30; } level = min(level + 1u, ${LEVELS - 1}u); continue; }
    if (level > 0u) { level -= 1u; continue; }
    let i = vec2u(c); let h = ${id}_corner(i); let a = ${id}_corner(i + vec2u(1u, 0u)) - h; let b = ${id}_corner(i + vec2u(0u, 1u)) - h; let w = ${id}_corner(i + vec2u(1u, 1u)) - h - a - b;
    let q = P + D * t - c;
    let C = y0 - (h + a * q.x + b * q.y + w * q.x * q.y); let B = d.y - (a * D.x + b * D.y + w * (q.x * D.y + q.y * D.x)); let A = -w * D.x * D.y;
    if (C <= 0.0) { if (B < 0.0) { return t; } }
    else {
      let disc = B * B - 4.0 * A * C;
      if (disc >= 0.0) {
        let z = -0.5 * (B + select(-1.0, 1.0, B >= 0.0) * sqrt(disc)); var r0 = select(1e30, z / A, abs(A) > 1e-12); var r1 = select(1e30, C / z, abs(z) > 1e-12);
        if (r0 <= 0.0) { r0 = 1e30; } if (r1 <= 0.0) { r1 = 1e30; }
        let r = min(r0, r1); if (r <= te - t + 1e-3 * tiny) { return t + r; }
      }
    }
    t = te;
  }
  return 1e30;
}
// Inside of the wedge that is cut away: both numbers positive.
fn ${id}_cut(xz: vec2f) -> vec2f { return vec2f(${f(-c)} * xz.x + ${f(s)} * xz.y, ${f(c)} * xz.x + ${f(s)} * xz.y); }
struct ${id}_Span { a: f32, b: f32, plane: u32 }
fn ${id}_gap(o: vec3f, d: vec3f) -> ${id}_Span {
  let p = ${id}_cut(o.xz); let v = ${id}_cut(d.xz); var a = -1e30; var b = 1e30; var plane = 2u;
  for (var k = 0u; k < 2u; k++) {
    let q = select(p.x, p.y, k == 1u); let w = select(v.x, v.y, k == 1u);
    if (abs(w) < 1e-12) { if (q <= 0.0) { return ${id}_Span(1e30, -1e30, 2u); } continue; }
    let t = -q / w; if (w > 0.0) { a = max(a, t); } else if (t < b) { b = t; plane = 2u + k; }
  }
  return ${id}_Span(a, b, plane);
}
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  let A = max(dot(d.xz, d.xz), 1e-14); let B = dot(o.xz, d.xz); let near = o.xz - d.xz * (B / A); let disc = ${f(l.options.radius ** 2)} - dot(near, near);
  if (disc <= 0.0) { return TracedHit(INF, 0u); }
  let half = sqrt(disc / A); var t0 = -B / A - half; var t1 = min(-B / A + half, tmax); var kind = 1u;
  if (d.y > 1e-12) { let t = (${f(base)} - o.y) / d.y; if (t > t0) { t0 = t; kind = 4u; } } else if (d.y < -1e-12) { t1 = min(t1, (${f(base)} - o.y) / d.y); } else if (o.y < ${f(base)}) { return TracedHit(INF, 0u); }
  if (t0 <= 0.0) { t0 = 0.0; kind = 0u; }
  let gap = ${id}_gap(o, d);
  for (var part = 0u; part < 2u; part++) {
    var u0 = t0; var u1 = t1; var k = kind;
    if (gap.a < gap.b) { if (part == 0u) { u1 = min(t1, gap.a); } else if (gap.b > t0) { u0 = gap.b; k = gap.plane; } else { u1 = min(t1, gap.a); if (gap.b <= t0 && gap.a < t0) { u1 = t1; } } }
    else if (part == 1u) { break; }
    if (u0 >= u1) { continue; }
    if (k != 0u) { let p = o + d * u0; if (p.y <= ${id}_ground(p.xz)) { return TracedHit(u0, k); } }
    let t = ${id}_walk(o, d, u0, u1); if (t < u1) { return TracedHit(t, 0u); }
  }
  return TracedHit(INF, 0u);
}
fn ${id}_two(a: f32, b: f32) -> f32 { return floor(clamp(a, 0.0, 1.0) * 4095.0) * 4096.0 + floor(clamp(b, 0.0, 1.0) * 4095.0); }
// Slow change that comes back after a day: two copies of the pattern, one a day older, that hand over.
fn ${id}_churn(p: vec3f, speed: vec3f, time: f32, octaves: i32) -> f32 {
  let t = ${id}_clock(time); let w = t / ${f(DAY)};
  return (${id}_fbm(p + speed * t, octaves) * (1.0 - w) + ${id}_fbm(p + speed * (t - ${f(DAY)}), octaves) * w) / sqrt(w * w + (1.0 - w) * (1.0 - w));
}
struct ${id}_Look { base: vec3f, rough: f32, heat: f32, wet: f32 }

fn ${id}_top(p: vec3f, slope: vec2f, time: f32) -> ${id}_Look {
  let m = ${id}_marks_at(p.xz); let r = length(p.xz); let steep = length(slope); let deed = ${id}_deed(time); let clock = ${id}_clock(time); let y = p.y;
  let n1 = ${id}_fbm(p * 0.09, 4); let n2 = ${id}_fbm(p * 0.7 + 31.0, 4); let n3 = ${id}_noise(p * 3.7 + 5.0);
  // Rock: beds of basalt and tuff, darker and redder towards the young crater.
  let bed = ${id}_noise(vec3f(p.x * 0.05, y * 1.15 + n1 * 2.0, p.z * 0.05)); let young = smoothstep(${f(crater * 5.4)}, ${f(crater * 2)}, r + n1 * 6.0) * smoothstep(${f(peak * 0.22)}, ${f(peak * 0.55)}, y);
  var rock = mix(vec3f(0.115, 0.1, 0.09), vec3f(0.27, 0.205, 0.145), smoothstep(-0.35, 0.5, bed + n2 * 0.5)); rock *= 1.0 + 0.35 * n3;
  rock = mix(rock, mix(vec3f(0.075, 0.068, 0.068), vec3f(0.2, 0.075, 0.045), smoothstep(-0.1, 0.5, n2 + 0.4 * bed)), young);
  // Green: grass, and the dark floor under the trees. It needs water, soil and air that is not too thin.
  let damp = 0.5 + 0.55 * n1 + 0.5 * smoothstep(-1.0, 0.2, m.river) - 0.013 * y; let soil = smoothstep(1.05, 0.55, steep + n2 * 0.35) * (1.0 - young) * smoothstep(${f(peak * 0.72)}, ${f(peak * 0.45)}, y + 6.0 * n1);
  var green = mix(vec3f(0.17, 0.175, 0.045), vec3f(0.062, 0.12, 0.022), smoothstep(0.1, 0.75, damp + 0.2 * n2)); green *= 1.0 + 0.3 * n3 + 0.25 * n2;
  var base = mix(rock, green, soil); var rough = 0.92;
  let sand = vec3f(0.6, 0.49, 0.33) * (1.0 + 0.12 * n3 + 0.12 * n2);
  let beach = smoothstep(1.15, 0.35, y + n2 * 0.5) * smoothstep(0.55, 0.3, steep) * smoothstep(5.0, 2.5, m.coast); base = mix(base, sand, beach);
  var wet = deed.z * 0.55 * smoothstep(0.9, 0.3, steep);
  if (y < 0.25) {
    // The bed of the sea, reefs, and the line where waves run up. A sheet of foam lies just under the clear shallow water.
    let reef = smoothstep(0.0, 0.5, ${id}_noise(vec3f(p.x, 0.0, p.z) * 0.55) + 0.5 * n3) * smoothstep(-3.6, -1.2, y) * smoothstep(1.2, 3.5, -m.coast);
    var bed_colour = mix(sand * vec3f(0.95, 1.0, 0.95), vec3f(0.2, 0.2, 0.17), smoothstep(-3.0, -9.0, y)); bed_colour = mix(bed_colour, mix(vec3f(0.1, 0.13, 0.05), vec3f(0.36, 0.15, 0.13), smoothstep(0.1, 0.4, n3)), reef * 0.85);
    base = mix(bed_colour, base, smoothstep(-0.02, 0.2, y));
    let run = m.coast + 0.5 * n2 + 0.2 * n3; let surge = 0.35 * sin(clock * ${f((Math.PI * 2 * 9) / DAY)} + n1 * 5.0);
    let line1 = smoothstep(0.42, 0.0, abs(run + 0.25 - surge)); let line2 = 0.55 * smoothstep(0.22, 0.0, abs(run + 1.25 - 0.6 * surge)); let lace = smoothstep(-0.25, 0.45, ${id}_noise(vec3f(p.x * 2.6, clock * 0.0, p.z * 2.6)) + 0.6 * n3);
    let foam = max(line1, line2) * lace * smoothstep(-1.4, -0.2, y); base = mix(base, vec3f(0.86, 0.9, 0.9), foam * 0.9);
    wet = max(wet, smoothstep(0.2, 0.05, y) * 0.8);
  }
  // Rivers swell in the rain.
  let bank = m.river + 0.42 * deed.z - 0.05; let water = smoothstep(0.02, 0.2, bank) * step(0.0, y);
  if (water > 0.0) {
    let rapid = smoothstep(0.35, 0.9, steep + 0.35 * ${id}_noise(vec3f(p.x * 4.0, y * 6.0 + clock * ${f((9 * DAY) / DAY)}, p.z * 4.0)));
    base = mix(base, mix(vec3f(0.018, 0.06, 0.062), vec3f(0.7, 0.76, 0.76), rapid * 0.8), water); rough = mix(rough, mix(0.12, 0.6, rapid), water); wet = mix(wet, 1.0 - rapid, water);
  }
  // Lava. The front advances, the stream stays hot while the vent feeds it, and then a crust grows. Grass takes it at last.
  var heat = 0.0; let edge = m.cover + 0.35 * n2 + 0.15 * n3;
  if (edge > 0.5) {
    let since = clock - ${f(ERUPTION)} - m.lava / ${f(LAVA_SPEED)};
    let old = mix(vec3f(0.05, 0.047, 0.045), vec3f(0.09, 0.075, 0.062), smoothstep(-0.3, 0.5, n2)) * (1.0 + 0.4 * n3); let cover = smoothstep(0.5, 0.62, edge);
    let bare = select(0.0, 1.0, since > 0.0) * (1.0 - smoothstep(21.6, 23.9, clock + 0.6 * n2)); base = mix(base, old, bare * cover); rough = mix(rough, 0.75, bare * cover);
    if (since > 0.0) {
      let age = max(0.0, clock - ${f(SPENT)} + 0.02 * m.lava); let flow = m.lava * 0.55 - clock * 2.2;
      let plates = ${id}_noise(vec3f(p.x * 1.5, flow, p.z * 1.5)) + 0.55 * ${id}_noise(vec3f(p.x * 4.1, flow * 2.3, p.z * 4.1)); let middle = smoothstep(0.5, 1.0, m.cover);
      let shore = smoothstep(7.0, 0.5, m.coast); let crust = smoothstep(-0.35, 0.55, plates + 0.25 - 0.8 * middle * (1.0 - shore) + 0.35 * shore + 0.016 * m.lava + age * 0.35);
      heat = cover * mix(1.0, mix(0.3, 0.05, shore), crust) * smoothstep(-1.5, -0.1, y) * smoothstep(0.0, 0.12, since) * exp(-age * 0.42) * (1.0 + 0.5 * exp(-since * 2.0)) * (1.0 - smoothstep(18.8, 20.6, clock));
      wet *= 1.0 - cover;
    }
  }
  if (r < ${f(crater)}) {   // the lake of melt in the crater
    let fill = smoothstep(0.86, 1.0, deed.y); let cell = ${id}_churn(vec3f(p.x, 0.0, p.z) * 1.3, vec3f(0.0, 1.1, 0.0), time, 3);
    heat = max(heat, fill * smoothstep(${f(crater)}, ${f(crater * 0.72)}, r + 0.7 * n2) * mix(0.55, 1.15, smoothstep(-0.2, 0.3, cell))); base = mix(base, vec3f(0.05), 0.7);
  }
  return ${id}_Look(base * mix(1.0, 0.62, wet), mix(rough, 0.3, wet * 0.7), heat, wet);
}

fn ${id}_wall(p: vec3f, kind: u32, time: f32) -> ${id}_Look {
  let ground = ${id}_ground(p.xz); let depth = ground - p.y; let r = length(p.xz); let deed = ${id}_deed(time); let y = p.y;
  let n1 = ${id}_fbm(p * 0.045 + 3.0, 3); let n2 = ${id}_fbm(p * 0.45 + 11.0, 4); let n3 = ${id}_noise(p * 5.0);
  // Old sea floor, laid down in beds, folded, domed by the volcano and broken by two faults.
  var s = y + 7.0 * n1 - 11.0 * exp(-r * r / 700.0) + 0.5 * n2;
  s += 3.2 * step(0.0, r - 61.0 + 0.45 * y + n2) - 2.4 * step(0.0, r - 80.0 - 0.35 * y + n2); 
  let q = s * 0.36 + 0.55 * sin(s * 0.5) + 0.3 * sin(s * 1.27 + 1.0); let bed = floor(q); let f0 = fract(q); let kindof = 0.5 + 0.5 * ${id}_hash(vec3i(i32(bed), 7, 3));
  var base = vec3f(0.44, 0.37, 0.27);
  if (kindof < 0.24) { base = vec3f(0.42, 0.235, 0.12); } else if (kindof < 0.42) { base = vec3f(0.115, 0.105, 0.11); } else if (kindof < 0.6) { base = vec3f(0.27, 0.255, 0.215); } else if (kindof < 0.76) { base = vec3f(0.34, 0.15, 0.085); }
  base *= 1.0 + 0.22 * ${id}_noise(vec3f(p.x * 0.12, q * 9.0, p.z * 0.12)) + 0.2 * n2 + 0.12 * n3; base *= mix(0.45, 1.0, smoothstep(0.0, 0.07, min(f0, 1.0 - f0)));
  var rough = 0.88;
  // Below lies granite with veins of quartz.
  let old = smoothstep(-0.6, 0.6, -33.0 - y + 6.0 * n1 + 9.0 * exp(-r * r / 1500.0) + n2);
  let vein = smoothstep(0.045, 0.0, abs(${id}_fbm(p * 0.16 + 40.0, 4))); var granite = mix(vec3f(0.12, 0.095, 0.095), vec3f(0.25, 0.19, 0.18), smoothstep(-0.2, 0.5, n3 + n2)); granite = mix(granite, vec3f(0.62, 0.58, 0.55), vein * 0.75);
  base = mix(base, granite, old); rough = mix(rough, 0.55, old * vein);
  // The young cone: ash and lava in turn, dipping outwards.
  let cone = smoothstep(0.8, -0.8, r - 27.0 - y * -0.35 + 2.5 * n2 - max(0.0, y + 6.0) * 0.4) * smoothstep(-0.8, 0.8, y + 9.0 - r * 0.16 + 1.5 * n2);
  let sc = y * 1.0 + r * 0.82 + 1.2 * n2; let lc = ${id}_noise(vec3f(0.0, sc * 0.9, 0.0)); let ash = mix(vec3f(0.06, 0.055, 0.055), mix(vec3f(0.25, 0.1, 0.055), vec3f(0.3, 0.23, 0.15), smoothstep(-0.2, 0.6, ${id}_noise(vec3f(9.0, sc * 0.43, 2.0)))), smoothstep(-0.12, 0.12, lc));
  base = mix(base, ash * (1.0 + 0.35 * n3 + 0.3 * n2), cone);
  // Soil and roots, or mud below the sea.
  let earth = smoothstep(0.75 + 0.35 * n2, 0.35, depth); base = mix(base, select(vec3f(0.085, 0.052, 0.03), vec3f(0.33, 0.28, 0.2), ground < 0.0) * (1.0 + 0.3 * n3), earth); rough = mix(rough, 0.95, earth);
  // Magma: a chamber, a conduit that fills until the mountain gives way, and older sills that froze around it.
  let warp = vec3f(n1, n2 * 0.6, n1) * 4.0; let c = (p - vec3f(0.0, -37.0, 0.0) + warp) / vec3f(27.0, 8.6, 27.0); let chamber = (length(c) - 1.0) * 8.6;
  let pipe = r - (1.35 + 0.35 * ${id}_noise(vec3f(p.x, y * 0.4, p.z)) + 1.7 * smoothstep(-20.0, -34.0, y) + 1.5 * smoothstep(${f(peak * 0.72)}, ${f(peak * 0.86)}, y)); let level = mix(-29.0, ${f(peak * 0.84)}, deed.y);
  let column = max(pipe, y - level - 0.5 * n2); let arm = max(abs(y + 19.0 + 5.0 * n1 - r * 0.16) - 0.42 * smoothstep(33.0, 8.0, r), r - 33.0);
  let melt = min(min(chamber, column), arm + 0.7 * (1.0 - smoothstep(0.55, 0.95, deed.x)));
  let hot = smoothstep(0.12, -0.12, melt); let cells = ${id}_churn(p * vec3f(0.23, 0.34, 0.23), vec3f(0.0, -0.32, 0.0), time, 4); let press = mix(0.35, 1.0, deed.x);
  let tight = smoothstep(1.0, 3.0, chamber); let fine = ${id}_churn(p * vec3f(1.5, 0.5, 1.5), vec3f(0.0, -1.6, 0.0), time, 3); let skin = mix(smoothstep(-0.2, 0.32, cells + 0.25 * n2 + 0.12), 0.72 + 0.28 * smoothstep(-0.3, 0.3, fine), tight); var heat = hot * mix(0.2, 1.0, skin) * press * mix(mix(0.62, 1.0, smoothstep(0.0, 5.0, -chamber)), 0.9, tight) * (1.0 - 0.17 * ${id}_day(time).w);
  heat += (1.0 - hot) * 0.34 * press * exp(-max(melt, 0.0) / 0.85) * (0.75 + 0.5 * n2);
  let baked = exp(-max(melt, 0.0) / 3.0) * (1.0 - hot); base = mix(base, base * vec3f(0.55, 0.3, 0.25), baked); base = mix(base, vec3f(0.03), hot);
  let frozen = smoothstep(0.2, 0.0, abs(pipe) - 0.25) * step(level, y) * step(-30.0, y); base = mix(base, vec3f(0.045, 0.04, 0.045), frozen * 0.8);
  if (kind == 4u) { base *= 0.6; heat *= 0.0; }
  return ${id}_Look(base, rough, heat, 0.0);
}
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  var n = vec3f(0.0, 1.0, 0.0); var look: ${id}_Look;
  if (prim == 0u) { let g = ${id}_slope(p.xz, 1.0); n = normalize(vec3f(-g.x, 1.0, -g.y)); look = ${id}_top(p, ${id}_slope(p.xz, 3.0), time); }
  else {
    look = ${id}_wall(p, prim, time);
    if (prim == 1u) { n = vec3f(p.x, 0.0, p.z) / ${f(l.options.radius)}; } else if (prim == 2u) { n = vec3f(${f(-c)}, 0.0, ${f(s)}); } else if (prim == 3u) { n = vec3f(${f(c)}, 0.0, ${f(s)}); } else { n = vec3f(0.0, -1.0, 0.0); }
  }
  return TracedPoint(n, vec4f(${id}_two(look.base.x, look.base.y), ${id}_two(look.base.z, look.rough), look.heat, look.wet));
}`;
};

/** Unpacks what the ray program found, adds grain that is finer than the map, and lets hot rock glow like a black body. */
const landFinish = (id: string): string => /* wgsl */ `${noiseWgsl(id)}
fn ${id}(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = (*s).data; let r = floor(d.x / 4096.0); let bl = floor(d.y / 4096.0); let wet = d.w; let p = (*s).p; let foot = (*s).footprint;
  (*s).base = vec3f(r, d.x - r * 4096.0, bl) / 4095.0; (*s).roughness = max(0.05, (d.y - bl * 4096.0) / 4095.0); (*s).coat = clamp(wet, 0.0, 1.0) * 0.8;
  var g = vec3f(0.0); var size = 2.1; var push = a.x;
  for (var k = 0; k < 4; k++) {
    let keep = 1.0 - smoothstep(0.25, 0.6, foot * size); if (keep <= 0.0) { break; }
    let q = p * size + 13.0 * f32(k); let e = 0.12; let c = ${id}_noise(q);
    g += push * keep * vec3f(${id}_noise(q + vec3f(e, 0.0, 0.0)) - c, ${id}_noise(q + vec3f(0.0, e, 0.0)) - c, ${id}_noise(q + vec3f(0.0, 0.0, e)) - c) / e; size *= 2.3; push *= 0.72;
  }
  g *= 1.0 - 0.85 * wet; let n = (*s).n; (*s).shade_n = normalize(n - (g - n * dot(g, n)));
  let h = d.z; if (h > 0.004) { (*s).emission = b.x * pow(h, 2.6) * vec3f(1.0, 0.03 + 0.36 * pow(min(h, 1.3), 2.2), 0.004 + 0.075 * pow(min(h, 1.3), 5.0)); (*s).coat = 0.0; }
}`;

/** The sea: a closed body of clear water between the land, the two cut faces and the rim. */
const seaWgsl = (id: string, land: string, l: Land, wedge: number): string => {
  const s = Math.sin(wedge), c = Math.cos(wedge), R2 = l.options.radius ** 2, waves: string[] = [];
  // Waves run with the wind. Each crosses a whole number of its lengths in a day.
  const dirs = [0.35, 0.9, -0.25, 1.35, 0.1, 0.62, -0.7, 1.8], lengths = [9.5, 6.1, 4.3, 2.9, 1.9, 1.25, 0.8, 0.52];
  dirs.forEach((a, i) => { const k = (Math.PI * 2) / lengths[i], turns = Math.max(1, Math.round((Math.sqrt(k * 5) * DAY) / (Math.PI * 2))); waves.push(`vec4f(${f(Math.cos(a) * k)}, ${f(Math.sin(a) * k)}, ${f((turns * Math.PI * 2) / DAY)}, ${f(0.052 * (0.92 ** i))})`); });
  return /* wgsl */ `
const ${id}_waves = array<vec4f, ${waves.length}>(${waves.join(', ')});
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  var best = TracedHit(INF, 0u); var limit = tmax;
  if (abs(d.y) > 1e-9) {
    let t = -o.y / d.y; if (t > 0.0 && t < limit) { let q = o.xz + d.xz * t; if (dot(q, q) < ${f(R2)} && any(${land}_cut(q) <= vec2f(0.0)) && ${land}_ground(q) < 0.0) { best = TracedHit(t, 0u); limit = t; } }
  }
  let A = max(dot(d.xz, d.xz), 1e-14); let B = dot(o.xz, d.xz); let near = o.xz - d.xz * (B / A); let disc = ${f(R2)} - dot(near, near);
  if (disc > 0.0) {
    let half = sqrt(disc / A);
    for (var k = 0u; k < 2u; k++) {
      let t = -B / A + select(-half, half, k == 1u); if (t <= 0.0 || t >= limit) { continue; }
      let p = o + d * t; if (p.y < 0.0 && any(${land}_cut(p.xz) <= vec2f(0.0)) && p.y > ${land}_ground(p.xz)) { best = TracedHit(t, 1u); limit = t; }
    }
    let at = ${land}_cut(o.xz); let by = ${land}_cut(d.xz);
    for (var k = 0u; k < 2u; k++) {
      let w = select(by.x, by.y, k == 1u); if (abs(w) < 1e-12) { continue; }
      let t = -select(at.x, at.y, k == 1u) / w; if (t <= 0.0 || t >= limit) { continue; }
      let p = o + d * t; if (p.y >= 0.0 || dot(p.xz, p.xz) >= ${f(R2)}) { continue; }
      let other = ${land}_cut(p.xz); if (select(other.y, other.x, k == 1u) > 0.0 && p.y > ${land}_ground(p.xz)) { best = TracedHit(t, 2u + k); limit = t; }
    }
  }
  return best;
}
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  let depth = max(0.0, -${land}_ground(p.xz)); let day = ${land}_day(time); let sun = ${land}_sun(time);
  let light = day.xyz * max(sun.y, 0.0) + day.w * vec3f(0.004, 0.007, 0.012) + 0.03 * (1.0 - day.w);
  if (prim == 1u) { return TracedPoint(vec3f(p.x, 0.0, p.z) / ${f(l.options.radius)}, vec4f(light, -p.y - 1000.0)); }
  if (prim >= 2u) { return TracedPoint(vec3f(select(${f(-c)}, ${f(c)}, prim == 3u), 0.0, ${f(s)}), vec4f(light, -p.y - 1000.0)); }
  var g = vec2f(0.0); let t = ${land}_clock(time); let calm = smoothstep(0.0, 1.6, depth) * (1.0 + 0.9 * ${land}_deed(time).w);
  let gust = 0.7 + 0.5 * ${land}_noise(vec3f(p.x * 0.05 + 3.0, 0.0, p.z * 0.05));
  for (var i = 0; i < ${waves.length}; i++) { let w = ${id}_waves[i]; let bend = 0.9 * ${land}_noise(vec3f(p.x * 0.13, f32(i) * 7.0, p.z * 0.13)); g += normalize(w.xy) * w.w * cos(dot(w.xy, p.xz) - w.z * t + 3.0 * bend); }
  g *= calm * gust * a.x;
  return TracedPoint(normalize(vec3f(-g.x, 1.0, -g.y)), vec4f(light, depth));
}`;
};
/** Light that the water itself scatters back. The tracer has no volume scattering in glass, so the surface sends it out. */
const seaFinish = (id: string): string => /* wgsl */ `
fn ${id}(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = (*s).data; let side = d.w < 0.0; let depth = select(d.w, 14.0, side);
  let glow = vec3f(0.012, 0.115, 0.15) * (1.0 - exp(-depth * vec3f(0.5, 0.16, 0.13))) * select(1.0, 0.55 * exp(-(d.w + 1000.0) * -0.0), side);
  (*s).emission = d.xyz * glow * a.y;
}`;

declare module '@genesis/sdk' { interface ValueTypes { land: Land } }

export const island = defineGenerator({
  id: 'world.island', version: '1.0.0', category: 'world',
  title: 'Island cut open', summary: 'The land and the sea of a small round world with a wedge cut out, so that beds of rock, a magma chamber and the depth of the water show.',
  notes: 'Rays walk the height map on the GPU, so it needs a device. Lava, melt, rivers and foam follow the same day as the other world generators.',
  tags: ['terrain', 'water', 'geology', 'volcano'], temporal: 'closed-form', requires: { gpu: true }, cost: { cookMs: 200, instances: 2, gpuBytes: 32 << 20 },
  params: {
    base: p.float(-54, { min: -90, max: -25, group: 'Cut', description: 'Height of the underside.' }),
    glow: p.float(11, { min: 0, max: 200, group: 'Fire', description: 'Radiance of melt at its hottest.' }),
    grain: p.float(0.34, { min: 0, max: 1.5, group: 'Surface', description: 'Depth of the grain that is finer than the map.' }),
    waves: p.float(1, { min: 0, max: 3, group: 'Sea' }),
    turquoise: p.float(1, { min: 0, max: 4, group: 'Sea', description: 'Light that the water scatters back.' }),
  },
  inputs: { land: { type: 'land', required: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs, context }) {
    const l = inputs.land as Land, device = context.device!, key = context.random.seed.toString(36), land = `isle_${key}`, sea = `sea_${key}`, wedge = (l.options.wedge * Math.PI) / 360, R = l.options.radius;
    const tops = summits(l.height, l.cells), top = tops.data.reduce((a, b) => Math.max(a, b), -1e9) + 0.01;
    // One buffer holds the heights, the marks, the summits and the curves of the day, because a scene may bind only a few.
    const parts = [l.height, packMarks(l), tops.data, dayTable()], map = new Uint32Array(parts.reduce((n, x) => n + x.length, 0)); let at = 0;
    for (const x of parts) { map.set(new Uint32Array(x.buffer, x.byteOffset, x.length), at); at += x.length; }
    const buffer = new Store(device, context.scope).constants('world map', map, GPUBufferUsage.STORAGE);
    const ground: TracedShape = {
      kind: 'traced', min: [-R, q.base, -R], max: [R, top, R], program: { id: land, wgsl: landWgsl(land, l, tops.first, top, q.base, wedge, tops.data.length) },
      storage: [{ name: 'map', type: 'u32', buffer }],
    };
    const water: TracedShape = { kind: 'traced', min: [-R, -l.options.seaDepth * 1.6, -R], max: [R, 0.001, R], program: { id: sea, wgsl: seaWgsl(sea, land, l, wedge) }, storage: [], a: [q.waves, 0, 0, 0] };
    const rock: Material = { name: 'land', baseColor: [0.3, 0.25, 0.2], metallic: 0, roughness: 0.9, coatRoughness: 0.16, finish: { program: { id: `${land}_look`, wgsl: landFinish(`${land}_look`) }, a: [q.grain * 0.3, 0, 0, 0], b: [q.glow, 0, 0, 0] } };
    const wet: Material = { name: 'sea', baseColor: [1, 1, 1], metallic: 0, roughness: 0.02, ior: 1.33, transmission: 1, absorption: [0.4, 0.068, 0.042], finish: { program: { id: `${sea}_look`, wgsl: seaFinish(`${sea}_look`) }, a: [0, q.turquoise, 0, 0] } };
    return { outputs: { scene: { kind: 'scene', lights: [], instances: [fixed('land', ground, rock, [xform()]), fixed('sea', water, wet, [xform()])] } } };
  },
});
