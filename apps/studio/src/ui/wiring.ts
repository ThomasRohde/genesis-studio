import { refsOf, type AnyGenerator, type GeneratorRegistry, type InputPort, type NodeRef, type SceneDocument, type SceneEdit, type SceneNode } from '@genesis/sdk';

/** How generators feed each other. Everything here turns a wish of the person into edits of the document, so that undo and agents see the same thing. */
const same = (a: NodeRef, b: NodeRef): boolean => a.node === b.node && a.output === b.output;
export const nameOf = (n: SceneNode, g: AnyGenerator): string => n.label ?? g.title;
export const listOf = (r: NodeRef | readonly NodeRef[] | undefined): readonly NodeRef[] => (r === undefined ? [] : Array.isArray(r) ? (r as readonly NodeRef[]) : [r as NodeRef]);
/** A port that may stay empty. */
export const mayBeEmpty = (p: InputPort): boolean => p.optional === true || p.many === true;

/** Nodes that need `id`, also through others. */
function users(d: SceneDocument, id: string): ReadonlySet<string> {
  const all = new Set([id]);
  for (let more = true; more;) { more = false; for (const n of d.nodes) if (!all.has(n.id) && refsOf(n).some((r) => all.has(r.node))) { all.add(n.id); more = true; } }
  return all;
}
export interface Source { readonly ref: NodeRef; readonly name: string }
/** What can go into an input of this node. Nodes that need this one are left out, because a circle has no beginning. */
export function sourcesFor(d: SceneDocument, registry: GeneratorRegistry, node: string | null, type: string): Source[] {
  const not = node === null ? new Set<string>() : users(d, node);
  return d.nodes.filter((n) => !not.has(n.id)).flatMap((n) => {
    const g = registry.resolve(n.generator), outs = Object.entries(g.outputs).filter(([, o]) => o.type === type);
    return outs.map(([output]) => ({ ref: { node: n.id, output }, name: outs.length > 1 ? `${nameOf(n, g)}, ${output}` : nameOf(n, g) }));
  });
}
const sceneOf = (g: AnyGenerator): string | undefined => Object.entries(g.outputs).find(([, o]) => o.type === 'scene')?.[0];
/** Is anything of this node in the picture, directly or through others? */
export const isShown = (d: SceneDocument, id: string): boolean => { const all = users(d, id); return d.output.some((o) => all.has(o.node)); };

/**
 * Connects an input, or empties it. A scene that goes into another node leaves the picture itself, because it would be there twice,
 * and it comes back when nothing uses it any more.
 */
export function connect(d: SceneDocument, registry: GeneratorRegistry, node: string, port: string, to: NodeRef | readonly NodeRef[] | null): SceneEdit[] {
  const n = d.nodes.find((x) => x.id === node)!, g = registry.resolve(n.generator), { [port]: old, ...others } = n.inputs ?? {}, next = listOf(to ?? undefined);
  const edits: SceneEdit[] = [{ op: 'update-node', node, value: { inputs: next.length ? { ...others, [port]: to! } : others } }];
  if (g.inputs[port].type !== 'scene') return edits;
  const own = sceneOf(g), elsewhere = (r: NodeRef): boolean => d.nodes.some((x) => (x.id === node ? Object.values(others).some((v) => listOf(v).some((o) => same(o, r))) : refsOf(x).some((o) => same(o, r))));
  let output = [...d.output];
  const taken = next.filter((r) => output.some((o) => same(o, r)));
  if (own !== undefined && taken.length) {
    // The node takes the place of its source, so the order of the picture stays.
    const at = output.findIndex((o) => same(o, taken[0])), mine = { node, output: own }, there = output.some((o) => same(o, mine));
    output = output.flatMap((o, i) => (taken.some((t) => same(t, o)) ? (i === at && !there ? [mine] : []) : [o]));
  }
  if (isShown(d, node)) for (const r of listOf(old)) if (!next.some((x) => same(x, r)) && !elsewhere(r) && !output.some((o) => same(o, r))) output.push(r);
  if (output.length !== d.output.length || output.some((o, i) => !same(o, d.output[i]))) edits.push({ op: 'set-output', value: output });
  return edits;
}

/** A setting that already chooses what the input would take, such as the ready materials of a shape. It counts as long as the input is empty. */
export const settingFor = (g: AnyGenerator, port: string): string | undefined => (g.params[port]?.type === 'enum' ? port : undefined);
/** A ready material for an input that has no setting of its own, already connected. */
export function readyMaterial(d: SceneDocument, registry: GeneratorRegistry, node: string, port: string): { readonly id: string; readonly edits: SceneEdit[] } {
  const g = registry.resolve('material.stock'), added = adding(d, registry, g, null, ''), id = added.id, output = Object.entries(g.outputs).find(([, o]) => o.type === 'material')![0];
  return { id, edits: [...added.edits, ...connect(d, registry, node, port, { node: id, output })] };
}
/** Puts the scene of a node into the picture, or takes it out. Null when it is the only thing there. */
export function show(d: SceneDocument, registry: GeneratorRegistry, node: string, on: boolean): SceneEdit[] | null {
  const own = sceneOf(registry.resolve(d.nodes.find((n) => n.id === node)!.generator));
  if (own === undefined) return null;
  const rest = d.output.filter((o) => o.node !== node);
  return on ? [{ op: 'set-output', value: [...rest, { node, output: own }] }] : rest.length ? [{ op: 'set-output', value: rest }] : null;
}

