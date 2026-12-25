import { refsOf, type GeneratorRegistry, type NodeRef, type SceneDocument } from '@genesis/sdk';
import { VOICES } from '@genesis/simulation';

/**
 * Only the mechanisms that report events, the cameras, and what they need. Nothing else of the picture is made.
 * A simulation needs the graphics card, so a generator that knows its events without one takes its place.
 */
export function audible(scene: SceneDocument, registry: GeneratorRegistry): SceneDocument {
  const doc: SceneDocument = { ...scene, nodes: scene.nodes.map((n) => { const [id, major] = n.generator.split('@'), voice = VOICES[id]; return voice ? { ...n, generator: major ? `${voice}@${major}` : voice } : n; }) };
  const speaks = doc.nodes.filter((n) => n.enabled !== false && Object.values(registry.resolve(n.generator).outputs).some((o) => o.type === 'events')), keep = new Set<string>();
  const add = (id: string): void => { if (keep.has(id)) return; keep.add(id); const n = doc.nodes.find((x) => x.id === id); if (n) for (const r of refsOf(n)) add(r.node); };
  for (const n of speaks) add(n.id);
  for (const s of doc.shots) add(s.camera.node);
  const shown = speaks.flatMap((n): NodeRef[] => Object.entries(registry.resolve(n.generator).outputs).filter(([, o]) => o.type === 'scene').slice(0, 1).map(([name]) => ({ node: n.id, output: name })));
  // A scene in which only the camera speaks still has to show something, or it cannot be cooked.
  if (!shown.length) for (const r of doc.output) add(r.node);
  const output = shown.length ? shown : doc.output;
  return { ...doc, nodes: doc.nodes.filter((n) => keep.has(n.id)), output, ...(doc.tracks ? { tracks: doc.tracks.filter((t) => keep.has(t.node)) } : {}) };
}
