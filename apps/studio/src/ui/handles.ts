import { add, clamp, dot, length, normalize, ref, scale, sub, type AnyGenerator, type CameraPose, type NodeRef, type ParamValue, type SceneDocument, type SceneEdit, type SceneNode, type SceneValue, type Shape, type Shot, type Vec3 } from '@genesis/sdk';
import { cameraBasis } from '@genesis/render';

/**
 * Handles in the picture: what can be moved, where it is drawn, and which edit a drag stands for. Everything here is pure, so tests run
 * it without a window. A thing with a place among its parameters is moved by them. Anything else goes through a `scene.move` node,
 * which the first drag puts between the thing and the picture.
 */
export type HandleKind = 'light' | 'object' | 'target';
type Grip =
  /** Three numbers of a node, or one parameter that holds all three. */
  | { readonly way: 'params'; readonly node: string; readonly keys: readonly [string, string, string] | readonly [string] }
  /** An offset. `light` is empty for the whole node. */
  | { readonly way: 'offset'; readonly source: NodeRef; readonly light: string };
export interface Handle {
  readonly id: string; readonly kind: HandleKind; readonly label: string;
  /** The node that a click selects. */
  readonly node: string;
  readonly at: Vec3;
  readonly grip: Grip;
  /** One of many in its rig. It has a mark only while it is in the picture, because marks for all of them would fill the edge. */
  readonly many: boolean;
}
/** What the handles need to know. The session of the studio fits. */
export interface Stagecraft {
  readonly document: SceneDocument;
  readonly cooked: { outputOf(r: NodeRef): unknown; pose(shot: Shot, t: number): CameraPose } | null;
  readonly time: number;
  readonly activeShot: Shot;
  generatorOf(n: SceneNode): AnyGenerator;
  valueOf(n: SceneNode, param: string): ParamValue;
}

const MOVE = 'scene.move';
const isMove = (n: SceneNode | undefined): n is SceneNode => n?.generator.split('@')[0] === MOVE;
const nodeIn = (d: SceneDocument, id: string): SceneNode | undefined => d.nodes.find((n) => n.id === id);
const inputOf = (n: SceneNode, name: string): NodeRef | null => { const r = n.inputs?.[name]; return !r ? null : Array.isArray(r) ? (r as NodeRef[])[0] ?? null : (r as NodeRef); };
/** The `scene.move` nodes behind an output, the last one first, and what they move. */
export function chainOf(d: SceneDocument, out: NodeRef): { source: NodeRef; moves: readonly SceneNode[] } {
  const moves: SceneNode[] = [];
  for (let r = out; ;) {
    const n = nodeIn(d, r.node), next = isMove(n) && !moves.includes(n) ? inputOf(n, 'scene') : null;
    if (!next) return { source: r, moves };
    moves.push(n!); r = next;
  }
}

const centres = new WeakMap<object, Vec3>();
function centreOf(s: Shape): Vec3 {
  if (s.kind === 'sphere') return [0, 0, 0];
  if (s.kind !== 'mesh') return scale(add(s.min, s.max), 0.5);
  const known = centres.get(s);
  if (known) return known;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < s.positions.length; i++) { const x = s.positions[i], k = i % 3; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const c: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  centres.set(s, c);
  return c;
}
/** The middle of the box round the centres of all parts, as they stand at the start of the scene. */
export function middleOf(scene: SceneValue): Vec3 | null {
  const known = centres.get(scene);
  if (known) return known;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const set of scene.instances) {
    const c = centreOf(set.shape), m = new Float32Array(set.count * 12);
    set.sample(0, m, 0);
    for (let i = 0; i < m.length; i += 12) for (let k = 0; k < 3; k++) { const o = i + k * 4, x = m[o] * c[0] + m[o + 1] * c[1] + m[o + 2] * c[2] + m[o + 3]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  }
  const mid: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  if (!mid.every(Number.isFinite)) return null;
  centres.set(scene, mid);
  return mid;
}

const TRIPLES = [['targetX', 'targetY', 'targetZ'], ['x', 'y', 'z']] as const;
const point = (s: Stagecraft, n: SceneNode, keys: readonly string[]): Vec3 => (keys.length === 1 ? (s.valueOf(n, keys[0]) as Vec3) : (keys.map((k) => s.valueOf(n, k)) as unknown as Vec3));
const offsetOf = (s: Stagecraft, moves: readonly SceneNode[], light: string): Vec3 => moves.reduce<Vec3>((sum, m) => { const l = s.valueOf(m, 'light'); return m.enabled !== false && (l === '' || l === light) ? add(sum, point(s, m, ['x', 'y', 'z'])) : sum; }, [0, 0, 0]);
const cap = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1);

