/** Small, allocation-conscious math kernel. Right-handed, Y-up. Angles in radians. */
export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** Object→world affine transform: three rows of [x y z t], matching three `vec4f` in WGSL. */
export type Affine = Float32Array | number[];

export const TAU = Math.PI * 2;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
export const saturate = (x: number): number => clamp(x, 0, 1);
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = saturate((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Positive modulo. */
export const mod = (x: number, m: number): number => ((x % m) + m) % m;

export const identity = (): Float32Array => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);

/** out = a ∘ b (apply b first). `out` may alias neither input. */
export function multiplyAffine(a: Affine, b: Affine, out: Affine, o = 0, ao = 0, bo = 0): void {
  for (let r = 0; r < 3; r++) {
    const a0 = a[ao + r * 4];
    const a1 = a[ao + r * 4 + 1];
    const a2 = a[ao + r * 4 + 2];
    out[o + r * 4] = a0 * b[bo] + a1 * b[bo + 4] + a2 * b[bo + 8];
    out[o + r * 4 + 1] = a0 * b[bo + 1] + a1 * b[bo + 5] + a2 * b[bo + 9];
    out[o + r * 4 + 2] = a0 * b[bo + 2] + a1 * b[bo + 6] + a2 * b[bo + 10];
    out[o + r * 4 + 3] = a0 * b[bo + 3] + a1 * b[bo + 7] + a2 * b[bo + 11] + a[ao + r * 4 + 3];
  }
}

export function invertAffine(m: Affine, out: Affine, mo = 0, o = 0): void {
  const a = m[mo], b = m[mo + 1], c = m[mo + 2], tx = m[mo + 3];
  const d = m[mo + 4], e = m[mo + 5], f = m[mo + 6], ty = m[mo + 7];
  const g = m[mo + 8], h = m[mo + 9], i = m[mo + 10], tz = m[mo + 11];
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  const inv = 1 / (a * A + b * B + c * C);
  const r00 = A * inv, r01 = (c * h - b * i) * inv, r02 = (b * f - c * e) * inv;
  const r10 = B * inv, r11 = (a * i - c * g) * inv, r12 = (c * d - a * f) * inv;
  const r20 = C * inv, r21 = (b * g - a * h) * inv, r22 = (a * e - b * d) * inv;
  out[o] = r00; out[o + 1] = r01; out[o + 2] = r02; out[o + 3] = -(r00 * tx + r01 * ty + r02 * tz);
  out[o + 4] = r10; out[o + 5] = r11; out[o + 6] = r12; out[o + 7] = -(r10 * tx + r11 * ty + r12 * tz);
  out[o + 8] = r20; out[o + 9] = r21; out[o + 10] = r22; out[o + 11] = -(r20 * tx + r21 * ty + r22 * tz);
}

export const transformPoint = (m: Affine, p: Vec3): Vec3 => [
  m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
  m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
  m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
];

/**
 * Chainable affine builder. Each call post-multiplies, so it reads outermost → innermost. Works in place, because
 * thousands of these run for every sample of the shutter.
 */
export class Xform {
  readonly m = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  /** Rotates two basis columns: a' = a·c + b·s, b' = b·c − a·s. */
  private turn(a: number, b: number, angle: number): this {
    const c = Math.cos(angle), s = Math.sin(angle), m = this.m;
    for (let r = 0; r < 12; r += 4) { const x = m[r + a], y = m[r + b]; m[r + a] = x * c + y * s; m[r + b] = y * c - x * s; }
    return this;
  }
  translate(x: number, y: number, z: number): this {
    const m = this.m;
    for (let r = 0; r < 12; r += 4) m[r + 3] += m[r] * x + m[r + 1] * y + m[r + 2] * z;
    return this;
  }
  scale(x: number, y = x, z = x): this {
    const m = this.m;
    for (let r = 0; r < 12; r += 4) { m[r] *= x; m[r + 1] *= y; m[r + 2] *= z; }
    return this;
  }
  rotateX(a: number): this { return this.turn(1, 2, a); }
  rotateY(a: number): this { return this.turn(2, 0, a); }
  rotateZ(a: number): this { return this.turn(0, 1, a); }
  rotateAxis(axis: Vec3, a: number): this {
    const [x, y, z] = normalize(axis);
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    return this.matrix([
      t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0,
      t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0,
      t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0,
    ]);
  }
  matrix(b: Affine): this {
    const r = new Array<number>(12);
    multiplyAffine(Array.from(this.m), b, r);
    this.m.set(r);
    return this;
  }
  write(out: Affine, o = 0): void {
    for (let i = 0; i < 12; i++) out[o + i] = this.m[i];
  }
}
export const xform = (): Xform => new Xform();
