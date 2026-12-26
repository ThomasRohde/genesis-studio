import { defineGenerator, GenesisError, p, type AnyGenerator, type Material, type MeshData, type Shape, type Xform } from '@genesis/sdk';
import { moving, UNIT_SPHERE } from '../instances.ts';
import { beforeGrowth } from '../surface/natural.ts';
import { dressing, materialOf, place, placing } from './common.ts';
import { capsule, pipe, prism, ring, roundBox, roundCone } from './solids.ts';

const size = (value: number, description?: string, group = 'Size'): ReturnType<typeof p.float> => p.float(value, { min: 0.1, max: 5000, scale: 'log', group, ...(description ? { description } : {}) });
const rounding = (value: number, description = 'Radius of the edges. It gets smaller where the shape has no room for it.'): ReturnType<typeof p.float> => p.float(value, { min: 0, max: 500, group: 'Size', description });
const base = { version: '1.0.0', category: 'shape', temporal: 'closed-form' } as const;
const ports = { inputs: { material: { type: 'material', optional: true, description: 'Takes the place of the material in the settings.' } }, outputs: { scene: { type: 'scene' } } } as const;
const body = (name: string, shape: Shape, material: Material, at: (t: number) => Xform) => ({ outputs: { scene: { kind: 'scene' as const, lights: [], instances: [moving(name, shape, material, 1, at)] } } });
const NOTES = 'Place and angles take keys, so the shape can move without being built again. The handles in the picture move it. It turns about its own middle, so raise y when a tilted shape reaches below the floor.';

