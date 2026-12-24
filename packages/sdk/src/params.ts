import type { Diagnostic } from './diagnostics.ts';
import type { Random } from './random.ts';

/**
 * One parameter definition yields the TypeScript type, runtime validation, JSON Schema for agents,
 * inspector controls for people, and the range the variation explorer may roam.
 */
interface Common<T> {
  readonly default: T;
  readonly label?: string;
  readonly description?: string;
  readonly group?: string;
  /**
   * `live` parameters are read as signals while sampling time, so animating them never re-cooks the node.
   * Everything else changes the cooked result.
   */
  readonly live?: boolean;
  /** Excluded from the variation explorer. */
  readonly locked?: boolean;
}
export interface NumberParam extends Common<number> {
  readonly type: 'float' | 'int';
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly unit?: string;
  readonly scale?: 'linear' | 'log';
}
export interface BoolParam extends Common<boolean> { readonly type: 'bool' }
export interface EnumParam<V extends string = string> extends Common<V> { readonly type: 'enum'; readonly options: readonly V[] }
export interface ColorParam extends Common<readonly [number, number, number]> { readonly type: 'color' }
export interface Vec3Param extends Common<readonly [number, number, number]> { readonly type: 'vec3'; readonly min: number; readonly max: number }
export interface TextParam extends Common<string> { readonly type: 'text' }
export type ParamDef = NumberParam | BoolParam | EnumParam | ColorParam | Vec3Param | TextParam;
export type ParamSchema = Readonly<Record<string, ParamDef>>;

type Widen<T> = T extends readonly [number, number, number] ? readonly [number, number, number] : T;
export type ParamValues<S extends ParamSchema> = { readonly [K in keyof S]: S[K] extends EnumParam<infer V> ? V : Widen<S[K]['default']> };
export type ParamValue = number | boolean | string | readonly [number, number, number];

type Opt<T extends ParamDef> = Partial<Omit<T, 'type' | 'default'>>;
type NumOpt = Opt<NumberParam> & { min: number; max: number };

export const p = {
  float: (value: number, o: NumOpt): NumberParam => ({ type: 'float', default: value, ...o }),
  int: (value: number, o: NumOpt): NumberParam => ({ type: 'int', default: value, step: 1, ...o }),
  bool: (value: boolean, o: Opt<BoolParam> = {}): BoolParam => ({ type: 'bool', default: value, ...o }),
  choice: <const V extends string>(value: NoInfer<V>, options: readonly V[], o: Omit<Opt<EnumParam<V>>, 'options'> = {}): EnumParam<V> => ({
    type: 'enum', default: value, options, ...o,
  }),
  /** Linear-light RGB. */
  color: (value: readonly [number, number, number], o: Opt<ColorParam> = {}): ColorParam => ({ type: 'color', default: value, ...o }),
  vec3: (value: readonly [number, number, number], o: Opt<Vec3Param> & { min: number; max: number }): Vec3Param => ({ type: 'vec3', default: value, ...o }),
  text: (value: string, o: Opt<TextParam> = {}): TextParam => ({ type: 'text', default: value, ...o }),
};

export function defaultsOf<S extends ParamSchema>(schema: S): ParamValues<S> {
  return Object.fromEntries(Object.entries(schema).map(([k, d]) => [k, d.default])) as ParamValues<S>;
}

