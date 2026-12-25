import { extrude, MeshBuilder, type Outline } from '@genesis/geometry';
import { xform, type Affine, type MeshData, type Vec3 } from '@genesis/sdk';

/** Points of a moulding from its outer to its inner edge: how far in, and how high above the wall. */
export type Profile = readonly (readonly [number, number])[];
export const PROFILES = {
  /** A flat band with a round bead on the inside, for the fields of a panelled wall. */
  panel: bead(34, 13),
  /** Wide casing of a door or a window. */
  casing: [...[[0, 0], [0, 24], [3, 27], [18, 27], [21, 24], [24, 21]] as Profile, ...arc(24, 21, 46, 34, true), ...[[60, 36], [92, 36]] as Profile, ...arc(92, 36, 112, 14, false), [128, 14], [130, 12], [130, 0]] as Profile,
  /** Step from the frame of a door down to its field. */
  field: [[0, 0], ...arc(0, 0, 16, -12, false), [20, -12], [22, -14]] as Profile,
};
function arc(x0: number, y0: number, x1: number, y1: number, hollow: boolean): Profile {
  return Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * (Math.PI / 2), u = hollow ? 1 - Math.cos(a) : Math.sin(a), v = hollow ? Math.sin(a) : 1 - Math.cos(a); return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v] as const; });
}
function bead(w: number, h: number): Profile { return [[0, 0], [0, h * 0.35], [w * 0.12, h * 0.42], ...Array.from({ length: 15 }, (_, i) => { const a = Math.PI * (i / 14); return [w * 0.5 - w * 0.33 * Math.cos(a), h * 0.42 + h * 0.58 * Math.sin(a)] as const; }), [w * 0.9, h * 0.3], [w, h * 0.22], [w, 0]]; }

/** A moulding that runs round a rectangle in the plane z = 0 with mitred corners. It faces +z. */
export function mouldingRound(x0: number, y0: number, x1: number, y1: number, line: Profile, crease = 0.9): MeshData {
  const same = (a: readonly [number, number], b: readonly [number, number]): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
  // Without points that repeat, and with a flat back, so that the bar is closed.
  const open = line.filter((q, i) => i === 0 || !same(q, line[i - 1])), profile = same(open[0], open[open.length - 1]) ? open : [...open, open[0]];
  const mesh = new MeshBuilder(), seg = profile.slice(1).map(([d, z], i) => { const a = d - profile[i][0], b = z - profile[i][1], l = Math.hypot(a, b) || 1; return [-b / l, a / l] as const; });
  const mean = (a: readonly [number, number], b: readonly [number, number] | undefined): readonly [number, number] => { if (!b || a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return a; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  const corner = (k: number, d: number): readonly [number, number] => [[x0 + d, y0 + d], [x1 - d, y0 + d], [x1 - d, y1 - d], [x0 + d, y1 - d]][k % 4] as [number, number], inward = [[0, 1], [-1, 0], [0, -1], [1, 0]];
  for (let k = 0; k < 4; k++) for (let i = 0; i < seg.length; i++) {
    const at = (c: number, j: number): Vec3 => [...corner(c, profile[j][0]), profile[j][1]], n = (m: readonly [number, number]): Vec3 => [inward[k][0] * m[0], inward[k][1] * m[0], m[1]];
    const a = n(mean(seg[i], seg[i - 1])), b = n(mean(seg[i], seg[i + 1]));
    mesh.quad(mesh.vertex(at(k, i), a), mesh.vertex(at(k + 1, i), a), mesh.vertex(at(k + 1, i + 1), b), mesh.vertex(at(k, i + 1), b));
  }
  return mesh.build();
}
export const rect = (x0: number, y0: number, x1: number, y1: number): Outline => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** A board with holes that stands upright: x to the right, y up, from z = -thick to 0. */
export const board = (outer: Outline, holes: readonly Outline[], thick: number, bevel = 0): MeshData => {
  const turn = new Float32Array(12); xform().rotateX(Math.PI / 2).write(turn as unknown as Affine);
  return new MeshBuilder().append(extrude({ outer, holes }, { y0: -thick, y1: 0, bevel, bevelSegments: 3 }), turn as unknown as Affine).build();
};
