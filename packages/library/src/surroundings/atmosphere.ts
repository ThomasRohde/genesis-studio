import type { Vec3 } from '@genesis/sdk';

/**
 * Air of a planet of the size of the earth, in kilometres. It scatters blue light more than red (Rayleigh), white light at dust and
 * drops (Mie), and its ozone keeps the zenith blue after sunset. Numbers after Hillaire 2020 and Bruneton 2017. The way through an
 * exponential layer uses the approximation of the Chapman function by Schüler (GPU Pro 3).
 * The functions here and those in ATMOSPHERE_WGSL are the same, so the lamp of the sun has the colour of the sun in the picture.
 */
export const EARTH = 6360, EYE = 0.2;
const RAYLEIGH_TALL = 8, MIE_TALL = 1.2, TOP = 70, OZONE_AT = 25, OZONE_THICK = 15;
const MIE_OUT = 0.0044, MIE_ON = 0.004, OZONE: Vec3 = [0.00065, 0.00188, 0.000085];

export interface Air { readonly scatter: Vec3; /** 1 = the dust of a clear day. */ readonly dust: number; readonly tint: Vec3 }
/** `colour` is the colour of the sky at noon. The air scatters that light most, so a low sun takes the opposite colour. The dust of a sky that is not blue has its colour too. */
export const airOf = (colour: Vec3, haze: number): Air => {
  const most = Math.max(...colour, 1e-3), c = colour.map((x) => x / most), k = 0.0505 / (c[0] + c[1] + c[2]), own = Math.min(1, Math.max(0, 1.3 * Math.max(c[0] - 0.2, c[1] - 0.45, 1 - c[2])));
  return { scatter: [c[0] * k, c[1] * k, c[2] * k], dust: 0.35 + 22 * haze * haze, tint: c.map((x) => 1 + (x - 1) * own) as unknown as Vec3 };
};

function chapman(x: number, mu: number): number {
  const c = Math.sqrt(1.5707963 * x);
  if (mu >= 0) return c / ((c - 1) * mu + 1);
  const x0 = Math.sqrt(Math.max(0, 1 - mu * mu)) * x, c0 = Math.sqrt(1.5707963 * x0);
  return 2 * c0 * Math.exp(Math.min(x - x0, 60)) - c / ((c - 1) * -mu + 1);
}
/** Optical depth from a height to space, along a way whose cosine to the zenith is `mu`. */
export function depth(air: Air, h: number, mu: number): Vec3 {
  const r = RAYLEIGH_TALL * Math.exp(-h / RAYLEIGH_TALL) * chapman((EARTH + h) / RAYLEIGH_TALL, mu), m = air.dust * MIE_OUT * MIE_TALL * Math.exp(-h / MIE_TALL) * chapman((EARTH + h) / MIE_TALL, mu);
  const s = ((EARTH + Math.min(h, OZONE_AT)) / (EARTH + OZONE_AT)) ** 2 * (1 - mu * mu), o = OZONE_THICK * (mu >= 0 ? 1 : 2) / Math.sqrt(Math.max(1 - s, 0.005));
  return [0, 1, 2].map((i) => air.scatter[i] * r + m + OZONE[i] * o) as unknown as Vec3;
}
const through = (d: Vec3): Vec3 => d.map((x) => Math.exp(-x)) as unknown as Vec3;
/** What is left of the light of a sun at a height above the horizon, in radians. It sets with its whole disc. */
export function sunlight(air: Air, elevation: number): Vec3 {
  const t = through(depth(air, EYE, Math.sin(Math.max(elevation, 0.004)))), up = Math.min(1, Math.max(0, (elevation + 0.012) / 0.024));
  return t.map((x) => x * up) as unknown as Vec3;
}
const phases = (nu: number): [number, number] => { const g = 0.76, k = 1 + g * g - 2 * g * nu; return [0.0596831 * (1 + nu * nu), ((0.1193662 * (1 - g * g)) / (2 + g * g)) * ((1 + nu * nu) / (k * Math.sqrt(k)))]; };
/** Radiance of the sky for a sun of irradiance 1 above the air. `d` and `sun` are unit vectors, and `d` looks up or level. */
export function skylight(air: Air, d: Vec3, sun: Vec3, steps = 24): Vec3 {
  const r0 = EARTH + EYE, mu = Math.max(d[1], 0), nu = d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2], far = -r0 * mu + Math.sqrt(r0 * r0 * mu * mu + (TOP - EYE) * (2 * EARTH + TOP + EYE));
  const [pr, pm] = phases(nu), sum = [0, 0, 0], tau = [0, 0, 0];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) ** 2 * far, b = ((i + 1) / steps) ** 2 * far, t = (a + b) / 2, dt = b - a, up = EYE * (2 * EARTH + EYE) + 2 * r0 * mu * t + t * t, h = up / (Math.sqrt(EARTH * EARTH + up) + EARTH);
    const s = (r0 * sun[1] + t * nu) / (EARTH + h), light = depth(air, h, s), soft = depth(air, h, s * 0.92 + 0.08), dr = Math.exp(-h / RAYLEIGH_TALL), dm = air.dust * Math.exp(-h / MIE_TALL), oz = Math.max(0, 1 - Math.abs(h - OZONE_AT) / OZONE_THICK);
    for (let c = 0; c < 3; c++) {
      const out = air.scatter[c] * dr + MIE_OUT * dm + OZONE[c] * oz, T = Math.exp(-tau[c] - 0.5 * out * dt), many = 0.04 * Math.exp(-0.3 * soft[c]);
      sum[c] += T * dt * (air.scatter[c] * dr * (pr * Math.exp(-light[c]) + many) + MIE_ON * air.tint[c] * dm * (pm * Math.exp(-light[c]) + many)); tau[c] += out * dt;
    }
  }
  return sum as unknown as Vec3;
}

