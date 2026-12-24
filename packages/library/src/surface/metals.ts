import type { Material, Vec3 } from '@genesis/sdk';
import { CIRCULAR, GENEVA, INLAY, MINERAL, PERLAGE, SNAIL } from './finishes.ts';

/** Reflectance at normal incidence, linear Rec.709 (docs/research/04, section B5). */
export const F0 = {
  steel: [0.669, 0.639, 0.598], brass: [0.91, 0.778, 0.423], bronze: [0.92, 0.7, 0.47],
  gold: [1, 0.773, 0.307], platinum: [0.765, 0.73, 0.676], roseGold: [0.96, 0.67, 0.5],
} as const satisfies Record<string, Vec3>;

const metal = (name: string, baseColor: Vec3, roughness: number, extra: Partial<Material> = {}): Material => ({ name, baseColor, metallic: 1, roughness, ...extra });

export const metals = {
  polishedSteel: metal('polished steel', F0.steel, 0.05),
  blackPolish: metal('black-polished steel', [0.55, 0.54, 0.53], 0.05),
  satinSteel: metal('satin steel', F0.steel, 0.24, { anisotropy: 0.75 }),
  darkSteel: metal('dark steel', [0.16, 0.165, 0.175], 0.26, { anisotropy: 0.4 }),
  gold: metal('gold', F0.gold, 0.14),
  turned: (name: string, f0: Vec3, roughness: number, x = 0, z = 0): Material => metal(name, f0, roughness, { anisotropy: 0.82, finish: { program: CIRCULAR, a: [x, z, roughness, 0.09] } }),
  snailed: (name: string, f0: Vec3, roughness = 0.27, arcs = 28): Material => metal(name, f0, roughness, { anisotropy: 0.85, finish: { program: SNAIL, a: [arcs, 0.21, roughness, 0.08] } }),
  perlage: (name: string, f0: Vec3, diameter: number, spacing: number, roughness = 0.28): Material => metal(name, f0, roughness, { anisotropy: 0.88, finish: { program: PERLAGE, a: [diameter, spacing, roughness, 0.09] } }),
  geneva: (name: string, f0: Vec3, width: number, direction = 0, roughness = 0.24): Material => metal(name, f0, roughness, { anisotropy: 0.85, finish: { program: GENEVA, a: [width, direction, roughness, 0.07] } }),
  /** Oxide grown by heat. Colour comes from interference, so it shifts with the angle of view. */
  bluedSteel: metal('blued steel', [0.42, 0.40, 0.38], 0.12, { filmThickness: 69, filmIor: 2.2 }),
  inlaidBall: metal('inlaid steel ball', F0.steel, 0.045, { finish: { program: INLAY, a: [0, 1, 0, 0.11], b: [1, 0.7, 0.26, 0.35] } }),
  ruby: { name: 'ruby', baseColor: [1, 1, 1], metallic: 0, roughness: 0.02, ior: 1.77, transmission: 1, absorption: [0.09, 1.5, 1.05] } satisfies Material,
  rubyBall: { name: 'ruby ball', baseColor: [1, 1, 1], metallic: 0, roughness: 0.01, ior: 1.77, transmission: 1, absorption: [0.012, 0.24, 0.17] } satisfies Material,
  sapphire: { name: 'sapphire', baseColor: [1, 1, 1], metallic: 0, roughness: 0, ior: 1.77, transmission: 1, absorption: [0.0015, 0.0008, 0.0006] } satisfies Material,
  graphite: { name: 'graphite', baseColor: [0.0078, 0.008, 0.0086], metallic: 0, roughness: 0.42, ior: 1.3, finish: { program: MINERAL, a: [0.045, 0.25, 0, 0] } } satisfies Material,
};
