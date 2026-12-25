import { describe, expect, it } from 'vitest';
import { createLibrary } from '@genesis/library';
import { Cooker } from '@genesis/runtime';
import { measure, mixDown, networkOf, planOf, renderVoice, stageOf } from '../src/index.ts';
import scene from '../../../scenes/perpetual-machine.scene.ts';
import track from '../../../scenes/sound/perpetual-machine/index.ts';
import order from '../../../scenes/perfect-order.scene.ts';
import orderTrack from '../../../scenes/sound/perfect-order/index.ts';
import cathedral from '../../../scenes/infinite-cathedral.scene.ts';
import cathedralTrack from '../../../scenes/sound/infinite-cathedral/index.ts';
// A scene with land and weather needs a graphics card, but what it sounds like does not.
import { audible } from '../../agent/src/sound-worker.ts';
import world from '../../../scenes/world-engine.scene.ts';
import worldTrack from '../../../scenes/sound/world-engine/index.ts';
import emergence from '../../../scenes/emergence.scene.ts';
import emergenceTrack from '../../../scenes/sound/emergence/index.ts';

describe.each([['Perpetual Machine', scene, track], ['Perfect Order', order, orderTrack], ['Infinite Cathedral', cathedral, cathedralTrack], ['World Engine', world, worldTrack], ['Emergence', emergence, emergenceTrack]] as const)('the sound of %s', (_, scene, track) => {
  it('comes from events of the scene, and stays below full scale', async () => {
    const stage = stageOf(await new Cooker(createLibrary()).cook(audible(scene, createLibrary())), scene), t0 = performance.now(), plan = planOf(track, stage), t1 = performance.now();
    const voices = new Map(plan.voices.map((v) => [v.id, renderVoice(v, plan)])), t2 = performance.now(), all = mixDown(plan, voices), t3 = performance.now();
    const m = measure(all);
    if (process.env['SOUND_REPORT']) { console.log({ plan: t1 - t0, voices: t2 - t1, mix: t3 - t2, measure: performance.now() - t3, bytes: JSON.stringify(plan).length }); console.log('mix', m); for (const v of plan.voices) console.log(v.id, measure(mixDown(plan, voices, v.id))); }
    expect(m.peak).toBeLessThan(-1); expect(m.loudness).toBeGreaterThan(-40);
    expect(networkOf(track, stage.stream, stage.value).boxes.every((b) => !b.says.includes('does not have'))).toBe(true);
  }, 60_000);
});