/** The camera whose target the shot looks at. Cameras that only change another camera pass the question on. */
function aimOf(s: Stagecraft): Handle | null {
  const seen = new Set<string>();
  for (let n = nodeIn(s.document, s.activeShot.camera.node); n && !seen.has(n.id);) {
    seen.add(n.id);
    const params = s.generatorOf(n).params;
    const keys = TRIPLES[0].every((k) => k in params) ? TRIPLES[0] : params.subject?.type === 'vec3' && !('look' in params && s.valueOf(n, 'look') !== 'subject') ? (['subject'] as const) : null;
    // An orbit camera can look beside its centre, at a rim. The mark stands on the point that is really in the middle of the picture.
    const seenAt = keys?.length === 3 && n.id === s.activeShot.camera.node ? s.cooked?.pose(s.activeShot, s.time).target : undefined;
    if (keys) return { id: `target:${n.id}`, kind: 'target', label: 'Where the camera looks', node: n.id, at: seenAt ?? point(s, n, keys), many: false, grip: { way: 'params', node: n.id, keys } };
    const from = inputOf(n, 'camera');
    n = from ? nodeIn(s.document, from.node) : undefined;
  }
  return null;
}

const MANY = 12;
/** Everything in the scene that a person can take hold of. Lights are named by their rig, so one rig gives several. */
export function handlesOf(s: Stagecraft): readonly Handle[] {
  const d = s.document, all: Handle[] = [], taken = new Set<string>();
  const put = (h: Handle): void => { if (!taken.has(h.id)) { taken.add(h.id); all.push(h); } };
  for (const out of d.output) {
    const { source, moves } = chainOf(d, out), n = nodeIn(d, source.node);
    if (!n || n.enabled === false) continue;
    let scene: SceneValue;
    // Right after a scene opens, the picture still belongs to the one before.
    try { scene = s.cooked?.outputOf(source) as SceneValue; } catch { continue; }
    if (!scene || scene.kind !== 'scene') continue;
    const g = s.generatorOf(n), name = n.label ?? g.title;
    if (g.category !== 'lighting' && scene.instances.length) {
      const by = offsetOf(s, moves, ''), own = TRIPLES[1].every((k) => g.params[k]?.type === 'float');
      // A simulation would start over for every step of the way, so it moves as a finished thing.
      if (own && g.temporal !== 'stateful') put({ id: `object:${n.id}`, kind: 'object', label: name, node: n.id, at: add(point(s, n, TRIPLES[1]), by), many: false, grip: { way: 'params', node: n.id, keys: TRIPLES[1] } });
      else { const mid = middleOf(scene); if (mid) put({ id: `object:${n.id}`, kind: 'object', label: name, node: n.id, at: add(mid, by), many: false, grip: { way: 'offset', source, light: '' } }); }
    }
    const lamps = [...scene.lights, ...(scene.beams ?? [])], many = lamps.length > MANY;
    for (const l of lamps) put({ id: `light:${n.id}:${l.name}`, kind: 'light', label: `${cap(l.name)}, ${name}`, node: n.id, at: add(l.position, offsetOf(s, moves, l.name)), many, grip: { way: 'offset', source, light: l.name } });
  }
  const aim = aimOf(s);
  if (aim) put(aim);
  return all;
}

// ------------------------------------------------------------------ in the picture
export interface Spot { /** 0 … 1 from the left and from the top. Outside that it is beside the picture. */ readonly x: number; readonly y: number; /** Along the view. Behind the camera it is negative. */ readonly depth: number }
export function spotOf(pose: CameraPose, ratio: number, q: Vec3): Spot {
  const b = cameraBasis(pose, 1, 1), v = sub(q, b.position), depth = dot(v, b.forward), rr = dot(b.right, b.right), d = Math.abs(depth) < 1e-9 ? 1e-9 : depth;
  return { x: 0.5 + dot(v, b.right) / rr / d / 2, y: 0.5 - (dot(v, b.up) / rr / d / 2) * ratio, depth };
}
/** Where a mark is drawn: at its place, or at the edge of the picture on the side where the thing is. */
export function markOf(spot: Spot, inset: { readonly x: number; readonly y: number }): { x: number; y: number; away: boolean } {
  const behind = spot.depth <= 0;
  // What is behind the camera projects to the opposite side.
  const dx = (spot.x - 0.5) * (behind ? -1 : 1), dy = (spot.y - 0.5) * (behind ? -1 : 1), hx = 0.5 - inset.x, hy = 0.5 - inset.y;
  if (!behind && Math.abs(dx) <= hx && Math.abs(dy) <= hy) return { x: spot.x, y: spot.y, away: false };
  const k = Math.min(hx / Math.max(Math.abs(dx), 1e-9), hy / Math.max(Math.abs(dy), 1e-9));
  return { x: 0.5 + dx * k, y: 0.5 + dy * k, away: true };
}

