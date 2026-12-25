import { p, xform, type Material, type ParamSchema, type ParamValues, type Signal, type Vec3, type Xform } from '@genesis/sdk';
import { F0, metals } from '../surface/metals.ts';
import { STOCK_NAMES, stockMaterial } from '../surface/stock.ts';

/** What every plain shape has beside its own measures: a place, three angles and a material. */
export const placing = {
  x: p.float(0, { min: -2000, max: 2000, group: 'Place', live: true, locked: true, description: 'Of the middle.' }),
  y: p.float(0, { min: -2000, max: 2000, group: 'Place', live: true, locked: true, description: 'Of the underside before it is tilted. 0 stands on the floor.' }),
  z: p.float(0, { min: -2000, max: 2000, group: 'Place', live: true, locked: true, description: 'Of the middle. The usual camera stands on the +z side.' }),
  turn: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place', live: true, description: 'About the upright axis.' }),
  tilt: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place', live: true, description: 'About the axis from left to right. The top leans towards +z.' }),
  roll: p.float(0, { min: -360, max: 360, unit: '°', group: 'Place', live: true, description: 'About the axis from back to front, counter-clockwise from the front.' }),
};
type Placing = { readonly [K in keyof typeof placing]: Signal<number> };
const DEG = Math.PI / 180;
/** Brings a body that stands on the origin and is `height` tall to its place. It turns about its own middle. */
export const place = (s: Placing, height: number) => (t: number): Xform =>
  xform().translate(s.x(t), s.y(t) + height / 2, s.z(t)).rotateY(s.turn(t) * DEG).rotateX(s.tilt(t) * DEG).rotateZ(s.roll(t) * DEG).translate(0, -height / 2, 0);

const KINDS = ['paint', 'lacquer', 'metal', 'polished steel', 'satin steel', 'dark steel', 'blued steel', 'gold', 'brass', 'bronze', 'glass', 'ruby', 'sapphire', 'porcelain', 'graphite', 'glow', ...STOCK_NAMES] as const;
export const dressing = {
  material: p.choice('paint', KINDS, { group: 'Material', description: 'paint, lacquer, metal, glass and glow take the colour. The others have their own. To give oak, linen or ceramic another colour or a coarser grain, connect a node material.stock to the input material.' }),
  color: p.color([0.62, 0.13, 0.06], { group: 'Material', description: 'Linear light, not sRGB.' }),
  roughness: p.float(0.4, { min: 0, max: 1, group: 'Material', description: 'Of paint and metal. 0 is a mirror.' }),
  glow: p.float(4, { min: 0, max: 100, group: 'Material', description: 'Brightness of the material glow. It is seen, also in mirrors, but it lights other things only weakly and with noise. Use a light for that.' }),
} satisfies ParamSchema;

const metal = (name: string, baseColor: Vec3, roughness: number): Material => ({ name, baseColor, metallic: 1, roughness });
/** Clear bodies take their depth of colour from `size`, so that a small and a large stone look alike. */
export function materialOf(q: ParamValues<typeof dressing>, size: number): Material {
  const c = q.color.map((x) => Math.min(1, Math.max(0, x))) as unknown as Vec3;
  const stone = (m: Material): Material => ({ ...m, absorption: m.absorption!.map((a) => (a * 27) / size) as unknown as Vec3 }); // the stock stones are balls 27 units wide
  switch (q.material) {
    case 'paint': return { name: 'paint', baseColor: c, metallic: 0, roughness: q.roughness };
    case 'lacquer': return { name: 'lacquer', baseColor: c, metallic: 0, roughness: 0.45, coat: 1, coatRoughness: 0.03 };
    case 'metal': return metal('metal', c, q.roughness);
    case 'polished steel': return metals.polishedSteel;
    case 'satin steel': return metals.satinSteel;
    case 'dark steel': return metals.darkSteel;
    case 'blued steel': return metals.bluedSteel;
    case 'gold': return metals.gold;
    case 'brass': return metal('brass', F0.brass, 0.16);
    case 'bronze': return metal('bronze', F0.bronze, 0.2);
    case 'glass': return { name: 'glass', baseColor: [1, 1, 1], metallic: 0, roughness: 0, ior: 1.5, transmission: 1, absorption: c.map((x) => -Math.log(Math.max(x, 0.004)) / size) as unknown as Vec3 };
    case 'ruby': return stone(metals.rubyBall);
    case 'sapphire': return stone(metals.sapphire);
    case 'porcelain': return { name: 'porcelain', baseColor: [0.72, 0.7, 0.66], metallic: 0, roughness: 0.35, coat: 1, coatRoughness: 0.03 };
    case 'graphite': return metals.graphite;
    case 'glow': return { name: 'glow', baseColor: [0, 0, 0], metallic: 0, roughness: 1, emission: c.map((x) => x * q.glow) as unknown as Vec3 };
    default: return stockMaterial(q.material, { size });
  }
}
