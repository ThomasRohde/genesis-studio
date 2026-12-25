import { defineGenerator, p, xform, type Material, type TracedShape } from '@genesis/sdk';
import { run, Store } from '@genesis/simulation';
import { fixed } from '../instances.ts';
import { eruption, ERUPTION, flash, LAVA_SPEED, night, raining, smooth, SPENT, STRIKES, sunColour, sunDirection, wrapDay } from './day.ts';
import type { Land } from './land.ts';
import { AIR, BLOCKS, LIGHT, place, skinWgsl, traceWgsl, type Sizes } from './weather.wgsl.ts';

const SLOTS = 64, SLOT = 512;

/** Mean ground of each column of air, never below the sea. */
/** Height of the ground under every column of air, and behind that the highest one of each column and its four neighbours. */
function columns(l: Land, half: number, n: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(2 * n * n), cell = (2 * half) / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0; for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) { const x = (i + (u + 0.5) / 3) * cell - half, z = (j + (v + 0.5) / 3) * cell - half; s += Math.max(0, Math.hypot(x, z) > l.options.radius || l.fromCut(x, z) < 0 ? 0 : l.heightAt(x, z)); }
    out[j * n + i] = s / 9;
  }
  const h = (i: number, j: number): number => (i < 0 || j < 0 || i >= n || j >= n ? 0 : out[j * n + i]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[(n + j) * n + i] = Math.max(h(i, j), h(i - 1, j), h(i + 1, j), h(i, j - 1), h(i, j + 1));
  return out;
}

