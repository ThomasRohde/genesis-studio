import type { ParamSchema, ParamValue, ParamValues } from './params.ts';
import type { Random } from './random.ts';
import type { ImportedModel, ValueTypeName, ValueTypes } from './values.ts';

export interface InputPort<T extends ValueTypeName = ValueTypeName> {
  readonly type: T;
  readonly description?: string;
  readonly optional?: boolean;
  /** Accepts several connections, delivered as an array in document order. */
  readonly many?: boolean;
}
export interface OutputPort<T extends ValueTypeName = ValueTypeName> {
  readonly type: T;
  readonly description?: string;
}
type Inputs = Readonly<Record<string, InputPort>>;
type Outputs = Readonly<Record<string, OutputPort>>;

export type InputValues<I extends Inputs> = {
  readonly [K in keyof I]: I[K] extends { many: true }
    ? readonly ValueTypes[I[K]['type']][]
    : I[K] extends { optional: true }
      ? ValueTypes[I[K]['type']] | undefined
      : ValueTypes[I[K]['type']];
};
export type OutputValues<O extends Outputs> = { readonly [K in keyof O]: ValueTypes[O[K]['type']] };

export type Signal<T> = (t: number) => T;

/** Tracks what a cook allocates, so that recooking or closing a scene always releases it. */
export interface ResourceScope {
  /** Registers a disposer. Disposers run in reverse order. */
  own(dispose: () => void): void;
}

export interface CookContext {
  /** Derived from the scene seed, the node id and the node's own seed. */
  readonly random: Random;
  /** Loop length in seconds. Closed-form motion must return to its start after this time when the scene loops. */
  readonly duration: number;
  readonly loop: boolean;
  readonly fps: number;
  /** How long the shutter stays open. Bounds of moving bodies must cover it. */
  readonly shutterSeconds: number;
  /**
   * Null when cooking without a GPU, such as in Node. A generator that needs it declares `requires.gpu`,
   * and the runtime then reports a diagnostic instead of calling cook.
   */
  readonly device: GPUDevice | null;
  readonly scope: ResourceScope;
  /** A model that a person brought into the project. Fails with `model.missing` when the project does not have it. Equal ids give the same mesh objects. */
  readonly model: (id: string) => Promise<ImportedModel>;
  readonly report: (severity: 'warning' | 'info', code: string, message: string) => void;
}

/**
 * static      – outputs never move.
 * closed-form – outputs move as a pure function of t. Random access in time.
 * stateful    – outputs depend on history. `step` advances a fixed timestep, and the runtime replays from zero to seek.
 */
export type Temporal = 'static' | 'closed-form' | 'stateful';

export interface CookResult<O extends Outputs> {
  readonly outputs: OutputValues<O>;
  /** Required when `temporal` is `stateful`. */
  readonly simulation?: Simulation;
}

/**
 * Fixed-step simulation. The runtime calls `reset`, then `step(0)`, `step(1)` … up to the last step that starts at or
 * before the shutter opens, and submits the encoder. Seeking backwards replays from zero. Outputs read the current
 * state; inside the shutter they may extrapolate with their own velocities, but they must not step.
 *
 * After n steps the state belongs to time n × timestep, which is up to one timestep after the shutter opens. So
 * extrapolation runs from −timestep to +shutterSeconds.
 *
 * Several simulations advance together, ordered by the start time of their next step. On equal times a producer steps
 * before its consumers, which therefore read its state of the same step.
 *
 * Up to MAX_BATCHED_STEPS steps share one submission. `queue.writeBuffer` takes effect before all of them, so
 * uniforms that differ from step to step need a slot per step.
 */
export interface Simulation {
  /** Seconds. */
  readonly timestep: number;
  /** Must restore the exact initial state. */
  reset(): void;
  step(index: number, encoder: GPUCommandEncoder): void;
  /** Called once after the last step of an advance. The place for work that only rendering needs, such as a BVH. */
  present?(encoder: GPUCommandEncoder): void;
}
export const MAX_BATCHED_STEPS = 8;

export interface GeneratorDefinition<S extends ParamSchema = ParamSchema, I extends Inputs = Inputs, O extends Outputs = Outputs> {
  /** Dotted, stable id such as `mechanics.epicyclic-train`. */
  readonly id: string;
  /** Semver. Raise the major version when the same document would produce a different picture. */
  readonly version: string;
  readonly category:
    | 'geometry' | 'material' | 'texture' | 'field' | 'lighting' | 'environment' | 'particles'
    | 'simulation' | 'motion' | 'camera' | 'post' | 'mechanism' | 'composition' | (string & {});
  readonly title: string;
  readonly summary: string;
  /** Longer notes for people and agents: what it is good at, what breaks it. */
  readonly notes?: string;
  readonly tags?: readonly string[];
  readonly temporal: Temporal;
  readonly requires?: { readonly gpu?: boolean; readonly features?: readonly GPUFeatureName[] };
  /** Honest order-of-magnitude costs at default parameters. */
  readonly cost?: { readonly cookMs?: number; readonly triangles?: number; readonly instances?: number; readonly gpuBytes?: number };
  readonly params: S;
  readonly inputs: I;
  readonly outputs: O;
  /** Named parameter sets that are worth looking at. */
  readonly examples?: Readonly<Record<string, Partial<Record<keyof S, ParamValue>>>>;
  /** Must be deterministic for equal arguments. `live` parameters are only meaningful through `signals`. */
  cook(args: {
    readonly params: ParamValues<S>;
    readonly signals: { readonly [K in keyof S]: Signal<ParamValues<S>[K]> };
    readonly inputs: InputValues<I>;
    readonly context: CookContext;
  }): CookResult<O> | Promise<CookResult<O>>;
}

/** Loosely typed view used by registries and tools. */
export interface AnyGenerator extends Omit<GeneratorDefinition, 'cook'> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cook(args: any): CookResult<any> | Promise<CookResult<any>>;
}

const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

export function defineGenerator<const S extends ParamSchema, const I extends Inputs, const O extends Outputs>(definition: GeneratorDefinition<S, I, O>): GeneratorDefinition<S, I, O> {
  if (!ID.test(definition.id)) throw new TypeError(`generator id "${definition.id}" must be dotted lower-case, such as "mechanics.gear"`);
  if (!SEMVER.test(definition.version)) throw new TypeError(`generator ${definition.id}: version "${definition.version}" is not semver`);
  if (Object.keys(definition.outputs).length === 0) throw new TypeError(`generator ${definition.id} has no outputs`);
  return Object.freeze(definition);
}
