import { createRandom } from '@genesis/sdk';
import { Gpu, Scope } from '@genesis/gpu';
import { Cooker } from '../../runtime/src/index.ts';
import { GeneratorRegistry, type ParamValue, type SceneDocument } from '@genesis/sdk';
import { createCloud, createSorter, simulationGenerators, Store } from '../src/index.ts';

const gpu = await Gpu.request(), { device } = gpu;
const read = async (b: GPUBuffer): Promise<ArrayBuffer> => (await gpu.readFloats(b)).buffer;
const submit = async (f: (e: GPUCommandEncoder) => void): Promise<number> => {
  const e = device.createCommandEncoder(); f(e); await device.queue.onSubmittedWorkDone();
  const began = performance.now(); device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone();
  return performance.now() - began;
};
const best = async (f: (e: GPUCommandEncoder) => void): Promise<string> => { let m = Infinity; for (let i = 0; i < 8; i++) m = Math.min(m, await submit(f)); return `${m.toFixed(1)} ms`; };
const expect = (ok: boolean, what: string): void => { if (!ok) throw new Error(what); };

const stillCamera = { id: 'check.camera', version: '1.0.0', category: 'camera', title: '', summary: '', tags: [], temporal: 'static', params: {}, inputs: {}, outputs: { camera: { type: 'camera' } }, cook: () => ({ outputs: { camera: { kind: 'camera', sample: () => ({ position: [0, 0, 1], target: [0, 0, 0], up: [0, 1, 0], focalLength: 50, fStop: 8, focusDistance: 1 }) } } }) };

