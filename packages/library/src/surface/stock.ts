import type { Material, Vec3 } from '@genesis/sdk';
import { GLAZE, GRANITE, LEAF, MARBLE, PAPER, ROUGH, WAX, WEAVE, WOOD } from './natural.ts';

/** What every stock material understands. */
export interface StockOptions {
  /** Units of the object for one millimetre of real size. 1 fits scenes with `metresPerUnit` 0.001, and 0.01 those that count in decimetres. Larger is coarser. */
  readonly scale?: number;
  /** Main colour, linear RGB. Without it the material has its own. */
  readonly color?: Vec3;
}
export interface WoodOptions extends StockOptions { /** Direction of the grain in the object. Default x. */ readonly grain?: 'x' | 'y' | 'z'; /** 0 raw to 1 varnished. */ readonly polish?: number }

const wood = (name: string, light: Vec3, dark: Vec3, ring: number, contrast: number, pores: number) => ({ scale = 1, color = light, grain = 'x', polish = 0.35 }: WoodOptions = {}): Material => ({
  name, baseColor: color, metallic: 0, roughness: 0.62 - 0.25 * polish, anisotropy: 0.25, ior: 1.5, ...(polish > 0.6 ? { coat: (polish - 0.6) * 2.5, coatRoughness: 0.12 } : {}),
  finish: { program: WOOD, a: [scale, ring, contrast, 'xyz'.indexOf(grain)], b: [...(color === light ? dark : (color.map((x, i) => (x * dark[i]) / light[i]) as unknown as Vec3)), pores] },
});
const sheet = (name: string, base: Vec3, relief: number, flecks: number, cloud: number, fleck: Vec3) => ({ scale = 1, color = base }: StockOptions = {}): Material => ({
  name, baseColor: color, metallic: 0, roughness: 0.92, ior: 1.4, finish: { program: PAPER, a: [scale, relief, flecks, cloud], b: [...fleck, 0] },
});
const cloth = (name: string, warp: Vec3, weft: Vec3, thread: number, twill: boolean, uneven: number) => ({ scale = 1, color, thread: t = thread }: StockOptions & { /** Width of a thread in millimetres. */ readonly thread?: number } = {}): Material => ({
  name, baseColor: color ?? warp, metallic: 0, roughness: 0.9, ior: 1.35, finish: { program: WEAVE, a: [scale, t, Number(twill), uneven], b: [...(color ? (color.map((x) => x * 0.86) as unknown as Vec3) : weft), 0] },
});
const rough = (name: string, base: Vec3, other: Vec3, size: number, relief: number, layers: number, grit: number, roughness = 0.88) => ({ scale = 1, color = base }: StockOptions = {}): Material => ({
  name, baseColor: color, metallic: 0, roughness, ior: 1.45, finish: { program: ROUGH, a: [scale, size, relief, layers], b: [...(color === base ? other : (color.map((x, i) => (x * other[i]) / base[i]) as unknown as Vec3)), grit] },
});
const clear = (name: string, ior: number, tint: Vec3, roughness: number) => ({ size = 50, color = tint }: { /** Thickness in units at which the colour is reached. */ readonly size?: number; readonly color?: Vec3 } = {}): Material => ({
  name, baseColor: [1, 1, 1], metallic: 0, roughness, ior, transmission: 1, absorption: color.map((x) => -Math.log(Math.min(1, Math.max(x, 0.004))) / size) as unknown as Vec3,
});

/**
 * Ready materials of a home and of nature. Each is a function that gives a `Material`: `stock.oak()`, `stock.linen({ color: [0.1, 0.2, 0.4] })`.
 * Real sizes stand in millimetres, so say in `scale` how many units of your object make one.
 */
