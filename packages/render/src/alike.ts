import type { InstanceSet, Shape } from '@genesis/sdk';

/** Plain values with the same content. Images count as the same when their keys are. */
function sameValues(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  if (typeof x['key'] === 'string' && x['bytes'] !== undefined) return x['key'] === y['key'] && x['width'] === y['width'] && x['height'] === y['height'];
  const names = Object.keys(x);
  return names.length === Object.keys(y).length && names.every((n) => n in y && sameValues(x[n], y[n]));
}
/** A traced shape owns buffers on the card, so only the very same one will do. */
const sameShape = (a: Shape, b: Shape): boolean => a === b || (a.kind === 'mesh' && b.kind === 'mesh' ? a.key === b.key && a.uvs === b.uvs : a.kind === b.kind && a.kind !== 'traced' && sameValues(a, b));

/**
 * Two sets that give the same picture. A generator that is cooked again, because one of its lamps moves, makes its floor
 * and its flags again too. Whoever has prepared the old ones may keep them. What moves by itself has to be the same object.
 */
export function sameSet(a: InstanceSet, b: InstanceSet): boolean {
  if (a === b) return true;
  if (a.dynamic || b.dynamic || a.count !== b.count || a.name !== b.name || !sameShape(a.shape, b.shape) || !sameValues(a.material, b.material)) return false;
  const x = new Float32Array(a.count * 12), y = new Float32Array(b.count * 12);
  a.sample(0, x, 0); b.sample(0, y, 0);
  return x.every((v, i) => v === y[i]);
}
