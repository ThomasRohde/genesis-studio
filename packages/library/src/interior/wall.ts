import { mergeMeshes } from '@genesis/geometry';
import { defineGenerator, GenesisError, p, xform, type InstanceSet, type Material, type MeshData, type Vec3, type Xform } from '@genesis/sdk';
import { fixed } from '../instances.ts';
import { roundBox, roundCone } from '../shapes/solids.ts';
import { board, mouldingRound, PROFILES, rect } from './joinery.ts';
import { oldPaint } from './paint.ts';

export interface Opening { /** Middle of the opening along the wall, in millimetres like everything here. */ readonly x: number; readonly width: number; readonly height: number }
export interface WallPlan {
  readonly width: number; readonly height: number; readonly thick: number;
  readonly door?: Opening & { /** Degrees that the leaf stands open, away from the viewer. */ readonly open: number; readonly hinge: 'left' | 'right' };
  readonly window?: Opening & { readonly sill: number };
  /** Usual width of one panel. */
  readonly panel: number; readonly paint: Material; readonly wood?: Material;
}
const affine = (x: Xform) => { const m = new Float32Array(12); x.write(m as never); return m as never; };
const DADO = 800, SKIRT = 118;

/** An old wall with panels. Its face is the plane z = 0 and looks towards +z. It stands on y = 0, and its middle is at x = 0. */
export function panelledWall(at: () => Xform, w: WallPlan): InstanceSet[] {
  const out: InstanceSet[] = [], add = (name: string, shape: MeshData, m: Material, ...places: Xform[]): void => { out.push(fixed(name, shape, m, places.length ? places : [at()])); };
  const holes: { x0: number; x1: number; y0: number; y1: number }[] = [], half = w.width / 2;
  if (w.door) holes.push({ x0: w.door.x - w.door.width / 2, x1: w.door.x + w.door.width / 2, y0: 0, y1: w.door.height });
  if (w.window) holes.push({ x0: w.window.x - w.window.width / 2, x1: w.window.x + w.window.width / 2, y0: w.window.sill, y1: w.window.sill + w.window.height });
  holes.sort((a, b) => a.x0 - b.x0);
  holes.forEach((h, i) => { if (h.x0 < -half + 60 || h.x1 > half - 60 || h.y1 > w.height - 60 || (i > 0 && h.x0 < holes[i - 1].x1 + 60)) throw new GenesisError({ severity: 'error', code: 'interior.opening', message: 'a door or window does not fit into the wall', hint: 'make the wall wider or higher, or move the door and the window apart' }); });
  add('panelled wall', board(rect(-half, -60, half, w.height), holes.map((h) => rect(h.x0, h.y0 === 0 ? -59 : h.y0, h.x1, h.y1)), w.thick), w.paint);

  // Fields between the openings: a low one under the rail and a tall one above it.
  const trim: MeshData[] = [], edge = 150, spans: [number, number][] = []; let from = -half;
  for (const h of holes) { spans.push([from, h.x0 - edge]); from = h.x1 + edge; } spans.push([from, half]);
  const bar = (x0: number, x1: number, y: number, h: number, d: number): void => { if (x1 - x0 > 20) trim.push(mergeMeshes([roundBox(x1 - x0, h, d, Math.min(h, d) * 0.3), affine(xform().translate((x0 + x1) / 2, y, d / 2 - 2))])); };
  for (const [x0, x1] of spans) {
    bar(x0, x1, 0, SKIRT, 24); bar(x0, x1, SKIRT - 4, 14, 14); bar(x0, x1, DADO, 46, 30); bar(x0, x1, DADO - 16, 18, 16);
    const n = Math.max(1, Math.round((x1 - x0) / w.panel)), one = (x1 - x0) / n;
    if (one < 230) continue;
    for (let i = 0; i < n; i++) { const a = x0 + i * one + 62, b = x0 + (i + 1) * one - 62; trim.push(mouldingRound(a, SKIRT + 72, b, DADO - 82, PROFILES.panel), mouldingRound(a, DADO + 118, b, w.height - 170, PROFILES.panel)); }
  }
  bar(-half, half, w.height - 90, 90, 60);
  if (w.window) {
    const { x, width: W, height: H, sill } = w.window, x0 = x - W / 2, x1 = x + W / 2, F = 52, depth = w.thick - 90;
    trim.push(mouldingRound(x0 - 96, sill - 40, x1 + 96, sill + H + 96, PROFILES.casing.map(([d, z]) => [d * 0.74, z * 0.8] as const)), mouldingRound(x0 + 40, SKIRT + 72, x1 - 40, sill - 110, PROFILES.panel));
    bar(x0 - 150, x1 + 150, 0, SKIRT, 24);
    // Two casements below and two above a transom, as in old houses of Copenhagen, with thin glazing bars.
    const parts: MeshData[] = [], stick = (cx: number, y: number, ww: number, h: number, d: number, z = 0): void => { parts.push(mergeMeshes([roundBox(ww, h, d, Math.min(ww, h, d) * 0.22), affine(xform().translate(cx, y, z))])); };
    stick(x0 + F / 2, sill, F, H, 70); stick(x1 - F / 2, sill, F, H, 70); stick(x, sill, W, F, 70); stick(x, sill + H - F, W, F, 70); stick(x, sill, 74, H, 78); const mid = sill + H * 0.66; stick(x, mid - 38, W, 76, 78);
    const lw = W / 2 - F - 37, S = 34;
    for (const s of [-1, 1]) for (const [y0, y1, rows] of [[sill + F, mid - 38, 3], [mid + 38, sill + H - F, 2]] as const) {
      const cx = x + s * (37 + lw / 2), h = y1 - y0;
      stick(cx - lw / 2 + S / 2, y0, S, h, 44, 6); stick(cx + lw / 2 - S / 2, y0, S, h, 44, 6); stick(cx, y0, lw, S + 10, 44, 6); stick(cx, y1 - S, lw, S, 44, 6); stick(cx, y0, 25, h, 30, 7);
      for (let i = 1; i < rows; i++) stick(cx, y0 + S + ((h - 2 * S) * i) / rows - 12, lw, 25, 30, 7);
    }
    add('window', mergeMeshes(...parts), w.paint, at().translate(0, 0, -depth));
    add('window board', roundBox(W + 150, 34, 130, 9), w.paint, at().translate(x, sill - 32, 54));
  }
  if (w.door) {
    const { x, width: W, height: H, open, hinge } = w.door, s = hinge === 'left' ? 1 : -1, T = 42, wide = W - 8, tall = H - 14;
    trim.push(mouldingRound(x - W / 2 - 104, -400, x + W / 2 + 104, H + 104, PROFILES.casing.map(([d, z]) => [d * 0.8, z] as const)));
    const rails = [0, 0.255, 0.335, 0.745, 0.80, 1], field = (i: number) => rect(118, 150 + (tall - 270) * rails[i * 2], wide - 118, 150 + (tall - 270) * rails[i * 2 + 1]), fields = [0, 1, 2].map(field);
    const leaf = [board(rect(0, 0, wide, tall), fields, T, 1.5), mergeMeshes([board(rect(100, 100, wide - 100, tall - 80), [], T - 28), affine(xform().translate(0, 0, -14))])];
    for (const f of fields) for (const front of [true, false]) { const m = mouldingRound(f[0][0], f[0][1], f[2][0], f[2][1], PROFILES.field); leaf.push(front ? m : mergeMeshes([m, affine(xform().translate(wide, 0, -T).rotateY(Math.PI))])); }
    // The leaf hangs on its hinge at the back of the casing and swings away from the viewer.
    const hung = at().translate(x - (s * wide) / 2, 7, -26).rotateY((s * open * Math.PI) / 180);
    add('door', mergeMeshes(...leaf), w.paint, s > 0 ? hung : hung.translate(-wide, 0, 0));
    const metal: Material = { name: 'old brass', baseColor: [0.42, 0.33, 0.2], metallic: 1, roughness: 0.42 }, kx = s > 0 ? wide - 52 : -(wide - 52);
    const knob = at().translate(x - (s * wide) / 2, 7, -26).rotateY((s * open * Math.PI) / 180).translate(kx, 985, 0);
    add('door handle', roundCone(8, 7, 58, 3), metal, knob.rotateX(Math.PI / 2)); const lever = at().translate(x - (s * wide) / 2, 7, -26).rotateY((s * open * Math.PI) / 180).translate(kx - s * 45, 985 - 8, 50);
    add('door lever', roundBox(108, 16, 13, 6), metal, lever);
    add('threshold', roundBox(W, 14, w.thick, 5), w.wood ?? w.paint, at().translate(x, -4, -w.thick / 2));
  }
  add('mouldings', mergeMeshes(...trim), w.paint);
  return out;
}

