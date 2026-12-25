import type { MeshData } from '@genesis/sdk';

/**
 * Binary BVH in the Aila-Laine layout: each 64-byte node stores both children's boxes, so one fetch decides both.
 * Words 3 and 7 hold the child references. A leaf reference is LEAF | (count << 24) | first, count ≤ 63.
 */
export const LEAF = 0x80000000;
export const NODE_FLOATS = 16;
/** Levels of the tree of a mesh that the stack of the path tracer has room for. */
export const MESH_LEVELS = 30;

export interface Bvh {
  readonly nodes: Float32Array;
  readonly nodeCount: number;
  /** Leaf order → primitive index. */
  readonly order: Uint32Array;
  readonly depth: number;
}

const area = (o: Float32Array, i: number): number => {
  const x = o[i + 3] - o[i], y = o[i + 4] - o[i + 1], z = o[i + 5] - o[i + 2];
  return x < 0 ? 0 : x * y + y * z + z * x;
};
const grow = (run: Float32Array, box: Float32Array, i: number): void => {
  for (let c = 0; c < 3; c++) { if (box[i + c] < run[c]) run[c] = box[i + c]; if (box[i + 3 + c] > run[c + 3]) run[c + 3] = box[i + 3 + c]; }
};

const NO_BOX = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), NO_BINS = Float32Array.from({ length: 12 * 6 }, (_, i) => NO_BOX[i % 6]);

/** Reusable scratch memory, because the top level is rebuilt for every sample of the shutter. */
export class BvhBuilder {
  private order = new Uint32Array(0);
  private centres = new Float32Array(0);
  /** Even a tree over nothing has one node. */
  private nodes = new Float32Array(NODE_FLOATS);
  private bits = new Uint32Array(this.nodes.buffer);
  private readonly bins = 12;
  private readonly binBox = new Float32Array(12 * 6);
  private readonly binCount = new Uint32Array(12);
  private readonly right = new Float32Array(12);
  private readonly run = new Float32Array(6);
  private boxStack = new Float32Array(6 * 128);
  private next = 0;
  private deepest = 0;
  private levels = 128;
  private quick = false;

  /** `boxes` holds min and max per primitive (6 floats). The result aliases scratch memory until the next build. A tree never gets deeper than `levels`. `quick` looks for cuts only along the longest side, in a third of the time. */
  build(boxes: Float32Array, count: number, leafSize: number, levels = 128, quick = false): Bvh {
    this.levels = levels; this.quick = quick; this.kept = { count, age: 0 };
    if (this.order.length < count) {
      this.order = new Uint32Array(count);
      this.centres = new Float32Array(count * 3);
      this.nodes = new Float32Array(Math.max(1, count) * NODE_FLOATS);
      this.bits = new Uint32Array(this.nodes.buffer);
    }
    for (let i = 0; i < count; i++) {
      this.order[i] = i;
      for (let k = 0; k < 3; k++) this.centres[i * 3 + k] = (boxes[i * 6 + k] + boxes[i * 6 + 3 + k]) * 0.5;
    }
    this.next = 1;
    this.deepest = 0;
    if (count === 0) {
      this.nodes.fill(0, 0, 16);
      this.emptySide(0, 0); this.emptySide(0, 1);
    } else {
      const box = this.boxStack.subarray(0, 6);
      this.bound(boxes, 0, count, box);
      const mid = count > 1 ? this.within(this.split(boxes, 0, count, box, count <= leafSize), 0, count, leafSize, 0) : 0;
      if (mid > 0) this.children(0, boxes, 0, mid, count, leafSize, 1);
      else { this.side(0, 0, box, (LEAF | (count << 24)) >>> 0); this.emptySide(0, 1); }
    }
    return { nodes: this.nodes, nodeCount: this.next, order: this.order, depth: this.deepest };
  }

