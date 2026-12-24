import type { Vec2 } from '@genesis/sdk';

/**
 * 2D outlines live in a (u, v) plane. Extrusion maps u → +X and v → −Z, so an outline that is counter-clockwise
 * on paper is counter-clockwise seen from above, and a positive `rotateY` turns it counter-clockwise.
 */
export type Outline = readonly Vec2[];
export interface Region { readonly outer: Outline; readonly holes?: readonly Outline[] }

export function signedArea(o: Outline): number {
  let a = 0;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += o[j][0] * o[i][1] - o[i][0] * o[j][1];
  return a / 2;
}
export const orient = (o: Outline, ccw: boolean): Outline => (signedArea(o) > 0 === ccw ? o : [...o].reverse());

export const circle = (radius: number, segments = 96, cx = 0, cy = 0): Outline =>
  Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius] as const;
  });

export const translateOutline = (o: Outline, x: number, y: number): Outline => o.map(([u, v]) => [u + x, v + y] as const);
export const rotateOutline = (o: Outline, a: number): Outline => {
  const c = Math.cos(a), s = Math.sin(a);
  return o.map(([u, v]) => [u * c - v * s, u * s + v * c] as const);
};

/** Drops points closer than `eps`, including across the seam. */
export function clean(o: Outline, eps = 1e-5): Outline {
  const out: Vec2[] = [];
  for (const q of o) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > eps) out.push(q);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
  return out;
}

/** Replaces sharp corners with tangent arcs. Radius shrinks where an edge is too short to hold it. */
export function roundCorners(o: Outline, radius: number, stepAngle = 0.2): Outline {
  const n = o.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = o[(i + n - 1) % n], b = o[i], c = o[(i + 1) % n];
    const l1 = Math.hypot(a[0] - b[0], a[1] - b[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const d1: Vec2 = [(a[0] - b[0]) / l1, (a[1] - b[1]) / l1], d2: Vec2 = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
    const between = Math.acos(Math.min(1, Math.max(-1, d1[0] * d2[0] + d1[1] * d2[1])));
    const turn = Math.PI - between;
    if (turn < stepAngle * 1.05) { out.push(b); continue; }
    const cut = Math.min(radius / Math.tan(between / 2), l1 * 0.48, l2 * 0.48);
    const r = cut * Math.tan(between / 2);
    const bis: Vec2 = [d1[0] + d2[0], d1[1] + d2[1]];
    const bl = Math.hypot(bis[0], bis[1]);
    const h = r / Math.sin(between / 2);
    const cx = b[0] + (bis[0] / bl) * h, cy = b[1] + (bis[1] / bl) * h;
    const s: Vec2 = [b[0] + d1[0] * cut - cx, b[1] + d1[1] * cut - cy];
    const e: Vec2 = [b[0] + d2[0] * cut - cx, b[1] + d2[1] * cut - cy];
    const sweep = Math.atan2(s[0] * e[1] - s[1] * e[0], s[0] * e[0] + s[1] * e[1]);
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / stepAngle));
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * sweep, ct = Math.cos(t), st = Math.sin(t);
      out.push([cx + s[0] * ct - s[1] * st, cy + s[0] * st + s[1] * ct]);
    }
  }
  return clean(out);
}

/** Window between two radii and two spokes whose width stays constant along the radius. */
export function spokeWindow(r0: number, r1: number, a0: number, a1: number, spokeWidth: number, corner: number, curve = 0): Outline {
  const half = spokeWidth / 2;
  const at = (r: number, a: number, side: number): Vec2 => {
    const bend = curve * ((r - r0) / (r1 - r0));
    const angle = a + bend + side * Math.asin(Math.min(0.999, half / r));
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  };
  const pts: Vec2[] = [];
  const arc = (r: number, from: Vec2, to: Vec2, dir: number): void => {
    const s = Math.atan2(from[1], from[0]);
    let e = Math.atan2(to[1], to[0]);
    while (dir > 0 && e < s) e += Math.PI * 2;
    while (dir < 0 && e > s) e -= Math.PI * 2;
    const n = Math.max(2, Math.ceil(Math.abs(e - s) / 0.05));
    for (let i = 0; i <= n; i++) { const a = s + ((e - s) * i) / n; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
  };
  arc(r1, at(r1, a0, 1), at(r1, a1, -1), 1);
  const steps = curve === 0 ? 1 : 12;
  for (let i = 1; i < steps; i++) pts.push(at(r1 + ((r0 - r1) * i) / steps, a1, -1));
  arc(r0, at(r0, a1, -1), at(r0, a0, 1), -1);
  for (let i = 1; i < steps; i++) pts.push(at(r0 + ((r1 - r0) * i) / steps, a0, 1));
  return roundCorners(clean(pts), corner);
}
