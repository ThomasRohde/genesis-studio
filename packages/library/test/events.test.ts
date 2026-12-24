import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { defineScene, ref, xform, type Contact, type ContactStream, type EventsValue, type InstanceSet, type ParamValue, type SceneValue } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';

const DURATION = 12;
async function cook(generator: string, params: Record<string, ParamValue>): Promise<{ events: EventsValue; scene: SceneValue }> {
  const cooked = await new Cooker(createLibrary()).cook(defineScene({ name: 'x', title: 'x', seed: 1, duration: DURATION, fps: 24, loop: true, nodes: [{ id: 'a', generator, params }, { id: 'c', generator: 'camera.orbit' }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: DURATION, camera: ref('c', 'camera') }] }));
  return { events: cooked.outputOf(ref('a', 'events')) as EventsValue, scene: cooked.scene };
}
const list = (v: EventsValue, name: string): readonly Contact[] => (v.streams[name] as ContactStream).events();
const small = { crownRows: 0 };
/** Generator, parameters, and how many events each stream must have. */
const cases: readonly [string, Record<string, ParamValue>, Record<string, number>][] = [
  ['mechanics.epicyclic-train', {}, { ring: 6 * 96, sun: 6 * 96 }],
  ['mechanics.epicyclic-train', { sunTeeth: 30, planetTeeth: 15, planets: 3 }, { ring: 3 * 60, sun: 3 * 60 }],
  ['mechanics.tourbillon', {}, { crown: 240, balance: 72 }],
  ['mechanics.tourbillon', { turns: -2, crownTeeth: 60, wheelTeeth: 40, beats: 10, phase: 48 }, { crown: 120, balance: 20 }],
  ['mechanics.wave-cam', small, { steps: 8 * 144, ruby: 144 }],
  ['mechanics.wave-cam', { ...small, lobes: 12, ballRadius: 10, lift: 10, rubyBalls: 0, rubySeat: 3 }, { steps: 12 * 192 }],
];
describe('events of the mechanisms', () => {
  it.each(cases)('%s %j has every event of a loop once', async (id, params, counts) => {
    const { events } = await cook(id, params), again = (await cook(id, params)).events;
    expect(Object.keys(events.streams).filter((k) => events.streams[k].kind === 'contacts').sort()).toEqual(Object.keys(counts).sort());
    for (const [name, n] of Object.entries(counts)) {
      const all = list(events, name);
      expect(all, name).toHaveLength(n); expect(all).toEqual(list(again, name));
      expect(all.every((e, i) => e.t >= 0 && e.t < DURATION && (i === 0 || e.t >= all[i - 1].t) && e.speed > 0)).toBe(true);
      // Even steps for each part, also over the seam.
      for (const part of new Set(name === 'balance' ? [] : all.map((e) => e.part))) {
        const own = all.filter((e) => e.part === part), step = DURATION / own.length;
        own.forEach((e, i) => expect((i + 1 < own.length ? own[i + 1].t : own[0].t + DURATION) - e.t).toBeCloseTo(step, 5));
      }
    }
  });
  it('happens where the parts are in the picture', async () => {
    const at = (s: SceneValue, name: string, t: number, i: number): number[] => { const set = s.instances.find((x) => x.name === name) as InstanceSet, m = new Float32Array(set.count * 12); set.sample(t, m, 0); return [m[i * 12 + 3], m[i * 12 + 7], m[i * 12 + 11]]; };
    const cam = await cook('mechanics.wave-cam', small), e = list(cam.events, 'ruby')[40], ball = at(cam.scene, 'ruby balls', e.t, 0);
    expect(Math.hypot(ball[0] - e.at[0], ball[2] - e.at[2])).toBeLessThan(1e-3); expect(ball[1] - e.at[1]).toBeCloseTo(40 / 3, 3);
    // At the moment of the contact a tooth of the planet points straight at the ring.
    const train = await cook('mechanics.epicyclic-train', {}), c = list(train.events, 'ring')[100], set = train.scene.instances.find((x) => x.name === 'planet wheels')!, m = new Float32Array(set.count * 12);
    set.sample(c.t, m, 0);
    const o = c.part * 12, out = [c.at[0] - m[o + 3], c.at[2] - m[o + 11]], teeth = Array.from({ length: 24 }, (_, i) => xform().matrix(m.slice(o, o + 12)).rotateY((i / 24) * Math.PI * 2).m).map((x) => (x[0] * out[0] + x[8] * out[1]) / Math.hypot(...out));
    expect(Math.max(...teeth)).toBeCloseTo(1, 6);
  });
  it('is not computed before somebody asks', async () => { const { events } = await cook('mechanics.epicyclic-train', {}); expect(typeof (events.streams['ring'] as ContactStream).events).toBe('function'); });
});
