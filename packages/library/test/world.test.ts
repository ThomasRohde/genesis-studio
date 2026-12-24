import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { defineScene, ref, type InstanceSet } from '@genesis/sdk';
import { createLibrary } from '../src/index.ts';
import { DAY, eruption, ERUPTION, filling, flash, LAVA_SPEED, night, pressure, raining, STRIKES, sunColour, sunDirection, wetness } from '../src/world/day.ts';
import { LEVELS, packMarks, summits } from '../src/world/island.ts';
import { throwBombs } from '../src/world/bombs.ts';
import { drain, growLand, NEVER, route, type LandOptions } from '../src/world/land.ts';

const options: LandOptions = { seed: 7, cells: 384, radius: 100, peak: 40, crater: 4.6, coast: 62, seaDepth: 15, flows: [-160, -12], wedge: 86 };
const land = growLand(options);

describe('water runs downhill', () => {
  it('drains every cell to the sea, and no area is lost', () => {
    const n = 64, h = new Float32Array(n * n), mask = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const d = Math.hypot(i - 32, j - 32); mask[j * n + i] = d < 25 ? 1 : 0; h[j * n + i] = d < 25 ? 10 + Math.sin(i * 0.7) * 3 + Math.cos(j * 0.9) * 3 : -1; }
    const r = route(h, n, mask), area = drain(n, r); let sea = 0;
    expect(r.order.length).toBe(mask.reduce((a, b) => a + b, 0));
    for (const i of r.order) { const j = r.receiver[i]; expect(j).toBeGreaterThanOrEqual(0); expect(r.filled[j]).toBeLessThan(r.filled[i]); if (!mask[j]) sea += area[i]; }
    expect(sea).toBe(r.order.length);
  });
});

describe('land', () => {
  it('is the same for the same seed, and another one for another seed', () => {
    const same = (a: Float32Array, b: Float32Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
    expect(same(growLand(options).height, land.height)).toBe(true); expect(same(growLand({ ...options, seed: 8 }).height, land.height)).toBe(false);
  });
  it('is finite, has a mountain, a crater, a sea and nothing but sea at the rim', () => {
    expect(land.height.every(Number.isFinite)).toBe(true);
    const top = land.height.reduce((a, b) => Math.max(a, b)); expect(top).toBeGreaterThan(options.peak * 0.85); expect(top).toBeLessThan(options.peak * 1.2);
    expect(land.heightAt(0, 0)).toBeLessThan(top - 3);
    for (let k = 0; k < 90; k++) expect(land.heightAt(Math.cos(k) * 99, Math.sin(k) * 99)).toBeLessThan(0);
  });
  it('lets each stream of lava reach the coast before the vent runs dry', () => {
    expect(land.entries).toHaveLength(2);
    for (const e of land.entries) { expect(Math.abs(land.heightAt(e.x, e.z))).toBeLessThan(1); expect(ERUPTION + e.at / LAVA_SPEED).toBeLessThan(13); expect(land.fromCut(e.x, e.z)).toBeGreaterThan(0); }
  });
  it('packs its marks without a loss that shows', () => {
    const marks = packMarks(land);
    for (let i = 0; i < marks.length; i += 977) {
      expect((marks[i] & 255) / 127.5 - 1).toBeCloseTo(Math.max(-1, Math.min(1, land.river[i])), 1);
      if (land.lava[i] >= NEVER) expect(marks[i] >>> 18).toBe(16383); else expect((marks[i] >>> 18) / 200).toBeCloseTo(Math.min(81.9, land.lava[i]), 1);
    }
  });
  it('has summits that no ground rises above', () => {
    const n = land.cells, { data, first } = summits(land.height, n);
    for (let k = 0; k < LEVELS; k++) { const s = 2 ** k, wide = Math.ceil(n / s); for (let q = 0; q < 200; q++) { const i = (q * 7919) % (n - 1), j = (q * 104729) % (n - 1); expect(data[first[k] + Math.floor(j / s) * wide + Math.floor(i / s)]).toBeGreaterThanOrEqual(land.height[j * n + i]); } }
  });
  it('refuses a coast without a sea', () => { expect(() => growLand({ ...options, coast: 95 })).toThrow(/leaves no sea/); });
});

describe('day', () => {
  const curves: Record<string, (t: number) => number> = { pressure, filling, eruption, raining, wetness, night, sunX: (t) => sunDirection(t)[0], sunY: (t) => sunDirection(t)[1], sunZ: (t) => sunDirection(t)[2], red: (t) => sunColour(t)[0], blue: (t) => sunColour(t)[2] };
  it.each(Object.entries(curves))('%s comes back after a day without a jump', (_n, c) => { expect(c(DAY + 1.3)).toBeCloseTo(c(1.3), 6); expect(Math.abs(c(DAY - 1e-4) - c(1e-4))).toBeLessThan(2e-3); });
  it('never flashes more than three times in a second', () => {
    const at = STRIKES.map((s) => s.at); at.forEach((t) => expect(at.filter((x) => x >= t && x < t + 1).length).toBeLessThanOrEqual(3));
    expect(STRIKES.every((s) => flash(s, s.at - 0.01) === 0 && flash(s, s.at + 0.01) > 0)).toBe(true);
  });
});

describe('forest', () => {
  it('stands on land, outside of the cut, the lava and the crater', async () => {
    const doc = defineScene({ name: 'x', title: 'x', seed: 1, duration: 24, fps: 24, loop: true, nodes: [{ id: 'land', generator: 'world.land', params: { detail: 384 } }, { id: 'forest', generator: 'world.forest', params: { trees: 2000 }, inputs: { land: ref('land', 'land') } }, { id: 'c', generator: 'camera.orbit' }], output: [ref('forest', 'scene')], shots: [{ id: 's', start: 0, end: 24, camera: ref('c', 'camera') }] });
    const { scene } = await new Cooker(createLibrary()).cook(doc); let count = 0;
    scene.instances.forEach((s: InstanceSet) => {
      const m = new Float32Array(s.count * 12); s.sample(0, m, 0); count += s.count;
      for (let i = 0; i < s.count; i++) { const x = m[i * 12 + 3], y = m[i * 12 + 7], z = m[i * 12 + 11]; expect(y).toBeGreaterThan(0.1); expect(y).toBeCloseTo(land.heightAt(x, z), 2); expect(land.fromCut(x, z)).toBeGreaterThan(0.3); expect(Math.hypot(x, z)).toBeGreaterThan(options.crater); }
    });
    expect(count).toBeGreaterThan(1500);
  });
});

describe('rocks from the crater', () => {
  it('leave only while the vent is open, and end at the ground', () => {
    const all = throwBombs(land, 300, 66, 46, 'test'); expect(all).toHaveLength(300);
    for (const b of all) {
      expect(eruption(b.at)).toBeGreaterThan(0); expect(b.until).toBeLessThan(8);
      const x = b.vx * b.until, z = b.vz * b.until, y = 40 * 0.92 + b.vy * b.until - 23 * b.until ** 2;
      expect(y).toBeLessThanOrEqual(land.fromCut(x, z) < 0 || Math.hypot(x, z) > 100 ? -44 : Math.max(0, land.heightAt(x, z)) + 0.01);
    }
  });
});
