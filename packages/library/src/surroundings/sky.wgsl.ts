import type { Vec3 } from '@genesis/sdk';
import { noiseWgsl, num as f } from '../world/day.ts';
import { ATMOSPHERE_WGSL } from './atmosphere.ts';

/** What stays the same while somebody drags the sun or the clouds. A change makes a new shader. */
export interface SkyLook {
  readonly sunSize: number; readonly ground: Vec3; readonly offset: readonly [number, number]; readonly moonSize: number;
  /** Direction, colour and strength of a second sun, or null. */
  readonly second: { readonly dir: Vec3; readonly light: Vec3; readonly size: number } | null;
}
/** Three numbers from 0 to 1 in one, with 8 bits each. A 32-bit float holds 24 bits exactly. */
export const pack3 = (x: number, y: number, z: number): number => { const b = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255); return b(x) * 65536 + b(y) * 256 + b(z); };
/** Way of the clouds in one loop in kilometres, up to 100 in steps of 0.05, and how much of the loop has gone. */
export const packDrift = (way: number, phase: number): number => Math.round(Math.min(100, way) * 20) + Math.min(0.9995, phase);
export const packAngles = (elevation: number, azimuth: number): number => Math.round((Math.min(90, Math.max(-90, elevation)) + 90) / 180 * 4095) * 4096 + Math.round((((azimuth % 360) + 360) % 360) / 360 * 4095);

