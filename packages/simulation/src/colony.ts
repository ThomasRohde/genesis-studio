import { defineGenerator, p, type SurfaceProgram } from '@genesis/sdk';
import { createCloud } from './cloud.ts';
import { BLUR, COLONY_FIELDS, MOVE, PRESENT, REACT, REORDER, RESOLVE, SCATTER } from './colony.wgsl.ts';
import { run, Store } from './kernels.ts';

/** a = [glow, iridescence in nm, tint by agreement, tint by chemistry], b = [glow colour, roughness spread]. */
export const COLONY_SKIN: SurfaceProgram = {
  id: 'sim_colony',
  wgsl: /* wgsl */ `
fn sim_colony(s: ptr<function, Surface>, a: vec4f, b: vec4f) {
  let d = (*s).data;                                         // glow, agreement, activator, random
  let bone = (*s).base * mix(0.8, 1.12, d.w);
  let ink = vec3f(0.012, 0.022, 0.034);
  let rust = vec3f(0.46, 0.115, 0.035);
  var c = mix(bone, rust, saturate(1.0 - d.y) * a.z);
  let claimed = smoothstep(0.12, 0.42, d.z) * a.w;           // bodies on the chemical skin turn dark and glossy
  (*s).base = mix(c, ink, claimed);
  (*s).film = a.y * (0.85 + 0.3 * d.w);
  (*s).roughness *= 1.0 - 0.35 * claimed;
  (*s).roughness = clamp((*s).roughness + (d.w - 0.5) * b.w, 0.05, 1.0);
  let g = d.x * d.x;
  (*s).emission = mix(b.xyz, vec3f(1.0, 0.58, 0.2), g * 0.6) * a.x * g;
}`,
};

const act = 'Rules', look = 'Look', world = 'Colony', light = 'Light', chemistry = 'Chemistry';
const SLOTS = 64, SLOT_BYTES = 256;

