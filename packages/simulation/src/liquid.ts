import { defineGenerator, p, type InstanceSet, type SurfaceProgram, type TracedShape, type Vec3 } from '@genesis/sdk';
import { createCloud } from './cloud.ts';
import { BLUR } from './colony.wgsl.ts';
import { run, Store } from './kernels.ts';
import { createSorter } from './sort.ts';
import { COLOUR, LIQUID_FIELDS, MOVE_DROPS, PACK, POUR, PUSH, RANK, REARRANGE, SCATTER_DROPS, SPARKLE, SPLAT, SPREAD, surfaceProgram } from './liquid.wgsl.ts';

/** a = [film in nm, variation of the film, ripple scale, 0], b = [colour of thin places, strength]. */
export const LIQUID_SKIN: SurfaceProgram = {
  id: 'sim_liquid',
  wgsl: /* wgsl */ `
fn sim_liquid(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = (*s).data;                                         // curvature, steepness
  let bands = sin(dot((*s).p, vec3f(0.31, 1.0, 0.17)) * a.z + 5.0 * d.x) * 0.5 + 0.5;
  (*s).film = a.x * (1.0 + a.y * (bands - 0.5));
  (*s).base = mix((*s).base, b.xyz, b.w * smoothstep(0.35, 0.9, d.x));
}`,
};

/** a = [glow, white point 0..1, 0, 0], b = [colour, 0]. */
export const SPARK_SKIN: SurfaceProgram = {
  id: 'sim_spark',
  wgsl: /* wgsl */ `
fn sim_spark(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = (*s).data;                                         // light from speed, random
  (*s).emission = mix(b.xyz, vec3f(1.0, 0.9, 0.75), d.x * a.y) * a.x * (0.012 + d.x * d.x) * (0.5 + d.y);
}`,
};

const world = 'Liquid', act = 'Forces', sculpt = 'Sculpture', first = 'First liquid', second = 'Second liquid', shine = 'Sparks';
const SLOTS = 64, SLOT_BYTES = 256;

