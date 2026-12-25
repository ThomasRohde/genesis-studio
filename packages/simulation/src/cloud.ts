import type { TracedShape, Vec3 } from '@genesis/sdk';
import { run, type Store } from './kernels.ts';
import { createSorter } from './sort.ts';

/**
 * A cloud of moving spheres that rays can meet. Bodies are sorted along a Morton curve, and a binary radix tree
 * (Karras 2012) is built over them on the GPU. Its nodes use the layout of the triangle BVH: both children's boxes in
 * 64 bytes. Boxes come from a segment tree instead of the usual walk up from the leaves, because WGSL does not
 * promise that one invocation sees plain writes of another within a dispatch.
 */
export const BODY_WGSL = /* wgsl */ `
struct Body { p: vec3f, r: f32, v: vec3f, data: u32 }       // position, radius, velocity per second, four 8-bit values
`;
const LEAF_SIZE = 4;

const MORTON = /* wgsl */ `${BODY_WGSL}
struct U { lo: vec3f, n: u32, inv: vec3f, pad: u32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> bodies: array<Body>;
@group(0) @binding(2) var<storage, read_write> pairs: array<vec2u>;
fn part(x: u32) -> u32 { var v = x; v = (v | (v << 16u)) & 0x030000ffu; v = (v | (v << 8u)) & 0x0300f00fu; v = (v | (v << 4u)) & 0x030c30c3u; return (v | (v << 2u)) & 0x09249249u; }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.n) { return; }
  let q = vec3u(clamp((bodies[g.x].p - u.lo) * u.inv, vec3f(0.0), vec3f(0.99999)) * 1024.0);
  pairs[g.x] = vec2u((part(q.x) << 2u) | (part(q.y) << 1u) | part(q.z), g.x);
}`;

const GATHER = /* wgsl */ `${BODY_WGSL}
struct U { n: u32, leaves: u32, before: f32, after: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> bodies: array<Body>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> sorted: array<Body>;
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u) { if (g.x < u.n) { sorted[g.x] = bodies[pairs[g.x].y]; } }`;

/** Boxes of LEAF_SIZE neighbours, then of ever larger powers of two, stored as a heap. */
const BOXES = /* wgsl */ `${BODY_WGSL}
struct U { n: u32, leaves: u32, before: f32, after: f32 }
struct Level { first: u32, count: u32, pad0: u32, pad1: u32 }
struct Box { lo: vec3f, a: f32, hi: vec3f, b: f32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<uniform> level: Level;
@group(0) @binding(2) var<storage, read> sorted: array<Body>;
@group(0) @binding(3) var<storage, read_write> boxes: array<Box>;
@compute @workgroup_size(256) fn leaves(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.leaves) { return; }
  var lo = vec3f(1e30); var hi = vec3f(-1e30);
  for (var i = g.x * ${LEAF_SIZE}u; i < min(u.n, g.x * ${LEAF_SIZE}u + ${LEAF_SIZE}u); i++) {
    let b = sorted[i]; let p = b.p + b.v * u.before; let q = b.p + b.v * u.after;
    lo = min(lo, min(p, q) - b.r); hi = max(hi, max(p, q) + b.r);
  }
  boxes[u.leaves + g.x] = Box(lo, 0.0, hi, 0.0);
}
@compute @workgroup_size(256) fn merge(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= level.count) { return; }
  let i = level.first + g.x; let a = boxes[i * 2u]; let b = boxes[i * 2u + 1u];
  boxes[i] = Box(min(a.lo, b.lo), 0.0, max(a.hi, b.hi), 0.0);
}`;

