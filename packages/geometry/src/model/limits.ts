import { GenesisError } from '@genesis/sdk';

/** What a model file may hold. The path tracer sorts half a million triangles in about two seconds, and the window stands still that long. */
export const MODEL_LIMITS = {
  /** Bytes of all files of one import together. */
  bytes: 256 << 20,
  triangles: 500_000,
  /** Three corners for each triangle at most, because corners that nothing uses are left out. */
  vertices: 1_500_000,
  /** Different materials. Each one is a draw call of its own. */
  parts: 128,
  /** Objects in a glTF tree. */
  nodes: 100_000,
} as const;

export const modelError = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const tooMany = (triangles: number): GenesisError =>
  modelError('model.size', `the model has ${triangles >= 1e6 ? `${(triangles / 1e6).toFixed(1)} million` : triangles.toLocaleString('en-US')} triangles, and the studio takes up to ${MODEL_LIMITS.triangles.toLocaleString('en-US')}`, 'reduce it in the program that it comes from (Blender calls this Decimate), then bring it in again');
export const damaged = (what: string): GenesisError => modelError('model.damaged', `the file is damaged: ${what}`, 'export it again from the program that it comes from');
/** Names come from a stranger and end up in the window, in scenes and in logs. */
export const plainName = (x: unknown, or: string): string => (typeof x === 'string' ? x.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, 60) : '') || or;
