import { describe, expect, it } from 'vitest';
import { defineGenerator, defineScene, GeneratorRegistry, MAX_BATCHED_STEPS, p, ref, type SceneDocument } from '@genesis/sdk';
import { orbitCamera } from '@genesis/library';
import { Cooker } from '../src/index.ts';

/** Records what the runtime asks for. No GPU work happens here. */
function bench(): { log: string[]; batches: number[]; cooker: Cooker; doc: (o?: { gain?: number; fps?: number; push?: number; swell?: number }) => SceneDocument } {
  const log: string[] = [], batches: number[] = [];
  let open = 0;
  const device = {
    createCommandEncoder: () => { open = 0; return { finish: () => ({}) }; },
    queue: { submit: () => { batches.push(open); }, onSubmittedWorkDone: async () => undefined },
  } as unknown as GPUDevice;
  const sim = (id: string, timestep: number, wired: boolean) => defineGenerator({
    id, version: '1.0.0', category: 'simulation', title: id, summary: id, temporal: 'stateful',
    params: { gain: p.float(1, { min: 0, max: 9 }), push: p.float(0, { min: 0, max: 9, live: true }) }, inputs: wired ? { from: { type: 'scene' } } : {}, outputs: { scene: { type: 'scene' } },
    cook: ({ context }) => {
      log.push(`cook ${id} ${context.fps} ${context.shutterSeconds.toFixed(4)}`);
      return {
        outputs: { scene: { kind: 'scene', instances: [], lights: [] } },
        simulation: { timestep, reset: () => { log.push(`reset ${id}`); }, step: (i) => { open++; log.push(`${id} ${i}`); }, present: () => { log.push(`present ${id}`); } },
      };
    },
  });
  const registry = new GeneratorRegistry().register(sim('test.producer', 1 / 20, false), sim('test.consumer', 1 / 10, true), orbitCamera);
  const doc = ({ gain = 1, fps = 24, push = 0, swell = 0 } = {}): SceneDocument => defineScene({
    name: 'x', title: 'x', seed: 1, duration: 4, fps, loop: false, output: [ref('b', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('c', 'camera') }],
    nodes: [{ id: 'b', generator: 'test.consumer', params: { gain }, inputs: { from: ref('a', 'scene') } }, { id: 'a', generator: 'test.producer', params: { push } }, { id: 'c', generator: 'camera.orbit' }],
    ...(swell ? { tracks: [{ node: 'b', param: 'push', keys: [{ t: 0, value: 0 }, { t: 4, value: swell }] }] } : {}),
  });
  return { log, batches, cooker: new Cooker(registry, device), doc };
}
const steps = (log: string[]): string[] => log.filter((l) => !l.startsWith('cook'));

describe('stepping simulations', () => {
  it('interleaves by time, producers first, and presents once', async () => {
    const { log, cooker, doc } = bench();
    await cooker.cook(doc());
    expect(await cooker.advance(0.1)).toBe(true);
    expect(steps(log)).toEqual(['reset test.producer', 'reset test.consumer', 'test.producer 0', 'test.consumer 0', 'test.producer 1', 'test.producer 2', 'test.consumer 1', 'present test.producer', 'present test.consumer']);
    log.length = 0;
    expect(await cooker.advance(0.1)).toBe(false);
    expect(log).toEqual([]);
  });
  it('steps forwards from where it is and replays from zero to go back', async () => {
    const { log, cooker, doc } = bench();
    await cooker.cook(doc());
    await cooker.advance(0.1); log.length = 0;
    await cooker.advance(0.15);
    expect(log).toEqual(['test.producer 3', 'present test.producer']);
    log.length = 0;
    await cooker.advance(0);
    expect(steps(log)).toEqual(['reset test.producer', 'reset test.consumer', 'test.producer 0', 'test.consumer 0', 'present test.producer', 'present test.consumer']);
  });
  it('replays the producer when only the consumer cooked again', async () => {
    const { log, cooker, doc } = bench();
    await cooker.cook(doc());
    await cooker.advance(0.1); log.length = 0;
    await cooker.cook(doc({ gain: 2 }));
    await cooker.advance(0.1);
    expect(log.filter((l) => l.startsWith('cook'))).toHaveLength(1);
    expect(log.filter((l) => l.startsWith('reset'))).toEqual(['reset test.producer', 'reset test.consumer']);
    expect(log.filter((l) => /producer \d/.test(l))).toHaveLength(3);
  });
  it('replays when a live value changed, so that a picture does not depend on what was rendered before', async () => {
    const { log, cooker, doc } = bench(), resets = (): string[] => log.filter((l) => l.startsWith('reset'));
    await cooker.cook(doc());
    await cooker.advance(0.1); log.length = 0;
    await cooker.cook(doc({ push: 3 })); // the producer changed, and the consumer read its history
    expect(await cooker.advance(0.1)).toBe(true);
    expect(log.filter((l) => l.startsWith('cook'))).toEqual([]);
    expect(resets()).toEqual(['reset test.producer', 'reset test.consumer']);
    log.length = 0;
    await cooker.cook(doc({ push: 3, swell: 2 })); // a track counts like a value
    await cooker.advance(0.1);
    expect(resets()).toHaveLength(2);
    log.length = 0;
    await cooker.cook(doc({ push: 3, swell: 2 }));
    expect(await cooker.advance(0.1)).toBe(false);
    expect(await cooker.advance(0.2)).toBe(true);
    expect(resets()).toEqual([]);
  });
  it('lets a slider act on the running simulation, and replays for the next exact picture', async () => {
    const { log, cooker, doc } = bench(), resets = (): string[] => log.filter((l) => l.startsWith('reset'));
    await cooker.cook(doc());
    await cooker.advance(0.1); log.length = 0;
    await cooker.cook(doc({ push: 3 }));
    expect(await cooker.advance(0.1, undefined, true)).toBe(true);
    expect(log).toEqual(['present test.producer', 'present test.consumer']);
    await cooker.cook(doc());
    log.length = 0; await cooker.advance(0.1); // back where it was before any step was taken: the history is still true
    expect(resets()).toEqual([]);
    await cooker.cook(doc({ push: 3 }));
    await cooker.advance(0.2, undefined, true);
    expect(resets()).toEqual([]);
    await cooker.cook(doc());
    await cooker.advance(0.2); // steps were taken with the other value
    expect(resets()).toHaveLength(2);
  });
  it('keeps each submission short', async () => {
    const { batches, cooker, doc } = bench();
    await cooker.cook(doc());
    await cooker.advance(2);
    expect(Math.max(...batches)).toBeLessThanOrEqual(MAX_BATCHED_STEPS);
    expect(batches.reduce((a, b) => a + b)).toBe(41 + 21);
  });
  it('cooks again when the frame rate changes, because bounds depend on the shutter', async () => {
    const { log, cooker, doc } = bench();
    await cooker.cook(doc()); log.length = 0;
    await cooker.cook(doc({ fps: 30 }));
    expect(log).toContain('cook test.producer 30 0.0167');
  });
});
