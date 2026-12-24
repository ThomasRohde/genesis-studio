import { GenesisError } from '@genesis/sdk';
import { run, type Store } from './kernels.ts';

const BLOCK = 1024;
/** The histogram of 16 digits per block is scanned in two levels of 256. */
export const MAX_SORT = (BLOCK * 256 * 256) / 16;

const HEAD = /* wgsl */ `
struct U { n: u32, blocks: u32, shift: u32, pad: u32 }
@group(0) @binding(0) var<uniform> u: U;
`;

const COUNT = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> keys: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> counts: array<u32>;
var<workgroup> bins: array<atomic<u32>, 16>;
@compute @workgroup_size(256) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  for (var j = 0u; j < 4u; j++) {
    let i = w.x * ${BLOCK}u + l * 4u + j;
    if (i < u.n) { atomicAdd(&bins[(keys[i].x >> u.shift) & 15u], 1u); }
  }
  workgroupBarrier();
  if (l < 16u) { counts[l * u.blocks + w.x] = atomicLoad(&bins[l]); }
}`;

/** Exclusive prefix sum of up to 65,536 counts: sums of 256, a scan of the sums, then a scan inside each 256. */
const SCAN = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read_write> counts: array<u32>;
@group(0) @binding(2) var<storage, read_write> sums: array<u32>;
var<workgroup> a: array<u32, 256>;
// Inclusive scan in place.
fn scan(l: u32) {
  for (var s = 1u; s < 256u; s <<= 1u) {
    if ((l & s) != 0u) { a[l] += a[(l & ~(s - 1u)) - 1u]; }
    workgroupBarrier();
  }
}
@compute @workgroup_size(256) fn reduce(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  let i = w.x * 256u + l;
  a[l] = select(0u, counts[i], i < u.blocks * 16u);
  workgroupBarrier();
  scan(l);
  if (l == 255u) { sums[w.x] = a[255]; }
}
@compute @workgroup_size(256) fn middle(@builtin(local_invocation_index) l: u32) {
  a[l] = select(0u, sums[l], l < (u.blocks * 16u + 255u) / 256u);
  workgroupBarrier();
  scan(l);
  if (l == 0u) { sums[0] = 0u; } else { sums[l] = a[l - 1u]; }
}
@compute @workgroup_size(256) fn spread(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  let i = w.x * 256u + l;
  let inside = i < u.blocks * 16u;
  a[l] = select(0u, counts[i], inside);
  workgroupBarrier();
  scan(l);
  if (inside) { counts[i] = sums[w.x] + select(0u, a[max(l, 1u) - 1u], l > 0u); }
}`;

/** Stable: keeps the order of equal digits, so the result never depends on scheduling. */
const SCATTER = /* wgsl */ `${HEAD}
@group(0) @binding(1) var<storage, read> keys: array<vec2u>;
@group(0) @binding(2) var<storage, read> counts: array<u32>;
@group(0) @binding(3) var<storage, read_write> sorted: array<vec2u>;
struct Bins { lo: vec4u, hi: vec4u }                       // sixteen 16-bit counters
var<workgroup> before: array<Bins, 256>;
fn one(d: u32) -> Bins {
  var v = array<u32, 8>(); v[d >> 1u] = 1u << ((d & 1u) * 16u);
  return Bins(vec4u(v[0], v[1], v[2], v[3]), vec4u(v[4], v[5], v[6], v[7]));
}
fn digit_of(b: Bins, d: u32) -> u32 { let w = d >> 1u; let v = select(b.hi[w & 3u], b.lo[w & 3u], w < 4u); return (v >> ((d & 1u) * 16u)) & 0xffffu; }
@compute @workgroup_size(256) fn main(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  let base = w.x * ${BLOCK}u + l * 4u;
  var mine = Bins(vec4u(0u), vec4u(0u));
  var rank = array<u32, 4>();
  for (var j = 0u; j < 4u; j++) {
    if (base + j >= u.n) { break; }
    let d = (keys[base + j].x >> u.shift) & 15u; rank[j] = digit_of(mine, d);
    let o = one(d); mine.lo += o.lo; mine.hi += o.hi;
  }
  before[l] = mine;
  workgroupBarrier();
  for (var s = 1u; s < 256u; s <<= 1u) {
    if ((l & s) != 0u) { let o = before[(l & ~(s - 1u)) - 1u]; before[l].lo += o.lo; before[l].hi += o.hi; }
    workgroupBarrier();
  }
  let at = Bins(before[l].lo - mine.lo, before[l].hi - mine.hi);
  for (var j = 0u; j < 4u; j++) {
    if (base + j >= u.n) { break; }
    let k = keys[base + j]; let d = (k.x >> u.shift) & 15u;
    sorted[counts[d * u.blocks + w.x] + digit_of(at, d) + rank[j]] = k;
  }
}`;

export interface Sorter {
  /** Pairs of key and value. Fill it before `encode`, and read the ascending order from it afterwards. */
  readonly pairs: GPUBuffer;
  encode(pass: GPUComputePassEncoder): void;
}

/** Stable radix sort of `count` pairs on the GPU, four bits at a time. `bits` is rounded up to a multiple of eight. */
export async function createSorter(store: Store, count: number, bits = 32): Promise<Sorter> {
  if (count > MAX_SORT) throw new GenesisError({ severity: 'error', code: 'sort.size', message: `cannot sort ${count} pairs, the limit is ${MAX_SORT}` });
  const blocks = Math.ceil(count / BLOCK), groups = Math.ceil((blocks * 16) / 256);
  const pairs = store.buffer('sort pairs', count * 8), other = store.buffer('sort scratch', count * 8);
  const counts = store.buffer('sort counts', blocks * 64), sums = store.buffer('sort sums', 1024);
  const [counter, [reduce, middle, spread], scatter] = await Promise.all([store.pipeline('sort count', COUNT), store.pipelines('sort scan', SCAN, ['reduce', 'middle', 'spread']), store.pipeline('sort scatter', SCATTER)]);
  const passes = Array.from({ length: Math.ceil(bits / 8) * 2 }, (_, i) => {
    const u = store.constants('sort uniform', new Uint32Array([count, blocks, i * 4, 0])), [from, to] = i % 2 ? [other, pairs] : [pairs, other];
    // The automatic layout keeps only what an entry point uses, so `middle` binds without the counts.
    const middleGroup = store.device.createBindGroup({ layout: middle.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: u } }, { binding: 2, resource: { buffer: sums } }] });
    return { count: store.bind(counter, u, from, counts), reduce: store.bind(reduce, u, counts, sums), middle: middleGroup, spread: store.bind(spread, u, counts, sums), scatter: store.bind(scatter, u, from, counts, to) };
  });
  return {
    pairs,
    encode(pass) {
      for (const g of passes) {
        run(pass, counter, g.count, blocks);
        run(pass, reduce, g.reduce, groups);
        run(pass, middle, g.middle, 1);
        run(pass, spread, g.spread, groups);
        run(pass, scatter, g.scatter, blocks);
      }
    },
  };
}
