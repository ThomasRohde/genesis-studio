import {
  contentHash, createRandom, GenesisError, MAX_BATCHED_STEPS, mergeScenes, refsOf, resolveParams, sampleTrack, toDiagnostics,
  type AnyGenerator, type CameraPose, type CameraValue, type CookContext, type CookResult, type Diagnostic, type GeneratorRegistry, type ImportedModel, type NodeRef,
  type ParamValue, type SceneDocument, type SceneNode, type SceneValue, type Shot,
} from '@genesis/sdk';
import { Scope } from '@genesis/gpu';
import { mapPlan, mapRoom } from '@genesis/render';
import { topological, validateDocument } from './document.ts';

/** Finds the models that a person brought into the project. It must give the same objects for the same id while it can, and must not remember a failure. */
export type ModelSource = (id: string) => Promise<ImportedModel>;
export const modelMissing = (id: string): GenesisError => new GenesisError({ severity: 'error', code: 'model.missing', message: `the project has no model "${id.slice(0, 80)}"`, hint: 'bring the same file in again in the Library view, and it gets the same name. model.list says which models there are' });
/** A plain block in place of every model, for work that needs no exact shape and has no way to the files. */
export const standInModel: ModelSource = (id) => {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
    const at = positions.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0], n = [0, 0, 0]; q[axis] = side / 2; q[(axis + 1) % 3] = (u * side) / 2; q[(axis + 2) % 3] = v / 2; n[axis] = side; positions.push(q[0], q[1] + 0.5, q[2]); normals.push(...n); }
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const mesh = { kind: 'mesh' as const, key: `stand-in/${id}`, positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
  return Promise.resolve({ id, title: 'Stand-in', min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5], parts: [{ name: 'block', mesh, material: { name: 'plain', baseColor: [0.6, 0.6, 0.6], metallic: 0, roughness: 0.5 } }] });
};

export interface NodeReport { readonly id: string; readonly generator: string; readonly cached: boolean; readonly ms: number }
export interface CookedScene {
  readonly document: SceneDocument;
  readonly scene: SceneValue;
  readonly nodes: readonly NodeReport[];
  readonly diagnostics: readonly Diagnostic[];
  /** Changes whenever the picture may have changed. */
  readonly revision: string;
  shotAt(t: number): Shot;
  pose(shot: Shot, t: number): CameraPose;
  outputOf(reference: NodeRef): unknown;
}

/**
 * `signals` names the live values and tracks a node sees, its own and those of everything it reads. `history` is what they were while
 * a simulation came to its state, and `drawn` what they were when it last prepared itself for rendering.
 */
interface Entry { steps: number; signals: string; history: string; drawn: string; upstream: readonly string[]; key: string; result: CookResult<never>; scope: Scope; live: { params: Record<string, ParamValue>; doc: SceneDocument }; notes: Diagnostic[] }

/**
 * Leaves out what is switched off. A node that changes the scene of another passes that scene on as it is, and anything else shows nothing,
 * also through the nodes that change it.
 */
function switchedOff(doc: SceneDocument, registry: GeneratorRegistry): SceneDocument {
  if (!doc.nodes.some((n) => n.enabled === false)) return doc;
  const node = (id: string): SceneNode => doc.nodes.find((n) => n.id === id)!;
  const from = (n: SceneNode): string | undefined => { const g = registry.resolve(n.generator); return Object.keys(g.inputs).find((k) => g.inputs[k].type === 'scene' && !g.inputs[k].many && n.inputs?.[k]); };
  const past = (r: NodeRef): NodeRef => { const n = node(r.node), k = n.enabled === false ? from(n) : undefined; return k ? past(n.inputs![k] as NodeRef) : r; };
  const shows = (r: NodeRef): boolean => { const n = node(r.node), k = from(n); return n.enabled !== false && (!k || shows(past(n.inputs![k] as NodeRef))); };
  return {
    ...doc, output: doc.output.map(past).filter(shows),
    nodes: doc.nodes.map((n) => { const k = from(n); return k ? { ...n, inputs: { ...n.inputs, [k]: past(n.inputs![k] as NodeRef) } } : n; }),
  };
}

/**
 * Pull-based evaluation with content-addressed caching. A node cooks again only when its generator version, cooked
 * parameters, seed or upstream content changes. Live parameters flow through signals and never cause a cook.
 */
export class Cooker {
  private readonly registry: GeneratorRegistry;
  private readonly device: GPUDevice | null;
  private cache = new Map<string, Entry>();
  private readonly models: ModelSource;
  private merged: { key: string; scene: SceneValue; smaller: number } | null = null;

