import { describe, expect, it } from 'vitest';
import { leafBlade, stock, STOCK, STOCK_NAMES, stockMaterial } from '../src/index.ts';
import { beforeGrowth } from '../src/surface/natural.ts';
import { dressing, materialOf } from '../src/shapes/common.ts';
import { defaultsOf } from '@genesis/sdk';

describe('stock materials', () => {
  it('stand in the material list of every shape, and give the same material there', () => {
    for (const name of STOCK_NAMES) {
      expect(dressing.material.options).toContain(name);
      expect(materialOf({ ...defaultsOf(dressing), material: name }, 50)).toEqual(stockMaterial(name, { size: 50 }));
    }
  });
  it('are plausible: no surface returns more light than it gets', () => {
    for (const name of STOCK_NAMES) for (const x of STOCK[name]().baseColor) { expect(x, name).toBeGreaterThan(0); expect(x, name).toBeLessThanOrEqual(name === 'frosted glass' || name === 'water' ? 1 : 0.88); }
  });
  it('take another colour and another grain without another program', () => {
    const own = stock.oak(), blue = stock.oak({ color: [0.1, 0.2, 0.4], scale: 0.01, grain: 'y' });
    expect(blue.finish!.program).toBe(own.finish!.program);
    expect(blue.baseColor).toEqual([0.1, 0.2, 0.4]);
    expect(blue.finish!.a![0]).toBe(0.01); expect(blue.finish!.a![3]).toBe(1);
    expect(blue.finish!.b![2]).toBeGreaterThan(blue.finish!.b![0]); // the rings follow the colour
  });
  it('keep their real size on a body that is built small and then grows', async () => {
    const cloth = beforeGrowth(stock.linen({ scale: 1 }), 45); expect(cloth.finish!.a![0]).toBeCloseTo(1 / 45); expect(cloth.finish!.a![1]).toBe(stock.linen().finish!.a![1]);
    const leaf = beforeGrowth(stock.leaf({ length: 90 }), 45); expect(leaf.finish!.a![1]).toBeCloseTo(2);
    expect(beforeGrowth(stock.water(), 45)).toEqual(stock.water());
  });
  it('need few programs, because each program costs time when the scene starts', () => {
    expect(new Set(STOCK_NAMES.map((n) => STOCK[n]().finish?.program.id).filter(Boolean)).size).toBeLessThanOrEqual(9);
  });
  it('makes a leaf that looks up, from the stalk at the origin to the tip', () => {
    const { positions, normals } = leafBlade(60, 26, 0.2);
    let far = 0, up = 0;
    for (let i = 0; i < positions.length; i += 3) { far = Math.max(far, positions[i]); up += Number(normals[i + 1] > 0.3); }
    expect(far).toBeCloseTo(60, 3); expect(up).toBe(positions.length / 6) /* and its other half looks down */;
  });
});
