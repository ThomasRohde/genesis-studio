import { lathe } from '@genesis/geometry';
import { defineGenerator, p, xform, type AnyGenerator, type InstanceSet } from '@genesis/sdk';
import { fixed, UNIT_SPHERE } from '../instances.ts';
import { roundBox, roundCone } from '../shapes/solids.ts';
import { letterRow } from '../shapes/text.ts';
import { leafBlade } from './leaf.ts';
import { STOCK, STOCK_NAMES, stock, stockMaterial, type StockName } from './stock.ts';

const stockNode = defineGenerator({
  id: 'material.stock', version: '1.0.0', category: 'material',
  title: 'Stock material', summary: 'A ready material for anything with a material input: wood, paper, cloth, stone, ceramic, leaf, wax, frosted glass, clear water.',
  notes: 'Connect its output `material` to the input `material` of a shape, a text or an imported model. Sizes are real, so set `scale` after the size of the scene. In code the same materials are functions: `stock.oak()` from the library.',
  tags: ['wood', 'oak', 'walnut', 'pine', 'paper', 'cardboard', 'cloth', 'fabric', 'linen', 'denim', 'marble', 'granite', 'stone', 'concrete', 'plaster', 'clay', 'ceramic', 'leaf', 'wax', 'water', 'texture'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    kind: p.choice<StockName>('oak', STOCK_NAMES, { group: 'Material' }),
    scale: p.float(1, { min: 0.001, max: 1000, scale: 'log', group: 'Material', description: 'How many scene units show one millimetre of the real thing. 1 is right where one unit is one millimetre. Larger makes the grain coarser.' }),
    recolor: p.bool(false, { group: 'Colour', description: 'Takes the colour below in place of its own.' }),
    color: p.color([0.12, 0.28, 0.4], { group: 'Colour', description: 'Linear light, not sRGB.' }),
    size: p.float(50, { min: 0.01, max: 10000, scale: 'log', group: 'Material', description: 'Thickness of the body in scene units, for frosted glass and water. For a leaf its length.' }),
  },
  inputs: {}, outputs: { material: { type: 'material' } },
  cook: ({ params: q }) => ({ outputs: { material: stockMaterial(q.kind, { scale: q.scale, size: q.size, ...(q.recolor ? { color: q.color } : {}) }) } }),
});

const sampler = defineGenerator({
  id: 'material.sampler', version: '1.0.0', category: 'material',
  title: 'Sampler of stock materials', summary: 'All stock materials of the library side by side with their names, to choose from. One unit is one millimetre.',
  notes: 'Every material lies on a ball and on a slab. The leaf is a leaf, and the wax is a candle that glows from within.',
  tags: ['materials', 'swatches', 'samples', 'test'], temporal: 'static', cost: { cookMs: 120, triangles: 90000, instances: 90 },
  params: { columns: p.int(5, { min: 2, max: 10, group: 'Layout' }), names: p.bool(true, { group: 'Layout' }) },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const step = 92, deep = 124, rows = Math.ceil(STOCK_NAMES.length / q.columns), slab = roundBox(70, 9, 70, 1.6), ball = 24, ink = { name: 'ink', baseColor: [0.75, 0.73, 0.68] as const, metallic: 0, roughness: 0.6 };
    const instances = STOCK_NAMES.flatMap((name, i): InstanceSet[] => {
      const x = ((i % q.columns) - (q.columns - 1) / 2) * step, z = (Math.floor(i / q.columns) - (rows - 1) / 2) * deep, here = (): ReturnType<typeof xform> => xform().translate(x, 0, z), m = STOCK[name](), lift = m.transmission ? 0.4 : 0.05;
      const label = q.names ? letterRow(name, { size: 7.5, depth: 0.8, weight: 110 }).map(({ mesh, at, sign }) => fixed(`name ${name} ${sign}`, mesh, ink, at.map(([u, v]) => here().translate(u, 0.4, 45.5 - v)))) : [];
      if (name === 'leaf') {
        const blade = leafBlade(64, 25), leaves = [0, 0.35, 1].map((autumn, k) => fixed(`leaf ${k + 1}`, blade, stock.leaf({ length: 64, autumn }), [here().translate([-30, -32, -30][k], [6, 6, 6][k], [27, 0, -27][k]).rotateY([0.1, -0.05, 0.12][k])]));
        return [...leaves, ...label];
      }
      if (name === 'wax') {
        const top = 52, candle = lathe([[0, 0], [19, 0], [20, 1], [20, top - 1.5], [18.8, top], [15, top - 2.6], [7, top - 4], [0, top - 4.4]], 96);
        return [fixed('slab wax', slab, m, [here()]), fixed('candle', candle, stock.wax({ flame: { y: top, reach: 13, glow: 1.3 } }), [here().translate(0, 9, 0)]), fixed('wick', roundCone(0.8, 0.6, 9, 0.3), { name: 'wick', baseColor: [0.02, 0.017, 0.015], metallic: 0, roughness: 0.9 }, [here().translate(0, top + 4, 0)]), ...label];
      }
      return [fixed(`slab ${name}`, slab, m, [here().translate(0, lift, 0)]), fixed(`ball ${name}`, UNIT_SPHERE, { ...STOCK[name]({ scale: 1 / ball }), ...(m.absorption ? { absorption: m.absorption } : {}) }, [here().translate(0, 9.1 + ball + 2 * lift, 0).rotateZ(0.3).rotateY(0.6).scale(ball)]), ...label];
    });
    return { outputs: { scene: { kind: 'scene', lights: [], instances } } };
  },
});
export const stockGenerators: readonly AnyGenerator[] = [stockNode, sampler];