  constructor(registry: GeneratorRegistry, device: GPUDevice | null = null, models: ModelSource = (id) => Promise.reject(modelMissing(id))) { this.registry = registry; this.device = device; this.models = models; }

  async cook(document: SceneDocument, time = 0): Promise<CookedScene> {
    const issues = validateDocument(document, this.registry);
    if (issues.some((d) => d.severity === 'error')) throw new GenesisError(issues);
    const doc = switchedOff(document, this.registry);
    const reports: NodeReport[] = [], diagnostics: Diagnostic[] = [...issues];
    const needed = reachable(doc);
    const next = new Map<string, Entry>();
    const keys = new Map<string, string>();
    try {
      for (const node of topological(doc)) {
        if (!needed.has(node.id)) continue;
        const g = this.registry.resolve(node.generator);
        const params: Record<string, ParamValue> = { ...(resolveParams(g.params, node.params ?? {}).values as Record<string, ParamValue>) };
        for (const t of doc.tracks ?? []) if (t.node === node.id && !g.params[t.param]?.live) params[t.param] = coerce(g, t.param, sampleTrack(t, time));
        const cooked = Object.fromEntries(Object.entries(params).filter(([k]) => !g.params[k].live));
        const seed = `${doc.seed}/${node.id}/${node.seed ?? 0}`;
        const upstream = Object.entries(node.inputs ?? {}).map(([k, r]) => [k, (Array.isArray(r) ? r : [r]).map((x: NodeRef) => `${keys.get(x.node)}.${x.output}`)]);
        const key = contentHash([g.id, g.version, cooked, upstream, seed, doc.duration, doc.loop, doc.fps, doc.shutter, sourceId(g)]);
        keys.set(node.id, key);
        const signals = contentHash([Object.entries(params).filter(([k]) => g.params[k].live), (doc.tracks ?? []).filter((t) => t.node === node.id && g.params[t.param]?.live), refsOf(node).map((r) => next.get(r.node)?.signals ?? '')]);
        const hit = this.cache.get(node.id);
        if (hit?.key === key) {
          hit.live.params = params; hit.live.doc = doc; hit.signals = signals;
          next.set(node.id, hit);
          diagnostics.push(...hit.notes);
          reports.push({ id: node.id, generator: g.id, cached: true, ms: 0 });
          continue;
        }
        const entry = await this.run(node, g, key, seed, params, doc, next);
        entry.entry.signals = signals;
        next.set(node.id, entry.entry);
        diagnostics.push(...entry.entry.notes);
        reports.push({ id: node.id, generator: g.id, cached: false, ms: entry.ms });
      }
    } catch (e) {
      for (const [id, entry] of next) if (this.cache.get(id) !== entry) entry.scope.dispose();
      throw e;
    }
    for (const [id, entry] of this.cache) if (next.get(id) !== entry) entry.scope.dispose();
    this.cache = next;

    const outputs = doc.output, mergedKey = outputs.map((r) => `${keys.get(r.node)}.${r.output}`).join('|');
    // Keeps object identity for unchanged content, so that renderers skip the upload.
    if (this.merged?.key !== mergedKey) { const scene = mergeScenes(...outputs.map((r) => this.value(next, r) as SceneValue)); this.merged = { key: mergedKey, scene, smaller: mapPlan(scene, mapRoom(this.device))?.smaller ?? 0 }; }
    const { scene, smaller } = this.merged;
    if (smaller) diagnostics.push({ severity: 'warning', code: 'scene.images', message: `${smaller === 1 ? 'one image' : `${smaller} images`} of the models in this scene ${smaller === 1 ? 'is' : 'are'} shown smaller, because all of them together may take ${mapRoom(this.device) >> 20} MB on the graphics card`, hint: 'show fewer models with images at once, or give some of them another material' });
    const value = (r: NodeRef): unknown => this.value(next, r);
    const { name: _n, title: _t, description: _d, ...visible } = document;
    return {
      document, scene, nodes: reports, diagnostics, revision: contentHash([mergedKey, visible]),
      shotAt: (t) => doc.shots.find((s) => t >= s.start && t < s.end) ?? doc.shots[doc.shots.length - 1],
      pose: (shot, t) => (value(shot.camera) as CameraValue).sample(t),
      outputOf: value,
    };
  }

