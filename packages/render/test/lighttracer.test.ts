import { describe, expect, it } from 'vitest';
import type { BeamLight, Material } from '@genesis/sdk';
import { packBeams, regionGrid } from '../src/lighttracer.ts';
import { BEAM_FLOATS, lightTracerWgsl, MAX_PHOTONS, MAX_SPLATS, SPLAT_LIMIT, SPLAT_UNIT } from '../src/lighttracer.wgsl.ts';
import { opticOf } from '../src/pathtracer.ts';
import { DEFAULT_ENVIRONMENT, pathTracerWgsl } from '../src/pathtracer.wgsl.ts';
import { unlitOf } from '../src/unlit.ts';

const beam = (m: Partial<BeamLight> = {}): BeamLight => ({ name: 'b', shape: 'rect', position: [0, 1, 0], target: [0, 0, 0], size: [2, 3], irradiance: [1, 1, 1], ...m });
describe('light tracer', () => {
  it('cannot overflow: every photon of a pass in one place still fits the ten bits of carry', () => {
    expect((MAX_PHOTONS * MAX_SPLATS * (SPLAT_LIMIT / SPLAT_UNIT + 1)) / 2 ** 32).toBeLessThan(1023);
  });
  it('deals photons out by power and keeps the power', () => {
    const f = packBeams([beam(), beam({ irradiance: [3, 3, 3] })]);
    expect([...f.slice(16, 21)]).toEqual([6, 6, 6, 0.25, 0.25]);
    expect(f[BEAM_FLOATS + 19]).toBeCloseTo(1, 6);
    expect(packBeams([beam({ shape: 'disc', size: [2, 2] })])[16]).toBeCloseTo(Math.PI, 5);
  });
  it.each([[{ spread: 61 }, 'spread'], [{ falloff: 2 }, 'falloff'], [{ irradiance: [1, -1, 0] as const }, 'irradiance'], [{ size: [0, 1] as const }, 'size'], [{ pulses: { speed: 1, spacing: 1, length: 2 } }, 'pulses']])('refuses %j', (m, word) => {
    expect(() => packBeams([beam(m)])).toThrow(word);
  });
  it('leaves out lamps that are off, but still checks them', () => {
    const off = beam({ irradiance: [0, 0, 0] });
    expect(packBeams([off])).toHaveLength(0);
    expect(packBeams([off, beam()])).toEqual(packBeams([beam()]));
  });
  it('covers the region with cubes', () => {
    const { cell, dims } = regionGrid({ min: [0, 0, 0], max: [400, 100, 200] }, 1e5);
    expect(dims[0] * dims[1] * dims[2]).toBeLessThanOrEqual(1e5);
    [400, 100, 200].forEach((x, i) => { expect(dims[i] * cell).toBeGreaterThanOrEqual(x - 1e-3); });
  });
  const glass = (m: Partial<Material>): Material => ({ name: 'g', baseColor: [1, 1, 1], metallic: 0, roughness: 0, transmission: 1, ...m });
  it('packs what a material does to wavelengths into one number', () => {
    expect([opticOf(glass({})), opticOf(glass({ dispersion: 30 })), opticOf(glass({ thin: true })), opticOf(glass({ thin: true, grating: 600 })), opticOf(glass({ dispersion: 30, transmission: 0 }))]).toEqual([0, 30, -1, -601, 0]);
    for (const m of [{ dispersion: 2 }, { grating: 600 }, { thin: true, grating: 5 }, { thin: true, dispersion: 30 }]) expect(() => opticOf(glass(m))).toThrow();
  });
});
describe('unlit materials', () => {
  const m = (x: Partial<Material>): Material => ({ name: 'cloud', baseColor: [0, 0, 0], metallic: 0, roughness: 1, ...x });
  it('are off unless asked for, and refuse to be glass', () => {
    expect([unlitOf(m({})), unlitOf(m({ unlit: false })), unlitOf(m({ unlit: true }))]).toEqual([false, false, true]);
    expect(() => unlitOf(m({ unlit: true, transmission: 1 }))).toThrow(/unlit and transmissive/);
  });
  it('change the kernels only when a scene has one', () => {
    const flag = '(it.flags & 16u)', path = (unlit: boolean): string => pathTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, { unlit }), light = (unlit: boolean): string => lightTracerWgsl([], DEFAULT_ENVIRONMENT, [], [], undefined, false, unlit);
    expect([path(true), light(true)].map((k) => k.includes(flag))).toEqual([true, true]);
    expect([path(false), light(false)].map((k) => k.includes(flag))).toEqual([false, false]);
  });
});
