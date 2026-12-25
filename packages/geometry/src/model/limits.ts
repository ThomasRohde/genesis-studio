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
  /** Images of one model, and the longest side that one may have in the file. */
  images: 128, imageSide: 8192,
  /** Longest side at which an image is shown. */
  imageShown: 2048,
  /** How many times smaller than the picture in the file it may be shown, on each side. More would be one long step for the graphics card. */
  imageShrink: 64,
  /** Time for making large PNG images smaller, in milliseconds. */
  shrinkMs: 60_000,
  /** All images of a model as they lie in its file. A repository on GitHub takes no file of 100 MB. */
  imageBytes: 48 << 20,
  /** All images of a model on the graphics card, which other programs use too. */
  texels: 256 << 20,
} as const;

export const modelError = (code: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code, message, ...(hint ? { hint } : {}) });
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const tooMany = (triangles: number): GenesisError =>
  modelError('model.size', `the model has ${triangles >= 1e6 ? `${(triangles / 1e6).toFixed(1)} million` : triangles.toLocaleString('en-US')} triangles, and the studio takes up to ${MODEL_LIMITS.triangles.toLocaleString('en-US')}`, 'reduce it in the program that it comes from (Blender calls this Decimate), then bring it in again');
export const damaged = (what: string): GenesisError => modelError('model.damaged', `the file is damaged: ${what}`, 'export it again from the program that it comes from');
/** Names come from a stranger and end up in the window, in scenes and in logs. */
export const plainName = (x: unknown, or: string): string => (typeof x === 'string' ? x.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').trim().slice(0, 60) : '') || or;