  /** Steps per submission. It follows the time they take, because Windows resets a GPU that is busy for two seconds. */
  private batch = 1;
  /** Time that the steps of the last `advance` took, in ms. With `ahead` it is known soon after that call. */
  stepsMs = 0;
  /**
   * Brings every simulation to the last step at or before `time`. Returns true when any state changed, which means
   * that accumulated samples are stale. Steps of different simulations interleave by time, producers first.
   *
   * A simulation remembers. When a live value it reads has changed, it replays from zero, so that a picture never depends on what was
   * rendered before. `onwards` skips that: a hand on a slider acts on the running simulation, and the next exact call replays.
   *
   * `ahead` is for a scene that plays: a few steps are only handed to the graphics card, and the picture that needs them can follow at once.
   */
  async advance(time: number, onProgress?: (done: number, total: number) => void, onwards = false, ahead = false): Promise<boolean> {
    if (!this.device) return false;
    const { device } = this;
    // The cache is in topological order, so the first of several equally early simulations is the producer.
    const all = [...this.cache].flatMap(([id, entry]) => (entry.result.simulation ? [{ id, entry, sim: entry.result.simulation, want: Math.floor(time / entry.result.simulation.timestep + 1e-6) + 1 }] : []));
    const restart = new Set<string>();
    const replay = (id: string): void => { // a simulation that starts over needs the history of everything it reads
      if (restart.has(id)) return;
      restart.add(id);
      this.cache.get(id)?.upstream.forEach(replay);
    };
    for (const s of all) if (s.entry.steps < 0 || s.want < s.entry.steps || (!onwards && s.entry.history !== s.entry.signals)) replay(s.id);
    const active = all.filter((s) => restart.has(s.id) || s.want !== s.entry.steps || (s.sim.present && s.entry.drawn !== s.entry.signals));
    if (active.length === 0) { this.stepsMs = 0; return false; }
    for (const s of active) {
      if (restart.has(s.id)) { s.sim.reset(); s.entry.steps = 0; s.entry.history = s.entry.signals; }
      else if (s.want !== s.entry.steps && s.entry.history !== s.entry.signals) s.entry.history = 'mixed';
      s.entry.drawn = s.entry.signals;
    }
    const left = (): number => active.reduce((n, s) => n + s.want - s.entry.steps, 0);
    const total = left();
    const submit = async (record: (encoder: GPUCommandEncoder) => void): Promise<void> => {
      const encoder = device.createCommandEncoder({ label: 'simulation' });
      record(encoder);
      device.queue.submit([encoder.finish()]);
      await device.queue.onSubmittedWorkDone(); // keeps each submission short and the queue shallow
    };
    const steps = (encoder: GPUCommandEncoder, size: number): void => {
      for (let k = 0; k < size; k++) {
        let next: (typeof active)[number] | undefined;
        for (const s of active) if (s.entry.steps < s.want && (!next || s.entry.steps * s.sim.timestep < next.entry.steps * next.sim.timestep - 1e-9)) next = s;
        if (!next) break;
        next.sim.step(next.entry.steps++, encoder);
      }
    };
    if (ahead && total <= this.batch) {
      const { queue } = device, encoder = device.createCommandEncoder({ label: 'simulation' });
      let began = 0;
      void queue.onSubmittedWorkDone().then(() => { began = performance.now(); });   // the card may still draw the picture before
      steps(encoder, total);
      for (const s of active) s.sim.present?.(encoder);
      queue.submit([encoder.finish()]);
      void queue.onSubmittedWorkDone().then(() => { this.stepsMs = performance.now() - began; });
      return true;
    }
    const start = performance.now();
    while (left() > 0) {
      const began = performance.now(), size = Math.min(this.batch, left());
      await submit((encoder) => steps(encoder, size));
      const ms = performance.now() - began;
      if (ms > 150) this.batch = Math.max(1, this.batch >> 1); else if (ms < 60 && size === this.batch) this.batch = Math.min(MAX_BATCHED_STEPS, this.batch * 2);
      onProgress?.(total - left(), total);
    }
    if (active.some((s) => s.sim.present)) await submit((encoder) => { for (const s of active) s.sim.present?.(encoder); });
    this.stepsMs = performance.now() - start;
    return true;
  }

  private value(entries: ReadonlyMap<string, Entry>, r: NodeRef): unknown { return (entries.get(r.node)!.result.outputs as Record<string, unknown>)[r.output]; }