const checks: Record<string, () => Promise<string>> = {
  async 'sort is ordered and stable'() {
    const notes: string[] = [];
    for (const [n, range] of [[2, 4], [1023, 50], [1025, 1e9], [70001, 3000], [1_000_000, 2 ** 30]] as const) {
      const scope = new Scope(), store = new Store(device, scope), s = await createSorter(store, n), r = createRandom(n), data = new Uint32Array(n * 2);
      for (let i = 0; i < n; i++) { data[i * 2] = Math.floor(r.next() * range); data[i * 2 + 1] = i; }
      device.queue.writeBuffer(s.pairs, 0, data);
      const go = (e: GPUCommandEncoder): void => { const p = e.beginComputePass(); s.encode(p); p.end(); };
      await submit(go);
      const out = new Uint32Array(await read(s.pairs)), seen = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const k = out[i * 2], v = out[i * 2 + 1];
        expect(v < n && !seen[v] && data[v * 2] === k, `n=${n}: pair ${i} is not from the input`); seen[v] = 1;
        if (i) expect(out[i * 2 - 2] < k || (out[i * 2 - 2] === k && out[i * 2 - 1] < v), `n=${n}: order breaks at ${i}`);
      }
      if (n > 1e5) notes.push(`${n} pairs in ${await best(go)}`);
      scope.dispose();
    }
    return notes.join(', ');
  },
  async 'tree reaches every body once and every box holds its bodies'() {
    const notes: string[] = [];
    for (const [n, kind] of [[2, 'random'], [5, 'random'], [1000, 'one point'], [40_000, 'clumps'], [1_000_000, 'clumps']] as const) {
      const scope = new Scope(), store = new Store(device, scope), r = createRandom(n), before = 0.02, after = 0.03;
      const c = await createCloud(store, { id: 'check', count: n, min: [-100, -100, -100], max: [100, 100, 100], before, after });
      const data = new Float32Array(n * 8);
      for (let i = 0; i < n; i++) {
        const k = kind === 'one point' ? 0 : kind === 'clumps' ? 3 : 60, h = Math.floor(r.next() * 40), g = createRandom(`c${h}`);
        for (let j = 0; j < 3; j++) { data[i * 8 + j] = (kind === 'clumps' ? g.range(-80, 80) : 5) + r.gaussian(0, k); data[i * 8 + 4 + j] = r.gaussian(0, 20); }
        data[i * 8 + 3] = 0.4;
      }
      device.queue.writeBuffer(c.bodies, 0, data);
      await submit((e) => c.build(e, 0));
      const nodes = new Float32Array(await read(c.nodes)), bits = new Uint32Array(nodes.buffer), bodies = new Float32Array(await read(c.sorted)), seen = new Uint8Array(n);
      let depth = 0, visited = 0;
      const walk = (reference: number, d: number, box: number[] | null): void => {
        depth = Math.max(depth, d);
        if (reference >>> 31) {
          const first = reference & 0xffffff;
          for (let i = first; i < first + ((reference >>> 24) & 127); i++) {
            expect(i < n && !seen[i], `n=${n}: body ${i} visited twice`); seen[i] = 1; visited++;
            for (const t of [-before, 0, after]) for (let k = 0; k < 3; k++) {
              const x = bodies[i * 8 + k] + bodies[i * 8 + 4 + k] * t;
              expect(x - 0.4 >= box![k] - 1e-3 && x + 0.4 <= box![k + 3] + 1e-3, `n=${n}: body ${i} leaves its box`);
            }
          }
          return;
        }
        for (const s of [0, 8]) { const o = reference * 16 + s; walk(bits[o + 3], d + 1, [nodes[o], nodes[o + 1], nodes[o + 2], nodes[o + 4], nodes[o + 5], nodes[o + 6]]); }
      };
      walk(0, 0, null);
      expect(visited === n, `n=${n}: only ${visited} bodies are reachable`);
      expect(depth < 56, `n=${n}: depth ${depth} exceeds the stack`);
      if (n > 1e5) notes.push(`${n} bodies in ${await best((e) => c.build(e, 0))}, depth ${depth}, ${(store.bytes / 2 ** 20).toFixed(0)} MiB`);
      scope.dispose();
    }
    return notes.join(', ');
  },
  async 'colony gives the same bodies however it is played'() {
    let agents: GPUBuffer | null = null;
    const create = device.createBuffer.bind(device);
    device.createBuffer = (d) => { const b = create(d); if (d.label === 'colony agents') agents = b; return b; };
    try {
      const params: Record<string, ParamValue> = { bodies: 60_000, grid: 64, body: 0.9, align: 1, inoculate: 0.02, chemistry: 2, shells: 1, coarseness: 1, spark: 0.05 };
      const doc: SceneDocument = { genesis: 1, name: 'x', title: 'x', seed: 5, duration: 10, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5, nodes: [{ id: 'a', generator: 'simulation.colony@1', params }, { id: 'c', generator: 'check.camera@1' }], output: [{ node: 'a', output: 'scene' }], shots: [{ id: 's', start: 0, end: 10, camera: { node: 'c', output: 'camera' } }], grade: { exposure: 0, contrast: 1, saturation: 1, temperature: 0, bloom: 0, vignette: 0, grain: 0 } };
      /** The bodies as sorted text of their bits, because their order in memory may differ. */
      const state = async (cooker: Cooker, stops: readonly number[]): Promise<string[]> => {
        await cooker.cook(doc);
        for (const t of stops) await cooker.advance(t);
        const f = new Float32Array(await read(agents!)), w = new Uint32Array(f.buffer), out: string[] = [];
        for (let i = 0; i < f.length; i += 8) {
          for (const k of [0, 1, 2]) expect(Number.isFinite(f[i + k]) && Math.abs(f[i + k]) <= 95 * 1.35, `body ${i / 8} is at ${f[i + k]}`);
          expect(Math.abs(Math.hypot(f[i + 4], f[i + 5], f[i + 6]) - 1) < 1e-3, `heading of body ${i / 8} has lost its length`);
          out.push(w.subarray(i, i + 8).join());
        }
        return out.sort();
      };
      const a = new Cooker(new GeneratorRegistry().register(stillCamera as never, ...simulationGenerators), device), b = new Cooker(new GeneratorRegistry().register(stillCamera as never, ...simulationGenerators), device);
      const once = await state(a, [2]), again = await state(a, [0.5, 0.7, 2]), other = await state(b, [0.1, 3, 1, 1.5, 2]);
      const differ = (p: string[], q: string[]): number => p.reduce((n, x, i) => n + (x === q[i] ? 0 : 1), 0);
      expect(differ(once, again) === 0, `${differ(once, again)} bodies differ after a second run`);
      expect(differ(once, other) === 0, `${differ(once, other)} bodies differ after jumping back and forth`);
      a.dispose(); b.dispose();
      return `${once.length} bodies equal bit for bit after 120 steps, three different ways`;
    } finally { device.createBuffer = create; }
  },
  async 'liquid at rest stays a round ball of constant volume'() {
    let drops: GPUBuffer | null = null;
    const create = device.createBuffer.bind(device), notes: string[] = [];
    device.createBuffer = (d) => { const b = create(d); if (d.label === 'liquid drops') drops = b; return b; };
    try {
      for (const tension of [0, 1]) {
        const params: Record<string, ParamValue> = { drops: 100_000, grid: 64, detail: 1, stir: 0, gather: 0, tension, tension2: tension };
        const doc: SceneDocument = { genesis: 1, name: 'x', title: 'x', seed: 5, duration: 10, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5, nodes: [{ id: 'a', generator: 'simulation.liquid@1', params }, { id: 'c', generator: 'check.camera@1' }], output: [{ node: 'a', output: 'scene' }], shots: [{ id: 's', start: 0, end: 10, camera: { node: 'c', output: 'camera' } }], grade: { exposure: 0, contrast: 1, saturation: 1, temperature: 0, bloom: 0, vignette: 0, grain: 0 } };
        const cooker = new Cooker(new GeneratorRegistry().register(stillCamera as never, ...simulationGenerators), device);
        await cooker.cook(doc);
        for (const t of [0, 0.5, 1]) {
          await cooker.advance(t);
          const f = new Float32Array(await read(drops!)), n = f.length / 20;
          /** Radius that holds 98% of the drops inside a narrow cone around a direction. */
          const reach = (dirs: number[][]): number => {
            const r: number[] = [];
            for (let i = 0; i < n; i++) { const p = [f[i * 20] - 32, f[i * 20 + 1] - 32, f[i * 20 + 2] - 32], l = Math.hypot(p[0], p[1], p[2]); if (dirs.some((d) => (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / Math.hypot(...d) > 0.97 * l)) r.push(l); }
            return r.sort((a, b) => a - b)[Math.floor(r.length * 0.98)];
          };
          const signs = [-1, 1], axis = reach(signs.flatMap((k) => [[k, 0, 0], [0, k, 0], [0, 0, k]])), corner = reach(signs.flatMap((a) => signs.flatMap((b) => signs.map((c) => [a, b, c]))));
          let speed = 0; for (let i = 0; i < n; i++) speed += Math.hypot(f[i * 20 + 4], f[i * 20 + 5], f[i * 20 + 6]) / n;
          notes.push(`tension ${tension}, ${t} s: axis ${axis.toFixed(2)}, corner ${corner.toFixed(2)}, speed ${speed.toFixed(2)} cells/s`);
          expect(Math.abs(axis / corner - 1) < 0.04 && Math.abs(axis / 14.5 - 1) < 0.08, notes.join('\n      '));
        }
        cooker.dispose();
      }
      return notes.join('\n      ');
    } finally { device.createBuffer = create; }
  },
};

(window as unknown as { checks: unknown }).checks = async (filter: string): Promise<boolean> => {
  let failed = false;
  for (const [name, f] of Object.entries(checks)) {
    if (!name.includes(filter)) continue;
    try { console.log(`ok    ${name}: ${await f()}`); } catch (e) { failed = true; console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : String(e)}`); }
    for (const e of gpu.errors.splice(0)) { failed = true; console.log(`GPU   ${e.message}`); }
  }
  return failed;
};
