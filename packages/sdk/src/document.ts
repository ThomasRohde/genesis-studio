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
  | { readonly op: 'set-shots'; readonly value: readonly Shot[] }
  | { readonly op: 'set-output'; readonly value: readonly NodeRef[] }
  | { readonly op: 'set-grade'; readonly value: Partial<Grade> }
  | { readonly op: 'set-scene'; readonly value: Partial<Pick<SceneDocument, 'name' | 'title' | 'description' | 'seed' | 'duration' | 'fps' | 'loop' | 'shutter' | 'metresPerUnit'>> };

export const refsOf = (node: SceneNode): NodeRef[] => Object.values(node.inputs ?? {}).flatMap((r) => (Array.isArray(r) ? (r as NodeRef[]) : [r as NodeRef]));