const TREE = /* wgsl */ `${BODY_WGSL}
struct U { n: u32, leaves: u32, before: f32, after: f32 }
struct Box { lo: vec3f, a: f32, hi: vec3f, b: f32 }
struct Node { lo0: vec3f, c0: u32, hi0: vec3f, p0: u32, lo1: vec3f, c1: u32, hi1: vec3f, p1: u32 }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(2) var<storage, read> sorted: array<Body>;
@group(0) @binding(3) var<storage, read> boxes: array<Box>;
@group(0) @binding(4) var<storage, read_write> nodes: array<Node>;
// Length of the common prefix. Equal keys fall back to their index, which keeps the tree balanced.
fn delta(i: i32, j: i32) -> i32 {
  if (j < 0 || j >= i32(u.n)) { return -1; }
  let x = pairs[i].x ^ pairs[j].x;
  return select(32 + i32(countLeadingZeros(u32(i) ^ u32(j))), i32(countLeadingZeros(x)), x != 0u);
}
fn grow(b: ptr<function, Box>, i: u32) {
  let s = sorted[i]; let p = s.p + s.v * u.before; let q = s.p + s.v * u.after;
  (*b).lo = min((*b).lo, min(p, q) - s.r); (*b).hi = max((*b).hi, max(p, q) + s.r);
}
fn bounds(first: u32, last: u32) -> Box {
  var b = Box(vec3f(1e30), 0.0, vec3f(-1e30), 0.0);
  let a = (first + ${LEAF_SIZE - 1}u) / ${LEAF_SIZE}u; let z = (last + 1u) / ${LEAF_SIZE}u;   // whole blocks [a, z)
  if (a >= z) { for (var i = first; i <= last; i++) { grow(&b, i); } return b; }
  for (var i = first; i < a * ${LEAF_SIZE}u; i++) { grow(&b, i); }
  for (var i = z * ${LEAF_SIZE}u; i <= last; i++) { grow(&b, i); }
  var l = a + u.leaves; var r = z + u.leaves;
  while (l < r) {
    if ((l & 1u) == 1u) { b.lo = min(b.lo, boxes[l].lo); b.hi = max(b.hi, boxes[l].hi); l++; }
    if ((r & 1u) == 1u) { r--; b.lo = min(b.lo, boxes[r].lo); b.hi = max(b.hi, boxes[r].hi); }
    l >>= 1u; r >>= 1u;
  }
  return b;
}
fn child(first: u32, last: u32, inner: u32) -> u32 {
  let n = last - first + 1u;
  return select(inner, 0x80000000u | (n << 24u) | first, n <= ${LEAF_SIZE}u);
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x + 1u >= u.n) { return; }
  let i = i32(g.x);
  let dir = select(-1, 1, delta(i, i + 1) > delta(i, i - 1));
  let low = delta(i, i - dir);
  var reach = 2;
  while (delta(i, i + reach * dir) > low) { reach *= 2; }
  var len = 0;
  for (var t = reach / 2; t >= 1; t /= 2) { if (delta(i, i + (len + t) * dir) > low) { len += t; } }
  let j = i + len * dir;
  let first = min(i, j); let last = max(i, j);
  if (first != 0 && last - first < ${LEAF_SIZE}) { return; }      // swallowed by a leaf, never visited
  let shared_bits = delta(first, last);
  var split = first; var step = last - first;
  loop {
    step = (step + 1) / 2;
    if (split + step < last && delta(first, split + step) > shared_bits) { split += step; }
    if (step <= 1) { break; }
  }
  let a = bounds(u32(first), u32(split)); let b = bounds(u32(split) + 1u, u32(last));
  nodes[g.x] = Node(a.lo, child(u32(first), u32(split), u32(split)), a.hi, 0u, b.lo, child(u32(split) + 1u, u32(last), u32(split) + 1u), b.hi, 0u);
}`;

/** Ray program. The stack holds more than the deepest tree of 30-bit keys and 22-bit indices. */
const trace = (id: string): string => /* wgsl */ `
struct ${id}_Body { p: vec3f, r: f32, v: vec3f, data: u32 }
struct ${id}_Node { lo0: vec3f, c0: u32, hi0: vec3f, p0: u32, lo1: vec3f, c1: u32, hi1: vec3f, p1: u32 }
var<private> ${id}_stack: array<u32, 56>;
fn ${id}_slab(lo: vec3f, hi: vec3f, o: vec3f, inv: vec3f, tmax: f32) -> f32 {
  let a = (lo - o) * inv; let b = (hi - o) * inv; let n = min(a, b); let f = max(a, b);
  let t0 = max(max(n.x, n.y), max(n.z, 0.0));
  return select(INF, t0, t0 <= min(min(f.x, f.y), min(f.z, tmax)) * 1.0000004);
}
fn ${id}(o: vec3f, d: vec3f, tmax: f32, time: f32, any_hit: bool, a: vec4f, b: vec4f) -> TracedHit {
  var best = TracedHit(INF, 0u); var limit = tmax;
  let inv = 1.0 / select(d, vec3f(1e-20), abs(d) < vec3f(1e-20));
  let dt = time - ${id}_state[0]; let dd = dot(d, d);
  var sp = 0u; var cur = 0u;
  for (var steps = 0u; steps < 4096u; steps++) {
    if ((cur & 0x80000000u) == 0u) {
      let n = ${id}_nodes[cur];
      let t0 = ${id}_slab(n.lo0, n.hi0, o, inv, limit); let t1 = ${id}_slab(n.lo1, n.hi1, o, inv, limit);
      let near0 = t0 <= t1;
      if (min(t0, t1) < INF) {
        if (max(t0, t1) < INF && sp < 56u) { ${id}_stack[sp] = select(n.c0, n.c1, near0); sp += 1u; }
        cur = select(n.c1, n.c0, near0);
        continue;
      }
    } else {
      let count = (cur >> 24u) & 0x7fu; let first = cur & 0xffffffu;
      for (var i = first; i < first + count; i++) {
        let s = ${id}_bodies[i];
        let c = o - (s.p + s.v * dt); let m = -dot(c, d) / dd;
        let q = c + d * m; let h = s.r * s.r - dot(q, q);          // closest approach, precise far away
        if (h < 0.0) { continue; }
        let w = sqrt(h / dd); let t = select(m + w, m - w, m - w > 0.0);
        if (t > 0.0 && t < limit) { limit = t; best = TracedHit(t, i); if (any_hit) { return best; } }
      }
    }
    if (sp == 0u) { break; }
    sp -= 1u; cur = ${id}_stack[sp];
  }
  return best;
}
fn ${id}_at(prim: u32, p: vec3f, time: f32, a: vec4f, b: vec4f) -> TracedPoint {
  let s = ${id}_bodies[prim];
  return TracedPoint(normalize(p - s.p - s.v * (time - ${id}_state[0])), unpack4x8unorm(s.data));
}
fn ${id}_moved(prim: u32, p: vec3f, time: f32, dt: f32, a: vec4f, b: vec4f) -> vec3f { return ${id}_bodies[prim].v * dt; }`;

