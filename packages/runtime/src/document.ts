import {
  easeRange, GenesisError, refsOf, resolveParams, toDiagnostics, type AnyGenerator, type Diagnostic, type GeneratorRegistry,
  type EaseCurve, type NodeRef, type ParamTrack, type ParamValue, type SceneDocument, type SceneEdit, type SceneNode,
} from '@genesis/sdk';

const problem = (code: string, message: string, path?: string, hint?: string): Diagnostic => ({ severity: 'error', code, message, ...(path ? { path } : {}), ...(hint ? { hint } : {}) });

/** Checks a document against the registry without cooking anything. */
export function validateDocument(doc: SceneDocument, registry: GeneratorRegistry): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (doc.genesis !== 1) out.push(problem('scene.version', `unsupported document version ${String(doc.genesis)}`));
  if (doc.aspect !== undefined && !(doc.aspect.length === 2 && doc.aspect.every((x) => Number.isFinite(x) && x > 0) && doc.aspect[0] / doc.aspect[1] < 8 && doc.aspect[1] / doc.aspect[0] < 8)) out.push(problem('scene.aspect', 'the aspect is two positive numbers, such as [9, 16]', 'aspect'));
  for (const [k, lo, hi] of [['duration', 1 / 240, 3600], ['fps', 1, 240], ['shutter', 0, 1], ['metresPerUnit', 1e-9, 1e9]] as const) {
    if (!(doc[k] >= lo && doc[k] <= hi)) out.push(problem('scene.range', `${doc[k]} is outside [${lo}, ${hi}]`, k));
  }
  const kinds = new Map<string, AnyGenerator>();
  const seen = new Set<string>();
  doc.nodes.forEach((n) => {
    const path = `nodes.${n.id}`;
    if (!/^[a-z][a-z0-9-]*$/.test(n.id)) out.push(problem('node.id', `"${n.id}" must be lower-case letters, digits and dashes`, path));
    if (seen.has(n.id)) out.push(problem('node.duplicate', `two nodes are called "${n.id}"`, path));
    seen.add(n.id);
    try {
      const g = registry.resolve(n.generator, `${path}.generator`);
      kinds.set(n.id, g);
      out.push(...resolveParams(g.params, n.params ?? {}, `${path}.params`).diagnostics);
    } catch (e) { out.push(...toDiagnostics(e)); }
  });
  const check = (r: NodeRef, want: string | undefined, path: string): void => {
    const g = kinds.get(r.node);
    if (!seen.has(r.node)) { out.push(problem('ref.node', `there is no node "${r.node}"`, path, `nodes: ${[...seen].join(', ')}`)); return; }
    if (!g) return;
    const port = g.outputs[r.output];
    if (!port) out.push(problem('ref.output', `${g.id} has no output "${r.output}"`, path, `outputs: ${Object.keys(g.outputs).join(', ')}`));
    else if (want && port.type !== want) out.push(problem('ref.type', `expected ${want}, but ${r.node}.${r.output} is ${port.type}`, path));
  };
  for (const n of doc.nodes) {
    const g = kinds.get(n.id);
    if (!g) continue;
    const given = n.inputs ?? {};
    for (const [name, port] of Object.entries(g.inputs)) {
      const r = given[name], path = `nodes.${n.id}.inputs.${name}`;
      if (r === undefined) { if (!port.optional && !port.many) out.push(problem('input.missing', `${g.id} needs a ${port.type}`, path)); continue; }
      if (Array.isArray(r) && !port.many) out.push(problem('input.single', 'this input takes one connection', path));
      for (const one of Array.isArray(r) ? (r as NodeRef[]) : [r as NodeRef]) check(one, port.type, path);
    }
    for (const name of Object.keys(given)) if (!(name in g.inputs)) out.push(problem('input.unknown', `${g.id} has no input "${name}"`, `nodes.${n.id}.inputs.${name}`, `inputs: ${Object.keys(g.inputs).join(', ') || 'none'}`));
  }
  if (doc.output.length === 0) out.push(problem('scene.output', 'the scene shows nothing', 'output', 'reference at least one scene output'));
  doc.output.forEach((r, i) => check(r, 'scene', `output.${i}`));
  if (doc.shots.length === 0) out.push(problem('scene.shots', 'the scene has no camera shot', 'shots'));
  doc.shots.forEach((s, i) => {
    check(s.camera, 'camera', `shots.${i}.camera`);
    if (!(s.end > s.start)) out.push(problem('shot.range', `shot "${s.id}" ends before it starts`, `shots.${i}`));
  });
  (doc.tracks ?? []).forEach((t, i) => {
    const g = kinds.get(t.node), path = `tracks.${i}`;
    if (!seen.has(t.node)) out.push(problem('track.node', `there is no node "${t.node}"`, path));
    else if (g && !(t.param in g.params)) out.push(problem('track.param', `${g.id} has no parameter "${t.param}"`, path));
    else if (g) t.keys.forEach((k, j) => {
      out.push(...resolveParams(g.params, { [t.param]: k.value }, `${path}.keys.${j}`).diagnostics);
      if (j > 0 && k.t <= t.keys[j - 1].t) out.push(problem('track.order', 'keys must be in increasing time', `${path}.keys.${j}`));
      if (k.ease !== undefined && typeof k.ease !== 'string') out.push(...checkCurve(g, t, j, `${path}.keys.${j}.ease`));
    });
  });
  try { topological(doc); } catch (e) { out.push(...toDiagnostics(e)); }
  return out;
}

