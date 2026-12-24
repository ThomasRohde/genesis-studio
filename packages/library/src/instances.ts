import type { InstanceSet, Material, Shape, Xform } from '@genesis/sdk';

export const UNIT_SPHERE: Shape = { kind: 'sphere' };

/** Instances that never move. */
export function fixed(name: string, shape: Shape, material: Material, placements: readonly Xform[]): InstanceSet {
  const data = new Float32Array(placements.length * 12);
  placements.forEach((x, i) => x.write(data, i * 12));
  return { name, shape, material, count: placements.length, dynamic: false, sample: (_t, out, o) => out.set(data, o) };
}

/** Instances whose placement is a pure function of time. */
export const moving = (name: string, shape: Shape, material: Material, count: number, at: (t: number, i: number) => Xform): InstanceSet => ({
  name, shape, material, count, dynamic: true,
  sample: (t, out, o) => { for (let i = 0; i < count; i++) at(t, i).write(out, o + i * 12); },
});
