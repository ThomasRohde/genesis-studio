import type { ParamValue } from './params.ts';

/**
 * The scene document is the whole truth about a scene: plain, diffable, JSON-serialisable data. People edit it
 * through the studio, agents through the CLI or MCP, and authors write it as TypeScript with `defineScene`.
 */
export interface NodeRef { readonly node: string; readonly output: string }

export interface SceneNode {
  readonly id: string;
  /** Generator id, optionally pinned to a major version, such as `mechanics.gear@1`. */
  readonly generator: string;
  readonly label?: string;
  readonly params?: Readonly<Record<string, ParamValue>>;
  readonly inputs?: Readonly<Record<string, NodeRef | readonly NodeRef[]>>;
  /** Extra seed, so one node can vary while the rest of the scene stays put. */
  readonly seed?: number;
  readonly enabled?: boolean;
}

export type EaseName = 'hold' | 'linear' | 'smooth' | 'in' | 'out';
/** Handles [x1, y1, x2, y2] of a cubic Bézier from (0, 0) to (1, 1). x is time and stays in 0…1. y may overshoot. */
export type EaseCurve = readonly [number, number, number, number];
export type Ease = EaseName | EaseCurve;
export interface Keyframe { readonly t: number; readonly value: ParamValue; readonly ease?: Ease }
export interface ParamTrack { readonly node: string; readonly param: string; readonly keys: readonly Keyframe[] }

export interface Shot {
  readonly id: string;
  readonly start: number;
  readonly end: number;
  readonly camera: NodeRef;
  readonly label?: string;
}

export interface Grade {
  /** Stops. */
  readonly exposure: number;
  readonly contrast: number;
  readonly saturation: number;
  /** −1 cool … 1 warm. */
  readonly temperature: number;
  readonly bloom: number;
  readonly vignette: number;
  readonly grain: number;
  /** 0 … 1. Paints the finished picture again with layers of brush strokes. Off without it. */
  readonly paint?: number;
  /** Size of the brushes. 1 suits a room or a landscape, less a picture full of small things. */
  readonly brush?: number;
}
export const DEFAULT_GRADE: Grade = { exposure: 0, contrast: 1, saturation: 1, temperature: 0, bloom: 0.04, vignette: 0.2, grain: 0.012 };

export interface SceneDocument {
  readonly genesis: 1;
  readonly name: string;
  readonly title: string;
  readonly description?: string;
  readonly seed: number;
  /** Seconds. */
  readonly duration: number;
  readonly fps: number;
  readonly loop: boolean;
  /** Used by depth of field to relate millimetres of lens to scene units. */
  readonly metresPerUnit: number;
  /** Fraction of the frame interval during which the shutter is open. */
  readonly shutter: number;
  readonly nodes: readonly SceneNode[];
  /** `scene` outputs that make up the picture. */
  readonly output: readonly NodeRef[];
  readonly shots: readonly Shot[];
  readonly tracks?: readonly ParamTrack[];
  readonly grade: Grade;
  /** Width and height of the picture that the cameras were made for, such as [9, 16]. Absent means 16:9. A render takes its shape from here unless it is told a size. */
  readonly aspect?: readonly [number, number];
}

type SceneInput = Omit<SceneDocument, 'genesis' | 'grade' | 'shutter' | 'metresPerUnit'> &
  Partial<Pick<SceneDocument, 'shutter' | 'metresPerUnit'>> & { readonly grade?: Partial<Grade> };

export const defineScene = (scene: SceneInput): SceneDocument => ({
  genesis: 1, shutter: 0.5, metresPerUnit: 0.01, ...scene, grade: { ...DEFAULT_GRADE, ...scene.grade },
});

export const ref = (node: string, output: string): NodeRef => ({ node, output });

