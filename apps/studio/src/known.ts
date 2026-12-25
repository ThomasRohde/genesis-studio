import { validateDocument } from '@genesis/runtime';
import { GenesisError, type AnyGenerator, type GeneratorRegistry, type NodeRef, type SceneDocument } from '@genesis/sdk';

/**
 * The part of a scene that this studio can make. Nodes whose generator is missing, or stands in `except`, go, and then those that cannot work
 * without them. Shots keep their time and borrow another camera. `left` names what is gone. The document is null when nothing remains to be seen.
 */
export function knownPart(scene: SceneDocument, registry: GeneratorRegistry, except: readonly string[] = []): { document: SceneDocument | null; left: string[] } {
  const kinds = new Map<string, AnyGenerator | null>(), kind = (generator: string): AnyGenerator | null => {
    if (!kinds.has(generator)) { let g: AnyGenerator | null = null; if (!except.includes(generator.split('@')[0])) try { g = registry.resolve(generator); } catch { /* missing */ } kinds.set(generator, g); }
    return kinds.get(generator)!;
  };
  /** For each node those that cannot be without it. */
  const needed = new Map<string, string[]>(), gone = new Set<string>(), next: string[] = [];
  const goes = (id: string): void => { if (!gone.has(id)) { gone.add(id); next.push(id); } };
  for (const n of scene.nodes) {
    const g = kind(n.generator);
    if (!g) { goes(n.id); continue; }
    for (const [name, port] of Object.entries(g.inputs)) { const r = n.inputs?.[name]; if (r && !Array.isArray(r) && !port.optional && !port.many) { const { node } = r as NodeRef, list = needed.get(node); if (list) list.push(n.id); else needed.set(node, [n.id]); } }
  }
  while (next.length) for (const id of needed.get(next.pop()!) ?? []) goes(id);

  const here = (r: NodeRef): boolean => !gone.has(r.node), left = scene.nodes.filter((n) => gone.has(n.id)).map((n) => n.label ?? n.id);
  const nodes = scene.nodes.filter((n) => !gone.has(n.id)).map((n) => (n.inputs ? { ...n, inputs: Object.fromEntries(Object.entries(n.inputs).flatMap(([k, r]) => { if (Array.isArray(r)) return [[k, (r as NodeRef[]).filter(here)]]; return here(r as NodeRef) ? [[k, r]] : []; })) } : n));
  const camera = scene.shots.find((s) => here(s.camera))?.camera, output = scene.output.filter(here);
  if (!camera || output.length === 0) return { document: null, left };
  const document: SceneDocument = { ...scene, nodes, output, shots: scene.shots.map((s) => (here(s.camera) ? s : { ...s, camera })), ...(scene.tracks ? { tracks: scene.tracks.filter((t) => !gone.has(t.node)) } : {}) };
  const wrong = validateDocument(document, registry).filter((d) => d.severity === 'error');
  if (wrong.length) throw new GenesisError(wrong.slice(0, 12));
  return { document, left };
}
