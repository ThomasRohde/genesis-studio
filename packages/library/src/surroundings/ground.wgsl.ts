import type { SurfaceProgram } from '@genesis/sdk';
import { solidNoise } from '../surface/natural.ts';

/** All of them live in metres. a = [where the haze begins, where the land has dissolved, strength of the relief, size of the land: 1 for hills 5 m wide, less for wider ones], b = [second colour, _]. */
const finish = (id: string, body: string): SurfaceProgram => ({ id, wgsl: /* wgsl */ `${solidNoise(id)}
fn ${id}(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let q = (*s).p; let pixel = (*s).footprint; let far = length(q.xz); let flatness = (*s).n.y;
${body}
  let h = clamp((far - a.x) / (a.y - a.x), 0.0, 1.0); (*s).sky = 1.0 - (1.0 - h) * (1.0 - h) * (1.0 + 2.0 * h) * (1.0 - 0.35 * h);
}` });

export const SAND = finish('fin_ground_sand', /* wgsl */ `
  // Ripples of the wind, a hand apart. They split and join, and fade out on steep slopes.
  let w1 = fin_ground_sand_n(vec3f(q.x * 1.3, 2.0, q.z * 1.3)); let w2 = fin_ground_sand_n(vec3f(q.x * 4.1, 7.0, q.z * 2.0)); let patchy = fin_ground_sand_n(vec3f(q.x * 0.45, 5.0, q.z * 0.45)).w;
  let turn = (q.x + 0.32 * q.z + w1.w * 0.42 + w2.w * 0.085) * 6.2831853 / 0.105; let see = fin_ground_sand_see(0.075, pixel) * smoothstep(0.78, 0.93, flatness) * (0.25 + 0.75 * smoothstep(0.25, 0.6, patchy));
  let wave = sin(turn + 0.55 * sin(turn)); let slope = cos(turn + 0.55 * sin(turn)) * (1.0 + 0.55 * cos(turn));
  let grain = fin_ground_sand_n(q * 780.0); let coarse = fin_ground_sand_n(q * 210.0); let gs = fin_ground_sand_see(0.0016, pixel); let cs = fin_ground_sand_see(0.006, pixel); let cloud = fin_ground_sand_n(q * 0.9 * a.w + 11.0).w * 0.6 + fin_ground_sand_n(q * 3.7).w * 0.4;
  (*s).base = mix((*s).base, b.xyz, clamp(0.35 * cloud + 0.14 * (0.5 - 0.5 * wave) * see + 0.35 * (1.0 - flatness), 0.0, 1.0)) * (1.0 + (grain.w - 0.5) * 0.75 * gs + (coarse.w - 0.5) * 0.35 * cs);
  fin_ground_sand_tilt(s, (vec3f(1.0, 0.0, 0.32) * slope * 0.12 * see + grain.xyz * 0.30 * gs + coarse.xyz * 0.12 * cs) * a.z);`);

export const ROCK = finish('fin_ground_rock', /* wgsl */ `
  var g = vec3f(0.0); var v = 0.0; var w = 0.5; var f = 2.6 * a.w; let bent = q + 0.12 / a.w * fin_ground_rock_n(q * 1.7 * a.w).xyz;
  for (var i = 0; i < 16; i++) { if (f > 900.0) { break; } let see = fin_ground_rock_see(0.7 / f, pixel); if (see <= 0.0) { break; } let n = fin_ground_rock_n(bent * vec3f(1.0, 1.7, 1.0) * f + f32(i) * 13.0); let k = abs(n.w * 2.0 - 1.0); g += n.xyz * sign(n.w - 0.5) * w * see; v += (k - 0.5) * w * see; w *= select(0.62, 0.86, f < 1.3); f *= 2.13; }
  let bq = q * a.w; let bed = fin_ground_rock_n(vec3f(bq.x * 0.35, bq.y * 9.0 + 0.5 * fin_ground_rock_n(bq * 0.8).w, bq.z * 0.35)).w; let grain = fin_ground_rock_n(q * 420.0).w; let gs = fin_ground_rock_see(0.003, pixel);
  (*s).base = mix((*s).base, b.xyz, smoothstep(0.35, 0.75, bed + v * 0.4)) * (1.0 + v * 0.75) * (1.0 + (grain - 0.5) * 0.55 * gs);
  // Dust and old lichen settle where the stone lies level.
  let l = fin_ground_rock_n(q * 3.1 + 40.0).w * 0.65 + fin_ground_rock_n(q * 13.0).w * 0.35; let lichen = smoothstep(0.58, 0.70, l + 0.10 * v) * smoothstep(0.55, 0.9, flatness);
  (*s).base = mix((*s).base, vec3f(0.27, 0.265, 0.17) * (0.8 + 0.5 * grain * gs), lichen * 0.55); (*s).roughness = 0.82 + 0.12 * lichen;
  fin_ground_rock_tilt(s, g * 0.78 * a.z);`);