const v3 = (v: Vec3): string => `vec3f(${v.map((x) => f(x)).join(', ')})`;
/** Clouds are marched through a layer above the eye. Lengths are kilometres. */
export const skyWgsl = (o: SkyLook): string => /* wgsl */ `${noiseWgsl('sky')}${ATMOSPHERE_WGSL('sky')}
struct sky_Now { air: sky_Air, sun: vec3f, light: vec3f, night: f32, gain: f32, haze: f32, clouds: f32, storm: f32, way: f32, phase: f32, stars: f32, wisps: f32, moon: f32, moon_dir: vec3f }
fn sky_parts(x: f32) -> vec3f { let u = u32(x); return vec3f(vec3u(u >> 16u, (u >> 8u) & 255u, u & 255u)) / 255.0; }
fn sky_towards(el: f32, az: f32) -> vec3f { return vec3f(cos(az) * cos(el), sin(el), -sin(az) * cos(el)); }
fn sky_now(a: vec4f, b: vec4f) -> sky_Now {
  let weather = sky_parts(b.x); let far = sky_parts(b.y); let tint = sky_parts(b.w); let m = u32(b.z); var s: sky_Now;
  s.haze = weather.x; s.clouds = weather.y; s.storm = weather.z; s.stars = far.x; s.wisps = far.y; s.moon = far.z * 2.0;
  let own = clamp(1.3 * max(max(tint.x - 0.2, tint.y - 0.45), 1.0 - tint.z), 0.0, 1.0);
  s.air = sky_Air(tint * (0.0505 / max(tint.x + tint.y + tint.z, 0.001)), 0.35 + 22.0 * s.haze * s.haze, mix(vec3f(1.0), tint, own));
  s.sun = sky_towards(a.x, a.y); s.gain = a.z; s.way = floor(a.w) / 20.0; s.phase = fract(a.w) / 0.9995;
  s.night = smoothstep(-0.05, -0.2, s.sun.y); s.moon_dir = sky_towards((f32(m >> 12u) / 4095.0 - 0.5) * 3.14159265, f32(m & 4095u) / 4095.0 * 6.2831853);
  s.light = s.gain * smoothstep(-0.06, 0.01, s.sun.y) * exp(-sky_depth(s.air, 1.8, max(s.sun.y, -0.02)));
  return s;
}
fn sky_clear(s: sky_Now, d: vec3f, steps: i32) -> vec3f {
  // After sunset the way of the light through the ozone is long, which takes the green and leaves blue above and rose below.
  let late = smoothstep(0.03, -0.06, s.sun.y); var c = s.gain * sky_air(s.air, d, s.sun, steps) * mix(vec3f(1.0), vec3f(1.12, 0.78, 1.3), late);${o.second ? `
  c += s.gain * ${v3(o.second.light)} * sky_air(s.air, d, ${v3(o.second.dir)}, steps);` : ''}
  // One wavelength per colour makes the far end of a clear sky greener than it is.
  c *= mix(vec3f(1.0), vec3f(1.05, 0.93, 1.1), pow(1.0 - clamp(d.y, 0.0, 1.0), 7.0));
  // Air glows a little at night, and more where the moon stands.
  let up = max(d.y, 0.0); let near = max(dot(d, s.moon_dir), 0.0);
  c += s.night * mix(vec3f(0.016, 0.024, 0.041), vec3f(0.0042, 0.0085, 0.022), sqrt(up)) * (0.6 + 0.9 * s.moon) + s.night * s.moon * vec3f(0.014, 0.019, 0.03) * (pow(near, 6.0) + (1.0 + 4.0 * s.haze) * pow(near, 60.0));
  return mix(c, vec3f(dot(c, vec3f(0.25, 0.5, 0.25))) * vec3f(0.5, 0.6, 0.66), 0.8 * s.storm);
}
fn sky_fluff(p: vec3f, way: f32, phase: f32, octaves: i32) -> f32 {
  if (way == 0.0) { return sky_fbm(p, octaves); }
  // Two copies that drift, one fading out while the other fades in. So the loop closes at every speed.
  return (sky_fbm(p - vec3f(phase * way, 0.0, 0.0), octaves) * (1.0 - phase) + sky_fbm(p - vec3f((phase - 1.0) * way, 0.0, 0.0), octaves) * phase) / sqrt(phase * phase + (1.0 - phase) * (1.0 - phase));
}
struct sky_Layer { low: f32, tall: f32, cover: f32, scale: f32 }
fn sky_layer(s: sky_Now) -> sky_Layer { return sky_Layer(mix(1.5, 1.0, s.storm), mix(1.9, 3.2, s.storm), mix(-1.05, 0.72, s.clouds) + 0.12 * s.storm, 1.0); }
fn sky_density(s: sky_Now, l: sky_Layer, p: vec3f, octaves: i32) -> vec2f {
  var h = (p.y - l.low) / l.tall; if (h <= 0.0 || h >= 1.0) { return vec2f(0.0, -9.0); }
  // The belly of a storm hangs down in heavy folds.
  if (s.storm > 0.0) { h -= 0.13 * s.storm * (1.0 + sky_fluff(vec3f(p.x * 0.42, 9.0, p.z * 0.42), s.way * 0.42, s.phase, 3) * 1.6); if (h <= 0.0) { return vec2f(0.0); } }
  let q = p + vec3f(${f(o.offset[0])}, 0.0, ${f(o.offset[1])});
  let wide = l.cover + 1.5 * sky_fluff(vec3f(q.x, 0.0, q.z) * 0.21 + 3.7, s.way * 0.21, s.phase, 2) - 1.15 * h * sqrt(h);
  if (wide < -0.62) { return vec2f(0.0, -9.0); }
  let fine = sky_fluff(q * vec3f(0.85, 1.05, 0.85), s.way * 0.85, s.phase, octaves);
  let v = (wide + 1.25 * fine) * 1.9; return vec2f(clamp(v, 0.0, 1.0) * smoothstep(0.0, 0.09, h), v);
}
/** Light and what is left of the sky behind. */
fn sky_clouds(s: sky_Now, d: vec3f, behind: vec3f) -> vec4f {
  let l = sky_layer(s); if (d.y < 0.012 || (s.clouds < 0.004 && s.storm < 0.004)) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let r = 6360.0; let b = r * d.y; let t0 = sqrt(b * b + 2.0 * r * l.low) - b; let t1 = min(sqrt(b * b + 2.0 * r * (l.low + l.tall)) - b, t0 + 16.0); if (t0 > 90.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let by_moon = s.night > 0.5; let to = select(s.sun, s.moon_dir, by_moon); let c = dot(d, to);
  var light = select(s.light, vec3f(0.5, 0.66, 1.0) * 0.3 * s.moon * (s.night * 2.0 - 1.0), by_moon) ; light = mix(light, vec3f(dot(light, vec3f(0.3, 0.5, 0.2))) * vec3f(0.34, 0.39, 0.42), s.storm);
  let blue = sky_clear(s, normalize(vec3f(-to.x * 0.4, 0.8, -to.z * 0.4)), 4); let level = 1.0 - 0.5 * s.storm;
  // Long steps through clear air, and short ones in and near a cloud.
  let far = (t1 - t0) / 16.0; var t = t0; var dt = 0.0; let j = fract(sin(dot(d, vec3f(12.9898, 78.233, 37.719)) * 917.0) * 43758.5453);
  var through = 1.0; var sum = vec3f(0.0); var way = 0.0;
  t += j * far * 0.3; var cell = vec2f(0.0, -9.0);
  for (var i = 0; i < 56; i++) {
    dt = far * select(1.0, 0.3, cell.y > -0.7); t += dt; if (t > t1) { break; }
    var p = d * t; p.y += (t * t - p.y * p.y) / (2.0 * r); let before = cell.y; cell = sky_density(s, l, p, 5);
    if (before < -0.7 && cell.y > 0.0) { t -= dt * 0.7; cell = vec2f(0.0, -0.5); continue; }
    let k = cell.x; if (k <= 0.0) { continue; }
    let sigma = 9.0 * k; var tau = 0.0; var g = 0.09;
    for (var q = 0; q < 4; q++) { p += to * g; tau += sky_density(s, l, p, 2 - q / 2).x * g * 9.0; g *= 1.9; }
    let h = clamp((d.y * t - l.low) / l.tall, 0.0, 1.0);
    // Light that was scattered many times: each further order is weaker, reaches deeper and knows less of its direction.
    var direct = 0.0; var w = 1.0; var e = 1.0; var g2 = 0.72;
    for (var q = 0; q < 3; q++) { let v = 1.0 + g2 * g2 - 2.0 * g2 * c; direct += w * exp(-tau * e) * (0.8 * (1.0 - g2 * g2) / (v * sqrt(v)) + 0.2) * 0.0795775; w *= 0.62; e *= 0.28; g2 *= 0.45; }
    let glow = light * direct * 3.4 * (1.0 - 0.55 * exp(-tau - sigma * 0.12)) + blue * (mix(0.3, 0.1, s.storm) + 0.9 * h + mix(0.5, 1.9, s.storm) * smoothstep(mix(1.6, 2.6, s.storm), 0.0, cell.y)) * level;
    let left = exp(-sigma * dt); sum += through * (1.0 - left) * glow; way += through * (1.0 - left) * t; through *= left;
    if (through < 0.012) { through = 0.0; break; }
  }
  // Far clouds sink into the air.
  let a = 1.0 - through; let clear = exp(-way / max(a, 1e-4) * (0.01 + 0.055 * s.haze)) * smoothstep(0.012, 0.05, d.y);
  return vec4f(sum * clear, 1.0 - a * clear);
}
fn sky_level(s: sky_Now, d: vec3f, sky: vec3f) -> vec3f {
  if (d.y >= 0.0) { return sky; }
  let up = sky_clear(s, vec3f(0.0, 1.0, 0.0), 4); let lit = ${v3(o.ground)} * (s.light * max(s.sun.y, 0.0) * 0.318 * (1.0 - 0.8 * max(s.storm, s.clouds * s.clouds)) + up * 1.6 + s.night * (s.moon * vec3f(0.03, 0.045, 0.07) + vec3f(0.03, 0.045, 0.08)));
  return mix(lit, sky, exp(d.y * 30.0 / (1.0 + 8.0 * s.haze)));
}
fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let s = sky_now(a, b); var c = sky_clear(s, d, 12); if (d.y < 0.0) { return sky_level(s, d, c); }
  var far = vec3f(0.0);
  if (s.night * s.stars > 0.0) {
    let e = normalize(d + vec3f(0.0, 0.0001, 0.0)); let band = dot(e, normalize(vec3f(0.787, -0.517, -0.1925))); let milk = exp(-band * band * 14.0); let dust = sky_fbm(e * 4.5 + 9.0, 5);
    let lane = 1.0 - 0.85 * exp(-pow((band + 0.16 * sky_fbm(e * 2.6 + 3.0, 4)) / 0.055, 2.0)) * smoothstep(-0.3, 0.2, dust);
    far += (vec3f(0.044, 0.05, 0.072) * smoothstep(-0.5, 0.7, dust) + vec3f(0.05, 0.042, 0.04) * milk * milk * smoothstep(-0.2, 0.7, dust)) * milk * lane;
    for (var k = 0; k < 2; k++) {
      let q = e * (150.0 + 170.0 * f32(k)) + 7.0 * f32(k); let i = vec3i(floor(q)); let h = sky_hash(i) * 0.5 + 0.5;
      if (h > 0.95 - 0.11 * milk) { let u = vec3f(sky_hash(i + 71), sky_hash(i + 137), sky_hash(i + 211)); let r = length(fract(q) - 0.5 - 0.22 * u); let m = pow(sky_hash(i + 313) * 0.5 + 0.5, 7.0);
        far += smoothstep(0.24, 0.02, r) * (0.05 + 2.6 * m) * mix(vec3f(1.0, 0.8, 0.62), vec3f(0.68, 0.82, 1.0), u.x * 0.5 + 0.5); }
    }
    far *= s.night * s.stars * (1.0 - s.haze) * smoothstep(0.0, 0.16, d.y);
  }
  if (s.moon > 0.0) {
    let size = ${f(Math.max(o.moonSize, 0.01) * Math.PI / 360)}; let side = normalize(cross(vec3f(0.0, 1.0, 0.001), s.moon_dir)); let top = cross(s.moon_dir, side); let q = vec2f(dot(d, side), dot(d, top)) / size; let r = length(q);
    if (r < 1.0 && dot(d, s.moon_dir) > 0.0) {
      let n = vec3f(q, sqrt(1.0 - r * r)); let seas = smoothstep(-0.12, 0.3, sky_fbm(n * 1.7 + 4.0, 4)); let rough = sky_fbm(n * 7.0, 4);
      let face = (0.62 + 0.38 * smoothstep(-0.1, 0.5, dot(n, vec3f(0.55, 0.35, 0.76)))) * mix(1.0, 0.5, seas) * (1.0 + 0.35 * rough);
      far = mix(far, vec3f(1.0, 0.96, 0.88) * face * mix(0.12, 0.85, s.night) * min(s.moon, 1.5), smoothstep(1.0, 0.97, r)) * exp(-sky_depth(s.air, 0.2, s.moon_dir.y) * 0.7);
    }
  }
  { let r = acos(clamp(dot(d, s.sun), -1.0, 1.0)) / ${f(o.sunSize * Math.PI / 360)}; if (r < 1.0) { far += s.light * 90.0 * smoothstep(1.0, 0.93, r) * (0.45 + 0.55 * sqrt(max(0.0, 1.0 - r * r))); } }${o.second ? `
  { let r = acos(clamp(dot(d, ${v3(o.second.dir)}), -1.0, 1.0)) / ${f(o.second.size * Math.PI / 360)}; if (r < 1.0) { far += s.gain * ${v3(o.second.light)} * exp(-sky_depth(s.air, 0.2, ${f(o.second.dir[1])})) * 90.0 * smoothstep(1.0, 0.93, r) * (0.45 + 0.55 * sqrt(max(0.0, 1.0 - r * r))); } }` : ''}
  if (s.wisps > 0.0 && d.y > 0.01) {
    // Ice, high above everything else, drawn out by the wind.
    let t = 9.0 / (d.y + 0.05); let q = vec3f(d.x * t * 0.05 + ${f(o.offset[0])}, 1.0, d.z * t * 0.13 + ${f(o.offset[1])}); let bend = sky_fluff(q * 0.7, s.way * 0.02, s.phase, 3); let thread = sky_fluff(vec3f(q.x * 0.8, 5.0 + bend, q.z * 2.2 + 2.6 * bend), s.way * 0.02, s.phase, 5);
    let k = s.wisps * smoothstep(0.0, 0.75, thread + 0.9 * bend + 0.12) * smoothstep(0.02, 0.22, d.y) * 0.75; let v = max(dot(d, s.sun), 0.0);
    c = mix(c, s.light * (0.10 + 0.5 * pow(v, 24.0)) + c * 1.1, k * (1.0 - s.night)); far *= 1.0 - 0.7 * k;
  }
  let cloud = sky_clouds(s, d, c);
  return (c + far) * cloud.w + cloud.rgb;
}
fn environment_soft(d: vec3f, a: vec4f, b: vec4f) -> vec3f {
  let s = sky_now(a, b); let c = sky_clear(s, d, 6); if (d.y < 0.0) { return sky_level(s, d, c); }
  let cover = smoothstep(0.1, 0.95, s.clouds + 0.5 * s.storm) * smoothstep(0.0, 0.12, d.y); let v = max(dot(d, s.sun), 0.0);
  let grey = s.light * mix(0.13 + 0.2 * v * v * v, 0.05, s.storm) + sky_clear(s, vec3f(0.0, 1.0, 0.0), 4) * 0.8 * (1.0 - 0.45 * s.storm) + s.night * s.moon * vec3f(0.016, 0.022, 0.034);
  // At night things catch a little more light than the dark sky would give them, or nobody could see them.
  return mix(c, grey, cover) + s.night * vec3f(0.016, 0.024, 0.042);
}`;