/** A curve may overshoot its keys, but never the range of the parameter. */
function checkCurve(g: AnyGenerator, t: ParamTrack, j: number, path: string): Diagnostic[] {
  const e = t.keys[j].ease as EaseCurve, next = t.keys[j + 1], def = g.params[t.param];
  if (e.length !== 4 || !e.every(Number.isFinite) || Math.min(e[0], e[2]) < 0 || Math.max(e[0], e[2]) > 1) return [problem('track.ease', `[${e.join(', ')}] is not a time curve`, path, 'give x1, y1, x2, y2 with both x in 0…1')];
  if (!next) return [];
  const [lo, hi] = easeRange(e), a = [t.keys[j].value].flat() as number[], b = [next.value].flat() as number[];
  if (typeof a[0] !== 'number' || typeof b[0] !== 'number') return [];
  const min = def.type === 'color' ? 0 : 'min' in def ? def.min : -Infinity, max = 'max' in def ? def.max : Infinity;
  const reach = a.flatMap((x, i) => [x + (b[i] - x) * lo, x + (b[i] - x) * hi]), slack = 1e-9 * Math.max(1, ...reach.map(Math.abs));
  return reach.some((x) => x < min - slack || x > max + slack) ? [problem('track.overshoot', `the curve reaches ${Math.min(...reach).toPrecision(4)} to ${Math.max(...reach).toPrecision(4)}, outside [${min}, ${max}]`, path, 'move the handles closer to the keys')] : [];
}

/** Nodes in dependency order. Throws on a cycle and names it. */
export function topological(doc: SceneDocument): SceneNode[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const state = new Map<string, 1 | 2>();
  const order: SceneNode[] = [];
  const visit = (id: string, trail: readonly string[]): void => {
    const n = byId.get(id);
    if (!n || state.get(id) === 2) return;
    if (state.get(id) === 1) throw new GenesisError(problem('graph.cycle', [...trail.slice(trail.indexOf(id)), id].join(' → '), `nodes.${id}`));
    state.set(id, 1);
    for (const r of refsOf(n)) visit(r.node, [...trail, id]);
    state.set(id, 2);
    order.push(n);
  };
  for (const n of doc.nodes) visit(n.id, []);
  return order;
}

const nodeOf = (doc: SceneDocument, id: string): SceneNode => {
  const n = doc.nodes.find((x) => x.id === id);
  if (!n) throw new GenesisError(problem('edit.node', `there is no node "${id}"`, undefined, `nodes: ${doc.nodes.map((x) => x.id).join(', ')}`));
  return n;
};

const trackOf = (doc: SceneDocument, node: string, param: string): ParamTrack | undefined => doc.tracks?.find((t) => t.node === node && t.param === param);

