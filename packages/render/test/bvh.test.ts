import { describe, expect, it } from 'vitest';
import { createRandom } from '@genesis/sdk';
import { circle, extrude } from '@genesis/geometry';
import { buildBlas, BvhBuilder, LEAF, NODE_FLOATS } from '../src/bvh.ts';

function check(nodes: Float32Array, nodeCount: number, order: Uint32Array, boxes: Float32Array, count: number): void {
  const bits = new Uint32Array(nodes.buffer, nodes.byteOffset, nodes.length), seen = new Set<number>();
  const visit = (n: number): void => {
    for (const s of [0, 8]) {
      const o = n * NODE_FLOATS + s, r = bits[o + 3];
      if (!(r & LEAF)) { expect(r).toBeLessThan(nodeCount); visit(r); continue; }
      const first = r & 0xffffff, size = (r >>> 24) & 0x3f;
      for (let i = first; i < first + size; i++) {
        const q = order[i];
        expect(seen.has(q)).toBe(false);
        seen.add(q);
        for (let k = 0; k < 3; k++) { expect(nodes[o + k]).toBeLessThanOrEqual(boxes[q * 6 + k]); expect(nodes[o + 4 + k]).toBeGreaterThanOrEqual(boxes[q * 6 + 3 + k]); }
      }
    }
  };
  visit(0);
  expect(seen.size).toBe(count);
}
const random = (n: number, spread: number): Float32Array => {
  const r = createRandom(n), b = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const c = r.range(-spread, spread), e = r.range(0, 1); b[i * 6 + k] = c - e; b[i * 6 + 3 + k] = c + e; }
  return b;
};

describe('BVH holds every primitive exactly once inside its boxes', () => {
  it.each([[0, 1], [1, 1], [2, 1], [3, 50], [1000, 50], [500, 0]])('%i boxes, spread %i', (n, spread) => {
    const boxes = random(n, spread), b = new BvhBuilder().build(boxes, n, 2);
    if (n) check(b.nodes, b.nodeCount, b.order, boxes, n);
    else expect(b.nodeCount).toBe(1);
  });
  it('has room for its one node when there is nothing in the scene', () => {
    const t = new BvhBuilder().build(new Float32Array(0), 0, 2);
    expect(t.nodeCount).toBe(1); expect(t.nodes.length).toBeGreaterThanOrEqual(NODE_FLOATS);
  });
  it('reuses its memory for smaller builds', () => {
    const builder = new BvhBuilder();
    builder.build(random(800, 20), 800, 2);
    const boxes = random(17, 20), b = builder.build(boxes, 17, 2);
    check(b.nodes, b.nodeCount, b.order, boxes, 17);
  });
  it('stays shallow enough for the GPU stack', () => {
    expect(buildBlas(extrude({ outer: circle(100, 1024), holes: [circle(90, 1024)] }, { y0: 0, y1: 1, bevel: 0.1, bevelSegments: 4 })).depth).toBeLessThan(30);
  });
});
