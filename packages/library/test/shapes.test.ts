import { extrude, inspectMesh, roundCorners, signedArea, unite, type Region } from '@genesis/geometry';
import { defineScene, ref, type InstanceSet, type MeshData, type ParamValue, type SceneValue } from '@genesis/sdk';
import { describe, expect, it } from 'vitest';
import { Cooker } from '@genesis/runtime';
import { createLibrary } from '../src/index.ts';
import { UNIT_SPHERE } from '../src/instances.ts';
import { holes } from './holes.ts';
import { glyph, setLine, SIGNS, THINNEST } from '../src/shapes/letters.ts';

const square = (x: number, y: number, s = 10): Region => ({ outer: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] });
const area = (r: readonly Region[]): number => r.reduce((n, q) => n + signedArea(q.outer) + (q.holes ?? []).reduce((m, h) => m + signedArea(h), 0), 0);

describe('unite', () => {
  it('joins what overlaps, touches or shares an edge', () => {
    expect(area(unite([square(0, 0), square(5, 5)]))).toBeCloseTo(175);
    expect(unite([square(0, 0), square(10, 0)])).toHaveLength(1);
    expect(unite([square(0, 0), square(10, 0)])[0].outer).toHaveLength(4);
    expect(unite([square(0, 0), square(0, 0)])[0].outer).toHaveLength(4);
    expect(unite([square(0, 0), square(10, 10)])).toHaveLength(2); // only a corner
  });
  it('keeps the hole that four bars leave', () => {
    const bars: Region[] = [[0, 0, 30, 5], [0, 25, 30, 30], [0, 0, 5, 30], [25, 0, 30, 30]].map(([a, b, c, d]) => ({ outer: [[a, b], [c, b], [c, d], [a, d]] }));
    const r = unite(bars);
    expect([r.length, r[0].holes?.length]).toEqual([1, 1]);
    expect(area(r)).toBeCloseTo(900 - 400);
  });
});

const registry = createLibrary(), said: string[] = [];
async function cook(generator: string, params: Record<string, ParamValue> = {}): Promise<SceneValue> {
  const got = await new Cooker(registry).cook(defineScene({ name: 'x', title: 'x', seed: 1, duration: 4, fps: 24, loop: true, nodes: [{ id: 'a', generator, params }, { id: 'c', generator: 'camera.orbit' }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 4, camera: ref('c', 'camera') }] }));
  said.splice(0, said.length, ...(got.diagnostics ?? []).map((d) => `${d.code}: ${d.message}`));
  return got.scene;
}
/** The box around everything, from the corners that are really there. */
function box(sets: readonly InstanceSet[]): number[][] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of sets) {
    const m = new Float32Array(s.count * 12); s.sample(0, m, 0);
    for (let i = 0; i < s.count; i++) for (let r = 0; r < 3; r++) {
      const [a, b, c, d] = m.subarray(i * 12 + r * 4, i * 12 + r * 4 + 4);
      if (s.shape === UNIT_SPHERE) { const e = Math.hypot(a, b, c); lo[r] = Math.min(lo[r], d - e); hi[r] = Math.max(hi[r], d + e); continue; }
      const p = (s.shape as MeshData).positions;
      for (let v = 0; v < p.length; v += 3) { const x = a * p[v] + b * p[v + 1] + c * p[v + 2] + d; lo[r] = Math.min(lo[r], x); hi[r] = Math.max(hi[r], x); }
    }
  }
  return [lo, hi];
}
const close = (a: readonly number[], b: readonly number[], digits = 1): void => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], digits));

describe('plain shapes', () => {
  const sizes: Record<string, [Record<string, ParamValue>, number[]]> = {
    box: [{ width: 60, height: 40, depth: 20 }, [60, 40, 20]], sphere: [{ diameter: 50 }, [50, 50, 50]], cylinder: [{ diameter: 50, height: 80 }, [50, 80, 50]], cone: [{ bottom: 50, height: 80, rounding: 0 }, [50, 80, 50]],
    torus: [{ diameter: 90, thickness: 20 }, [90, 20, 90]], capsule: [{ diameter: 30, height: 90 }, [30, 90, 30]], tube: [{ diameter: 80, height: 30 }, [80, 30, 80]], prism: [{ sides: 4, diameter: 100, height: 30, rounding: 0 }, [100, 30, 100]],
  };
  it.each(Object.entries(sizes))('%s has its measures and stands at x, y, z', async (name, [params, want]) => {
    const [lo, hi] = box((await cook(`shape.${name}`, { ...params, x: 10, y: 5, z: -20 })).instances);
    close(hi.map((x, i) => x - lo[i]), want); close([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2], [10, 5, -20]);
  });
  it('plane has its upper face at y', async () => { const [lo, hi] = box((await cook('shape.plane', { y: 7, thickness: 2 })).instances); close([lo[1], hi[1]], [5, 7]); });
  it('turns about its own middle', async () => { const [lo, hi] = box((await cook('shape.box', { width: 60, height: 40, depth: 20, rounding: 0, tilt: 90 })).instances); close([...lo, ...hi], [-30, 10, -20, 30, 30, 20]); });
  it('takes every material of the list', async () => {
    for (const material of (registry.resolve('shape.box').params.material as { options: readonly string[] }).options) expect((await cook('shape.box', { material })).instances[0].material.name.length).toBeGreaterThan(2);
  });
  it('are all closed at extreme settings', async () => {
    for (const [name, params] of [['box', { width: 5, height: 300, depth: 40, rounding: 500 }], ['cone', { bottom: 200, top: 1, height: 3, rounding: 40 }], ['cone', { bottom: 3, top: 90, height: 400, rounding: 0.2 }], ['cylinder', { diameter: 300, height: 1, rounding: 60 }], ['tube', { diameter: 100, wall: 80, height: 5, rounding: 30 }], ['torus', { diameter: 50, thickness: 900 }], ['prism', { sides: 32, star: 0.8, rounding: 9 }], ['prism', { sides: 3, height: 1, rounding: 50 }]] as const) {
      const q = inspectMesh((await cook(`shape.${name}`, params)).instances[0].shape as MeshData);
      expect([name, q.openEdges, q.badNormals, q.flipped]).toEqual([name, 0, 0, 0]);
    }
  });
});

