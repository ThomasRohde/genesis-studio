import { createLibrary } from '@genesis/library';
import { DEFAULT_ENVIRONMENT, implicitsOf, pathTracerWgsl, programsOf, tracedOf } from '@genesis/render';
import { defineScene, GenesisError, ref, toDiagnostics, type AnyGenerator, type Diagnostic, type Environment, type NodeRef, type SceneDocument, type SceneNode, type SceneValue } from '@genesis/sdk';
import { Cooker, standInModel } from '../../../../packages/runtime/src/cook.ts';
import { validateDocument } from '../../../../packages/runtime/src/document.ts';
import * as draft from 'virtual:draft';
import type { TrialProgram, TrialReport } from './report.ts';

type Kernel = TrialReport['kernels'][number];

/**
 * Runs a draft where it can do no harm: in a worker of a sandboxed frame without an origin, a network or a GPU.
 * The studio ends the worker when it takes too long. The host bundles this file with the draft inside.
 */
const programsIn = (scene: SceneValue): TrialProgram[] => {
  const out = new Map<string, TrialProgram>(), add = (p: { id: string; wgsl: string } | undefined): void => { if (p) out.set(p.id, { id: p.id, wgsl: p.wgsl }); };
  for (const { shape, material } of scene.instances) { if (shape.kind === 'implicit' || shape.kind === 'traced') add(shape.program); add(material.finish?.program); }
  add(scene.medium?.program);
  return [...out.values()];
};

const kernelOf = (scene: SceneValue): Kernel => ({
  code: pathTracerWgsl(programsOf(scene), (scene.environment ?? DEFAULT_ENVIRONMENT) as Environment, implicitsOf(scene), tracedOf(scene), scene.medium), programs: programsIn(scene).map((p) => p.id),
});

/** What stands in for an input that a generator cannot do without. */
const GIVES: Readonly<Record<string, { generator: string; output: string }>> = { scene: { generator: 'implicit.gyroid-orb', output: 'scene' }, camera: { generator: 'camera.orbit', output: 'camera' } };
/** A scene with one generator and its usual values. Null when nothing in it would call the generator. */
function alone(g: AnyGenerator, open: SceneDocument): SceneDocument | null {
  const nodes: SceneNode[] = [{ id: 'camera', generator: 'camera.orbit' }], inputs: Record<string, NodeRef> = {};
  for (const [name, port] of Object.entries(g.inputs)) if (!port.optional && !port.many) {
    const give = GIVES[port.type];
    if (!give) return null;
    nodes.push({ id: `for-${port.type}`, generator: give.generator }); inputs[name] = ref(`for-${port.type}`, give.output);
  }
  nodes.push({ id: 'draft', generator: g.id, inputs });
  const of = (type: string): NodeRef[] => Object.entries(g.outputs).filter(([, p]) => p.type === type).map(([name]) => ref('draft', name)), output = of('scene'), [camera] = of('camera'), [material] = of('material');
  if (output.length === 0) { nodes.push({ id: 'shape', generator: 'implicit.gyroid-orb', ...(material ? { inputs: { material } } : {}) }); output.push(ref('shape', 'scene')); }
  if (of('scene').length === 0 && !camera && !material) return null;
  return defineScene({ name: 'draft', title: 'Draft', seed: open.seed, duration: open.duration, fps: open.fps, loop: open.loop, metresPerUnit: open.metresPerUnit, nodes: nodes.filter((n, i) => nodes.findIndex((m) => m.id === n.id) === i), output, shots: [{ id: 'main', start: 0, end: open.duration, camera: camera ?? ref('camera', 'camera') }] });
}

async function run(open: SceneDocument): Promise<TrialReport> {
  const own = (draft as { default?: Partial<SceneDocument> }).default, doc = own && Array.isArray(own.nodes) && Array.isArray(own.shots) ? (own as SceneDocument) : open;
  const registry = createLibrary(), cooker = new Cooker(registry, null, (id) => { models.add(id); return standInModel(id); }), models = new Set<string>(), problems: Diagnostic[] = [...validateDocument(doc, registry)], programs: TrialProgram[] = [], kernels: Kernel[] = [];
  if (problems.some((p) => p.severity === 'error')) return { problems, programs, kernels, alone: [], skipped: [], ms: 0 };
  const began = performance.now(), skipped: string[] = [];
  const cook = async (d: SceneDocument): Promise<void> => { const c = await cooker.cook(d, 0); for (const p of programsIn(c.scene)) if (!programs.some((q) => q.id === p.id)) programs.push(p); const k = kernelOf(c.scene); if (!kernels.some((x) => x.code === k.code)) kernels.push(k); for (const p of c.diagnostics) if (!problems.some((q) => q.message === p.message)) problems.push(p); };
  const needsGpu = (e: unknown): boolean => e instanceof GenesisError && e.diagnostics.every((d) => d.code === 'cook.needs-gpu');
  try { await cook(doc); } catch (e) {
    if (!needsGpu(e)) throw e;
    // Simulations have to wait for the real device. Everything else can still be tried.
    for (const r of doc.output as readonly NodeRef[]) try { await cook({ ...doc, output: [r] }); } catch (x) { if (!needsGpu(x)) throw x; skipped.push(r.node); }
  }
  const fresh = Object.values(draft).filter((x): x is AnyGenerator => typeof x === 'object' && x !== null && 'cook' in x && 'id' in x).filter((g) => !doc.nodes.some((n) => n.generator.split('@')[0] === g.id)), tried: string[] = [];
  for (const g of fresh) {
    // Exported but in no list. The studio would not find it.
    if (!registry.list().some((x) => x.id === g.id)) { problems.push({ severity: 'warning', code: 'generator.unlisted', message: `the library does not list "${g.id}", so no scene can use it`, hint: 'write it into packages/library/src/made/, where every generator is listed by itself' }); continue; }
    const d = alone(g, open);
    if (!d) continue;
    try { await cook(d); tried.push(g.id); } catch (e) { if (!needsGpu(e)) throw e; skipped.push(g.id); }
  }
  // The frame of a trial reaches no file. A block shows whether the code runs, but not how it looks with the model.
  if (models.size) problems.push({ severity: 'info', code: 'trial.model', message: `a plain block stood in for ${[...models].slice(0, 5).join(', ')}` });
  return { problems, programs, kernels, alone: tried, skipped, ms: performance.now() - began };
}

self.onmessage = (e: MessageEvent<SceneDocument>): void => {
  run(e.data).then((r) => self.postMessage(r), (x: unknown) => self.postMessage({ problems: toDiagnostics(x), programs: [], kernels: [], alone: [], skipped: [], ms: 0, stack: x instanceof Error ? x.stack : undefined } satisfies TrialReport));
};