export const colony = defineGenerator({
  id: 'simulation.colony', version: '1.0.0', category: 'simulation',
  title: 'Self-organising colony',
  summary: 'Up to two million bodies that sense only their surroundings. The same few rules give flocks, vein networks, chemical skins and waves of light.',
  notes: 'All rules are live, so tracks can lead the colony from one order to another. Trail following with little alignment condenses into veins. Alignment without trails gives streams. Chemistry needs inoculate above 0 for a while, then chemistry pulls bodies onto the skin of the pattern. Lengths are in scene units.',
  tags: ['swarm', 'flocking', 'physarum', 'reaction-diffusion', 'synchronisation', 'gpu'], temporal: 'stateful', requires: { gpu: true, features: ['float32-filterable'] },
  cost: { cookMs: 400, instances: 1, gpuBytes: 900 << 20 },
  params: {
    bodies: p.int(1_000_000, { min: 1000, max: 2_000_000, scale: 'log', group: world, locked: true }),
    grid: p.int(192, { min: 32, max: 256, step: 32, group: world, locked: true, description: 'Cells along each side of the fields.' }),
    radius: p.float(95, { min: 5, max: 1000, group: world, locked: true }),
    x: p.float(0, { min: -2000, max: 2000, group: world, locked: true }), y: p.float(0, { min: -2000, max: 2000, group: world, locked: true }), z: p.float(0, { min: -2000, max: 2000, group: world, locked: true }),
    stepsPerSecond: p.int(60, { min: 10, max: 240, group: world, locked: true }),
    speed: p.float(18, { min: 0, max: 400, unit: 'units/s', group: act, live: true }),
    turn: p.float(6, { min: 0, max: 60, unit: '1/s', group: act, live: true, description: 'How quickly a body gives in to what it senses.' }),
    trail: p.float(1, { min: 0, max: 10, group: act, live: true }),
    reach: p.float(7, { min: 0.1, max: 100, group: act, live: true, description: 'How far ahead a body feels for trails. Sets the mesh size of the veins.' }),
    spread: p.float(30, { min: 1, max: 120, unit: '°', group: act, live: true }),
    sharpness: p.float(3, { min: 0.5, max: 12, group: act, live: true, description: 'High values always take the strongest trail.' }),
    align: p.float(0.4, { min: 0, max: 10, group: act, live: true }),
    pressure: p.float(1.2, { min: 0, max: 20, group: act, live: true }),
    packing: p.float(8, { min: 0.1, max: 60, group: act, live: true, description: 'Crowding that bodies tolerate. 1 is the evenly spread colony.' }),
    wander: p.float(0.1, { min: 0, max: 10, group: act, live: true }),
    wanderScale: p.float(0.035, { min: 0.001, max: 1, group: act, live: true }),
    swirl: p.float(0, { min: -10, max: 10, group: act, live: true }),
    hold: p.float(3, { min: 0, max: 20, group: act, live: true, description: 'Pull back to the colony from outside its radius.' }),
    gather: p.float(0, { min: -5, max: 5, group: act, live: true, description: 'Pull towards the centre. Negative values send everyone out.' }),
    deposit: p.float(6, { min: 0, max: 100, group: act, live: true }),
    decay: p.float(4, { min: 0, max: 60, unit: '1/s', group: act, live: true }),
    chemistry: p.float(0, { min: 0, max: 10, group: chemistry, live: true, description: 'Pull onto the skin of the chemical pattern.' }),
    level: p.float(0.2, { min: 0.02, max: 0.6, group: chemistry, live: true }),
    inoculate: p.float(0, { min: 0, max: 0.2, group: chemistry, live: true, description: 'Activator that dense trails release.' }),
    shells: p.float(0, { min: 0, max: 1, group: chemistry, live: true, description: 'At 1 the chemistry lives only in two nested shells, which gives winding tubes with gaps between them.' }),
    shellWidth: p.float(11, { min: 0.5, max: 200, group: chemistry, live: true, description: 'Half the thickness of a shell.' }),
    lobes: p.float(0.09, { min: 0, max: 0.4, group: chemistry, live: true, description: 'How far the shells depart from spheres.' }),
    coarseness: p.float(1, { min: 0.8, max: 4, group: chemistry, live: true, description: 'Size of the pattern. It also slows the reaction by its square.' }),
    feed: p.float(0.037, { min: 0, max: 0.1, group: chemistry, live: true }),
    kill: p.float(0.06, { min: 0.02, max: 0.1, group: chemistry, live: true }),
    reactions: p.int(8, { min: 0, max: 24, step: 2, group: chemistry, description: 'Reaction steps per step. Even numbers only.' }),
    period: p.float(1.4, { min: 0.05, max: 20, unit: 's', group: light, live: true, description: 'Time a body needs before it can fire again. Longer means more room between the fronts.' }),
    threshold: p.float(0.12, { min: 0.005, max: 0.9, group: light, live: true, description: 'Part of the neighbours that must fire. Higher values slow the fronts down and break them.' }),
    spark: p.float(0.0004, { min: 0, max: 1, unit: '1/s', group: light, live: true, description: 'How often a small patch fires by itself.' }),
    sparkSize: p.float(1, { min: 0.2, max: 6, group: light, live: true, description: 'Size of a patch that fires by itself. It is a ragged ball inside one cube of a lattice. At 6 it fills the whole cube, straight edges included.' }),
    torch: p.float(0, { min: 0, max: 200, group: light, live: true, description: 'Radius of a ball in which every rested body fires at once. Use it for a front that must start at a chosen moment.' }),
    torchX: p.float(0, { min: -500, max: 500, group: light, live: true }), torchY: p.float(0, { min: -500, max: 500, group: light, live: true }), torchZ: p.float(0, { min: -500, max: 500, group: light, live: true }),
    attack: p.float(0.09, { min: 0.005, max: 0.5, group: light, live: true, description: 'How softly the light of a body rises, as a part of the time to recover. Smaller gives a front a harder edge.' }),
    flash: p.float(7, { min: 0.5, max: 60, group: light, live: true, description: 'How quickly the light fades after a front.' }),
    shine: p.float(1, { min: 0, max: 1, group: light, live: true, description: 'Fades the light of every body.' }),
    body: p.float(0.36, { min: 0.01, max: 20, group: look, description: 'Typical radius of a body.' }),
    color: p.color([0.84, 0.78, 0.69], { group: look }), roughness: p.float(0.34, { min: 0.03, max: 1, group: look }), roughnessSpread: p.float(0.2, { min: 0, max: 1, group: look }),
    metallic: p.float(0, { min: 0, max: 1, group: look }), iridescence: p.float(0, { min: 0, max: 1200, unit: 'nm', group: look }),
    rust: p.float(0.35, { min: 0, max: 1, group: look, description: 'Colour of bodies that disagree with their neighbours.' }), ink: p.float(0.9, { min: 0, max: 1, group: look, description: 'Darkness of the chemical skin near the heart.' }),
    glow: p.float(6, { min: 0, max: 400, group: look }), glowColor: p.color([1, 0.2, 0.025], { group: look }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  async cook({ params: q, signals: s, context }) {
    const device = context.device!, store = new Store(device, context.scope), n = q.bodies, G = q.grid, half = q.radius * 1.35, dt = 1 / q.stepsPerSecond, seed = context.random.seed;
    const F = q.reactions - (q.reactions % 2);
    if (F !== q.reactions) context.report('warning', 'colony.reactions', `${q.reactions} reaction steps are odd, ${F} are used`);
    const cloud = await createCloud(store, { id: `cloud_${seed.toString(16)}`, count: n, min: [-half, -half, -half], max: [half, half, half], before: dt, after: context.shutterSeconds });
    const agents = store.buffer('colony agents', n * 32), arranged = store.buffer('colony arranged', n * 32), grid = store.buffer('colony grid', G ** 3 * 16), firings = store.buffer('colony firings', G ** 3 * 4); // two, because one of 192³ cells would be larger than the 128 MB that every computer allows
    const raw = store.volume('colony flow raw', G, 'rgba16float'), flow = store.volume('colony flow', G, 'rgba16float');
    const marks = [0, 1].map((i) => store.volume(`colony marks ${i}`, G, 'rgba16float')), chem = [0, 1].map((i) => store.volume(`colony chemistry ${i}`, G, 'rg32float'));
    const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    const uniforms = device.createBuffer({ label: 'colony uniforms', size: SLOTS * SLOT_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    context.scope.own(() => uniforms.destroy());
    const [scatter, move, resolve, blur, [react, rest], present, reorder] = await Promise.all([store.pipeline('colony scatter', SCATTER), store.pipeline('colony move', MOVE), store.pipeline('colony resolve', RESOLVE), store.pipeline('colony blur', BLUR), store.pipelines('colony react', REACT, ['main', 'rest']), store.pipeline('colony present', PRESENT), store.pipeline('colony reorder', REORDER)]);

    /** One uniform slot per step, because several steps share a submission. Bind groups follow the slot and the parity of the fields. */
    const groups = new Map<string, GPUBindGroup>();
    const cached = (key: string, make: () => GPUBindGroup): GPUBindGroup => { let g = groups.get(key); if (!g) groups.set(key, (g = make())); return g; };
    const slot = (i: number): GPUBufferBinding => ({ buffer: uniforms, offset: (i % SLOTS) * SLOT_BYTES, size: 16 + COLONY_FIELDS.length * 4 });
    const write = (index: number): void => {
      const t = index * dt, deg = Math.PI / 180;
      const v: Record<(typeof COLONY_FIELDS)[number], number> = {
        dt, time: t, half, radius: q.radius, speed: s.speed(t), turn: s.turn(t), reach: s.reach(t), spread: s.spread(t) * deg, trail: s.trail(t), align: s.align(t), chemistry: s.chemistry(t), level: s.level(t),
        pressure: s.pressure(t), packing: s.packing(t), wander: s.wander(t), wander_scale: s.wanderScale(t), swirl: s.swirl(t), hold: s.hold(t), deposit: s.deposit(t), decay: s.decay(t), feed: s.feed(t), kill: s.kill(t), inoculate: s.inoculate(t),
        period: s.period(t), threshold: s.threshold(t), spark: s.spark(t), body: q.body, per_cell: n / ((4 / 3) * Math.PI * (q.radius / ((2 * half) / G)) ** 3), sharpness: s.sharpness(t), flash: s.flash(t), gather: s.gather(t), shine: s.shine(t), shells: s.shells(t), shell_width: s.shellWidth(t), lobes: s.lobes(t), coarse: s.coarseness(t), torch: s.torch(t), torch_x: s.torchX(t), torch_y: s.torchY(t), torch_z: s.torchZ(t), attack: s.attack(t), spark_size: s.sparkSize(t),
      };
      const data = new ArrayBuffer(16 + COLONY_FIELDS.length * 4);
      new Uint32Array(data).set([n, G, index, seed]);
      new Float32Array(data).set(COLONY_FIELDS.map((f) => v[f]), 4);
      device.queue.writeBuffer(uniforms, (index % SLOTS) * SLOT_BYTES, data);
    };
    /** Bodies as spheres in `cloud.bodies`. */
    const spheres = (encoder: GPUCommandEncoder, k: number): void => {
      const pass = encoder.beginComputePass({ label: 'colony present' });
      run(pass, present, cached(`p${k}`, () => store.bind(present, slot(k), agents, cloud.bodies, flow, chem[0], sampler)), A);
      pass.end();
    };
    const W = Math.ceil(G / 4), A = Math.ceil(n / 256);
    let last = 0, alive = false; // without a first drop of activator the chemistry stays at rest, so it costs nothing
    return {
      outputs: { scene: { kind: 'scene', lights: [], instances: [{
        name: 'colony', shape: cloud.shape, count: 1, dynamic: false, sample: (_t, out, o) => out.set([1, 0, 0, q.x, 0, 1, 0, q.y, 0, 0, 1, q.z], o),
        material: { name: 'colony', baseColor: q.color, metallic: q.metallic, roughness: q.roughness, filmIor: 2.5, finish: { program: COLONY_SKIN, a: [q.glow, q.iridescence, q.rust, q.ink], b: [...q.glowColor, q.roughnessSpread] } },
      }] } },
      simulation: {
        timestep: dt,
        reset() {
          write(0);
          last = 0;
          alive = false;
          const e = device.createCommandEncoder({ label: 'colony reset' }), pass = e.beginComputePass();
          run(pass, scatter, store.bind(scatter, slot(0), agents), A);
          for (const c of chem) run(pass, rest, device.createBindGroup({ layout: rest.getBindGroupLayout(0), entries: [{ binding: 0, resource: slot(0) }, { binding: 3, resource: c.createView() }] }), W, W, W);
          pass.end();
          e.clearBuffer(grid); e.clearBuffer(firings);
          const zero = e.beginComputePass(); // an empty grid gives an empty flow, and an empty flow then gives empty marks
          run(zero, resolve, store.bind(resolve, slot(0), grid, marks[1], sampler, raw, marks[0], firings), W, W, W);
          run(zero, blur, store.bind(blur, raw, sampler, flow), W, W, W);
          run(zero, resolve, store.bind(resolve, slot(0), grid, flow, sampler, raw, marks[0], firings), W, W, W);
          zero.end();
          device.queue.submit([e.finish()]);
        },
        step(index, encoder) {
          write(index);
          last = index;
          const k = index % SLOTS, a = index % 2, b = 1 - a;
          if (index % 48 === 0) {
            spheres(encoder, k);
            cloud.arrange(encoder);
            const pass = encoder.beginComputePass({ label: 'colony reorder' });
            run(pass, reorder, cached(`o${k}`, () => store.bind(reorder, slot(k), agents, cloud.pairs, arranged)), A);
            pass.end();
            encoder.copyBufferToBuffer(arranged, 0, agents, 0, n * 32);
          }
          encoder.clearBuffer(grid); encoder.clearBuffer(firings);
          const pass = encoder.beginComputePass({ label: 'colony step' });
          run(pass, move, cached(`m${k}`, () => store.bind(move, slot(k), agents, grid, flow, marks[a], chem[0], sampler, firings)), A);
          run(pass, resolve, cached(`r${k}`, () => store.bind(resolve, slot(k), grid, marks[a], sampler, raw, marks[b], firings)), W, W, W);
          run(pass, blur, cached('b', () => store.bind(blur, raw, sampler, flow)), W, W, W);
          alive ||= s.inoculate(index * dt) > 0;
          for (let i = 0; alive && i < F; i++) run(pass, react, cached(`c${k}/${i % 2}`, () => store.bind(react, slot(k), chem[i % 2], marks[b], chem[1 - (i % 2)])), W, W, W);
          pass.end();
        },
        present(encoder) {
          spheres(encoder, last % SLOTS);
          cloud.build(encoder, (last + 1) * dt);
        },
      },
    };
  },
});
