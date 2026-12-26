import { defineGenerator, emptyScene, p, type Material, type Vec3 } from '@genesis/sdk';
import { moving } from '../instances.ts';
import { beforeGrowth } from '../surface/natural.ts';
import { dressing, materialOf, place, placing } from '../shapes/common.ts';

const FROM_FILE = 'from the file';
type Kind = (typeof dressing.material.options)[number];

export const importedModel = defineGenerator({
  id: 'model.imported', version: '1.0.0', category: 'shape', temporal: 'closed-form',
  title: 'Model',
  summary: 'A 3D model that a person brought into the project, with its place, size, angles and material.',
  notes: 'model.list names the models of the project, and only a person can add one. The model keeps its proportions, and `size` is its longest side. Its own materials show the images that came with the file. With another material the whole model takes that one, without images. Place and angles take keys, so it can move without being built again. The handles in the picture move it.',
  tags: ['import', 'mesh', 'glb', 'gltf', 'obj', 'stl', 'object'], cost: { cookMs: 30, triangles: 500_000, instances: 1 },
  params: {
    model: p.text('', { group: 'Model', description: 'Id from model.list, such as teapot-3fa9c1d2e4b5. The studio fills it in when you add the model to a scene.' }),
    size: p.float(100, { min: 0.1, max: 5000, scale: 'log', group: 'Size', description: 'Longest side.' }),
    ...placing, ...dressing,
    material: p.choice<typeof FROM_FILE | Kind>(FROM_FILE, [FROM_FILE, ...dressing.material.options], { group: 'Material', description: 'The materials of the model, or one for all of it. paint, lacquer, metal, glass and glow take the colour. The others have their own.' }),
  },
  inputs: { material: { type: 'material', optional: true, description: 'Takes the place of the material in the settings, on the whole model.' } },
  outputs: { scene: { type: 'scene' } },
  async cook({ params: q, signals: s, inputs, context }) {
    if (!q.model.trim()) { context.report('info', 'model.none', 'no model is chosen yet, so nothing shows'); return { outputs: { scene: emptyScene() } }; }
    const m = await context.model(q.model.trim()), at = place(s, m.max[1] * q.size), kind = q.material;
    const given = inputs.material ?? (kind === FROM_FILE ? null : materialOf({ ...q, material: kind }, Math.min(...m.max.map((x, k) => x - m.min[k])) * q.size)), one = given && beforeGrowth(given, q.size);
    // The file counts light that is swallowed per length of the model.
    const own = (x: Material): Material => (x.absorption ? { ...x, absorption: x.absorption.map((a) => a / q.size) as unknown as Vec3 } : x);
    return { outputs: { scene: { kind: 'scene', lights: [], instances: m.parts.map((part) => moving(part.name, part.mesh, one ?? own(part.material), 1, (t) => at(t).scale(q.size))) } } };
  },
});