const box = defineGenerator({
  ...base, ...ports, id: 'shape.box', title: 'Box', summary: 'A box or cube with round or sharp edges, for blocks, plinths, tables, walls and buildings.', notes: NOTES,
  tags: ['cube', 'block', 'cuboid', 'plinth', 'primitive', 'basic shape'], cost: { cookMs: 1, triangles: 2028, instances: 1 },
  params: { width: size(100, 'Along x.'), height: size(100, 'Upwards.'), depth: size(100, 'Along z.'), rounding: rounding(4), ...placing, ...dressing },
  examples: { 'sharp slab': { width: 300, height: 12, depth: 180, rounding: 0, material: 'graphite' }, pebble: { width: 120, height: 50, depth: 90, rounding: 25, material: 'porcelain' } },
  cook: ({ params: q, signals: s, inputs }) => body('box', roundBox(q.width, q.height, q.depth, q.rounding), inputs.material ?? materialOf(q, Math.min(q.width, q.height, q.depth)), place(s, q.height)),
});
const sphere = defineGenerator({
  ...base, ...ports, id: 'shape.sphere', title: 'Sphere', summary: 'A perfect ball, exact at every distance, for spheres, planets, drops, bearings and lamps.', notes: NOTES,
  tags: ['ball', 'globe', 'orb', 'primitive', 'basic shape'], cost: { cookMs: 1, instances: 1 },
  params: { diameter: size(100), ...placing, ...dressing },
  examples: { 'glass ball': { material: 'glass', color: [0.7, 0.95, 0.9] }, lamp: { diameter: 40, material: 'glow', color: [1, 0.6, 0.25] } },
  cook({ params: q, signals: s, inputs }) { const at = place(s, q.diameter), r = q.diameter / 2; return body('sphere', UNIT_SPHERE, beforeGrowth(inputs.material ?? materialOf(q, q.diameter), r), (t) => at(t).translate(0, r, 0).scale(r)); },
});
const cylinder = defineGenerator({
  ...base, ...ports, id: 'shape.cylinder', title: 'Cylinder', summary: 'A round column or disc with round or sharp edges, for pillars, coins, wheels, rods and pedestals.', notes: `${NOTES} Tilt it by 90° for a rod or a wheel.`,
  tags: ['disc', 'disk', 'column', 'pillar', 'rod', 'coin', 'primitive', 'basic shape'], cost: { cookMs: 2, triangles: 8000, instances: 1 },
  params: { diameter: size(100), height: size(120), rounding: rounding(4), ...placing, ...dressing },
  examples: { coin: { diameter: 90, height: 8, rounding: 1.5, material: 'gold' }, 'sharp rod': { diameter: 14, height: 260, rounding: 0, material: 'polished steel' } },
  cook: ({ params: q, signals: s, inputs }) => body('cylinder', roundCone(q.diameter / 2, q.diameter / 2, q.height, q.rounding), inputs.material ?? materialOf(q, Math.min(q.diameter, q.height)), place(s, q.height)),
});
const cone = defineGenerator({
  ...base, ...ports, id: 'shape.cone', title: 'Cone', summary: 'A cone with a sharp, blunt or cut-off top, for tips, funnels, lampshades and trees.', notes: `${NOTES} A top wider than the bottom makes a funnel.`,
  tags: ['frustum', 'funnel', 'taper', 'primitive', 'basic shape'], cost: { cookMs: 2, triangles: 6000, instances: 1 },
  params: { bottom: p.float(110, { min: 0, max: 5000, group: 'Size', description: 'Diameter at the bottom.' }), top: p.float(0, { min: 0, max: 5000, group: 'Size', description: 'Diameter at the top. 0 is a point.' }), height: size(130), rounding: rounding(3, 'Radius of the edges and of the point.'), ...placing, ...dressing },
  examples: { lampshade: { bottom: 120, top: 70, height: 80, rounding: 2 }, needle: { bottom: 20, height: 200, rounding: 0, material: 'polished steel' }, funnel: { bottom: 0, top: 120, height: 100, rounding: 5, material: 'brass' } },
  cook({ params: q, signals: s, inputs }) {
    if (Math.max(q.bottom, q.top) < 0.01) throw new GenesisError({ severity: 'error', code: 'shape.no-size', message: 'a cone needs a width at the bottom or at the top', path: 'params.bottom' });
    return body('cone', roundCone(q.bottom / 2, q.top / 2, q.height, q.rounding), inputs.material ?? materialOf(q, Math.min(Math.max(q.bottom, q.top), q.height)), place(s, q.height));
  },
});
const torus = defineGenerator({
  ...base, ...ports, id: 'shape.torus', title: 'Torus', summary: 'A ring with a round section that lies on the floor, for rings, tyres, hoops and handles.', notes: `${NOTES} Tilt it by 90° so that it faces the camera, and raise y by half of the diameter less half of the thickness.`,
  tags: ['ring', 'donut', 'doughnut', 'hoop', 'tyre', 'primitive', 'basic shape'], cost: { cookMs: 4, triangles: 20000, instances: 1 },
  params: { diameter: size(120, 'Over the outside.'), thickness: size(30, 'Diameter of the section. At most half of the ring.'), ...placing, ...dressing },
  examples: { 'thin hoop': { diameter: 160, thickness: 4, tilt: 90, y: 78, material: 'gold' } },
  cook({ params: q, signals: s, inputs }) { const thick = Math.min(q.thickness, q.diameter * 0.499); return body('torus', ring((q.diameter - thick) / 2, thick / 2), inputs.material ?? materialOf(q, thick), place(s, thick)); },
});
const capsuleShape = defineGenerator({
  ...base, ...ports, id: 'shape.capsule', title: 'Capsule', summary: 'A cylinder with half balls as its ends, for pills, limbs, pins and soft columns.', notes: NOTES,
  tags: ['pill', 'rounded cylinder', 'primitive', 'basic shape'], cost: { cookMs: 4, triangles: 20000, instances: 1 },
  params: { diameter: size(60), height: size(150, 'With both ends. At least the diameter.'), ...placing, ...dressing },
  cook({ params: q, signals: s, inputs }) { const h = Math.max(q.height, q.diameter); return body('capsule', capsule(q.diameter, h), inputs.material ?? materialOf(q, q.diameter), place(s, h)); },
});
const tubeShape = defineGenerator({
  ...base, ...ports, id: 'shape.tube', title: 'Tube', summary: 'A hollow cylinder that is open at both ends, for pipes, washers, bushings, bracelets and frames.', notes: NOTES,
  tags: ['pipe', 'washer', 'hollow cylinder', 'ring', 'primitive', 'basic shape'], cost: { cookMs: 4, triangles: 14000, instances: 1 },
  params: { diameter: size(110, 'Over the outside.'), wall: size(12, 'At most the radius.'), height: size(90), rounding: rounding(3), ...placing, ...dressing },
  examples: { washer: { diameter: 100, wall: 28, height: 8, rounding: 1, material: 'satin steel' } },
  cook({ params: q, signals: s, inputs }) { const wall = Math.min(q.wall, q.diameter * 0.499); return body('tube', pipe(q.diameter / 2, q.diameter / 2 - wall, q.height, q.rounding), inputs.material ?? materialOf(q, Math.min(wall, q.height)), place(s, q.height)); },
});
const prismShape = defineGenerator({
  ...base, ...ports, id: 'shape.prism', title: 'Prism or star', summary: 'A solid with 3 to 32 equal sides, or a star with as many points, for tiles, nuts, gems, badges and stars.', notes: `${NOTES} It lies on the floor. Tilt it by 90° so that its face looks at the camera. One corner points to +z.`,
  tags: ['triangle', 'hexagon', 'polygon', 'star', 'primitive', 'basic shape'], cost: { cookMs: 3, triangles: 4000, instances: 1 },
  params: { sides: p.int(6, { min: 3, max: 32, group: 'Size', description: 'Or points of the star.' }), diameter: size(110, 'From the middle to a corner, twice.'), height: size(60), star: p.float(0, { min: 0, max: 0.9, group: 'Size', description: 'How far the sides are pulled in between the points. 0 keeps them straight.' }), rounding: rounding(3), ...placing, ...dressing },
  examples: { star: { sides: 5, star: 0.5, height: 24, tilt: 90, y: 28, material: 'gold' }, triangle: { sides: 3, rounding: 0, material: 'glass', color: [0.95, 0.97, 1] } },
  cook: ({ params: q, signals: s, inputs }) => body('prism', prism(q.sides, q.diameter / 2, q.height, q.star, Math.min(q.rounding, q.diameter * 0.2)), inputs.material ?? materialOf(q, Math.min(q.diameter, q.height)), place(s, q.height)),
});
const plane = defineGenerator({
  ...base, ...ports, id: 'shape.plane', title: 'Plane', summary: 'A flat sheet for floors, table tops, walls, screens and backdrops. Its upper face lies at the height y.', notes: `${NOTES} Tilt it by 90° for a wall that faces the camera. Two sheets at the same height flicker, so keep it a little below a floor that is already there.`,
  tags: ['floor', 'ground', 'wall', 'backdrop', 'sheet', 'quad', 'primitive', 'basic shape'], cost: { cookMs: 1, triangles: 12, instances: 1 },
  params: { width: size(1200, 'Along x.'), depth: size(1200, 'Along z.'), thickness: p.float(1, { min: 0.01, max: 100, scale: 'log', group: 'Size', description: 'Downwards from the upper face.' }), ...placing, ...dressing, color: p.color([0.3, 0.3, 0.29], { group: 'Material' }) },
  examples: { wall: { width: 800, depth: 500, tilt: 90, y: 250 } },
  cook({ params: q, signals: s, inputs }) { const mesh: MeshData = roundBox(q.width, q.thickness, q.depth, 0), at = place(s, 0); return body('plane', mesh, inputs.material ?? materialOf(q, q.thickness), (t) => at(t).translate(0, -q.thickness, 0)); },
});

export const plainShapes: readonly AnyGenerator[] = [box, sphere, cylinder, cone, torus, capsuleShape, tubeShape, prismShape, plane];