describe('letters', () => {
  it.each([[30, 0.7], [90, 1], [190, 0.7], [190, 1], [120, 1.6]])('are closed solids at weight %f and width %f', (weight, width) => {
    const bad: string[] = [];
    for (const sign of [...SIGNS, ...'éèêëñçüöäÜŠÅÍjıĵ']) for (const corners of [0, 6]) for (const [i, r] of glyph(sign, { weight, width }).regions.entries()) {
      const f = (o: Region['outer']): Region['outer'] => (corners ? roundCorners(o, corners) : o), mesh = extrude({ outer: f(r.outer), holes: (r.holes ?? []).map(f) }, { y0: 0, y1: 100, bevel: Math.min(25, weight * THINNEST), bevelSegments: 5 }), q = inspectMesh(mesh), open = holes(mesh);
      const flat = area([r]) * 100;
      if (open > 0.05 || q.badNormals || q.volume < flat * 0.7 || q.volume > flat * 1.001) bad.push(`${sign} ${i} corners ${corners}: open ${open.toFixed(4)}, normals ${q.badNormals}, volume ${(q.volume / flat).toFixed(3)}`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
  it('have the number of parts and holes that they should', () => {
    const form = (c: string): number[] => { const g = glyph(c, { weight: 90, width: 1 }); return [g.regions.length, g.regions.reduce((n, r) => n + (r.holes?.length ?? 0), 0)]; };
    for (const [c, want] of Object.entries({ A: [1, 1], B: [1, 2], C: [1, 0], O: [1, 1], i: [2, 0], g: [1, 1], '8': [1, 2], '4': [1, 1], '%': [3, 2], å: [2, 2], é: [2, 1], Ø: [1, 2], '&': [1, 2], '1': [1, 0], '@': [1, 1] })) expect([c, ...form(c)]).toEqual([c, ...want]);
  });
  it('are set by the room between them', () => {
    const w = (t: string): number => setLine(t, { weight: 90, width: 1 }, 0).w, alone = (c: string): number => glyph(c, { weight: 90, width: 1 }).w;
    const gap = (a: string, b: string): number => w(a + b) - alone(a) - alone(b);
    expect(gap('A', 'V')).toBeLessThan(0);
    expect(gap('H', 'H')).toBeGreaterThan(gap('O', 'O'));
    expect(w('a b')).toBeGreaterThan(w('ab') + 100);
  });
});

describe('text', () => {
  it('stands on its underside, faces +z and shares equal signs', async () => {
    const { instances } = await cook('shape.text', { text: 'HILL', size: 70, depth: 10, y: 3 }), [lo, hi] = box(instances);
    expect(instances.map((s) => [s.name, s.count])).toEqual([['sign H', 1], ['sign I', 1], ['sign L', 2]]);
    close([lo[1], hi[1], lo[2], hi[2], lo[0] + hi[0]], [3, 73, -5, 5, 0]);
  });
  it('puts tails above the floor, and lines below each other', async () => {
    close([box((await cook('shape.text', { text: 'gy' })).instances)[0][1]], [0]);
    const a = box((await cook('shape.text', { text: 'H\nH', size: 100, leading: 1.5 })).instances), b = box((await cook('shape.text', { text: 'H\\nH', size: 100, leading: 1.5 })).instances);
    close([a[1][1]], [250]); expect(a).toEqual(b);
  });
  it('aligns to x', async () => { close([box((await cook('shape.text', { align: 'left', x: 8 })).instances)[0][0], box((await cook('shape.text', { align: 'right', x: 8 })).instances)[1][0]], [8, 8]); });
  it('names the signs that it cannot draw, and explains empty and very long texts', async () => {
    expect((await cook('shape.text', { text: 'A漢' })).instances).toHaveLength(2); expect(said.join()).toMatch(/shape\.no-sign.*漢/);
    expect((await cook('shape.text', { text: ' ' })).instances).toHaveLength(0); expect(said.join()).toMatch(/shape\.no-text/);
    await expect(cook('shape.text', { text: 'x'.repeat(401) })).rejects.toThrow(/400/);
  });
});