export const weather = defineGenerator({
  id: 'world.weather', version: '1.0.0', category: 'world',
  title: 'Weather of a small world',
  summary: 'Simulates moist, layered air over the land. The eruption and the steam of the lava rise in it, spread, turn into a storm, rain out and clear, all within one day.',
  notes: 'Air is incompressible with buoyancy, layering, condensation, ash and rain. Rays meet the cloud by delta tracking, so shadows and edges are soft without bias. Light in the cloud comes from a grid that is baked for every frame.',
  tags: ['clouds', 'volume', 'fluid', 'rain', 'smoke', 'storm'], temporal: 'stateful', requires: { gpu: true, features: ['float32-filterable'] }, cost: { cookMs: 300, instances: 1, gpuBytes: 330 << 20 },
  params: {
    cells: p.int(192, { min: 64, max: 256, step: 32, group: 'Air', locked: true, description: 'Cells of the simulation along x and z. It has half as many in height.' }), detail: p.int(384, { min: 128, max: 512, step: 64, group: 'Air', locked: true, description: 'Cells of the finished cloud along x and z.' }),
    stepsPerSecond: p.int(48, { min: 12, max: 120, group: 'Air', locked: true }), solver: p.int(18, { min: 4, max: 80, step: 2, group: 'Air', description: 'Rounds of the pressure solver.' }),
    jet: p.float(92, { min: 0, max: 120, group: 'Eruption', description: 'Speed at the vent.' }), heat: p.float(64, { min: 0, max: 120, group: 'Eruption' }), ash: p.float(1, { min: 0, max: 4, group: 'Eruption' }), steam: p.float(1, { min: 0, max: 5, group: 'Eruption', description: 'Steam where lava meets the sea.' }),
    lift: p.float(1.6, { min: 0, max: 10, group: 'Air', description: 'Buoyancy of warm air.' }), layers: p.float(0.2, { min: 0, max: 2, group: 'Air', description: 'How strongly the air resists rising. It decides how high the cloud spreads.' }), swirl: p.float(5, { min: 0, max: 30, group: 'Air' }),
    damp: p.float(1, { min: 0, max: 4, group: 'Storm', description: 'Moisture that the warm sea feeds into the storm.' }), rain: p.float(1, { min: 0, max: 6, group: 'Storm' }), fall: p.float(30, { min: 5, max: 90, unit: 'units/s', group: 'Storm' }),
    density: p.float(1.7, { min: 0, max: 10, group: 'Look', description: 'Extinction of thick cloud per unit.' }), carve: p.float(0.85, { min: 0, max: 2, group: 'Look', description: 'How deep the fine noise cuts into the cloud.' }), fair: p.float(1, { min: 0, max: 3, group: 'Look', description: 'Small clouds of a fine day.' }),
    haze: p.float(0.0012, { min: 0, max: 0.03, group: 'Look', description: 'Extinction of the air at sea level per unit.' }), sun: p.float(9, { min: 0, max: 60, group: 'Light' }), sky: p.float(0.55, { min: 0, max: 10, group: 'Light' }), ember: p.float(150, { min: 0, max: 3000, group: 'Light' }), flash: p.float(3600, { min: 0, max: 20000, group: 'Light' }), bow: p.float(1, { min: 0, max: 8, group: 'Light', description: 'Strength of the rainbow.' }),
  },
  inputs: { land: { type: 'land', required: true } }, outputs: { scene: { type: 'scene' } },
  async cook({ params: q, inputs, context }) {
    const l = inputs.land as Land, device = context.device!, store = new Store(device, context.scope), half = 104, N = q.cells, M = N / 2, F = q.detail, FH = F / 2, C = 104, CH = 52, B = F / 8, BH = FH / 8, dt = 1 / q.stepsPerSecond;
    const z: Sizes = { half, tall: half, n: N, m: M, f: F, fh: FH, c: C, ch: CH, b: B, bh: BH, radius: l.options.radius };
    const volume = (label: string, w: number, h: number, format: GPUTextureFormat): GPUTexture => { const t = device.createTexture({ label, size: [w, h, w], dimension: '3d', format, usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC }); context.scope.own(() => t.destroy()); return t; };
    const pair = (label: string, format: GPUTextureFormat): [GPUTexture, GPUTexture] => [volume(`${label} 0`, N, M, format), volume(`${label} 1`, N, M, format)];
    const air = pair('air motion', 'rgba16float'), load = pair('air load', 'rgba16float'), drift = pair('air drift', 'rgba16float'), driftB = pair('air drift b', 'rgba16float'), press = pair('air pressure', 'r32float'), free = volume('air raw', N, M, 'rgba16float'), carried = volume('air load raw', N, M, 'rgba16float'), gap = volume('air divergence', N, M, 'r32float');
    const thin = volume('cloud coarse', C, CH, 'rgba16float');
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    const ground = store.constants('air ground', columns(l, half, N), GPUBufferUsage.STORAGE), at = place(z), whole = store.buffer('cloud', at.size), part = (from: number, to: number): GPUBufferBinding => ({ buffer: whole, offset: from, size: to - from }), fine = part(at.fine, at.blocks), blocks = part(at.blocks, at.light), light = part(at.light, at.size);
    const Q = Math.ceil(N / 4), QH = Math.ceil(M / 4), G = Math.ceil(F / 16), GH = Math.ceil(FH / 4), GD = Math.ceil(F / 4), mostOf = store.buffer('air most', Q * QH * Q * 16), nearBy = store.buffer('air near', G * GH * GD * 4);
    const uniforms = device.createBuffer({ label: 'weather uniforms', size: SLOTS * SLOT, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); context.scope.own(() => uniforms.destroy());
    const [[move, force, diverge, relax, project], [bake, coarse], [most, near], lit, block] = await Promise.all([
      store.pipelines('weather air', AIR(z), ['carry', 'force', 'diverge', 'relax', 'project']), store.pipelines('weather bake', BLOCKS(z).bake, ['bake', 'coarse']), store.pipelines('weather busy', BLOCKS(z).busy, ['most', 'near']), store.pipeline('weather light', LIGHT(z)), store.pipeline('weather blocks', BLOCKS(z).block),
    ]);
    /** The sea boils where a stream of lava enters it, while the stream runs. */
    const entries = l.entries.slice(0, 4).map((e) => ({ x: e.x, z: e.z, from: ERUPTION + e.at / LAVA_SPEED }));
    const write = (slot: number, time: number): GPUBufferBinding => {
      const t = wrapDay(time), dir = sunDirection(t), sun = sunColour(t), e = eruption(t), dry = smooth(16.6, 18.6, t);
      const data = new Float32Array(SLOT / 4), strikes = STRIKES.map((s) => ({ s, f: flash(s, t) })).filter((x) => x.f > 0.003).slice(0, 4);
      data.set([t, dt, l.options.peak, l.options.crater, e * q.jet, e * q.heat, e * q.ash, q.lift,
        q.layers, q.swirl, q.damp * smooth(10.6, 13, t) * (1 - smooth(15.5, 18.5, t)), q.rain * raining(t), q.fall, 0.04 + 0.25 * smooth(16.5, 18.6, t) + 3.4 * dry, q.density, q.carve,
        ...dir, night(t), ...sun.map((x) => x * q.sun), q.sky, q.fair, q.haze, q.ember * Math.max(e, 0.5 * smooth(ERUPTION, ERUPTION + 0.6, t) * (1 - smooth(SPENT, 18.5, t))), q.flash, q.ember], 0);
      entries.forEach((x, i) => data.set([x.x, x.z, q.steam * smooth(x.from - 0.1, x.from + 0.5, t) * (1 - smooth(15.5, 18, t)), 0], 32 + i * 4));
      strikes.forEach(({ s, f }, i) => data.set([s.x, s.top * 0.82, s.z, f], 48 + i * 4));
      device.queue.writeBuffer(uniforms, slot * SLOT, data); return { buffer: uniforms, offset: slot * SLOT, size: 256 };
    };
    const cache = new Map<string, GPUBindGroup>(), group = (key: string, make: () => GPUBindGroup): GPUBindGroup => { let g = cache.get(key); if (!g) cache.set(key, (g = make())); return g; };
    const bind = (pipeline: GPUComputePipeline, entries_: Readonly<Record<number, GPUBuffer | GPUTexture | GPUSampler | GPUBufferBinding>>): GPUBindGroup => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: Object.entries(entries_).map(([b, r]) => ({ binding: Number(b), resource: r instanceof GPUBuffer ? { buffer: r } : r instanceof GPUTexture ? r.createView() : r })) });
    const W = Math.ceil(N / 4), H = Math.ceil(M / 4); let steps = 0;
    const id = `air_${context.random.seed.toString(36)}`, cloud: TracedShape = {
      kind: 'traced', min: [-half, 0, -half], max: [half, half, half], program: { id, wgsl: traceWgsl(id, z) }, a: [q.density, q.haze, q.bow, 0],
      storage: [{ name: 'air', type: 'vec4u', buffer: whole }], volume: true,
    };
    const material: Material = { name: 'cloud', baseColor: [0, 0, 0], metallic: 0, roughness: 1, unlit: true, finish: { program: { id: `${id}_skin`, wgsl: skinWgsl(`${id}_skin`) } } };
    return {
      outputs: { scene: { kind: 'scene', lights: [], instances: [fixed('weather', cloud, material, [xform()])] } },
      simulation: {
        timestep: dt,
        reset() {
          steps = 0; const still = new Uint8Array(N * M * N * 8);
          for (const t of [...air, ...load, ...drift, ...driftB, ...press]) { const bytes = t.format === 'r32float' ? 4 : 8; device.queue.writeTexture({ texture: t }, still, { bytesPerRow: N * bytes, rowsPerImage: M }, [N, M, N]); }
        },
        step(index, encoder) {
          const k = index % 2, u = write(index % (SLOTS - 1), index * dt), slot = index % (SLOTS - 1), pass = encoder.beginComputePass({ label: 'weather step' });
          run(pass, move, group(`m${slot}/${k}`, () => bind(move, { 0: u, 1: air[k], 2: load[k], 3: drift[k], 4: sampler, 7: free, 8: carried, 9: drift[1 - k], 12: driftB[k], 13: driftB[1 - k] })), W, H, W);
          run(pass, force, group(`f${slot}/${k}`, () => bind(force, { 0: u, 1: free, 2: carried, 5: ground, 7: air[1 - k], 8: load[1 - k] })), W, H, W);
          run(pass, diverge, group(`d${slot}/${k}`, () => bind(diverge, { 0: u, 1: air[1 - k], 5: ground, 10: gap })), W, H, W);
          for (let i = 0; i < q.solver; i++) run(pass, relax, group(`r${i % 2}`, () => bind(relax, { 5: ground, 6: gap, 10: press[1 - (i % 2)], 11: press[i % 2] })), Math.ceil(N / 8), H, W);
          run(pass, project, group(`p${k}`, () => bind(project, { 1: air[1 - k], 5: ground, 7: free, 11: press[0] })), W, H, W);
          pass.end();
          encoder.copyTextureToTexture({ texture: free }, { texture: air[1 - k] }, [N, M, N]);
          steps = index + 1;
        },
        present(encoder) {
          const k = steps % 2, u = write(SLOTS - 1, steps * dt), pass = encoder.beginComputePass({ label: 'weather present' });
          run(pass, most, group(`o${k}`, () => bind(most, { 1: load[k], 2: mostOf })), Math.ceil(Q / 4), Math.ceil(QH / 4), Math.ceil(Q / 4));
          run(pass, near, group('n', () => bind(near, { 0: u, 2: mostOf, 3: nearBy })), Math.ceil(G / 4), Math.ceil(GH / 4), Math.ceil(GD / 4));
          run(pass, bake, group(`b${k}`, () => bind(bake, { 0: u, 1: load[k], 2: drift[k], 3: sampler, 4: fine, 7: driftB[k], 8: nearBy })), G, GH, GD);
          run(pass, block, group('k', () => bind(block, { 0: fine, 1: blocks })), Math.ceil(B / 4), Math.ceil(BH / 4), Math.ceil(B / 4));
          run(pass, coarse, group(`g${k}`, () => bind(coarse, { 0: u, 1: load[k], 2: drift[k], 3: sampler, 5: thin, 6: fine, 7: driftB[k] })), Math.ceil(C / 4), Math.ceil(CH / 4), Math.ceil(C / 4));
          run(pass, lit, group('l', () => bind(lit, { 0: u, 1: thin, 2: sampler, 3: light, 4: ground })), Math.ceil(C / 4), Math.ceil(CH / 4), Math.ceil(C / 4));
          pass.end();
        },
      },
    };
  },
});
