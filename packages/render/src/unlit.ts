import { GenesisError, type Material } from '@genesis/sdk';

/** True for a material that only shows its emission. Refuses what cannot go together with that. */
export function unlitOf(m: Material): boolean {
  if (m.unlit && (m.transmission ?? 0) > 0) throw new GenesisError({ severity: 'error', code: 'material.unlit', message: `material "${m.name}" is unlit and transmissive`, hint: 'a path ends at an unlit surface, so nothing shows behind it. Leave one of them out' });
  return m.unlit === true;
}
