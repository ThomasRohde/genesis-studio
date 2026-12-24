import { defineGenerator, p, xform, type Material } from '@genesis/sdk';
import { extrude, circle } from '@genesis/geometry';
import { fixed, UNIT_SPHERE } from '../instances.ts';
import { F0, metals } from './metals.ts';

export const swatches = defineGenerator({
  id: 'material.swatches', version: '1.0.0', category: 'material',
  title: 'Material swatches', summary: 'Every stock material on a sphere and every finish on a disc. Used to judge light and to catch rendering regressions.',
  tags: ['calibration', 'test'], temporal: 'static', cost: { cookMs: 10, triangles: 6000, instances: 18 },
  params: { size: p.float(20, { min: 1, max: 200, unit: 'mm' }) },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const s = q.size, balls: Material[] = [metals.polishedSteel, metals.satinSteel, metals.gold, metals.bluedSteel, metals.inlaidBall, metals.rubyBall, metals.sapphire, { name: 'porcelain', baseColor: [0.72, 0.7, 0.66], metallic: 0, roughness: 0.35, coat: 1, coatRoughness: 0.04 }];
    const discs: Material[] = [metals.turned('turned', F0.steel, 0.24), metals.snailed('snailed', F0.brass), metals.perlage('perlage', [0.2, 0.205, 0.215], s * 0.24, s * 0.15), metals.geneva('geneva', F0.platinum, s * 0.25, 0.4)];
    const disc = extrude({ outer: circle(s, 128) }, { y0: 0, y1: s * 0.2, bevel: s * 0.04 });
    return { outputs: { scene: { kind: 'scene', lights: [], instances: [
      ...balls.map((m, i) => fixed(`ball ${m.name}`, UNIT_SPHERE, m, [xform().translate((i - (balls.length - 1) / 2) * s * 2.25, s, -s * 1.4).scale(s)])),
      ...discs.map((m, i) => fixed(`disc ${m.name}`, disc, m, [xform().translate((i - (discs.length - 1) / 2) * s * 2.6, 0, s * 1.6)])),
    ] } } };
  },
});
