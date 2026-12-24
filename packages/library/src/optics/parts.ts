import { TAU, xform, type InstanceSet, type Material, type MeshData, type Vec3, type Xform } from '@genesis/sdk';
import { circle, extrude, lathe, MeshBuilder, type Outline } from '@genesis/geometry';
import { fixed } from '../instances.ts';
import { F0, metals } from '../surface/metals.ts';
import { ANODISED } from './finishes.ts';

/** Height of the beams above the table, in millimetres. */
export const BEAM = 60;
/** Pitch of the threaded holes. */
export const PITCH = 25;

const black = (name: string, roughness: number, tint: Vec3 = [0.0085, 0.0088, 0.0096]): Material => ({ name, baseColor: tint, metallic: 0, roughness, ior: 1.5, finish: { program: ANODISED, a: [roughness, 0, 0, 0] } });
export const lab = {
  table: { ...black('table, black anodised', 0.3), coat: 0.7, coatRoughness: 0.13 } satisfies Material,
  black: black('black anodised', 0.34),
  steel: metals.turned('turned steel', F0.steel, 0.16),
  bright: metals.polishedSteel,
  thread: { name: 'blackened steel', baseColor: [0.12, 0.12, 0.125], metallic: 1, roughness: 0.3 } satisfies Material,
  brass: { ...metals.turned('lacquered brass', F0.brass, 0.17), name: 'lacquered brass' } satisfies Material,
  gold: metals.gold,
  silver: { name: 'silvered front face', baseColor: [0.965, 0.96, 0.945], metallic: 1, roughness: 0 } satisfies Material,
};

/** Turns a part whose axis is Y until the axis lies in the plane of the table and points along `angle` = atan2(x, z). */
export const facing = (x: number, y: number, z: number, angle: number): Xform => xform().translate(x, y, z).rotateY(angle).rotateX(Math.PI / 2);

/** A sheet without thickness that faces +Y. Optical surfaces need exactly one surface. */
export function sheet(outline: Outline): MeshData {
  const m = new MeshBuilder(), up: Vec3 = [0, 1, 0], c = m.vertex([0, 0, 0], up), ring = outline.map(([u, v]) => m.vertex([u, 0, -v], up));
  ring.forEach((a, i) => m.triangle(c, a, ring[(i + 1) % ring.length]));
  return m.build();
}

export const knurl = (radius: number, teeth: number, depth: number): Outline => Array.from({ length: teeth * 2 }, (_, i) => { const a = (i / (teeth * 2)) * TAU, r = radius - (i % 2 ? depth : 0); return [Math.cos(a) * r, Math.sin(a) * r] as const; });

/** One tile of the table with its threaded hole. */
export function table(cols: readonly [number, number], rows: readonly [number, number]): InstanceSet[] {
  const h = PITCH / 2, places: Xform[] = [];
  for (let i = cols[0]; i <= cols[1]; i++) for (let j = rows[0]; j <= rows[1]; j++) places.push(xform().translate(i * PITCH, 0, j * PITCH));
  const tile = extrude({ outer: [[-h, -h], [h, -h], [h, h], [-h, h]], holes: [circle(4.1, 40)] }, { y0: -13, y1: 0 });
  const thread = lathe([[3.05, -12], [4.1, -12], [4.1, -0.9], [4.1, 0], [3.95, 0], [3.05, -0.9], [3.05, -12]], 40, 0.4);
  const w = (cols[1] - cols[0] + 1) * PITCH, d = (rows[1] - rows[0] + 1) * PITCH, cx = ((cols[0] + cols[1]) / 2) * PITCH, cz = ((rows[0] + rows[1]) / 2) * PITCH;
  const slab = (x: number, z: number, grow: number): Outline => [[-x / 2 - grow, -z / 2 - grow], [x / 2 + grow, -z / 2 - grow], [x / 2 + grow, z / 2 + grow], [-x / 2 - grow, z / 2 + grow]];
  const apron = extrude({ outer: slab(w, d, 5), holes: [slab(w, d, 0.02)] }, { y0: -58, y1: -0.4, bevel: 1.2, bevelSegments: 3 }), belly = extrude({ outer: slab(w, d, 0) }, { y0: -58, y1: -13.5 });
  return [
    fixed('table', tile, lab.table, places), fixed('threads', thread, lab.thread, places),
    fixed('table edge', apron, lab.black, [xform().translate(cx, 0, cz)]), fixed('table core', belly, lab.black, [xform().translate(cx, 0, cz)]),
  ];
}