export const SNOW = finish('fin_ground_snow', /* wgsl */ `
  let w = fin_ground_snow_n(vec3f(q.x * 2.2, 1.0, q.z * 0.9)); let m = fin_ground_snow_n(vec3f(q.x * 9.0 + w.w * 2.0, 3.0, q.z * 4.0)); let fine = fin_ground_snow_n(q * 95.0); let grain = fin_ground_snow_n(q * 620.0);
  let ms = fin_ground_snow_see(0.09, pixel); let fs = fin_ground_snow_see(0.009, pixel); let gs = fin_ground_snow_see(0.0018, pixel);
  (*s).base = mix((*s).base, b.xyz, 0.5 * (1.0 - m.w) * ms + 0.25 * (1.0 - w.w)) * (1.0 + (grain.w - 0.5) * 0.07 * gs);
  fin_ground_snow_tilt(s, (vec3f(w.x * 0.06, 0.0, w.z * 0.03) + vec3f(m.x, 0.0, m.z * 0.45) * 0.10 * ms + fine.xyz * 0.10 * fs + grain.xyz * 0.16 * gs) * a.z);
  // Here and there one flat crystal lies like a small mirror. It is lost in the mean when it is much smaller than a pixel.
  let c = vec3i(floor(q * 420.0)); let pick = fin_ground_snow_h(c); let glint = step(0.988, pick) * fin_ground_snow_see(0.006, pixel);
  if (glint > 0.0) { let t = vec3f(fin_ground_snow_h(c + 31), fin_ground_snow_h(c + 57), fin_ground_snow_h(c + 83)) - 0.5; (*s).shade_n = normalize((*s).shade_n + t * 0.9); (*s).roughness = mix((*s).roughness, 0.16, glint); }`);

export const MEADOW = finish('fin_ground_meadow', /* wgsl */ `
  let big = fin_ground_meadow_n(vec3f(q.x * 0.33, 2.0, q.z * 0.33)).w; let mid = fin_ground_meadow_n(vec3f(q.x * 1.9, 4.0, q.z * 1.9)); let tuft = fin_ground_meadow_n(vec3f(q.x * 11.0, 6.0, q.z * 11.0)); let blade = fin_ground_meadow_n(vec3f(q.x * 85.0, 8.0, q.z * 30.0));
  let ts = fin_ground_meadow_see(0.07, pixel); let bs = fin_ground_meadow_see(0.012, pixel);
  (*s).base = mix((*s).base, b.xyz, clamp(0.9 * big * mid.w + 0.35 * (tuft.w - 0.35) * ts, 0.0, 1.0)) * (1.0 + (tuft.w - 0.5) * 0.9 * ts + (blade.w - 0.5) * 0.8 * bs);
  // Near the middle earth shows between the blades. Further away the finish itself is the grass.
  (*s).base = mix(vec3f(0.050, 0.037, 0.020) * (0.6 + 0.8 * blade.w), (*s).base, 0.35 + 0.65 * smoothstep(1.5, 9.0, far));
  fin_ground_meadow_tilt(s, (vec3f(mid.x, 0.0, mid.z) * 0.10 + vec3f(tuft.x, 0.0, tuft.z) * 0.28 * ts + vec3f(blade.x, 0.0, blade.z) * 0.22 * bs) * a.z);`);

export const SHEET = finish('fin_ground_paper', /* wgsl */ `
  let mm = q * 1000.0; var g = vec3f(0.0); var v = 0.0;
  for (var i = 0; i < 3; i++) { let t = f32(i) * 1.13 + 0.3; let c = cos(t); let k = sin(t); let u = vec3f(mm.x * c + mm.z * k, mm.y, mm.z * c - mm.x * k); let n = fin_ground_paper_n(u * vec3f(0.55, 3.2, 3.2) + f32(i) * 17.0); let d = n.xyz * vec3f(0.55, 3.2, 3.2); g += vec3f(d.x * c - d.z * k, d.y, d.x * k + d.z * c); v += n.w / 3.0; }
  let see = fin_ground_paper_see(0.35, pixel * 1000.0); let tooth = fin_ground_paper_n(mm * 1.1); let cloud = fin_ground_paper_n(mm * 0.012).w * 0.5 + fin_ground_paper_n(mm * 0.05 + 8.0).w * 0.5;
  (*s).base = mix((*s).base, b.xyz, cloud * 0.5) * (1.0 + (v - 0.5) * 0.10 * see);
  fin_ground_paper_tilt(s, (g * 0.013 * see + tooth.xyz * 0.05 * fin_ground_paper_see(0.9, pixel * 1000.0)) * a.z);`);
