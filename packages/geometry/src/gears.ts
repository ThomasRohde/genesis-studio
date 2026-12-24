import type { Vec2 } from '@genesis/sdk';
import { clean, circle, spokeWindow, type Outline, type Region } from './polygon.ts';

export interface GearSpec {
  readonly teeth: number;
  /** Pitch diameter ÷ teeth. Meshing gears share it. */
  readonly module: number;
  readonly pressureAngle?: number;
  /** Gap between flanks as a fraction of the module. */
  readonly backlash?: number;
  readonly addendum?: number;
  readonly dedendum?: number;
}
export const pitchRadius = (g: Pick<GearSpec, 'teeth' | 'module'>): number => (g.teeth * g.module) / 2;
export const involute = (a: number): number => Math.tan(a) - a;

/**
 * Involute outline. Tooth 0 is centred on +u. For a ring gear, `internal` returns the hole outline,
 * and its tooth *space* 0 is centred on +u.
 */
export function gearOutline(spec: GearSpec, internal = false): Outline {
  const { teeth: z, module: m, pressureAngle: alpha = (20 * Math.PI) / 180, backlash = 0.06, addendum = 1, dedendum = 1.25 } = spec;
  if (z < 5) throw new RangeError('gears need at least 5 teeth');
  const rp = (z * m) / 2, rb = rp * Math.cos(alpha);
  // Seen as a hole, the ring's tooth space is an external tooth with swapped addendum and dedendum.
  const tip = rp + m * (internal ? dedendum : addendum), root = rp - m * (internal ? addendum : dedendum);
  const gap = ((backlash * m) / 2 / rp) * (internal ? 1 : -1);
  const half = (r: number): number => Math.PI / (2 * z) + gap / 2 + involute(alpha) - involute(Math.acos(Math.min(1, rb / r)));
  let top = tip;
  while (half(top) < 0.12 / z) top -= m * 0.02; // keeps a land on pointed teeth
  const start = Math.max(rb * 1.0005, root + m * 0.12);
  const flank: Vec2[] = [];
  const steps = 7;
  for (let i = 0; i <= steps; i++) {
    const r = start + (top - start) * (i / steps);
    flank.push([r, half(r)]);
  }
  const pitch = (Math.PI * 2) / z;
  const rootHalf = Math.min(pitch / 2 - 0.02 * pitch, half(start) + (start - root) * 0.35 / root);
  const out: Vec2[] = [];
  const put = (r: number, a: number): void => { out.push([Math.cos(a) * r, Math.sin(a) * r]); };
  for (let k = 0; k < z; k++) {
    const c = k * pitch;
    put(root, c - rootHalf);
    for (const [r, h] of flank) put(r, c - h);
    const land = half(top);
    for (let i = 1; i < 3; i++) put(top, c - land + (2 * land * i) / 3);
    for (let i = flank.length - 1; i >= 0; i--) put(flank[i][0], c + flank[i][1]);
    put(root, c + rootHalf);
    const gapArc = pitch - 2 * rootHalf;
    const n = Math.max(1, Math.round((gapArc * root) / (m * 0.4)));
    for (let i = 1; i < n; i++) put(root, c + rootHalf + (gapArc * i) / n);
  }
  return clean(out);
}

export interface WheelSpec extends GearSpec {
  readonly bore: number;
  readonly spokes?: number;
  readonly spokeWidth?: number;
  /** Radial thickness of the rim below the tooth root, in modules. */
  readonly rim?: number;
  readonly hub?: number;
  /** Angular sweep of each spoke from hub to rim. */
  readonly curve?: number;
}

/** Skeletonised wheel: toothed rim, crossings with rounded inner corners, hub and bore. */
export function wheelRegion(spec: WheelSpec): Region {
  const outer = gearOutline(spec);
  const root = pitchRadius(spec) - spec.module * (spec.dedendum ?? 1.25);
  const rimInner = root - spec.module * (spec.rim ?? 2);
  const hub = spec.hub ?? spec.bore * 2;
  const holes: Outline[] = [circle(spec.bore, 40)];
  const n = spec.spokes ?? 0;
  const width = spec.spokeWidth ?? spec.module * 2.4;
  if (n > 0 && rimInner - hub > spec.module * 1.5) {
    for (let i = 0; i < n; i++) holes.push(spokeWindow(hub, rimInner, (i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2, width, Math.min(width * 0.6, (rimInner - hub) * 0.2), spec.curve ?? 0));
  }
  return { outer, holes };
}

/** Ring gear with teeth on the inside. */
export const ringRegion = (spec: GearSpec, outerRadius: number, segments = 256): Region => ({ outer: circle(outerRadius, segments), holes: [gearOutline(spec, true)] });

/**
 * Angle of wheel B so that its teeth mesh with wheel A, for parallel axes with B's centre at polar `direction` from A.
 * `a` is A's angle. External pairs counter-rotate, a planet inside a ring co-rotates with the ring.
 */
export const meshExternal = (a: number, zA: number, zB: number, direction: number): number => direction + Math.PI + Math.PI / zB - ((a - direction) * zA) / zB;
export const meshInternal = (ring: number, zRing: number, zPlanet: number, direction: number): number => direction + ((ring - direction) * zRing) / zPlanet;
