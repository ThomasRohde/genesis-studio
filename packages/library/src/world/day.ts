import { mix, smoothstep, type Vec3 } from '@genesis/sdk';

/**
 * One day of the small world, 24 seconds long and the same every day. Light, lava, weather and lightning all read their
 * moments from here, so that a cause always comes before its effect. All functions repeat with the period of the day.
 */
export const DAY = 24;
/** The eruption begins, and the vent runs dry. */
export const ERUPTION = 5.2, SPENT = 14.4;
/** Way of the lava per second, in the units of `Land.lava`. */
export const LAVA_SPEED = 7;
/** Rain begins to fall, and the last of it. */
export const RAIN = 12.6, DRY = 20.6;

export const smooth = smoothstep;
export const wrapDay = (t: number): number => ((t % DAY) + DAY) % DAY;

const ELEVATION: readonly (readonly [number, number])[] = [[0, 36], [4, 50], [8, 17], [9.6, 7], [11.4, 2.2], [12.6, -8], [14.8, -34], [17.5, -13], [18.8, 0], [21, 31], [24, 36]];
/** Hermite curve through the keys, with slopes taken from the neighbours across midnight. */
const elevation = (time: number): number => {
  const t = wrapDay(time), k = ELEVATION, n = k.length - 1; let i = 0;
  while (i < n - 1 && t >= k[i + 1][0]) i++;
  const at = (j: number): readonly [number, number] => (j < 0 ? [k[n + j][0] - DAY, k[n + j][1]] : j > n ? [k[j - n][0] + DAY, k[j - n][1]] : k[j]);
  const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2), h = c[0] - b[0], u = (t - b[0]) / h;
  const mb = ((c[1] - a[1]) / (c[0] - a[0])) * h, mc = ((d[1] - b[1]) / (d[0] - b[0])) * h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b[1] + (u3 - 2 * u2 + u) * mb + (3 * u2 - 2 * u3) * c[1] + (u3 - u2) * mc;
};
const NOON = 48;
const RAD = Math.PI / 180;
const towards = (az: number, el: number): Vec3 => [Math.cos(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.sin(az * RAD) * Math.cos(el * RAD)];
/** Unit vector to the sun. */
export const sunDirection = (t: number): Vec3 => towards(NOON + (360 / DAY) * wrapDay(t), elevation(t));
export const MOON: Vec3 = towards(118, 38);

/** Colour of the sun behind the air of the small world, 1 = overhead. It sets a little below the edge of the disc. */
export function sunColour(t: number): Vec3 {
  const s = Math.sin(elevation(t) * RAD), way = 1 / (Math.max(s, 0) + 0.075), up = smoothstep(-0.075, 0.045, s);
  return [0.045, 0.135, 0.33].map((k) => Math.exp(-k * (way - 1)) * up) as unknown as Vec3;
}
/** 0 by day … 1 by night. */
export const night = (t: number): number => 1 - smoothstep(-0.2, 0.06, Math.sin(elevation(t) * RAD));

/** Pressure in the magma chamber, 0 … 1. */
export function pressure(time: number): number {
  const t = wrapDay(time);
  if (t < ERUPTION) return mix(0.35, 1, smoothstep(0, ERUPTION, t) ** 1.4);
  if (t < SPENT) return mix(1, 0.8, (t - ERUPTION) / (SPENT - ERUPTION));
  return mix(0.8, 0.35, smoothstep(SPENT, 22.5, t));
}
/** Height of the melt in the conduit as a fraction of the way from the chamber to the rim. */
export function filling(time: number): number {
  const t = wrapDay(time);
  return t < ERUPTION ? mix(0.12, 1, smoothstep(0.4, ERUPTION, t) ** 1.25) : t < SPENT ? 1 : mix(1, 0.12, smoothstep(SPENT, 22.8, t));
}
/** Strength of the jet from the crater. It starts with a blast and pulses. */
export function eruption(time: number): number {
  const t = wrapDay(time); if (t < ERUPTION || t > SPENT) return 0;
  const s = t - ERUPTION;
  return smoothstep(0, 0.18, s) * (1 + 0.9 * Math.exp(-s / 0.7)) * (0.82 + 0.18 * Math.sin(s * 9.2) * Math.sin(s * 4.1 + 1)) * (1 - smoothstep(SPENT - 3.4, SPENT, t));
}
export const raining = (time: number): number => { const t = wrapDay(time); return smoothstep(RAIN, RAIN + 1.6, t) * (1 - smoothstep(DRY - 3.2, DRY, t)); };
/** Water on the ground, which runs off after the rain. */
export const wetness = (time: number): number => { const t = wrapDay(time); return smoothstep(RAIN + 0.2, RAIN + 2, t) * (1 - smoothstep(DRY - 0.5, 23.6, t)); };

export interface Strike { readonly at: number; readonly x: number; readonly z: number; readonly top: number; readonly power: number; /** Inside the cloud, without a bolt to the ground. */ readonly hidden: boolean }
/** Volcanic lightning. No two strikes come closer than 0.36 s, so the picture never flashes more than three times a second. */
export const STRIKES: readonly Strike[] = [
  { at: 9.0, x: 5, z: -3, top: 47, power: 0.15, hidden: true }, { at: 11.15, x: -9, z: -7, top: 52, power: 0.22, hidden: true },
  { at: 12.55, x: 10, z: 4, top: 50, power: 0.3, hidden: true }, { at: 13.55, x: -30, z: -26, top: 46, power: 1, hidden: false }, { at: 14.05, x: 12, z: -18, top: 54, power: 0.7, hidden: true },
  { at: 14.85, x: 42, z: -22, top: 47, power: 1.15, hidden: false }, { at: 15.6, x: -8, z: -30, top: 50, power: 0.8, hidden: true }, { at: 16.05, x: -46, z: -14, top: 45, power: 1.4, hidden: false },
  { at: 17.05, x: 46, z: -4, top: 48, power: 1.6, hidden: false }, { at: 17.6, x: 34, z: -14, top: 44, power: 0.8, hidden: false },
];
/** Light of one strike: a hard flash, one weaker return stroke, and an afterglow. */
export function flash(s: Strike, time: number): number {
  const t = wrapDay(time) - s.at; if (t < 0 || t > 0.6) return 0;
  return s.power * (Math.exp(-t / 0.055) + (t > 0.1 ? 0.45 * Math.exp(-(t - 0.1) / 0.09) : 0));
}

const f = (x: number): string => (Number.isInteger(x) ? `${x}.0` : x.toPrecision(7).replace(/e([+-]\d+)$/, 'e$1'));
/** Rows of the table that carries these curves to ray programs: colour of the sun and night, pressure, filling, wetness and rain, direction of the sun. */
const ROWS = 96;
export function dayTable(): Float32Array<ArrayBuffer> {
  const out = new Float32Array((ROWS + 1) * 12);
  for (let i = 0; i <= ROWS; i++) { const t = (i / ROWS) * DAY; out.set([...sunColour(t), night(t), pressure(t), filling(t), wetness(t), raining(t), ...sunDirection(t), 0], i * 12); }
  return out;
}
/** Reads the table, with straight lines between its rows. It lies in the u32 buffer `store`, from element `first` on. */
export const dayWgsl = (id: string, store: string, first: number): string => /* wgsl */ `
fn ${id}_clock(time: f32) -> f32 { return fract(time / ${f(DAY)}) * ${f(DAY)}; }
fn ${id}_row(time: f32, column: u32) -> vec4f {
  let q = ${id}_clock(time) * ${f(ROWS / DAY)}; let i = min(u32(q), ${ROWS - 1}u); let k = ${first}u + i * 12u + column;
  return mix(vec4f(bitcast<f32>(${store}[k]), bitcast<f32>(${store}[k + 1u]), bitcast<f32>(${store}[k + 2u]), bitcast<f32>(${store}[k + 3u])), vec4f(bitcast<f32>(${store}[k + 12u]), bitcast<f32>(${store}[k + 13u]), bitcast<f32>(${store}[k + 14u]), bitcast<f32>(${store}[k + 15u])), q - f32(i));
}
fn ${id}_day(time: f32) -> vec4f { return ${id}_row(time, 0u); }
fn ${id}_deed(time: f32) -> vec4f { return ${id}_row(time, 4u); }
fn ${id}_sun(time: f32) -> vec3f { return normalize(${id}_row(time, 8u).xyz); }`;
/** Number for WGSL. */
export const num = f;

/** Gradient-free value noise in three dimensions, −1 … 1, and octaves of it. */
export const noiseWgsl = (id: string): string => /* wgsl */ `
fn ${id}_hash(p: vec3i) -> f32 {
  var h = (u32(p.x) * 0x27d4eb2du) ^ (u32(p.y) * 0x165667b1u) ^ (u32(p.z) * 0x9e3779b9u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu; h = (h ^ (h >> 13u)) * 0xc2b2ae35u; return f32((h ^ (h >> 16u)) >> 8u) * 1.1920929e-7 - 1.0;
}
fn ${id}_noise(p: vec3f) -> f32 {
  let i = vec3i(floor(p)); let f = fract(p); let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = mix(mix(${id}_hash(i), ${id}_hash(i + vec3i(1, 0, 0)), u.x), mix(${id}_hash(i + vec3i(0, 1, 0)), ${id}_hash(i + vec3i(1, 1, 0)), u.x), u.y);
  let b = mix(mix(${id}_hash(i + vec3i(0, 0, 1)), ${id}_hash(i + vec3i(1, 0, 1)), u.x), mix(${id}_hash(i + vec3i(0, 1, 1)), ${id}_hash(i + vec3i(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
fn ${id}_turn(p: vec3f) -> vec3f { return vec3f(0.36 * p.x + 0.48 * p.y - 0.8 * p.z, -0.8 * p.x + 0.6 * p.y, 0.48 * p.x + 0.64 * p.y + 0.6 * p.z); }
fn ${id}_fbm(p: vec3f, octaves: i32) -> f32 {
  var q = p; var s = 0.0; var a = 0.55; for (var i = 0; i < octaves; i++) { s += a * ${id}_noise(q); q = ${id}_turn(q) * 2.03 + 17.3; a *= 0.5; } return s;
}`;