/** Films a shot with another camera. */
export const film = (d: SceneDocument, shot: string, camera: NodeRef): SceneEdit[] => [{ op: 'set-shots', value: d.shots.map((s) => (s.id === shot ? { ...s, camera } : s)) }];

export interface Added { readonly edits: SceneEdit[]; readonly id: string; /** Generators that came along, because the new one needs them. */ readonly also: readonly string[]; /** Names of what the new node is connected to. */ readonly to: readonly string[] }
/**
 * Adds a generator that works at once. Its needs are met by what the scene has, first by `selected`, and otherwise by another
 * generator that needs nothing itself. A camera that changes another one films the shot in its place.
 */
export function adding(d: SceneDocument, registry: GeneratorRegistry, g: AnyGenerator, selected: string | null, shot: string): Added {
  const edits: SceneEdit[] = [], also: string[] = [], to: string[] = [], taken = new Set(d.nodes.map((n) => n.id));
  const idFor = (x: AnyGenerator): string => { const base = x.id.split('.').at(-1)!; let id = base; for (let i = 2; taken.has(id); i++) id = `${base}-${i}`; taken.add(id); return id; };
  const pin = (x: AnyGenerator): string => `${x.id}@${x.version.split('.')[0]}`, inputs: Record<string, NodeRef | readonly NodeRef[]> = {}, filmed = d.shots.find((s) => s.id === shot) ?? d.shots[0];
  let output = [...d.output], used: NodeRef[] = [], camera: NodeRef | null = null;
  for (const [port, p] of Object.entries(g.inputs)) {
    if (mayBeEmpty(p)) continue;
    const have = sourcesFor(d, registry, null, p.type).filter((x) => !used.some((u) => same(u, x.ref))), drawn = (x: Source): boolean => d.output.some((o) => same(o, x.ref));
    const found = have.find((x) => p.type === 'camera' && filmed && same(x.ref, filmed.camera)) ?? have.find((x) => x.ref.node === selected) ?? have.findLast((x) => p.type !== 'scene' || drawn(x)) ?? have.at(-1);
    if (found) { inputs[port] = found.ref; used = [...used, found.ref]; to.push(found.name); if (p.type === 'camera' && filmed && same(found.ref, filmed.camera)) camera = found.ref; continue; }
    const maker = registry.list().map((x) => registry.resolve(x.id)).find((x) => Object.values(x.outputs).some((o) => o.type === p.type) && Object.values(x.inputs).every(mayBeEmpty));
    if (!maker) continue;
    const id = idFor(maker);
    edits.push({ op: 'add-node', value: { id, generator: pin(maker), label: maker.title } });
    inputs[port] = { node: id, output: Object.entries(maker.outputs).find(([, o]) => o.type === p.type)![0] }; also.push(maker.title); to.push(maker.title);
  }
  const id = idFor(g), own = sceneOf(g), films = Object.entries(g.outputs).find(([, o]) => o.type === 'camera')?.[0];
  edits.push({ op: 'add-node', value: { id, generator: pin(g), label: g.title, ...(Object.keys(inputs).length ? { inputs } : {}) } });
  if (own !== undefined) { output = output.filter((o) => !used.some((u) => same(u, o))); edits.push({ op: 'set-output', value: [...output, { node: id, output: own }] }); }
  if (films !== undefined && camera && filmed) edits.push(...film(d, filmed.id, { node: id, output: films }));
  return { edits, id, also, to };
}

// ---------------------------------------------------------------- time
const FRAME = 1e-6;
const onGrid = (t: number, fps: number): number => Math.round(t * fps) / fps;
export interface Timing { readonly duration?: number; readonly fps?: number; /** Moves shots and keys in proportion. Otherwise they stay at their time, and the last shot becomes longer or shorter. */ readonly stretch?: boolean }
/** Another length or frame rate. Everything lands on whole frames, and every shot keeps at least one. */
export function retime(d: SceneDocument, t: Timing): SceneEdit[] {
  const fps = t.fps ?? d.fps, duration = Math.max(1, Math.round((t.duration ?? d.duration) * fps)) / fps, by = t.stretch ? duration / d.duration : 1, one = 1 / fps;
  const edits: SceneEdit[] = [{ op: 'set-scene', value: { duration, fps } }];
  const kept = d.shots.filter((s) => onGrid(s.start * by, fps) < duration - FRAME), last = kept.at(-1);
  const shots = kept.map((s) => {
    const start = onGrid(s.start * by, fps), end = s === last && s.end >= d.duration - FRAME ? duration : Math.min(duration, onGrid(s.end * by, fps));
    return { ...s, start, end: Math.max(start + one, end) };
  });
  if (JSON.stringify(shots) !== JSON.stringify(d.shots)) edits.push({ op: 'set-shots', value: shots });
  for (const track of d.tracks ?? []) {
    let before = -Infinity;
    const keys = track.keys.map((k) => { const x = onGrid(k.t * by, fps), now = x > before + FRAME ? x : before + one; before = now; return Math.abs(now - k.t) < FRAME ? k : { ...k, t: now }; });
    if (keys.some((k, i) => k !== track.keys[i])) edits.push({ op: 'set-track', value: { ...track, keys } });
  }
  return edits;
}
