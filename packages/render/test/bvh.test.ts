import { describe, expect, it } from 'vitest';
import { createRandom, type MeshData } from '@genesis/sdk';
import { circle, extrude } from '@genesis/geometry';
import { buildBlas, BvhBuilder, LEAF, MESH_LEVELS, NODE_FLOATS } from '../src/bvh.ts';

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
  it('follows boxes that move', () => {
    const b = new BvhBuilder(), at = random(700, 40); b.build(at, 700, 2);
    for (let turn = 0; turn < 20; turn++) {
      for (let i = 0; i < 700; i++) for (let k = 0; k < 3; k++) { const d = Math.sin(i * 7 + turn * 0.3 + k); at[i * 6 + k] += d; at[i * 6 + 3 + k] += d; }
      const t = b.follow(at, 700, 2); check(t.nodes, t.nodeCount, t.order, at, 700);
    }
    const few = random(30, 5), t = b.follow(few, 30, 2); check(t.nodes, t.nodeCount, t.order, few, 30);
  });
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
  /** Parts whose sizes span many powers of ten, as in drawings from other programs. The best cut takes them off a few at a time. */
  const uneven = [0, 1, 2].flatMap((axis) => Array.from({ length: 33 }, (_, i) => { const s = 1e12 * 0.25 ** i, c = [0, 0, 0]; c[axis] = s; return { c, s }; }));
  it('halves what would go too deep', () => {
    const boxes = new Float32Array(uneven.flatMap(({ c, s }) => [...c.map((x) => x - s / 100), ...c.map((x) => x + s / 100)])), n = uneven.length;
    expect(new BvhBuilder().build(boxes, n, 4).depth).toBeGreaterThan(MESH_LEVELS);
    for (const levels of [6, 8, MESH_LEVELS]) { const b = new BvhBuilder().build(boxes, n, 4, levels); expect(b.depth).toBeLessThanOrEqual(levels); check(b.nodes, b.nodeCount, b.order, boxes, n); }
    const positions = new Float32Array(uneven.flatMap(({ c: [x, y, z], s }) => [x, y, z, x + s / 100, y, z, x, y + s / 100, z + s / 100]));
    const mesh: MeshData = { kind: 'mesh', key: 'uneven', positions, normals: positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), indices: Uint32Array.from({ length: n * 3 }, (_, i) => i) };
    expect(buildBlas(mesh).depth).toBeLessThanOrEqual(MESH_LEVELS);
  });
  it('leaves every tree that fits exactly as it was', () => {
    for (const n of [9, 700, 5000]) {
      const boxes = random(n, 60), free = new BvhBuilder().build(boxes, n, 4), nodes = free.nodes.slice(0, free.nodeCount * NODE_FLOATS), order = free.order.slice(0, n), same = new BvhBuilder().build(boxes, n, 4, free.depth);
      expect(new Uint8Array(same.nodes.slice(0, same.nodeCount * NODE_FLOATS).buffer)).toEqual(new Uint8Array(nodes.buffer)); expect(same.order.slice(0, n)).toEqual(order);
    }
  });
});
