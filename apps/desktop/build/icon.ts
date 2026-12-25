import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { encodePng } from '../../../packages/agent/src/png.ts';

/** The icon of the program, made by code like everything else here: a glass-blue ball in a ring of brass, on a dark plate. */
type V = readonly [number, number, number];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; }, mix = (a: number, b: number, t: number): number => a + (b - a) * t, step = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TILT = 0.42, TURN = -0.5;
/** Distance to the ball and to the ring. */
function shape([x, y, z]: V): readonly [number, number] {
  const a = x * Math.cos(TURN) + y * Math.sin(TURN), b = -x * Math.sin(TURN) + y * Math.cos(TURN), u = b * Math.cos(TILT) - z * Math.sin(TILT), v = b * Math.sin(TILT) + z * Math.cos(TILT);
  return [Math.hypot(x, y, z) - 0.47, Math.hypot(Math.hypot(a, v) - 0.76, u) - 0.085];
}
const near = (p: V): number => Math.min(...shape(p));
/** Light from the room: a large lamp above on the left, a cool one behind on the right, and a warm floor. */
const room = (d: V): V => { const key = step(0.72, 0.9, dot(d, unit([-0.55, 0.75, 0.5]))) * 3.2, rim = step(0.6, 0.95, dot(d, unit([0.85, 0.1, -0.35]))) * 1.6, up = d[1] * 0.5 + 0.5; return [key + rim * 0.35 + mix(0.1, 0.24, up), key * 0.96 + rim * 0.6 + mix(0.07, 0.28, up), key * 0.88 + rim * 1.1 + mix(0.05, 0.36, up)]; };
function colour(x: number, y: number): readonly [number, number, number, number] {
  const corner = 0.44, q = Math.hypot(Math.max(Math.abs(x) - 1 + corner, 0), Math.max(Math.abs(y) - 1 + corner, 0)) - corner;
  if (q > 0) return [0, 0, 0, 0];
  const o: V = [x * 1.02, y * 1.02, 2];
  for (let t = 0.8; t < 3.4;) {
    const p: V = [o[0], o[1], o[2] - t], d = near(p);
    if (d > 0.0015) { t += d * 0.9; continue; }
    const e = 0.001, n = unit([near([p[0] + e, p[1], p[2]]) - near([p[0] - e, p[1], p[2]]), near([p[0], p[1] + e, p[2]]) - near([p[0], p[1] - e, p[2]]), near([p[0], p[1], p[2] + e]) - near([p[0], p[1], p[2] - e])]);
    const r = room([2 * n[2] * n[0], 2 * n[2] * n[1], 2 * n[2] * n[2] - 1]), edge = (1 - Math.max(0, n[2])) ** 5, lit = Math.max(0, dot(n, unit([-0.55, 0.75, 0.5]))), [ball, ring] = shape(p);
    // How much of the room the other part hides.
    let open = 1; for (const s of [0.06, 0.14, 0.26]) open -= Math.max(0, s - near([p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s])) * 1.6; open = Math.max(0.15, open);
    const f = ring < ball ? [0.98, 0.7, 0.32].map((c) => mix(c, 1, edge)) : [0.05, 0.05, 0.05].map((c) => mix(c, 1, edge)), base: V = ring < ball ? [0.05, 0.03, 0.01] : [0.02, 0.2, 0.42];
    return [(r[0] * f[0] + base[0] * (0.25 + lit * 1.5)) * open, (r[1] * f[1] + base[1] * (0.25 + lit * 1.5)) * open, (r[2] * f[2] + base[2] * (0.25 + lit * 1.5)) * open, 1];
  }
  const glow = Math.exp(-(x * x + (y - 0.1) ** 2) * 1.6);
  return [0.008 + glow * 0.012, 0.01 + glow * 0.02, 0.016 + glow * 0.04, 1];
}
function picture(size: number): Buffer {
  const fine = Math.max(3, Math.round(192 / size)), out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const s = [0, 0, 0, 0];
    for (let j = 0; j < fine; j++) for (let i = 0; i < fine; i++) { const c = colour(((x + (i + 0.5) / fine) / size) * 2 - 1, 1 - ((y + (j + 0.5) / fine) / size) * 2); for (let k = 0; k < 4; k++) s[k] += k < 3 ? (c[k] / (1 + c[k] * 0.35)) : c[3]; }
    for (let k = 0; k < 3; k++) { const v = s[3] ? s[k] / s[3] : 0; out[(y * size + x) * 4 + k] = Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)); }
    out[(y * size + x) * 4 + 3] = Math.round((255 * s[3]) / fine ** 2);
  }
  return encodePng(size, size, out, {}, { depth: 8, alpha: true });
}
/** Windows takes PNG pictures inside an .ico file. */
export function writeIcon(file: string): void {
  const sizes = [256, 128, 64, 48, 32, 24, 16], pictures = sizes.map(picture), head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length;
  sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = s % 256; head[o + 1] = s % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pictures[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pictures[i].length; });
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, Buffer.concat([head, ...pictures])); writeFileSync(file.replace(/\.ico$/, '.png'), pictures[0]);
}
if (import.meta.main) writeIcon(process.argv[2]);
