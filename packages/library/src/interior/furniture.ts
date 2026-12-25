import { extrude, lathe, tube, type Outline } from '@genesis/geometry';
import type { InstanceSet, Material, Xform } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { roundBox, roundCone } from '../shapes/solids.ts';
import { board, mouldingRound, rect } from './joinery.ts';

/** Furniture in millimetres that stands on y = 0. */
export function ovalTable(at: () => Xform, wood: Material, along: Material): InstanceSet[] {
  const oval = (a: number, b: number): Outline => Array.from({ length: 120 }, (_, i) => { const t = (i / 120) * 2 * Math.PI; return [a * Math.cos(t), b * Math.sin(t)] as const; });
  return [
    fixed('table top', extrude({ outer: oval(470, 330) }, { y0: 716, y1: 738, bevel: 7, bevelSegments: 5 }), wood, [at()]),
    fixed('table apron', extrude({ outer: oval(420, 285), holes: [oval(398, 263)] }, { y0: 618, y1: 717, bevel: 1.5 }), wood, [at()]),
    fixed('table legs', roundCone(12, 21, 660, 2), along, [-1, 1].flatMap((a) => [-1, 1].map((b) => at().translate(a * 285, 0, b * 192)))),
  ];
}
/** A light chair of about 1820 with a curved back. It looks towards +z. */
export function curvedChair(at: () => Xform, wood: Material, seat: Material): InstanceSet[] {
  const post = tube(Array.from({ length: 40 }, (_, i) => { const u = i / 39, y = 852 * u; return [0, y, -205 - 85 * (1 - Math.min(1, u / 0.5)) ** 2 - 105 * Math.max(0, (u - 0.5) / 0.5) ** 1.6] as const; }), (u) => 13 + 6 * Math.sin(Math.PI * Math.min(1, u * 1.15)), 24);
  const curve = (wide: number, bow: number, thick: number): Outline => { const line = (o: number): (readonly [number, number])[] => Array.from({ length: 25 }, (_, i) => { const s = (i / 24) * 2 - 1; return [s * wide, bow * (1 - s * s) + o] as const; }); return [...line(0), ...line(thick).reverse()]; };
  return [
    fixed('chair posts', post, wood, [-1, 1].map((s) => at().translate(s * 196, 0, 0))),
    fixed('chair front legs', roundCone(12, 19, 440, 2), wood, [-1, 1].map((s) => at().translate(s * 190, 0, 185))),
    fixed('chair top rail', extrude({ outer: curve(232, 42, 19) }, { y0: 782, y1: 884, bevel: 6, bevelSegments: 4 }), wood, [at().translate(0, 0, -285).rotateX(-0.10).translate(0, 0, 60)]),
    fixed('chair cross rail', extrude({ outer: curve(196, 30, 15) }, { y0: 640, y1: 684, bevel: 4, bevelSegments: 3 }), wood, [at().translate(0, 0, -226)]),
    fixed('chair frame', roundBox(420, 58, 425, 7), wood, [at().translate(0, 402, -8)]),
    fixed('chair seat', roundBox(392, 46, 396, 22), seat, [at().translate(0, 436, -4)]),
  ];
}
/** A framed print that hangs with its middle at the origin and looks towards +z. */
export function framedPrint(at: () => Xform, w: number, h: number, frame: Material, paper: Material, ink: Material): InstanceSet[] {
  const a = w / 2, b = h / 2;
  return [
    fixed('picture frame', mouldingRound(-a, -b, a, b, [[0, 0], [0, 17], [3, 20], [20, 19], [24, 15], [27, 7], [27, 3]]), frame, [at()]),
    fixed('picture paper', board(rect(-a + 20, -b + 20, a - 20, b - 20), [], 3), paper, [at().translate(0, 0, 6)]),
    fixed('picture print', board(Array.from({ length: 48 }, (_, i) => [a * 0.34 * Math.cos((i * Math.PI) / 24), b * (0.08 + 0.36 * Math.sin((i * Math.PI) / 24))] as const), [], 1), ink, [at().translate(0, 0, 6.4)]),
  ];
}
export const bowl = (r: number, h: number) => lathe([[0, 0], [r * 0.42, 0], [r * 0.44, h * 0.08], ...Array.from({ length: 14 }, (_, i) => { const t = (i + 1) / 14; return [r * (0.44 + 0.56 * Math.sin((t * Math.PI) / 2)), h * (0.08 + 0.92 * t ** 1.7)] as const; }), [r - 3, h], ...Array.from({ length: 14 }, (_, i) => { const t = 1 - i / 14; return [(r - 4) * (0.44 + 0.56 * Math.sin((t * Math.PI) / 2)), h * (0.12 + 0.88 * t ** 1.7)] as const; }), [0, h * 0.12]], 120);