/** A free place for a mark, as near as possible to where it belongs. Marks that cover each other cannot be told apart. */
export function besides(q: { readonly x: number; readonly y: number }, taken: readonly { readonly x: number; readonly y: number }[], w: number, h: number): { x: number; y: number } {
  const free = (p: { x: number; y: number }): boolean => taken.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= 22);
  if (free({ ...q })) return { ...q };
  for (let ring = 1; ring < 8; ring++) for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, p = { x: clamp(q.x + Math.cos(a) * 24 * ring, 14, w - 14), y: clamp(q.y + Math.sin(a) * 24 * ring, 14, h - 14) };
    if (free(p)) return p;
  }
  return { ...q };
}

/** `ground` keeps the height, `raise` changes nothing else. */
export type Way = 'ground' | 'raise';
/** A flatter look along the ground than this would send things far away with every pixel. */
const FLAT = 0.12, REACH = 6;
/**
 * How far a thing at `q` moves when the pointer goes `dx`, `dy` picture widths and heights from where it took hold, down is positive.
 * The view is the one at the start of the drag. Null when the pointer is where nothing sensible lies, such as above the horizon.
 */
export function carry(pose: CameraPose, ratio: number, q: Vec3, dx: number, dy: number, way: Way): Vec3 | null {
  const b = cameraBasis(pose, 1, 1), v = sub(q, b.position), far = length(v), at = spotOf(pose, ratio, q);
  const level = (d: Vec3): Vec3 | null => { const h: Vec3 = [d[0], 0, d[2]]; return length(h) < 1e-6 ? null : normalize(h); };
  const right = normalize(b.right), top = normalize(b.up), wide = 2 * length(b.right), ahead = level(b.forward) ?? level(b.up) ?? [0, 0, -1];
  if (at.depth <= far * 0.02) { // behind the camera, where the picture gives no place to follow
    const side = scale(right, dx * wide * far), along = (-dy * wide * far) / ratio;
    return way === 'raise' ? [0, along, 0] : [side[0] + ahead[0] * along, 0, side[2] + ahead[2] * along];
  }
  const x = at.x + dx, y = at.y + dy, ray = add(b.forward, add(scale(b.right, 2 * (x - 0.5)), scale(b.up, (2 * (0.5 - y)) / ratio)));
  const meet = (normal: Vec3): Vec3 | null => { const k = dot(ray, normal), t = dot(v, normal) / k; return Math.abs(k) < 1e-9 || !(t > 0) || t * length(ray) > REACH * far ? null : sub(scale(ray, t), v); };
  if (way === 'raise') {
    // Straight from above, height does not show, so the way of the pointer counts.
    if (Math.abs(top[1]) < 0.2) return [0, ((-dy * wide) / ratio) * at.depth, 0];
    const m = meet(ahead);
    return m && [0, m[1], 0];
  }
  if (Math.abs(v[1]) / far >= FLAT) { const m = meet([0, 1, 0]); return m && [m[0], 0, m[2]]; }
  // Level with the camera, the picture shows no depth. Up then means away, at the pace of the pointer.
  const side = dx * wide * at.depth, along = (-dy * wide * at.depth) / ratio;
  return [right[0] * side + ahead[0] * along, 0, right[2] * side + ahead[2] * along];
}

// ------------------------------------------------------------------ as an edit
const slug = (x: string): string => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const moverOf = (s: Stagecraft, g: Extract<Grip, { way: 'offset' }>): SceneNode | null => {
  for (const out of s.document.output) { const c = chainOf(s.document, out); if (c.source.node === g.source.node && c.source.output === g.source.output) { const m = c.moves.find((x) => x.enabled !== false && s.valueOf(x, 'light') === g.light); if (m) return m; } }
  return null;
};
/** The numbers that a drag starts from. */
export function startOf(s: Stagecraft, h: Handle): Vec3 {
  if (h.grip.way === 'params') return point(s, nodeIn(s.document, h.grip.node)!, h.grip.keys);
  const m = moverOf(s, h.grip);
  return m ? point(s, m, TRIPLES[1]) : [0, 0, 0];
}
export type Move = { readonly node: SceneNode; readonly values: Readonly<Record<string, ParamValue>> } | { readonly edits: readonly SceneEdit[] };
/**
 * Brings a thing to `start + by`. Either new values for a node, which respect keys as a slider does, or the edits that put a
 * `scene.move` node in. Null when nothing changes. `grain` is the step that numbers are rounded to.
 */