export interface Cloud {
  /** Written by the simulation: `Body` records in any order. */
  readonly bodies: GPUBuffer;
  readonly sorted: GPUBuffer; readonly nodes: GPUBuffer; readonly pairs: GPUBuffer;
  readonly shape: TracedShape;
  /** Sorts the bodies and builds the tree. `time` is the moment that the positions belong to. */
  build(encoder: GPUCommandEncoder, time: number): void;
  /** Only the sort: afterwards `pairs[i].y` is the body that comes i-th along a space-filling curve. */
  arrange(encoder: GPUCommandEncoder): void;
}

/** `before` and `after` bound the extrapolation in seconds around the time given to `build`. */
export async function createCloud(store: Store, o: { id: string; count: number; min: Vec3; max: Vec3; before: number; after: number }): Promise<Cloud> {
  const { count, min, max } = o;
  if (count < 2) throw new RangeError('a cloud needs at least two bodies');
  const leaves = 2 ** Math.ceil(Math.log2(Math.ceil(count / LEAF_SIZE)));
  const bodies = store.buffer('cloud bodies', count * 32), sorted = store.buffer('cloud sorted', count * 32);
  const boxes = store.buffer('cloud boxes', leaves * 64), nodes = store.buffer('cloud nodes', (count - 1) * 64), state = store.buffer('cloud state', 16);
  const [sorter, morton, gather, [leaf, merge], tree] = await Promise.all([createSorter(store, count, 30), store.pipeline('cloud morton', MORTON), store.pipeline('cloud gather', GATHER), store.pipelines('cloud boxes', BOXES, ['leaves', 'merge']), store.pipeline('cloud tree', TREE)]);

  const frame = new Float32Array([...min, 0, ...min.map((v, k) => 1 / (max[k] - v)), 0]);
  new Uint32Array(frame.buffer)[3] = count;
  const head = new Float32Array([0, 0, -o.before, o.after]);
  new Uint32Array(head.buffer).set([count, leaves]);
  const u = store.constants('cloud uniform', head);
  const groups = { morton: store.bind(morton, store.constants('cloud frame', frame), bodies, sorter.pairs), gather: store.bind(gather, u, bodies, sorter.pairs, sorted), tree: store.bind(tree, u, sorter.pairs, sorted, boxes, nodes) };
  const { device } = store, entry = (binding: number, buffer: GPUBuffer): GPUBindGroupEntry => ({ binding, resource: { buffer } });
  const leafGroup = device.createBindGroup({ layout: leaf.getBindGroupLayout(0), entries: [entry(0, u), entry(2, sorted), entry(3, boxes)] });
  const levels: { group: GPUBindGroup; count: number }[] = [];
  for (let n = leaves / 2; n >= 1; n /= 2) levels.push({ count: n, group: device.createBindGroup({ layout: merge.getBindGroupLayout(0), entries: [entry(1, store.constants('cloud level', new Uint32Array([n, n, 0, 0]))), entry(3, boxes)] }) });

  const order = (pass: GPUComputePassEncoder): void => { run(pass, morton, groups.morton, Math.ceil(count / 256)); sorter.encode(pass); };
  return {
    bodies, sorted, nodes, pairs: sorter.pairs,
    shape: { kind: 'traced', program: { id: o.id, wgsl: trace(o.id) }, min, max, storage: [{ name: 'nodes', type: `${o.id}_Node`, buffer: nodes }, { name: 'bodies', type: `${o.id}_Body`, buffer: sorted }, { name: 'state', type: 'f32', buffer: state }], moves: true },
    build(encoder, time) {
      device.queue.writeBuffer(state, 0, new Float32Array([time]));
      const pass = encoder.beginComputePass({ label: 'cloud tree' });
      order(pass);
      run(pass, gather, groups.gather, Math.ceil(count / 256));
      run(pass, leaf, leafGroup, Math.ceil(leaves / 256));
      for (const l of levels) run(pass, merge, l.group, Math.ceil(l.count / 256));
      run(pass, tree, groups.tree, Math.ceil(count / 64));
      pass.end();
    },
    arrange(encoder) { const pass = encoder.beginComputePass({ label: 'cloud arrange' }); order(pass); pass.end(); },
  };
}
