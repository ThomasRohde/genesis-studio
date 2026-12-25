import { add, defineGenerator, p, transformScene, type AreaLight, type BeamLight, type Vec3 } from '@genesis/sdk';

export const moveInScene = defineGenerator({
  id: 'scene.move', version: '1.0.0', category: 'composition',
  title: 'Move',
  summary: 'Moves everything another node makes, or only one of its lights, and leaves that node as it is.',
  notes: 'Give it the scene of another node, and put its own scene in the output instead. A light that moves alone keeps facing the point it faced before. Haze and sky fill the whole scene, so they stay. The handles in the picture add this node when a person drags something that has no place of its own.',
  tags: ['place', 'position', 'light', 'layout'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    x: p.float(0, { min: -100_000, max: 100_000, group: 'Move', locked: true, description: 'Scene units along x, added to the place it had.' }),
    y: p.float(0, { min: -100_000, max: 100_000, group: 'Move', locked: true, description: 'Up.' }),
    z: p.float(0, { min: -100_000, max: 100_000, group: 'Move', locked: true }),
    light: p.text('', { group: 'Move', locked: true, label: 'Only this light', description: 'The name of one light or beam. Empty moves everything.' }),
  },
  inputs: { scene: { type: 'scene' } }, outputs: { scene: { type: 'scene' } },
  cook({ params: q, inputs: { scene }, context }) {
    const by: Vec3 = [q.x, q.y, q.z], only = q.light;
    if (only) {
      if (![...scene.lights, ...(scene.beams ?? [])].some((l) => l.name === only)) context.report('warning', 'move.no-light', `there is no light called "${only}" to move`);
      const one = <L extends AreaLight | BeamLight>(l: L): L => (l.name === only ? { ...l, position: add(l.position, by) } : l);
      return { outputs: { scene: { ...scene, lights: scene.lights.map(one), ...(scene.beams ? { beams: scene.beams.map(one) } : {}) } } };
    }
    const all = <L extends AreaLight | BeamLight>(l: L): L => ({ ...l, position: add(l.position, by), target: add(l.target, by) });
    const moved = transformScene(scene, { kind: 'motion', dynamic: false, sample: (_t, out) => { [1, 0, 0, q.x, 0, 1, 0, q.y, 0, 0, 1, q.z].forEach((v, i) => { out[i] = v; }); } });
    return { outputs: { scene: {
      ...moved, lights: scene.lights.map(all), ...(scene.beams ? { beams: scene.beams.map(all) } : {}),
      ...(scene.beamRegion ? { beamRegion: { min: add(scene.beamRegion.min, by), max: add(scene.beamRegion.max, by) } } : {}),
    } } };
  },
});