export const liquid = defineGenerator({
  id: 'simulation.liquid', version: '1.0.0', category: 'simulation',
  title: 'Two living liquids',
  summary: 'Two liquids that do not mix, with surface tension, turbulence and forces that sculpt them. The first is a metal, the second is clear and refracts the first.',
  notes: 'A material point solver. Lengths are in scene units. Choose stepsPerSecond as a multiple of the frame rate, because the surface stands still while the shutter is open.',
  tags: ['fluid', 'liquid', 'metal', 'surface tension', 'mpm', 'gpu'], temporal: 'stateful', requires: { gpu: true, features: ['float32-filterable'] },
  cost: { cookMs: 500, instances: 2, gpuBytes: 700 << 20 },
  params: {
    drops: p.int(700_000, { min: 1000, max: 3_000_000, scale: 'log', group: world, locked: true }),
    grid: p.int(128, { min: 32, max: 224, step: 32, group: world, locked: true, description: 'Cells of the solver along each side.' }),
    detail: p.float(1.5, { min: 1, max: 2, step: 0.5, group: world, locked: true, description: 'Resolution of the visible surface relative to the solver.' }),
    radius: p.float(60, { min: 1, max: 1000, group: world, locked: true, description: 'Radius of the ball that all the liquid would fill.' }),
    room: p.float(2.2, { min: 1.3, max: 5, group: world, locked: true, description: 'Half the size of the domain in radii.' }),
    metal: p.float(0.5, { min: 0, max: 1, group: world, locked: true, description: 'Share of the first liquid.' }),
    stepsPerSecond: p.int(72, { min: 12, max: 240, group: world, locked: true }),
    substeps: p.int(8, { min: 1, max: 24, group: world, locked: true }),
    stiffness: p.float(0.3, { min: 0.02, max: 0.6, group: act, live: true, description: 'Speed of sound in cells per substep. Above 0.5 the solver becomes unstable.' }),
    tension: p.float(0.5, { min: 0, max: 20, unit: '1/s²', group: first, live: true, description: 'Tension between the two liquids. Square of the rate at which a ball of the full radius swings back to round; small drops are much faster.' }),
    viscosity: p.float(0.15, { min: 0, max: 20, group: first, live: true }),
    tension2: p.float(0.3, { min: 0, max: 20, unit: '1/s²', group: second, live: true, description: 'Tension of the outer surface, whichever liquid is there.' }),
    viscosity2: p.float(0.4, { min: 0, max: 20, group: second, live: true }),
    gather: p.float(3, { min: -40, max: 80, unit: '1/s²', group: act, live: true, description: 'Pull towards the centre.' }), weight: p.float(1, { min: 0, max: 10, group: act, live: true, description: 'How much more the first liquid feels that pull. It sinks to the core, so the second one can cover it.' }),
    stir: p.float(120, { min: 0, max: 4000, unit: 'units/s²', group: act, live: true }),
    stirScale: p.float(0.045, { min: 0.001, max: 2, group: act, live: true }),
    swirl: p.float(0, { min: -40, max: 40, group: act, live: true }),
    drag: p.float(0.4, { min: 0, max: 20, unit: '1/s', group: act, live: true }),
    pulse: p.float(0, { min: 0, max: 4000, unit: 'units/s²', group: act, live: true, description: 'Rings that travel outwards from the centre.' }),
    knot: p.float(0, { min: 0, max: 400, unit: '1/s²', group: sculpt, live: true, description: 'Pull onto a trefoil knot. The second liquid feels half of it.' }),
    knotRadius: p.float(70, { min: 0.1, max: 1000, group: sculpt, live: true }), knotTurn: p.float(0, { min: -36000, max: 36000, unit: '°', group: sculpt, live: true }), knotTilt: p.float(0, { min: -180, max: 180, unit: '°', group: sculpt, live: true, description: 'Lean of its axis from upright towards +z.' }),
    orbit: p.float(0, { min: 0, max: 400, unit: '1/s²', group: sculpt, live: true, description: 'Pull towards three bodies that circle the centre.' }),
    orbitRadius: p.float(70, { min: 0, max: 1000, group: sculpt, live: true }), orbitAngle: p.float(0, { min: -36000, max: 36000, unit: '°', group: sculpt, live: true }),
    level: p.float(0.42, { min: 0.05, max: 0.95, group: 'Surface', description: 'Filling at which the surface is drawn.' }),
    color: p.color([0.93, 0.91, 0.89], { group: first }), roughness: p.float(0.035, { min: 0.01, max: 1, group: first }), film: p.float(0, { min: 0, max: 1200, unit: 'nm', group: first }), filmBands: p.float(0.6, { min: 0, max: 2, group: first }), bandScale: p.float(0.06, { min: 0, max: 5, group: first }),
    hollow: p.color([0.9, 0.55, 0.3], { group: first, description: 'Colour of hollows and thin necks.' }), hollowTint: p.float(0, { min: 0, max: 1, group: first }),
    showSecond: p.bool(true, { group: second }), ior: p.float(1.4, { min: 1, max: 2.6, group: second }), tint: p.color([0.75, 0.9, 1], { group: second, description: 'Colour of white light after one radius of the liquid.' }),
    sparks: p.int(6000, { min: 0, max: 100_000, group: shine, locked: true, description: 'Glowing grains that drift in the clear liquid.' }), sparkSize: p.float(0.35, { min: 0.01, max: 20, group: shine }),
    sparkSpeed: p.float(120, { min: 1, max: 5000, unit: 'units/s', group: shine, live: true, description: 'Speed at which a grain shines fully.' }),
    glow: p.float(14, { min: 0, max: 400, group: shine }), glowColor: p.color([1, 0.42, 0.1], { group: shine }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  async cook({ params: q, signals: s, context }) {
    const device = context.device!, store = new Store(device, context.scope), n = q.drops, G = q.grid, F = Math.round((G * q.detail) / 8) * 8, half = q.radius * q.room;
    const dt = 1 / q.stepsPerSecond, h = dt / q.substeps, cell = (2 * half) / G, cells = q.radius / cell, rest = n / ((4 / 3) * Math.PI * cells ** 3), seed = context.random.seed, id = `liquid_${seed.toString(16)}`;
    if (rest < 3) context.report('warning', 'liquid.sparse', `only ${rest.toFixed(1)} drops share a cell, so the liquid may tear; use more drops or a coarser grid`);
    if (Math.abs(q.stepsPerSecond / context.fps - Math.round(q.stepsPerSecond / context.fps)) > 1e-6) context.report('warning', 'liquid.judder', `${q.stepsPerSecond} steps per second are not a multiple of ${context.fps} frames per second, so the motion will stutter`);
    const squeeze = (2 * (q.tension + q.tension2) * cells ** 2 + 0.5 * Math.max(q.gather, 0) * cells ** 2) / (q.stiffness / h) ** 2;
    if (squeeze > 0.12) context.report('warning', 'liquid.squeezed', `tension and gather press the liquid together by ${Math.round(squeeze * 100)}%, so it will shrink and may burst; use more substeps or a coarser grid`);
    const drops = store.buffer('liquid drops', n * 80), arranged = store.buffer('liquid arranged', n * 80), sorter = await createSorter(store, n, 24), nodes = store.buffer('liquid nodes', G ** 3 * 20), flow = store.buffer('liquid flow', G ** 3 * 16);
    const colour = [0, 1].map((i) => store.volume(`liquid colour ${i}`, G, 'rgba16float'));
    const sums = store.buffer('liquid sums', F ** 3 * 8), fine = [0, 1].map((i) => store.volume(`liquid fine ${i}`, F, 'rgba16float'));
    const field = store.buffer('liquid field', F ** 3 * 4), blocks = store.buffer('liquid blocks', (F / 8) ** 3 * 8);
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const uniforms = device.createBuffer({ label: 'liquid uniforms', size: SLOTS * SLOT_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    context.scope.own(() => uniforms.destroy());
    const [pour, scatter, colouring, blur, push, moving, splat, spread, rank, rearrange, [pack, largest]] = await Promise.all([store.pipeline('liquid pour', POUR), store.pipeline('liquid scatter', SCATTER_DROPS), store.pipeline('liquid colour', COLOUR), store.pipeline('liquid blur', BLUR),
      store.pipeline('liquid push', PUSH), store.pipeline('liquid move', MOVE_DROPS), store.pipeline('liquid splat', SPLAT), store.pipeline('liquid spread', SPREAD), store.pipeline('liquid rank', RANK), store.pipeline('liquid rearrange', REARRANGE), store.pipelines('liquid pack', PACK, ['main', 'largest'])]);
    const count = Math.min(q.sparks, n), cloud = count > 1 ? await createCloud(store, { id: `${id}s`, count, min: [-half, -half, -half], max: [half, half, half], before: 0, after: 0 }) : null, sparkle = await store.pipeline('liquid sparkle', SPARKLE);
    const groups = new Map<string, GPUBindGroup>();
    const cached = (key: string, make: () => GPUBindGroup): GPUBindGroup => { let g = groups.get(key); if (!g) groups.set(key, (g = make())); return g; };
    const slot = (i: number): GPUBufferBinding => ({ buffer: uniforms, offset: (i % SLOTS) * SLOT_BYTES, size: 16 + LIQUID_FIELDS.length * 4 });
    const write = (index: number): void => {
      const t = index * dt, deg = Math.PI / 180;
      const v: Record<(typeof LIQUID_FIELDS)[number], number> = {
        h, time: t, cell, radius: q.radius, rest, stiffness: (s.stiffness(t) / h) ** 2, viscosity_a: s.viscosity(t) * cells, viscosity_b: s.viscosity2(t) * cells, tension_a: s.tension(t) * cells ** 3, tension_b: s.tension2(t) * cells ** 3,
        gather: s.gather(t), weight: s.weight(t), stir: s.stir(t), stir_scale: s.stirScale(t), swirl: s.swirl(t), drag: s.drag(t), metal: q.metal, knot: s.knot(t), knot_radius: s.knotRadius(t), knot_turn: s.knotTurn(t) * deg, knot_tilt: s.knotTilt(t) * deg,
        orbit: s.orbit(t), orbit_radius: s.orbitRadius(t), orbit_angle: s.orbitAngle(t) * deg, pulse: s.pulse(t), limit: 0.6 / h, sparks: cloud ? count : 0, spark_size: q.sparkSize, spark_speed: s.sparkSpeed(t),
      };
      const data = new ArrayBuffer(16 + LIQUID_FIELDS.length * 4);
      new Uint32Array(data).set([n, G, seed, F]);
      new Float32Array(data).set(LIQUID_FIELDS.map((f) => v[f]), 4);
      device.queue.writeBuffer(uniforms, (index % SLOTS) * SLOT_BYTES, data);
    };
    const A = Math.ceil(n / 256), W = Math.ceil(G / 4), X = Math.ceil(F / 4);
    let last = 0;
    const box: { min: Vec3; max: Vec3 } = { min: [-half, -half, -half], max: [half, half, half] };
    const shape = (name: string, channel: 'x' | 'y'): TracedShape => ({
      kind: 'traced', program: { id: name, wgsl: surfaceProgram(name, channel) }, ...box, a: [q.level * 0.5, -half, -half, -half], b: [F / (2 * half), F, 0, 0],
      storage: [{ name: 'field', type: 'u32', buffer: field }, { name: 'blocks', type: 'vec2f', buffer: blocks }],
    });
    const place: Pick<InstanceSet, 'count' | 'dynamic' | 'sample'> = { count: 1, dynamic: false, sample: (_t, out, o) => out.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], o) };
    const instances: InstanceSet[] = [];
    if (q.metal > 0) instances.push({ name: 'metal', shape: shape(`${id}a`, 'x'), ...place, material: { name: 'liquid metal', baseColor: q.color, metallic: 1, roughness: q.roughness, filmIor: 1.7, finish: { program: LIQUID_SKIN, a: [q.film, q.filmBands, q.bandScale, 0], b: [...q.hollow, q.hollowTint] } } });
    if (q.metal < 1 && q.showSecond) instances.push({ name: 'clear liquid', shape: shape(`${id}b`, 'y'), ...place, material: { name: 'clear liquid', baseColor: [1, 1, 1], metallic: 0, roughness: 0.02, transmission: 1, ior: q.ior, absorption: q.tint.map((c) => -Math.log(Math.max(c, 0.001)) / q.radius) as unknown as Vec3 } });
    if (cloud) instances.push({ name: 'sparks', shape: cloud.shape, ...place, material: { name: 'sparks', baseColor: [0.02, 0.02, 0.02], metallic: 0, roughness: 0.4, finish: { program: SPARK_SKIN, a: [q.glow, 0.4, 0, 0], b: [...q.glowColor, 0] } } });
    return {
      outputs: { scene: { kind: 'scene', lights: [], instances } },
      simulation: {
        timestep: dt,
        reset() {
          write(0); last = 0;
          const e = device.createCommandEncoder({ label: 'liquid reset' }), pass = e.beginComputePass();
          run(pass, pour, store.bind(pour, slot(0), drops), A);
          pass.end();
          device.queue.submit([e.finish()]);
        },
        step(index, encoder) {
          write(index); last = index;
          const k = index % SLOTS;
          if (index % 6 === 0) {
            const pass = encoder.beginComputePass({ label: 'liquid order' });
            run(pass, rank, cached(`r${k}`, () => store.bind(rank, slot(k), drops, sorter.pairs)), A);
            sorter.encode(pass);
            run(pass, rearrange, cached(`a${k}`, () => store.bind(rearrange, slot(k), drops, sorter.pairs, arranged)), A);
            pass.end();
            encoder.copyBufferToBuffer(arranged, 0, drops, 0, n * 80);
          }
          for (let i = 0; i < q.substeps; i++) {
            encoder.clearBuffer(nodes);
            const pass = encoder.beginComputePass({ label: 'liquid substep' });
            run(pass, scatter, cached(`p${k}`, () => store.bind(scatter, slot(k), drops, nodes)), A);
            // The surface moves slowly compared with sound, so the smooth amounts serve a few substeps.
            if (i % 4 === 0) {
              run(pass, colouring, cached(`c${k}`, () => store.bind(colouring, slot(k), nodes, colour[0])), W, W, W);
              for (let j = 0; j < 4; j++) run(pass, blur, cached(`b${j % 2}`, () => store.bind(blur, colour[j % 2], sampler, colour[1 - (j % 2)])), W, W, W);
            }
            run(pass, push, cached(`u${k}`, () => store.bind(push, slot(k), nodes, flow, colour[0], sampler)), W, W, W);
            run(pass, moving, cached(`m${k}`, () => store.bind(moving, slot(k), drops, flow)), A);
            pass.end();
          }
        },
        present(encoder) {
          const k = last % SLOTS;
          encoder.clearBuffer(sums);
          const pass = encoder.beginComputePass({ label: 'liquid surface' });
          run(pass, splat, cached(`t${k}`, () => store.bind(splat, slot(k), drops, sums)), A);
          run(pass, spread, cached(`e${k}`, () => store.bind(spread, slot(k), sums, fine[0])), X, X, X);
          for (let i = 0; i < 8; i++) run(pass, blur, cached(`f${i % 2}`, () => store.bind(blur, fine[i % 2], sampler, fine[1 - (i % 2)])), X, X, X);
          run(pass, pack, cached(`k${k}`, () => store.bind(pack, slot(k), fine[0], field)), X, X, X);
          if (cloud) run(pass, sparkle, cached(`y${k}`, () => store.bind(sparkle, slot(k), drops, cloud.bodies)), A);
          run(pass, largest, cached(`g${k}`, () => device.createBindGroup({ layout: largest.getBindGroupLayout(0), entries: [{ binding: 0, resource: slot(k) }, { binding: 1, resource: fine[0].createView() }, { binding: 3, resource: { buffer: blocks } }] })), Math.ceil(F / 32), Math.ceil(F / 32), Math.ceil(F / 32));
          pass.end();
          cloud?.build(encoder, (last + 1) * dt);
        },
      },
    };
  },
});
