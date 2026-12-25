import { validateDocument } from '@genesis/runtime';
import { GenesisError, type GeneratorRegistry, type NodeRef, type SceneDocument } from '@genesis/sdk';

/**
 * The part of a scene that this studio can make. Nodes whose generator is missing, or stands in `except`, go, and then those that cannot work without them. Shots keep
 * their time and borrow another camera. `left` names what is gone. The document is null when nothing remains to be seen.
 */
export function knownPart(scene: SceneDocument, registry: GeneratorRegistry, except: readonly string[] = []): { document: SceneDocument | null; left: string[] } {
  const has = (generator: string): boolean => { if (except.includes(generator.split('@')[0])) return false; try { registry.resolve(generator); return true; } catch { return false; } };
  const gone = new Set(scene.nodes.filter((n) => !has(n.generator)).map((n) => n.id));
  for (;;) {
    const here = (r: NodeRef): boolean => !gone.has(r.node), nodes = scene.nodes.filter((n) => !gone.has(n.id)).map((n) => (n.inputs ? { ...n, inputs: Object.fromEntries(Object.entries(n.inputs).flatMap(([k, r]) => { if (Array.isArray(r)) return [[k, (r as NodeRef[]).filter(here)]]; return here(r as NodeRef) ? [[k, r]] : []; })) } : n));
    const camera = scene.shots.find((s) => here(s.camera))?.camera, output = scene.output.filter(here);
    const document: SceneDocument = { ...scene, nodes, output, shots: scene.shots.map((s) => (here(s.camera) || !camera ? s : { ...s, camera })), ...(scene.tracks ? { tracks: scene.tracks.filter((t) => !gone.has(t.node)) } : {}) };
    const left = scene.nodes.filter((n) => gone.has(n.id)).map((n) => n.label ?? n.id);
    if (!camera || output.length === 0) return { document: null, left };
    const wrong = validateDocument(document, registry).filter((d) => d.severity === 'error'), more = wrong.flatMap((d) => (d.code === 'input.missing' ? [/^nodes\.([^.]+)\./.exec(d.path ?? '')![1]] : []));
    if (more.length === 0) { if (wrong.length) throw new GenesisError(wrong.slice(0, 12)); return { document, left }; }
    for (const id of more) gone.add(id);
  }
}