export const stock = {
  oak: wood('oak', [0.50, 0.315, 0.165], [0.235, 0.115, 0.045], 3.6, 0.8, 0.9),
  walnut: wood('walnut', [0.185, 0.095, 0.048], [0.052, 0.024, 0.012], 4.4, 0.85, 0.7),
  pine: wood('pine', [0.68, 0.46, 0.235], [0.43, 0.205, 0.068], 6.5, 0.8, 0.05),
  paper: sheet('paper', [0.84, 0.82, 0.77], 1, 0, 0.05, [0.5, 0.45, 0.4]),
  card: sheet('card', [0.44, 0.285, 0.155], 1.3, 1, 0.12, [0.16, 0.085, 0.04]),
  linen: cloth('linen', [0.62, 0.55, 0.44], [0.56, 0.485, 0.375], 0.75, false, 1),
  cotton: cloth('cotton', [0.80, 0.79, 0.76], [0.80, 0.79, 0.76], 0.45, false, 0.45),
  denim: cloth('denim', [0.035, 0.065, 0.155], [0.42, 0.44, 0.47], 0.7, true, 0.8),
  marble: ({ scale = 1, color = [0.83, 0.82, 0.80], veins = [0.20, 0.205, 0.22] }: StockOptions & { readonly veins?: Vec3 } = {}): Material => ({ name: 'marble', baseColor: color, metallic: 0, roughness: 0.4, coat: 0.8, coatRoughness: 0.06, finish: { program: MARBLE, a: [scale, 44, 1.25, 1.1], b: [...veins, 0] } }),
  granite: ({ scale = 1, color = [0.46, 0.42, 0.39] }: StockOptions = {}): Material => ({ name: 'granite', baseColor: color, metallic: 0, roughness: 0.4, coat: 0.7, coatRoughness: 0.08, finish: { program: GRANITE, a: [scale, 1.9, 0.2, 0], b: [0.27, 0.185, 0.155, 0] } }),
  sandstone: rough('sandstone', [0.60, 0.40, 0.225], [0.34, 0.165, 0.08], 26, 0.5, 0.8, 0.8),
  slate: rough('slate', [0.082, 0.09, 0.10], [0.042, 0.046, 0.056], 22, 0.75, 0.35, 0.3, 0.55),
  concrete: rough('concrete', [0.40, 0.39, 0.37], [0.255, 0.25, 0.24], 38, 0.16, 0, 0.6),
  plaster: rough('plaster', [0.80, 0.775, 0.73], [0.765, 0.735, 0.685], 48, 0.13, 0, 0.1, 0.92),
  terracotta: rough('terracotta', [0.50, 0.185, 0.085], [0.36, 0.115, 0.05], 26, 0.13, 0.15, 0.5),
  ceramic: ({ scale = 1, color = [0.60, 0.585, 0.53], specks = 1 }: StockOptions & { /** 0 to 1. */ readonly specks?: number } = {}): Material => ({ name: 'ceramic', baseColor: color, metallic: 0, roughness: 0.5, coat: 1, coatRoughness: 0.09, finish: { program: GLAZE, a: [scale, specks, 1, 0.35], b: [0.12, 0.065, 0.035, 0] } }),
  /** For a leaf that lies in the xz plane with its stalk at the origin and its tip at +x. `length` is in units. `autumn` turns it from green to its last colour. */
  leaf: ({ scale = 1, color = [0.075, 0.165, 0.028], length = 60, autumn = 0, fallen = [0.52, 0.13, 0.022] }: StockOptions & { readonly length?: number; readonly autumn?: number; readonly fallen?: Vec3 } = {}): Material => ({ name: 'leaf', baseColor: color, metallic: 0, roughness: 0.42, ior: 1.45, finish: { program: LEAF, a: [scale, length, 8, autumn], b: [...fallen, 0] } }),
  /** `flame` lights the wax from within: the height of the flame's foot, how far the glow reaches down and how strong it is, all in the units of the object. */
  wax: ({ scale = 1, color = [0.80, 0.70, 0.52], flame }: StockOptions & { readonly flame?: { readonly y: number; readonly reach: number; readonly glow: number } } = {}): Material => ({ name: 'wax', baseColor: color, metallic: 0, roughness: 0.42, ior: 1.44, coat: 0.35, coatRoughness: 0.28, finish: { program: WAX, a: [scale, flame?.y ?? 0, flame?.reach ?? 1, flame?.glow ?? 0], b: [color[0], color[1] * 0.5, color[2] * 0.16, 0] } }),
  frostedGlass: clear('frosted glass', 1.5, [0.93, 0.97, 0.96], 0.42),
  /** Still and clean. Give a glass of water a surface of its own a hair wider than the inside of the glass. */
  water: clear('water', 1.333, [0.90, 0.965, 0.98], 0),
} as const;

/** The names in the order in which people look for them, for lists. The key is what a person reads. */
export const STOCK = {
  oak: stock.oak, walnut: stock.walnut, pine: stock.pine, paper: stock.paper, card: stock.card, linen: stock.linen, cotton: stock.cotton, denim: stock.denim,
  marble: stock.marble, granite: stock.granite, sandstone: stock.sandstone, slate: stock.slate, concrete: stock.concrete, plaster: stock.plaster, terracotta: stock.terracotta, ceramic: stock.ceramic,
  leaf: stock.leaf, wax: stock.wax, 'frosted glass': stock.frostedGlass, water: stock.water,
} as const;
export type StockName = keyof typeof STOCK;
export const STOCK_NAMES = Object.keys(STOCK) as unknown as readonly [StockName, ...StockName[]];
/** `size` is the thickness of the body in units, for the clear ones. A leaf takes it as its length. */
export const stockMaterial = (name: StockName, o: { readonly scale?: number; readonly color?: Vec3; readonly size?: number } = {}): Material =>
  (STOCK[name] as (o: object) => Material)({ ...(o.scale === undefined ? {} : { scale: o.scale }), ...(o.color === undefined ? {} : { color: o.color }), ...(o.size === undefined ? {} : { size: o.size, length: o.size }) });