  private kept = { count: -1, age: 0 };
  /**
   * The tree of the last call with the boxes where they are now. Things that move from one picture to the next stay near their neighbours,
   * so the order still fits, and only the bounds have to follow. After some pictures, or with another number of boxes, it builds a new one.
   */
  follow(boxes: Float32Array, count: number, leafSize: number, levels = 128, quick = false): Bvh {
    if (this.kept.count !== count || ++this.kept.age >= 8 || count < 2) return this.build(boxes, count, leafSize, levels, quick);
    const { nodes, bits } = this, box = this.boxStack.subarray(0, 6);
    // Nodes stand behind their parents.
    for (let node = this.next - 1; node >= 0; node--) for (let o = node * NODE_FLOATS, end = o + 16; o < end; o += 8) {
      const reference = bits[o + 3];
      if (reference >= LEAF) {
        const n = (reference >>> 24) & 0x3f, first = reference & 0xffffff; if (n === 0) continue;
        this.bound(boxes, first, first + n, box);
        for (let k = 0; k < 3; k++) { nodes[o + k] = box[k]; nodes[o + 4 + k] = box[3 + k]; }
      } else {
        const a = reference * NODE_FLOATS, b = a + 8;
        for (let k = 0; k < 3; k++) { nodes[o + k] = Math.min(nodes[a + k], nodes[b + k]); nodes[o + 4 + k] = Math.max(nodes[a + 4 + k], nodes[b + 4 + k]); }
      }
    }
    return { nodes, nodeCount: this.next, order: this.order, depth: this.deepest };
  }

