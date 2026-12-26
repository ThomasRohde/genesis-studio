import { describe, expect, it } from 'vitest';
import { createLibrary } from '@genesis/library';
import { Cooker } from '@genesis/runtime';
import { defineScene, ref, type CameraPose } from '@genesis/sdk';
import { spotOf } from '../src/ui/handles.ts';
import { aimsOf, isSlip, placeOf, type Dot, type Ink } from '../src/ui/ink.ts';
import { isPictureLink, wordsFor } from '../src/ui/showing.ts';
import { under } from '../src/ui/under.ts';

const ring: Ink = { kind: 'pen', dots: Array.from({ length: 24 }, (_, i): Dot => [0.5 + 0.1 * Math.cos((i / 23) * 2 * Math.PI), 0.5 + 0.1 * Math.sin((i / 23) * 2 * Math.PI)]) };
describe('marks on a picture', () => {
  it('say where they lie', () => {
    expect(placeOf({ kind: 'arrow', dots: [[0.9, 0.8], [0.2, 0.3]] })).toEqual([0.9, 0.8, 0.2, 0.3]);
    expect(placeOf({ kind: 'box', dots: [[0.9, 0.8], [0.2, 0.3]] })).toEqual([0.2, 0.3, 0.9, 0.8]);
  });
  it('mean the point of an arrow, the inside of a ring, and what a line runs over', () => {
    expect(aimsOf({ kind: 'arrow', dots: [[0.9, 0.8], [0.2, 0.3]] })).toEqual([[0.2, 0.3]]);
    expect(aimsOf(ring)).toHaveLength(25); expect(aimsOf(ring).some(([x, y]) => Math.hypot(x - 0.5, y - 0.5) < 0.01)).toBe(true);
    const line: Ink = { kind: 'pen', dots: [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]] }; expect(aimsOf(line)).toEqual(line.dots);
    expect(aimsOf({ kind: 'words', dots: [[0, 0]], text: 'More' })).toEqual([]);
  });
  it('are left out when they were a slip of the hand', () => { expect(isSlip({ kind: 'box', dots: [[0.5, 0.5], [0.501, 0.501]] })).toBe(true); expect(isSlip({ kind: 'words', dots: [[0, 0]], text: ' ' })).toBe(true); expect(isSlip(ring)).toBe(false); });
});
describe('words beside a picture', () => {
  it('stand in when a person writes none', () => { const p = { id: '0123456789abcdef', from: 'paste' as const }; expect(wordsFor(' ', [])).toBe(''); expect(wordsFor('', [p])).toBe('Look at this picture.'); expect(wordsFor('', [{ ...p, marks: [{ kind: 'pen', at: [0, 0, 1, 1] }] }])).toContain('marked'); expect(wordsFor(' Red ', [p])).toBe('Red'); });
  it('are told apart from the bare address of a picture', () => { expect(isPictureLink(' https://example.com/a/b.JPG?w=200 ')).toBe(true); for (const x of ['https://example.com/', 'look at https://example.com/a.png', 'a.png']) expect(isPictureLink(x)).toBe(false); });
});

it('knows what lies under a mark: the nearest thing, and nothing beside it', async () => {
  const document = defineScene({
    name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true,
    nodes: [{ id: 'ball', label: 'Red ball', generator: 'shape.sphere@1', params: { diameter: 20, x: -40, y: 0 } }, { id: 'box', generator: 'shape.box@1', params: { width: 20, height: 20, depth: 20, x: 40, y: 0 } }, { id: 'wall', generator: 'shape.box@1', params: { width: 400, height: 300, depth: 2, y: -100, z: -80 } }, { id: 'cam', generator: 'camera.orbit@1' }],
    output: [ref('wall', 'scene'), ref('ball', 'scene'), ref('box', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('cam', 'camera') }],
  });
  const cooked = await new Cooker(createLibrary()).cook(document), pose: CameraPose = { position: [0, 10, 300], target: [0, 10, 0], focalLength: 50, fStop: Infinity }, ratio = 16 / 9;
  const s = { document, pose, time: 0, ratio, outputOf: (r: Parameters<typeof cooked.outputOf>[0]) => cooked.outputOf(r), titleOf: (id: string) => document.nodes.find((n) => n.id === id)?.label ?? id };
  const at = (x: number, y: number, z: number): Dot => { const q = spotOf(pose, ratio, [x, y, z]); return [q.x, q.y]; };
  expect(under(s, [at(-40, 10, 0)])[0]?.node).toBe('ball'); expect(under(s, [at(-40, 10, 0)])[0]?.label).toContain('Red ball');
  expect(under(s, [at(40, 10, 0)])[0]?.node).toBe('box');
  expect(under(s, [at(0, 10, 0)])[0]?.node).toBe('wall');
  expect(under({ ...s, pose: { ...pose, target: [0, 10, 900] } }, [[0.5, 0.5]])).toEqual([]);
});