export const wallGenerator = defineGenerator({
  id: 'interior.panelled-wall', version: '1.0.0', category: 'interior',
  title: 'Old panelled wall',
  summary: 'A painted wall with panels, a rail and a skirting, as in an old house in Copenhagen, with a panelled door that can stand ajar and a tall window with small panes.',
  notes: 'Its face is the plane z and looks towards +z, it stands on y, and its middle is at x. The door opens away from the viewer into whatever you put behind the wall, so give it a dark or a lit room there. The window has no glass and no light of its own: put a sun, a sky or a lamp behind it, and interior.curtain some 60 mm in front of it.',
  tags: ['wall', 'door', 'window', 'panel', 'room', 'house', 'old', 'architecture'], temporal: 'static', cost: { cookMs: 40, triangles: 60000, instances: 9 },
  params: {
    metre: p.float(1000, { min: 0.1, max: 100000, scale: 'log', group: 'Size', description: 'Scene units in one metre.' }),
    width: p.float(5.2, { min: 0.5, max: 40, unit: 'm', group: 'Size' }), height: p.float(3, { min: 1.5, max: 10, unit: 'm', group: 'Size' }), thickness: p.float(0.42, { min: 0.1, max: 1.5, unit: 'm', group: 'Size', description: 'Thick walls give the window a deep, bright reveal.' }),
    panel: p.float(0.85, { min: 0.3, max: 5, unit: 'm', group: 'Size', description: 'Usual width of one panel.' }),
    door: p.bool(true, { group: 'Door' }), doorAt: p.float(-1.35, { min: -20, max: 20, unit: 'm', group: 'Door' }), doorWidth: p.float(0.88, { min: 0.4, max: 3, unit: 'm', group: 'Door' }), doorHeight: p.float(2.08, { min: 1, max: 6, unit: 'm', group: 'Door' }),
    open: p.float(35, { min: 0, max: 115, unit: '°', group: 'Door', description: '0 is closed.' }), hinge: p.choice('left', ['left', 'right'], { group: 'Door' }),
    window: p.bool(true, { group: 'Window' }), windowAt: p.float(1.05, { min: -20, max: 20, unit: 'm', group: 'Window' }), windowWidth: p.float(1.12, { min: 0.4, max: 5, unit: 'm', group: 'Window' }), windowHeight: p.float(1.68, { min: 0.4, max: 6, unit: 'm', group: 'Window' }), sill: p.float(0.66, { min: 0.3, max: 3, unit: 'm', group: 'Window' }),
    color: p.color([0.53, 0.49, 0.465], { group: 'Paint' }),
    x: p.float(0, { min: -100000, max: 100000, group: 'Place' }), y: p.float(0, { min: -100000, max: 100000, group: 'Place' }), z: p.float(0, { min: -100000, max: 100000, group: 'Place' }), turn: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place' }),
  },
  inputs: { material: { type: 'material', optional: true } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs }) {
    const at = (): Xform => xform().translate(q.x, q.y, q.z).rotateY((q.turn * Math.PI) / 180).scale(q.metre / 1000);
    return { outputs: { scene: { kind: 'scene', lights: [], instances: panelledWall(at, {
      width: q.width * 1000, height: q.height * 1000, thick: q.thickness * 1000, panel: q.panel * 1000, paint: inputs.material ?? oldPaint({ color: q.color as Vec3 }),
      ...(q.door ? { door: { x: q.doorAt * 1000, width: q.doorWidth * 1000, height: q.doorHeight * 1000, open: q.open, hinge: q.hinge } } : {}),
      ...(q.window ? { window: { x: q.windowAt * 1000, width: q.windowWidth * 1000, height: q.windowHeight * 1000, sill: q.sill * 1000 } } : {}),
    }) } } };
  },
});