  private async run(node: SceneNode, g: AnyGenerator, key: string, seed: string, params: Record<string, ParamValue>, doc: SceneDocument, done: ReadonlyMap<string, Entry>): Promise<{ entry: Entry; ms: number }> {
    const path = `nodes.${node.id}`;
    if (g.requires?.gpu && !this.device) throw new GenesisError({ severity: 'error', code: 'cook.needs-gpu', message: `${g.id} needs a GPU device`, path });
    if (g.temporal === 'stateful' && !this.device) throw new GenesisError({ severity: 'error', code: 'cook.needs-gpu', message: `${g.id} is a simulation and needs a GPU device`, path });
    const scope = new Scope(), notes: Diagnostic[] = [];
    const live = { params, doc };
    const inputs = Object.fromEntries(Object.entries(g.inputs).map(([name, port]) => {
      const r = node.inputs?.[name];
      const all = (r === undefined ? [] : Array.isArray(r) ? (r as NodeRef[]) : [r as NodeRef]).map((x) => this.value(done, x));
      return [name, port.many ? all : all[0]];
    }));
    const signals = Object.fromEntries(Object.keys(g.params).map((k) => [k, (t: number): ParamValue => {
      const track = live.doc.tracks?.find((x) => x.node === node.id && x.param === k);
      return track && g.params[k].live ? coerce(g, k, sampleTrack(track, t)) : live.params[k];
    }]));
    const context: CookContext = {
      random: createRandom(seed), duration: doc.duration, loop: doc.loop, fps: doc.fps, shutterSeconds: doc.shutter / doc.fps, device: this.device, scope, model: this.models,
      report: (severity, code, message) => { notes.push({ severity, code, message, path }); },
    };
    const began = performance.now();
    try {
      const result = await g.cook({
        params, signals, inputs,
        context,
      });
      for (const name of Object.keys(g.outputs)) if (!(result.outputs as Record<string, unknown>)[name]) throw new Error(`${g.id} did not return its output "${name}"`);
      if ((g.temporal === 'stateful') !== (result.simulation !== undefined)) throw new Error(`${g.id} declares "${g.temporal}" but ${result.simulation ? 'returns' : 'does not return'} a simulation`);
      return { entry: { steps: -1, signals: '', history: '', drawn: '', upstream: refsOf(node).map((r) => r.node), key, result: result as CookResult<never>, scope, live, notes }, ms: performance.now() - began };
    } catch (e) {
      scope.dispose();
      throw new GenesisError(toDiagnostics(e).map((d) => ({ ...d, path: d.path ? `${path} › ${d.path}` : path, code: d.code === 'internal' ? 'cook.failed' : d.code })));
    }
  }

  dispose(): void { for (const e of this.cache.values()) e.scope.dispose(); this.cache.clear(); this.merged = null; }
}

const coerce = (g: AnyGenerator, param: string, value: ParamValue): ParamValue => (g.params[param].type === 'int' && typeof value === 'number' ? Math.round(value) : value);

function reachable(doc: SceneDocument): Set<string> {
  const byId = new Map(doc.nodes.map((n) => [n.id, n])), out = new Set<string>();
  const visit = (id: string): void => {
    if (out.has(id)) return;
    out.add(id);
    const n = byId.get(id);
    for (const r of Object.values(n?.inputs ?? {})) for (const x of Array.isArray(r) ? (r as NodeRef[]) : [r as NodeRef]) visit(x.node);
  };
  doc.output.forEach((r) => visit(r.node));
  doc.shots.forEach((s) => visit(s.camera.node));
  return out;
}

/** Hot reload replaces the generator object without a version bump, so identity takes part in the key. */
const ids = new WeakMap<object, number>();
let counter = 0;
const sourceId = (g: object): number => { let n = ids.get(g); if (n === undefined) ids.set(g, (n = ++counter)); return n; };

/**
 * Does the picture at the end of the loop equal the picture at the start? Identical instances may trade places,
 * so each one is matched to any instance of its set.
 */
export function checkLoop(cooked: CookedScene, tolerance = 1e-3): Diagnostic[] {
  const { document: doc, scene } = cooked;
  if (!doc.loop) return [];
  const out: Diagnostic[] = [];
  for (const set of scene.instances) {
    if (!set.dynamic) continue;
    const a = new Float32Array(set.count * 12), b = new Float32Array(set.count * 12);
    set.sample(0, a, 0); set.sample(doc.duration, b, 0);
    const gap = (i: number, j: number): number => { let m = 0; for (let k = 0; k < 12; k++) m = Math.max(m, Math.abs(a[i * 12 + k] - b[j * 12 + k])); return m; };
    let worst = 0;
    for (let i = 0; i < set.count; i++) {
      let best = gap(i, i);
      for (let j = 0; j < set.count && best > tolerance; j++) best = Math.min(best, gap(i, j));
      worst = Math.max(worst, best);
    }
    if (worst > tolerance) out.push({ severity: 'warning', code: 'loop.open', message: `"${set.name}" ends ${worst.toPrecision(3)} away from where it began`, hint: 'make its motion periodic in the scene duration' });
  }
  for (const s of doc.shots) {
    if (doc.shots.length > 1) break;
    const p = cooked.pose(s, 0).position, q = cooked.pose(s, doc.duration).position;
    const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (d > tolerance) out.push({ severity: 'warning', code: 'loop.camera', message: `camera "${s.id}" ends ${d.toPrecision(3)} away from where it began` });
  }
  return out;
}