/** Pure. Returns a new document and never touches the old one. */
export function applyEdit(doc: SceneDocument, edit: SceneEdit): SceneDocument {
  const swap = (id: string, f: (n: SceneNode) => SceneNode): SceneDocument => { nodeOf(doc, id); return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? f(n) : n)) }; };
  switch (edit.op) {
    case 'set-param': return swap(edit.node, (n) => ({ ...n, params: { ...n.params, [edit.param]: edit.value } }));
    case 'reset-param': return swap(edit.node, (n) => ({ ...n, params: Object.fromEntries(Object.entries(n.params ?? {}).filter(([k]) => k !== edit.param)) }));
    case 'add-node':
      if (doc.nodes.some((n) => n.id === edit.value.id)) throw new GenesisError(problem('node.duplicate', `a node called "${edit.value.id}" exists already`));
      return { ...doc, nodes: [...doc.nodes, edit.value] };
    case 'remove-node': {
      nodeOf(doc, edit.node);
      const users = doc.nodes.filter((n) => refsOf(n).some((r) => r.node === edit.node)).map((n) => n.id);
      if (users.length) throw new GenesisError(problem('edit.in-use', `"${edit.node}" feeds ${users.join(', ')}`, undefined, 'disconnect those nodes first'));
      if (doc.shots.some((s) => s.camera.node === edit.node)) throw new GenesisError(problem('edit.in-use', `"${edit.node}" is a camera used by a shot`, undefined, 'change the shots first'));
      return { ...doc, nodes: doc.nodes.filter((n) => n.id !== edit.node), output: doc.output.filter((r) => r.node !== edit.node), tracks: (doc.tracks ?? []).filter((t) => t.node !== edit.node) };
    }
    case 'update-node': return swap(edit.node, (n) => ({ ...n, ...edit.value, id: n.id }));
    case 'set-track': return { ...doc, tracks: [...(doc.tracks ?? []).filter((t) => t.node !== edit.value.node || t.param !== edit.value.param), edit.value] };
    case 'remove-track': return { ...doc, tracks: (doc.tracks ?? []).filter((t) => t.node !== edit.node || t.param !== edit.param) };
    case 'set-key': {
      nodeOf(doc, edit.node);
      const keys = trackOf(doc, edit.node, edit.param)?.keys ?? [], key = { t: edit.t, value: edit.value, ...(edit.ease === undefined ? {} : { ease: edit.ease }) }, there = keys.find((k) => Math.abs(k.t - edit.t) < 0.5 / doc.fps);
      return applyEdit(doc, { op: 'set-track', value: { node: edit.node, param: edit.param, keys: there ? keys.map((k) => (k === there ? { ...k, value: edit.value, ...(edit.ease === undefined ? {} : { ease: edit.ease }) } : k)) : [...keys, key].sort((a, b) => a.t - b.t) } });
    }
    case 'move-track': {
      const track = trackOf(doc, edit.node, edit.param), { by } = edit;
      if (!track) throw new GenesisError(problem('track.none', `"${edit.node}.${edit.param}" has no animation to move`, undefined, 'use set-param'));
      const sum = (v: ParamValue): ParamValue => {
        if (typeof v === 'number' && typeof by === 'number') return +(v + by).toPrecision(9);
        if (Array.isArray(v) && typeof by !== 'number') return v.map((x: number, i) => +(x + by[i]).toPrecision(9)) as unknown as ParamValue;
        throw new GenesisError(problem('track.by', `"by" does not fit the values of "${edit.node}.${edit.param}"`, undefined, 'give one number for a number, and three for a vector or a colour. Other values cannot move'));
      };
      return applyEdit(doc, { op: 'set-track', value: { ...track, keys: track.keys.map((k) => ({ ...k, value: sum(k.value) })) } });
    }
    case 'set-shots': return { ...doc, shots: edit.value };
    case 'set-output': return { ...doc, output: edit.value };
    case 'set-grade': return { ...doc, grade: { ...doc.grade, ...edit.value } };
    case 'set-scene': return { ...doc, ...edit.value };
  }
}

const plain = (v: ParamValue): string => (typeof v === 'number' ? String(+v.toPrecision(5)) : JSON.stringify(v));
/**
 * Values that these edits set although an animation gives the value, so that they would change nothing in the picture. A value
 * that is set together with its keys is fine.
 */
