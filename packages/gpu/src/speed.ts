import type { Gpu } from './index.ts';

/** Raise it when the work below changes, so that every computer measures again. */
export const SPEED_VERSION = 1;
const WORDS = 1 << 22;
/** Work that resembles path tracing: dependent reads all over a buffer of 16 MB, arithmetic and branches that nobody can foresee. */
const WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read_write> data: array<u32>;
@compute @workgroup_size(256) fn fill(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) {
  let at = g.y * n.x * 256u + g.x; if (at >= ${WORDS}u) { return; }
  var h = at * 0x9e3779b9u; h = (h ^ (h >> 16u)) * 0x85ebca6bu; data[at] = h ^ (h >> 13u);
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) {
  var x = g.x * 7919u + g.y * 104729u + 1u; var v = vec3f(f32(g.x), f32(g.y), 1.0) * 0.01; var s = 0.0;
  for (var i = 0u; i < 256u; i++) {
    x = data[(x ^ (x >> 9u)) & ${WORDS - 1}u] + i;
    if ((x & 3u) == 0u) { v = normalize(v.yzx * 1.7 + vec3f(f32(x & 255u) * 0.01, 0.3, 0.1)); s += sqrt(abs(v.x * v.y) + 0.01); }
    else { v = cross(v, vec3f(0.3, f32(x & 1023u) * 0.001, 0.9)) + 0.2; s += min(v.x, max(v.y, v.z)) * 0.01; }
  }
  if (s == 12345.678 && x == 7u) { data[0] = x; }   // never true, and the compiler cannot know that
}`;

/**
 * How many of these walks the card does in a millisecond, at its best. It takes about a quarter of a second, starts small so
 * that a very weak card is never blocked, and leaves nothing behind. Run it while nothing else draws.
 */
export async function measureSpeed(gpu: Gpu, now: () => number = () => performance.now()): Promise<number> {
  const { device } = gpu, [fill, main] = await Promise.all([gpu.compute('speed fill', WGSL, undefined, 'fill'), gpu.compute('speed', WGSL)]);
  const data = gpu.storage('speed data', WORDS * 4);
  try {
    const run = async (pipeline: GPUComputePipeline, x: number, y: number): Promise<number> => {
      const began = now(), e = device.createCommandEncoder({ label: 'speed' }), pass = e.beginComputePass({ label: 'speed' });
      pass.setPipeline(pipeline); pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: data } }] })); pass.dispatchWorkgroups(x, y); pass.end();
      device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone();
      return now() - began;
    };
    await run(fill, 128, WORDS / 256 / 128);
    // The card wakes up over the first runs, so the size grows until one takes long enough to be told from the way there and back.
    let side = 16, ms = await run(main, side, side);
    while (ms < 12 && side < 256) { side *= 2; ms = await run(main, side, side); }
    const until = now() + 200; let best = ms;
    while (now() < until) best = Math.min(best, await run(main, side, side));
    return (side * 8) ** 2 / Math.max(best, 0.01);
  } finally { gpu.free(data); }
}