export const ATMOSPHERE_WGSL = (id: string): string => /* wgsl */ `
struct ${id}_Air { scatter: vec3f, dust: f32, tint: vec3f }
fn ${id}_chapman(x: f32, mu: f32) -> f32 {
  let c = sqrt(1.5707963 * x); if (mu >= 0.0) { return c / ((c - 1.0) * mu + 1.0); }
  let x0 = sqrt(max(0.0, 1.0 - mu * mu)) * x; return 2.0 * sqrt(1.5707963 * x0) * exp(min(x - x0, 60.0)) - c / (1.0 - (c - 1.0) * mu);
}
fn ${id}_depth(air: ${id}_Air, h: f32, mu: f32) -> vec3f {
  let r = 8.0 * exp(-h / 8.0) * ${id}_chapman((6360.0 + h) / 8.0, mu); let m = air.dust * 0.00528 * exp(-h / 1.2) * ${id}_chapman((6360.0 + h) / 1.2, mu);
  let q = (6360.0 + min(h, 25.0)) / 6385.0; let o = select(30.0, 15.0, mu >= 0.0) / sqrt(max(1.0 - q * q * (1.0 - mu * mu), 0.005));
  return air.scatter * r + m + vec3f(0.00065, 0.00188, 0.000085) * o;
}
fn ${id}_phase(nu: f32) -> vec2f { let k = 1.5776 - 1.52 * nu; return vec2f(0.0596831 * (1.0 + nu * nu), 0.0195592 * (1.0 + nu * nu) / (k * sqrt(k))); }
fn ${id}_air(air: ${id}_Air, d: vec3f, sun: vec3f, steps: i32) -> vec3f {
  let r0 = ${(EARTH + EYE).toFixed(2)}; let mu = max(d.y, 0.0); let nu = dot(d, sun); let far = -r0 * mu + sqrt(r0 * r0 * mu * mu + ${((TOP - EYE) * (2 * EARTH + TOP + EYE)).toFixed(1)});
  let ph = ${id}_phase(nu); var sum = vec3f(0.0); var tau = vec3f(0.0); let n = f32(steps);
  for (var i = 0; i < steps; i++) {
    let a = f32(i) / n; let b = f32(i + 1) / n; let ta = a * a * far; let tb = b * b * far; let t = 0.5 * (ta + tb); let dt = tb - ta;
    let up = ${(EYE * (2 * EARTH + EYE)).toFixed(3)} + 2.0 * r0 * mu * t + t * t; let h = up / (sqrt(${(EARTH * EARTH).toFixed(1)} + up) + 6360.0);
    let s = (r0 * sun.y + t * nu) / (6360.0 + h); let light = exp(-${id}_depth(air, h, s)); let many = 0.04 * exp(-0.3 * ${id}_depth(air, h, s * 0.92 + 0.08));
    let dr = air.scatter * exp(-h / 8.0); let dm = air.dust * exp(-h / 1.2); let out = dr + 0.0044 * dm + vec3f(0.00065, 0.00188, 0.000085) * max(0.0, 1.0 - abs(h - 25.0) / 15.0);
    sum += exp(-tau - 0.5 * out * dt) * dt * (dr * (ph.x * light + many) + 0.004 * air.tint * dm * (ph.y * light + many)); tau += out * dt;
  }
  return sum;
}`;