export interface Stand { readonly x: number; readonly z: number; /** Where the rod ends. */ readonly top: number; /** Direction of the thumb screw. */ readonly turn?: number }
/** Posts in holders on round feet, each with a knurled thumb screw. */
export function stands(all: readonly Stand[]): InstanceSet[] {
  const foot = lathe([[0, 0], [15.4, 0], [16, 0.6], [16, 5.4], [15.2, 6.2], [9.4, 6.2], [9.2, 7], [0, 7]], 72, 0.4);
  const holder = lathe([[6.3, 6], [8.6, 6], [8.6, 30.8], [7.8, 31.6], [6.3, 31.6], [6.3, 6]], 56, 0.5);
  const collar = lathe([[4.8, 31.6], [7.4, 31.6], [7.4, 33.6], [6.8, 34.2], [4.8, 34.2], [4.8, 31.6]], 48, 0.5);
  const screw = extrude({ outer: knurl(4.2, 36, 0.32) }, { y0: 12.4, y1: 18.6, bevel: 0.6 }), shank = lathe([[0, 6], [2, 6], [2, 12.6], [0, 12.6]], 24);
  const bolt = lathe([[0, 6], [3.1, 6], [3.1, 8.6], [2.7, 9], [1.7, 9], [1.7, 7.4], [0, 7.4]], 32, 0.4);
  const at = (s: Stand): Xform => xform().translate(s.x, 0, s.z), side = (s: Stand): Xform => facing(s.x, 24, s.z, s.turn ?? 0.6);
  const rods = new Map<number, Stand[]>();
  for (const s of all) rods.set(s.top, [...(rods.get(s.top) ?? []), s]);
  return [
    fixed('feet', foot, lab.black, all.map(at)), fixed('post holders', holder, lab.black, all.map(at)), fixed('collars', collar, lab.brass, all.map(at)),
    fixed('thumb screws', screw, lab.brass, all.map(side)), fixed('screw shanks', shank, lab.bright, all.map(side)),
    fixed('foot bolts', bolt, lab.bright, all.flatMap((s) => [0, 1, 2].map((k) => at(s).rotateY((s.turn ?? 0.6) + 1.05 + (k * TAU) / 3).translate(12.4, -2.7, 0)))),
    ...[...rods].map(([top, some]) => fixed(`rods ${top}`, lathe([[0, 10], [4.75, 10], [4.75, top - 0.7], [4.1, top], [0, top]], 44, 0.5), lab.steel, some.map(at))),
  ];
}

/** A round frame with a knurled retaining ring. The optic has the given radius and stands at y = 0 of the frame. */
export const ringFrame = (radius: number, width = 4): { body: MeshData; ring: MeshData } => ({
  body: lathe([[radius - 0.4, -4], [radius + width - 0.6, -4], [radius + width, -3.4], [radius + width, 3.4], [radius + width - 0.6, 4], [radius + width - 1.6, 4], [radius + width - 1.6, 2.6], [radius - 0.4, 2.6], [radius - 0.4, -4]], 160, 0.4),
  ring: lathe([[radius - 0.8, 2.6], [radius + width - 1.8, 2.6], [radius + width - 1.8, 4.4], [radius + width - 2.4, 5], [radius, 5], [radius - 0.8, 4.2], [radius - 0.8, 2.6]], 160, 0.5),
});

/**
 * A cut stone. Rings of corners, each half a step round from the last, give flat triangles. Light passes
 * straight through a stone with parallel facets. The heights come from a search for a convex stone of eleven sides whose
 * facets are all at least 11° away from that, so light leaves in many directions.
 */
export function cutStone(radius: number, sides: number): MeshData {
  const m = new MeshBuilder(), levels = [[0.447, 0.955], [0.736, 0.767], [0.929, 0.301], [0.977, -0.007], [0.911, -0.449], [0.538, -0.877]] as const;
  const rings = levels.map(([r, y], k) => Array.from({ length: sides }, (_, i): Vec3 => { const a = ((i + (k % 2) / 2) / sides) * TAU; return [r * radius * Math.cos(a), y * radius, -r * radius * Math.sin(a)]; }));
  const facet = (a: Vec3, b: Vec3, c: Vec3): void => {
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n), o: Vec3 = [n[0] / l, n[1] / l, n[2] / l];
    m.triangle(m.vertex(a, o), m.vertex(b, o), m.vertex(c, o));
  };
  const top = rings[0], low = rings.at(-1)!, tip: Vec3 = [0, -radius * 1.02, 0], face: Vec3 = [0, radius * 0.955, 0];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    facet(face, top[i], top[j]); facet(tip, low[j], low[i]);
    for (let k = 0; k < rings.length - 1; k++) {
      const a = rings[k], b = rings[k + 1];
      if (k % 2 === 0) { facet(a[i], b[i], a[j]); facet(a[j], b[i], b[j]); } else { facet(a[i], b[i], b[j]); facet(a[i], b[j], a[j]); }
    }
  }
  return m.build();
}