/** Every change to a document, from any client, is one of these. That is what makes undo and audit uniform. */
export type SceneEdit =
  | { readonly op: 'set-param'; readonly node: string; readonly param: string; readonly value: ParamValue }
  | { readonly op: 'reset-param'; readonly node: string; readonly param: string }
  | { readonly op: 'add-node'; readonly value: SceneNode }
  | { readonly op: 'remove-node'; readonly node: string }
  | { readonly op: 'update-node'; readonly node: string; readonly value: Partial<Omit<SceneNode, 'id'>> }
  | { readonly op: 'set-track'; readonly value: ParamTrack }
  | { readonly op: 'remove-track'; readonly node: string; readonly param: string }
  /** The value at one time, as a key. It takes the place of a key on the same frame. */
  | { readonly op: 'set-key'; readonly node: string; readonly param: string; readonly t: number; readonly value: ParamValue; readonly ease?: Ease }
  /** Adds `by` to every key, so that the whole animation moves and keeps its shape. */
  | { readonly op: 'move-track'; readonly node: string; readonly param: string; readonly by: number | readonly [number, number, number] }
  | { readonly op: 'set-shots'; readonly value: readonly Shot[] }
  | { readonly op: 'set-output'; readonly value: readonly NodeRef[] }
  | { readonly op: 'set-grade'; readonly value: Partial<Grade> }
  | { readonly op: 'set-scene'; readonly value: Partial<Pick<SceneDocument, 'name' | 'title' | 'description' | 'seed' | 'duration' | 'fps' | 'loop' | 'shutter' | 'metresPerUnit'>> };

/** Cameras for one shot. The last node is the one that films, through its output `camera`. */
export interface ShotCameras { readonly nodes: readonly SceneNode[]; readonly tracks?: readonly ParamTrack[] }
export interface Recut {
  readonly name: string; readonly title: string; readonly description?: string;
  readonly aspect?: readonly [number, number]; readonly grade?: Partial<Grade>;
  /** By the id of the shot. A shot that is not named keeps its camera. */
  readonly shots: Readonly<Record<string, (start: number, end: number) => ShotCameras>>;
  /** Keys for anything that is no camera, such as the light. They take the place of the scene's keys for the same parameter. */
  readonly tracks?: readonly ParamTrack[];
}
/**
 * Another film of the same world: other cameras, other keys where it names them, and everything else from the scene, also what is changed there later.
 * Cameras that no shot uses any more are left out, together with their tracks.
 */
export function recut(scene: SceneDocument, r: Recut): SceneDocument {
  const unknown = Object.keys(r.shots).filter((id) => !scene.shots.some((s) => s.id === id));
  if (unknown.length) throw new Error(`"${scene.name}" has no shot ${unknown.map((x) => `"${x}"`).join(', ')}. It has ${scene.shots.map((s) => `"${s.id}"`).join(', ')}`);
  const made = scene.shots.flatMap((s) => { const make = Object.hasOwn(r.shots, s.id) ? r.shots[s.id] : undefined; return make ? [{ shot: s.id, ...make(s.start, s.end) }] : []; });
  const shots = scene.shots.map((s): Shot => { const m = made.find((x) => x.shot === s.id), last = m?.nodes.at(-1); return last ? { ...s, camera: ref(last.id, 'camera') } : s; });
  const upstream = (from: readonly string[]): Set<string> => { const seen = new Set<string>(), visit = (id: string): void => { if (seen.has(id)) return; seen.add(id); const n = scene.nodes.find((x) => x.id === id); if (n) refsOf(n).forEach((x) => visit(x.node)); }; from.forEach(visit); return seen; };
  const before = upstream(scene.shots.map((s) => s.camera.node)), still = upstream([...scene.shots.filter((s) => !made.some((m) => m.shot === s.id)).map((s) => s.camera.node), ...scene.output.map((o) => o.node)]);
  const stays = (id: string): boolean => !before.has(id) || still.has(id);
  const own = r.tracks ?? [], lost = own.find((t) => !scene.nodes.some((n) => n.id === t.node));
  if (lost) throw new Error(`"${scene.name}" has no node "${lost.node}" for the keys of "${lost.param}"`);
  const { shots: _s, tracks: _t, ...rest } = r;
  return {
    ...scene, ...rest, grade: { ...scene.grade, ...r.grade }, shots,
    nodes: [...scene.nodes.filter((n) => stays(n.id)), ...made.flatMap((m) => m.nodes)],
    tracks: [...(scene.tracks ?? []).filter((t) => stays(t.node) && !own.some((o) => o.node === t.node && o.param === t.param)), ...own, ...made.flatMap((m) => m.tracks ?? [])],
  };
}

export const refsOf = (node: SceneNode): NodeRef[] => Object.values(node.inputs ?? {}).flatMap((r) => (Array.isArray(r) ? (r as NodeRef[]) : [r as NodeRef]));
