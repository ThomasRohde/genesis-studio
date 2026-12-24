import { createLibrary } from '@genesis/library';
import { GenesisError, toDiagnostics, type Diagnostic, type NodeRef, type SceneDocument, type SceneValue } from '@genesis/sdk';
import { Cooker } from '../../../../packages/runtime/src/cook.ts';
import { validateDocument } from '../../../../packages/runtime/src/document.ts';
import * as draft from 'virtual:draft';
import type { TrialProgram, TrialReport } from './report.ts';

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

async function run(open: SceneDocument): Promise<TrialReport> {
  const own = (draft as { default?: Partial<SceneDocument> }).default, doc = own && Array.isArray(own.nodes) && Array.isArray(own.shots) ? (own as SceneDocument) : open;
  const registry = createLibrary(), cooker = new Cooker(registry), problems: Diagnostic[] = [...validateDocument(doc, registry)], programs: TrialProgram[] = [];
  if (problems.some((p) => p.severity === 'error')) return { problems, programs, skipped: [], ms: 0 };
  const began = performance.now(), skipped: string[] = [];
  const cook = async (d: SceneDocument): Promise<void> => { const c = await cooker.cook(d, 0); for (const p of programsIn(c.scene)) if (!programs.some((q) => q.id === p.id)) programs.push(p); for (const p of c.diagnostics) if (!problems.some((q) => q.message === p.message)) problems.push(p); };
  const needsGpu = (e: unknown): boolean => e instanceof GenesisError && e.diagnostics.every((d) => d.code === 'cook.needs-gpu');
  try { await cook(doc); } catch (e) {
    if (!needsGpu(e)) throw e;
    // Simulations have to wait for the real device. Everything else can still be tried.
    for (const r of doc.output as readonly NodeRef[]) try { await cook({ ...doc, output: [r], shots: doc.shots.filter((s) => s.camera.node === r.node) }); } catch (x) { if (!needsGpu(x)) throw x; skipped.push(r.node); }
  }
  return { problems, programs, skipped, ms: performance.now() - began };
}

self.onmessage = (e: MessageEvent<SceneDocument>): void => {
  run(e.data).then((r) => self.postMessage(r), (x: unknown) => self.postMessage({ problems: toDiagnostics(x), programs: [], skipped: [], ms: 0, stack: x instanceof Error ? x.stack : undefined } satisfies TrialReport));
};