const isTriple = (v: unknown): v is readonly [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

function checkOne(def: ParamDef, value: unknown, path: string): Diagnostic | undefined {
  const bad = (code: string, message: string, hint?: string): Diagnostic => ({ severity: 'error', code, message, path, ...(hint ? { hint } : {}) });
  switch (def.type) {
    case 'float':
    case 'int':
      if (typeof value !== 'number' || !Number.isFinite(value)) return bad('param.type', `expected a finite number, got ${JSON.stringify(value)}`);
      if (def.type === 'int' && !Number.isInteger(value)) return bad('param.type', `expected an integer, got ${value}`);
      if (value < def.min || value > def.max) return bad('param.out-of-range', `${value} is outside [${def.min}, ${def.max}]`);
      return undefined;
    case 'bool':
      return typeof value === 'boolean' ? undefined : bad('param.type', `expected true or false, got ${JSON.stringify(value)}`);
    case 'enum':
      return typeof value === 'string' && def.options.includes(value) ? undefined : bad('param.option', `${JSON.stringify(value)} is not an option`, `use one of ${def.options.join(', ')}`);
    case 'color':
      return isTriple(value) && value.every((x) => x >= 0) ? undefined : bad('param.type', 'expected three non-negative linear RGB numbers');
    case 'vec3':
      if (!isTriple(value)) return bad('param.type', 'expected three finite numbers');
      return value.every((x) => x >= def.min && x <= def.max) ? undefined : bad('param.out-of-range', `each component must be in [${def.min}, ${def.max}]`);
    case 'text':
      return typeof value === 'string' ? undefined : bad('param.type', 'expected text');
  }
}

/** Fills defaults and reports unknown, mistyped and out-of-range values. Never clamps silently. */
export function resolveParams<S extends ParamSchema>(schema: S, given: Readonly<Record<string, unknown>>, path = 'params'): { values: ParamValues<S>; diagnostics: Diagnostic[] } {
  const values: Record<string, unknown> = {};
  const diagnostics: Diagnostic[] = [];
  for (const [key, def] of Object.entries(schema)) {
    if (!(key in given)) { values[key] = def.default; continue; }
    const problem = checkOne(def, given[key], `${path}.${key}`);
    if (problem) { diagnostics.push(problem); values[key] = def.default; } else values[key] = given[key];
  }
  for (const key of Object.keys(given)) {
    if (!(key in schema)) diagnostics.push({ severity: 'error', code: 'param.unknown', message: `unknown parameter "${key}"`, path: `${path}.${key}`, hint: `known: ${Object.keys(schema).join(', ')}` });
  }
  return { values: values as ParamValues<S>, diagnostics };
}

export function toJsonSchema(schema: ParamSchema): Record<string, unknown> {
  const triple = (extra: object) => ({ type: 'array', items: { type: 'number', ...extra }, minItems: 3, maxItems: 3 });
  const one = (d: ParamDef): Record<string, unknown> => {
    const base = { default: d.default, ...(d.label ? { title: d.label } : {}), ...(d.description ? { description: d.description } : {}), ...(d.live ? { 'x-live': true } : {}) };
    switch (d.type) {
      case 'float': case 'int':
        return { type: d.type === 'int' ? 'integer' : 'number', minimum: d.min, maximum: d.max, ...(d.unit ? { 'x-unit': d.unit } : {}), ...base };
      case 'bool': return { type: 'boolean', ...base };
      case 'enum': return { type: 'string', enum: d.options, ...base };
      case 'color': return { ...triple({ minimum: 0 }), 'x-color': 'linear-rgb', ...base };
      case 'vec3': return { ...triple({ minimum: d.min, maximum: d.max }), ...base };
      case 'text': return { type: 'string', ...base };
    }
  };
  return { type: 'object', additionalProperties: false, properties: Object.fromEntries(Object.entries(schema).map(([k, d]) => [k, one(d)])) };
}

/** Moves unlocked parameters by up to `amount` (0..1) of their range. Text is never varied. */
export function varyParams<S extends ParamSchema>(schema: S, current: ParamValues<S>, random: Random, amount: number): ParamValues<S> {
  const out: Record<string, unknown> = {};
  for (const [key, def] of Object.entries(schema)) {
    const value = current[key as keyof S] as ParamValue;
    const r = random.stream(key);
    if (def.locked) { out[key] = value; continue; }
    switch (def.type) {
      case 'float': case 'int': {
        const log = def.scale === 'log' && def.min > 0;
        const f = log ? Math.log : (x: number) => x;
        const g = log ? Math.exp : (x: number) => x;
        const moved = g(f(value as number) + (r.next() * 2 - 1) * amount * (f(def.max) - f(def.min)));
        const limited = Math.min(def.max, Math.max(def.min, moved));
        out[key] = def.type === 'int' ? Math.round(limited) : limited;
        break;
      }
      case 'bool': out[key] = r.next() < amount * 0.5 ? !value : value; break;
      case 'enum': out[key] = r.next() < amount ? r.pick(def.options) : value; break;
      case 'color': out[key] = (value as readonly number[]).map((c) => Math.max(0, c + (r.next() * 2 - 1) * amount * 0.5)); break;
      case 'vec3': out[key] = (value as readonly number[]).map((c) => Math.min(def.max, Math.max(def.min, c + (r.next() * 2 - 1) * amount * (def.max - def.min)))); break;
      default: out[key] = value;
    }
  }
  return out as ParamValues<S>;
}