export function withoutEffect(before: SceneDocument, after: SceneDocument, edits: readonly SceneEdit[]): Diagnostic[] {
  const own = new Set(edits.flatMap((e) => (e.op === 'set-track' ? [`${e.value.node}.${e.value.param}`] : e.op === 'set-key' || e.op === 'move-track' ? [`${e.node}.${e.param}`] : [])));
  const set = edits.flatMap((e): { node: string; param: string; value?: ParamValue }[] => {
    if (e.op === 'set-param') return [e];
    if (e.op === 'reset-param') return [{ node: e.node, param: e.param }];
    if (e.op !== 'update-node' || !e.value.params) return [];
    const old = before.nodes.find((n) => n.id === e.node)?.params ?? {}, now = e.value.params;
    return [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((k) => JSON.stringify(old[k]) !== JSON.stringify(now[k])).map((param) => ({ node: e.node, param, ...(now[param] === undefined ? {} : { value: now[param] }) }));
  });
  return set.flatMap(({ node, param, value }) => {
    const track = trackOf(before, node, param), id = `${node}.${param}`;
    if (!track || !trackOf(after, node, param) || own.has(id)) return [];
    const at = `"node":"${node}","param":"${param}"`, first = track.keys[0], { value: v } = first;
    const by = typeof v === 'number' && typeof value === 'number' ? plain(value - v) : Array.isArray(v) && Array.isArray(value) ? JSON.stringify(v.map((x: number, i) => +((value[i] as number) - x).toPrecision(5))) : typeof v === 'number' ? '1' : null;
    return [problem('track.wins', `an animation of ${track.keys.length} keys gives "${id}" its value (${plain(v)} at ${first.t} s), so a value that you set would change nothing. No edit was made`, undefined, [
      ...(by === null ? [] : [`to move the whole animation: {"op":"move-track",${at},"by":${by}}`]),
      `to change it at one time: {"op":"set-key",${at},"t":${first.t},"value":${value === undefined ? plain(v) : plain(value)}}`,
      `for one value all the time: {"op":"remove-track",${at}} and then set-param`,
    ].join('; '))];
  });
}

export interface HistoryEntry { readonly label: string; readonly author: string; readonly at: number; readonly document: SceneDocument; /** One press of the pointer. Its edits are one step. */ readonly gesture?: number }

/** Linear history with undo and redo. Every entry says who changed what. */
export class History {
  private entries: HistoryEntry[];
  private cursor = 0;
  /** False after a step through the history. An edit then never replaces the entry that the person stepped to. */
  private open = false;
  private readonly limit: number;
  constructor(document: SceneDocument, limit = 200, author = 'system') {
    this.limit = limit;
    this.entries = [{ label: 'Open', author, at: Date.now(), document }];
  }
  get current(): SceneDocument { return this.entries[this.cursor].document; }
  get list(): { entries: readonly HistoryEntry[]; cursor: number } { return { entries: this.entries, cursor: this.cursor }; }
  /** Edits of one gesture are one step, however long it takes. Without a gesture, edits with the same label collapse when they follow within a second. */
  push(document: SceneDocument, label: string, author: string, gesture?: number): void {
    const last = this.entries[this.cursor];
    const merge = this.open && this.cursor > 0 && last.label === label && last.author === author && last.gesture === gesture && (gesture !== undefined || Date.now() - last.at < 1000);
    this.entries = [...this.entries.slice(0, merge ? this.cursor : this.cursor + 1), { label, author, at: Date.now(), document, ...(gesture === undefined ? {} : { gesture }) }].slice(-this.limit);
    this.cursor = this.entries.length - 1;
    this.open = true;
  }
  undo(): boolean { this.open = false; if (this.cursor === 0) return false; this.cursor--; return true; }
  redo(): boolean { this.open = false; if (this.cursor >= this.entries.length - 1) return false; this.cursor++; return true; }
}

export function describeEdits(edits: readonly SceneEdit[]): string {
  if (edits.length !== 1) return `${edits.length} changes`;
  const e = edits[0];
  switch (e.op) {
    case 'set-param': return `Set ${e.node}.${e.param}`;
    case 'reset-param': return `Reset ${e.node}.${e.param}`;
    case 'add-node': return `Add ${e.value.id}`;
    case 'remove-node': return `Remove ${e.node}`;
    case 'update-node': return `Update ${e.node}`;
    case 'set-track': return `Animate ${e.value.node}.${e.value.param}`;
    case 'remove-track': return `Stop animating ${e.node}.${e.param}`;
    case 'set-key': return `Set ${e.node}.${e.param} at ${+e.t.toFixed(2)} s`;
    case 'move-track': return `Move the animation of ${e.node}.${e.param}`;
    case 'set-shots': return 'Edit shots';
    case 'set-output': return 'Change output';
    case 'set-grade': return `Grade: ${Object.keys(e.value).join(', ')}`;
    case 'set-scene': return `Scene: ${Object.keys(e.value).join(', ')}`;
  }
}