export function moveTo(s: Stagecraft, h: Handle, start: Vec3, by: Vec3, grain: number): Move | null {
  const d = s.document, g = h.grip, node = g.way === 'params' ? nodeIn(d, g.node) ?? null : moverOf(s, g), keys = g.way === 'params' ? g.keys : TRIPLES[1];
  const round = (x: number): number => +(Math.round(x / grain) * grain).toPrecision(7), to = start.map((x, i) => (by[i] === 0 ? x : round(x + by[i]))) as unknown as Vec3;
  if (node) {
    const params = s.generatorOf(node).params, fit = (x: number, k: string): number => { const p = params[k]; return 'min' in p ? clamp(x, p.min, p.max) : x; };
    const next: Record<string, ParamValue> = keys.length === 1 ? { [keys[0]]: to.map((x) => fit(x, keys[0])) as unknown as Vec3 } : Object.fromEntries(keys.map((k, i) => [k, fit(to[i], k)]));
    const values = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(s.valueOf(node, k))));
    return Object.keys(values).length ? { node, values } : null;
  }
  if (g.way !== 'offset' || to.every((x) => x === 0)) return null;
  const base = `move-${slug(g.source.node)}${g.light ? `-${slug(g.light)}` : ''}`;
  let id = base;
  for (let i = 2; nodeIn(d, id); i++) id = `${base}-${i}`;
  const out = d.output.find((o) => { const c = chainOf(d, o); return c.source.node === g.source.node && c.source.output === g.source.output; });
  if (!out) return null;
  const params = { ...Object.fromEntries(TRIPLES[1].map((k, i) => [k, clamp(to[i], -100_000, 100_000)])), ...(g.light ? { light: g.light } : {}) };
  return { edits: [{ op: 'add-node', value: { id, generator: `${MOVE}@1`, label: `Move ${g.light || h.label}`, params, inputs: { scene: out } } }, { op: 'set-output', value: d.output.map((o) => (o === out ? ref(id, 'scene') : o)) }] };
}
/** The name of the step in the history. */
export const labelFor = (h: Handle): string => (h.kind === 'target' ? 'Move where the camera looks' : `Move ${h.label}`);
/** A round step, about a thousandth of the distance. */
export const grainOf = (far: number): number => 10 ** Math.floor(Math.log10(Math.max(far, 1e-6) / 200));

/**
 * The edits that take a node out of the scene. A node that was moved goes together with its `scene.move` nodes, and without a
 * `scene.move` node its subject goes back to where it was. Any other node that uses it still stands in the way.
 */
export function removal(d: SceneDocument, id: string): readonly SceneEdit[] {
  const n = nodeIn(d, id), edits: SceneEdit[] = [], back = isMove(n) ? inputOf(n, 'scene') : null;
  if (back) {
    const over = (r: NodeRef): NodeRef => (r.node === id ? back : r);
    if (d.output.some((o) => o.node === id)) edits.push({ op: 'set-output', value: d.output.map(over) });
    for (const u of d.nodes) if (Object.values(u.inputs ?? {}).flat().some((r) => (r as NodeRef).node === id)) edits.push({ op: 'update-node', node: u.id, value: { inputs: Object.fromEntries(Object.entries(u.inputs!).map(([k, r]) => [k, Array.isArray(r) ? (r as NodeRef[]).map(over) : over(r as NodeRef)])) } });
    return [...edits, { op: 'remove-node', node: id }];
  }
  const chains = d.output.map((o) => ({ o, ...chainOf(d, o) })), gone = chains.filter((c) => c.source.node === id), movers = new Set(gone.flatMap((c) => c.moves.map((m) => m.id)));
  if (gone.length) edits.push({ op: 'set-output', value: chains.filter((c) => !gone.includes(c)).map((c) => c.o) });
  // The last one first, because a node that feeds another cannot go.
  return [...edits, ...[...movers, id].map((node): SceneEdit => ({ op: 'remove-node', node }))];
}