  private children(node: number, boxes: Float32Array, start: number, mid: number, end: number, leafSize: number, depth: number): void {
    this.deepest = Math.max(this.deepest, depth);
    if (depth >= 128) throw new Error('BVH is too deep');
    const box = this.boxStack.subarray(depth * 6, depth * 6 + 6);
    for (const s of [0, 1] as const) {
      const a = s === 0 ? start : mid, b = s === 0 ? mid : end;
      this.bound(boxes, a, b, box);
      const n = b - a;
      const cut = n > 1 ? this.within(this.split(boxes, a, b, box, n <= leafSize), a, b, leafSize, depth) : 0;
      if (cut > 0) {
        const child = this.next++;
        this.side(node, s, box, child);
        this.children(child, boxes, a, cut, b, leafSize, depth + 1);
      } else this.side(node, s, box, (LEAF | (n << 24) | a) >>> 0);
    }
  }
  /**
   * Halves a part instead when the best cut would leave a side that no longer fits into the levels below. Parts of very uneven size, as in
   * drawings from other programs, can cut off a few triangles at a time and go too deep for the stack on the GPU.
   */
  private within(cut: number, a: number, b: number, leafSize: number, depth: number): number {
    if (cut === 0) return 0;
    const left = this.levels - depth - 1, fits = (n: number): boolean => n <= leafSize * 2 ** left; // levels under the node that this cut makes
    if (left < 0) return 0;
    return fits(Math.max(cut - a, b - cut)) ? cut : a + ((b - a) >> 1);
  }
  private side(node: number, s: 0 | 1, b: Float32Array, reference: number): void {
    const o = node * NODE_FLOATS + s * 8;
    this.nodes[o] = b[0]; this.nodes[o + 1] = b[1]; this.nodes[o + 2] = b[2]; this.bits[o + 3] = reference;
    this.nodes[o + 4] = b[3]; this.nodes[o + 5] = b[4]; this.nodes[o + 6] = b[5]; this.bits[o + 7] = 0;
  }
  private emptySide(node: number, s: 0 | 1): void {
    this.side(node, s, new Float32Array([1e30, 1e30, 1e30, -1e30, -1e30, -1e30]), LEAF);
  }
  private bound(boxes: Float32Array, a: number, b: number, out: Float32Array): void {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = a; i < b; i++) {
      const o = this.order[i] * 6;
      if (boxes[o] < x0) x0 = boxes[o];
      if (boxes[o + 1] < y0) y0 = boxes[o + 1];
      if (boxes[o + 2] < z0) z0 = boxes[o + 2];
      if (boxes[o + 3] > x1) x1 = boxes[o + 3];
      if (boxes[o + 4] > y1) y1 = boxes[o + 4];
      if (boxes[o + 5] > z1) z1 = boxes[o + 5];
    }
    out[0] = x0; out[1] = y0; out[2] = z0; out[3] = x1; out[4] = y1; out[5] = z1;
  }

  /** Binned surface-area split. Returns the partition point, or 0 to make a leaf. */
  private split(boxes: Float32Array, a: number, b: number, box: Float32Array, mayStop: boolean): number {
    const { order, centres, bins, binBox, binCount, right, run } = this;
    let best = Infinity, bestAxis = -1, bestBin = 0, bestLo = 0, bestScale = 0;
    const x = box[3] - box[0], y = box[4] - box[1], z = box[5] - box[2], only = !this.quick || b - a < 5 ? -1 : x >= y && x >= z ? 0 : y >= z ? 1 : 2;
    for (let axis = 0; axis < 3; axis++) {
      if (only >= 0 && axis !== only) continue;
      let lo = Infinity, hi = -Infinity;
      for (let i = a; i < b; i++) { const c = centres[order[i] * 3 + axis]; if (c < lo) lo = c; if (c > hi) hi = c; }
      if (hi - lo < 1e-9) continue;
      const k = bins / (hi - lo);
      binCount.fill(0); binBox.set(NO_BINS);
      for (let i = a; i < b; i++) {
        const q = order[i], j = Math.min(bins - 1, ((centres[q * 3 + axis] - lo) * k) | 0), o = q * 6, w = j * 6;
        binCount[j]++;
        const x0 = boxes[o], y0 = boxes[o + 1], z0 = boxes[o + 2], x1 = boxes[o + 3], y1 = boxes[o + 4], z1 = boxes[o + 5];
        if (x0 < binBox[w]) binBox[w] = x0;
        if (y0 < binBox[w + 1]) binBox[w + 1] = y0;
        if (z0 < binBox[w + 2]) binBox[w + 2] = z0;
        if (x1 > binBox[w + 3]) binBox[w + 3] = x1;
        if (y1 > binBox[w + 4]) binBox[w + 4] = y1;
        if (z1 > binBox[w + 5]) binBox[w + 5] = z1;
      }
      // Most nodes are small and leave most bins empty. An empty bin changes neither side, so it is passed over.
      run.set(NO_BOX);
      let n = 0;
      for (let j = bins - 1; j > 0; j--) {
        if (binCount[j] === 0) { right[j] = j === bins - 1 ? 0 : right[j + 1]; continue; }
        grow(run, binBox, j * 6); n += binCount[j]; right[j] = area(run, 0) * n;
      }
      run.set(NO_BOX);
      n = 0;
      for (let j = 1; j < bins; j++) {
        if (binCount[j - 1] === 0) continue;
        grow(run, binBox, (j - 1) * 6); n += binCount[j - 1];
        if (n === b - a) break;
        const cost = area(run, 0) * n + right[j];
        if (cost < best) { best = cost; bestAxis = axis; bestBin = j; bestLo = lo; bestScale = k; }
      }
    }
    const n = b - a;
    if (bestAxis < 0) return mayStop ? 0 : a + (n >> 1);
    // Traversal step is priced at 1.2 primitive tests.
    if (mayStop && best / Math.max(1e-20, area(box, 0)) + 1.2 >= n) return 0;
    let i = a, j = b - 1;
    while (i <= j) {
      const left = Math.min(bins - 1, ((centres[order[i] * 3 + bestAxis] - bestLo) * bestScale) | 0) < bestBin;
      if (left) i++;
      else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
    }
    return i === a || i === b ? a + (n >> 1) : i;
  }
}

