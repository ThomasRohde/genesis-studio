import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { stageOf, planOf } from '@genesis/sound';
import type { ContactStream, SceneDocument } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';
import scene from '../../../scenes/infinite-cathedral.scene.ts';
import track from '../../../scenes/sound/infinite-cathedral/index.ts';

const stageAt = async (offset: number) => {
  const doc: SceneDocument = { ...scene, nodes: scene.nodes.map((n) => (n.id === 'camera' ? { ...n, params: { ...n.params, offset } } : n)) };
  return stageOf(await new Cooker(createLibrary()).cook(doc), doc);
};

describe('what the camera passes in the cathedral', () => {
  it('meets one crossing and one doorway, and smaller halls only where a wall stands', async () => {
    const stage = await stageAt(0), of = (n: string) => (stage.stream(`camera.${n}`) as ContactStream).events();
    expect(of('step')).toHaveLength(16); expect(of('crossing')).toHaveLength(1); expect(of('doorway')).toHaveLength(1); expect(of('rib')).toHaveLength(2);
    const [into, out] = of('rib').map((e) => e.t);
    expect(of('crossing')[0].t).toBeGreaterThan(into); expect(of('crossing')[0].t).toBeLessThan(out);
    expect(of('opening').length).toBeGreaterThan(5); expect(of('opening').filter((e) => e.t > into && e.t < out)).toHaveLength(0);
  });
  it('sounds the same one round later, when everything is three times smaller', async () => {
    const [a, b] = (await Promise.all([stageAt(0), stageAt(1)])).map((s) => planOf(track, s));
    a.voices.forEach((v, i) => v.banks.forEach((bank, j) => bank.touches.forEach((x, k) => x.forEach((n, m) => expect(Math.abs(b.voices[i].banks[j].touches[k][m] - n)).toBeLessThan(m === 0 ? 0.006 : 0.02)))));
  });
});
