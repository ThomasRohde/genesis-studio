import type { Picture, WorkView } from '@genesis/agent/work';
import { createLibrary } from '@genesis/library';
import { Cooker } from '@genesis/runtime';
import { defineScene, ref, type CameraPose } from '@genesis/sdk';
import { expect, it } from 'vitest';
import { spotOf } from '../src/ui/handles.ts';
import { aimsOf, isSlip } from '../src/ui/ink.ts';
import { nextNumber, pinsOf, stillThere } from '../src/ui/pins.ts';
import { under, type Scenery } from '../src/ui/under.ts';

const shown = (id: string, number: string): Picture => ({ id, from: 'studio', scene: 'x', time: 0, marks: [{ kind: 'spot', at: [0.5, 0.5, 0.5, 0.5], text: number }] });
const view = (x: object): WorkView => ({ tasks: [], notes: [], round: null, status: 'idle', says: null, ...x }) as never;
it('keeps a pin for each comment until the round is decided, with the answer of the agent', () => {
  expect(pinsOf(view({ tasks: [{ n: 1, text: 'Gold', pictures: [shown('a', '1')] }] }))).toMatchObject([{ number: '1', text: 'Gold', answer: null }]);
  const round = { at: 100, words: 'Gold', pictures: [shown('a', '1')] }, notes = [{ n: 2, at: 120, text: 'Darker', read: true, pictures: [shown('b', '2')], answer: 'It is darker now.' }, { n: 3, at: 130, text: 'No picture', read: false }];
  const all = pinsOf(view({ round, notes, status: 'working' }));
  expect(all).toMatchObject([{ number: '1', answer: null }, { number: '2', answer: 'It is darker now.' }]); expect(nextNumber(all)).toBe('3');
  expect(pinsOf(view({ round, status: 'review', says: 'All gold.' }))[0].answer).toBe('All gold.');
  // Answered notes of a round that is over are history.
  expect(pinsOf(view({ notes }))).toEqual([]); expect(nextNumber([])).toBe('1');
});
it('takes a click as it is, and leaves the meaning to the box when there is one', () => {
  expect(isSlip({ kind: 'spot', dots: [[0.5, 0.5]] })).toBe(false); expect(aimsOf({ kind: 'spot', dots: [[0.2, 0.3]] })).toEqual([[0.2, 0.3]]);
  expect(aimsOf({ kind: 'spot', dots: [[0.2, 0.3]], beside: true })).toEqual([]);
});
it('shows a pin only while it points at what the person meant', async () => {
  const scene = (x: number) => defineScene({
    name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true,
    nodes: [{ id: 'ball', generator: 'shape.sphere@1', params: { diameter: 20, x, y: 0 } }, { id: 'wall', generator: 'shape.box@1', params: { width: 400, height: 200, depth: 4, z: -80, y: 0 } }, { id: 'cam', generator: 'camera.orbit@1' }],
    output: [ref('wall', 'scene'), ref('ball', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('cam', 'camera') }],
  });
  const pose: CameraPose = { position: [0, 10, 300], target: [0, 10, 0], focalLength: 50, fStop: Infinity }, ratio = 16 / 9;
  const at = async (x: number, more: Partial<Scenery> = {}): Promise<Scenery> => { const document = scene(x), cooked = await new Cooker(createLibrary()).cook(document); return { document, pose, time: 0, ratio, outputOf: (r) => cooked.outputOf(r), titleOf: (id) => id, ...more }; };
  const now = await at(-40), q = spotOf(pose, ratio, [-40, 10, 0]), on = [...under(now, [[q.x, q.y]])], p: Picture = { id: 'a', from: 'studio', scene: 'x', time: 0, camera: { position: [0, 10, 300], target: [0, 10, 0], focalLength: 50 }, marks: [{ kind: 'spot', at: [q.x, q.y, q.x, q.y], text: '1', on }] };
  expect(on[0].node).toBe('ball'); expect(stillThere(p, now)).toBe(true);
  expect(stillThere(p, await at(40))).toBe(false);
  expect(stillThere(p, { ...now, pose: { ...pose, position: [30, 10, 300] } })).toBe(false);
  expect(stillThere(p, { ...now, document: { ...now.document, name: 'y' } })).toBe(false);
  // Without a name for the place, only the moment itself counts.
  const bare: Picture = { ...p, marks: [{ kind: 'spot', at: [0.1, 0.1, 0.1, 0.1], text: '1' }] };
  expect(stillThere(bare, now)).toBe(true); expect(stillThere(bare, { ...now, time: 1 })).toBe(false);
});
