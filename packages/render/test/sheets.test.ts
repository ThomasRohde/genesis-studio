import { describe, expect, it } from 'vitest';
import type { Material } from '@genesis/sdk';
import { sheetOf } from '../src/pathtracer.ts';
import { DEFAULT_ENVIRONMENT, edgesWgsl, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';

const cloth = (more: Partial<Material>): Material => ({ name: 'cloth', baseColor: [0.8, 0.8, 0.8], metallic: 0, roughness: 0.9, ...more });
describe('thin sheets', () => {
  it('asks for them only where a material has them', () => {
    expect(sheetOf(cloth({}))).toBe(0);
    expect(sheetOf(cloth({ translucency: 0.5 }))).toBe(1024);
    expect(sheetOf(cloth({ translucency: 0.5, openness: 0.1 }))).toBe(1536);
  });
  it('refuses what cannot be', () => {
    expect(() => sheetOf(cloth({ translucency: 1.2 }))).toThrow(/translucency/);
    expect(() => sheetOf(cloth({ openness: 0.2, transmission: 1 }))).toThrow(/clear/);
  });
  it('leaves the kernels of other scenes alone', () => {
    for (const live of [false, true]) {
      expect(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { live })).not.toMatch(/sheet_|sheer|gone/);
      expect(pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { live, sheets: true })).toMatch(/fn sheet_through[\s\S]*let sheer/);
    }
    expect(edgesWgsl([], DEFAULT_ENVIRONMENT)).not.toMatch(/512u/);
    expect(edgesWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { sheets: true })).toMatch(/512u/);
  });
});