/** Copies a tree into a larger one from node `at` on. Its leaves count their primitives from `first`. */
export function graft(nodes: Float32Array, at: number, tree: Pick<Bvh, 'nodes' | 'nodeCount'>, first: number): void {
  const bits = new Uint32Array(nodes.buffer, nodes.byteOffset, nodes.length);
  nodes.set(tree.nodes.subarray(0, tree.nodeCount * NODE_FLOATS), at * NODE_FLOATS);
  for (let i = at; i < at + tree.nodeCount; i++) for (const w of [3, 11]) {
    const k = i * NODE_FLOATS + w, r = bits[k];
    bits[k] = r & LEAF ? (r + first) >>> 0 : r + at;
  }
}

/** Makes the first node the parent of the two trees whose own first nodes are `a` and `b`. */
export function joinRoots(nodes: Float32Array, a: number, b: number): void {
  const bits = new Uint32Array(nodes.buffer, nodes.byteOffset, nodes.length);
  [a, b].forEach((child, s) => {
    const from = child * NODE_FLOATS, to = s * 8;
    for (let k = 0; k < 3; k++) { nodes[to + k] = Math.min(nodes[from + k], nodes[from + 8 + k]); nodes[to + 4 + k] = Math.max(nodes[from + 4 + k], nodes[from + 12 + k]); }
    bits[to + 3] = child; bits[to + 7] = 0;
  });
}

/** Octahedral normal in two 16-bit halves. */
export function packNormal(x: number, y: number, z: number): number {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s, v = y / s;
  if (z < 0) { const pu = u; u = (1 - Math.abs(v)) * (pu >= 0 ? 1 : -1); v = (1 - Math.abs(pu)) * (v >= 0 ? 1 : -1); }
  const q = (f: number): number => Math.round(Math.min(1, Math.max(-1, f)) * 32767) & 0xffff;
  return ((q(v) << 16) | q(u)) >>> 0;
}

export interface Blas { readonly nodes: Float32Array; readonly nodeCount: number; readonly triangles: Float32Array; readonly triangleCount: number; /** Number that each triangle has in the mesh, only for meshes that can show images. */ readonly order?: Uint32Array; readonly box: Float32Array; readonly depth: number }

/** Bottom level for one mesh. Triangles are stored in leaf order as v0|n0, e1|n1, e2|n2. */
export function buildBlas(mesh: MeshData): Blas {
  const n = mesh.indices.length / 3;
  const { positions: P, normals: N, indices: I } = mesh;
  const boxes = new Float32Array(n * 6);
  const box = new Float32Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  for (let t = 0; t < n; t++) {
    for (let k = 0; k < 3; k++) {
      const a = P[I[t * 3] * 3 + k], b = P[I[t * 3 + 1] * 3 + k], c = P[I[t * 3 + 2] * 3 + k];
      boxes[t * 6 + k] = Math.min(a, b, c); boxes[t * 6 + 3 + k] = Math.max(a, b, c);
      box[k] = Math.min(box[k], boxes[t * 6 + k]); box[k + 3] = Math.max(box[k + 3], boxes[t * 6 + 3 + k]);
    }
  }
  const bvh = new BvhBuilder().build(boxes, n, 4, MESH_LEVELS);
  const triangles = new Float32Array(n * 12), bits = new Uint32Array(triangles.buffer);
  for (let i = 0; i < n; i++) {
    const t = bvh.order[i], a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, o = i * 12;
    for (let k = 0; k < 3; k++) { triangles[o + k] = P[a + k]; triangles[o + 4 + k] = P[b + k] - P[a + k]; triangles[o + 8 + k] = P[c + k] - P[a + k]; }
    bits[o + 3] = packNormal(N[a], N[a + 1], N[a + 2]); bits[o + 7] = packNormal(N[b], N[b + 1], N[b + 2]); bits[o + 11] = packNormal(N[c], N[c + 1], N[c + 2]);
  }
  return { nodes: bvh.nodes.slice(0, bvh.nodeCount * NODE_FLOATS), nodeCount: bvh.nodeCount, triangles, triangleCount: n, ...(mesh.uvs ? { order: bvh.order.slice(0, n) } : {}), box, depth: bvh.depth };
}
