import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineScene, GenesisError, ref, type SceneDocument } from '@genesis/sdk';
import { Film, firstDifference, reasons, spans, type FilmMachine, type FilmPlan } from '../src/film.ts';
import { decodePng } from '../../../tools/image.ts';

const document = (over: Partial<SceneDocument> = {}): SceneDocument => ({ ...defineScene({
  name: 'x', title: 'X', seed: 1, duration: 2, fps: 24, loop: true, nodes: [{ id: 'a', label: 'A', generator: 'x.y@1', params: { p: 1 } }], output: [ref('a', 'scene')], shots: [{ id: 's', start: 0, end: 2, camera: ref('a', 'camera') }],
}), ...over });
const plan = (over: Partial<FilmPlan> = {}): FilmPlan => ({ document: document(), fps: 24, width: 8, height: 4, samples: 2, denoise: 1, bounces: 3, mode: 'final', ...over });
const picture = (v: number): Uint8Array => Uint8Array.from({ length: 8 * 4 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (v + i) & 255));
const codeOf = (f: () => unknown): string => { try { f(); return ''; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };
const machine: FilmMachine = { source: 's', browser: 'b', gpu: 'g', driver: 'd' };

let home = '', dir = '';
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'genesis-film-')); dir = Film.folder(join(home, 'a.mp4')); });
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('a film on disk', () => {
  it('finds its finished frames again, whatever the format', async () => {
    const a = Film.open(dir, plan());
    a.begin(machine, []);
    for (const f of [0, 1, 5]) await a.put(f, picture(f));
    await a.settled(); a.close();
    const b = Film.open(Film.folder(join(home, 'a.mov')), plan());
    expect(b.finished(0, 48)).toEqual([0, 1, 5]);
    expect(b.lastRun?.machine).toEqual(machine);
    expect(Buffer.compare(decodePng(readFileSync(b.path(5))).rgba, picture(5))).toBe(0);
    b.close();
    expect(readdirSync(dir).sort()).toEqual(['f000000.png', 'f000001.png', 'f000005.png', 'film.json']);
  });
  it('does not count half a frame', async () => {
    const a = Film.open(dir, plan());
    await a.put(0, picture(0)); await a.put(1, picture(1)); await a.settled(); a.close();
    truncateSync(a.path(1), 60); writeFileSync(`${a.path(2)}.part`, 'half'); writeFileSync(a.path(3), '');
    const b = Film.open(dir, plan());
    expect(b.finished(0, 9)).toEqual([0]);
    expect(existsSync(`${a.path(2)}.part`)).toBe(false);
    b.close();
  });
  it('refuses the frames of another film and says what differs, but lets labels change', () => {
    Film.open(dir, plan()).close();
    expect(() => Film.open(dir, plan({ samples: 4 }))).toThrow(/samples: 2 before, 4 now/);
    const doc = document();
    expect(() => Film.open(dir, plan({ document: { ...doc, nodes: [{ ...doc.nodes[0], params: { p: 2 } }] } }))).toThrow(/document.nodes.0.params.p: 1 before, 2 now/);
    Film.open(dir, plan({ document: { ...doc, title: 'New', nodes: [{ ...doc.nodes[0], label: 'New' }] } })).close();
  });
  it('has one writer at a time, and a crashed one does not hold it for ever', () => {
    const a = Film.open(dir, plan());
    expect(codeOf(() => Film.open(dir, plan()))).toBe('film.busy');
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(dir, 'film.lock'), old, old);
    Film.open(dir, plan()).close(); a.close();
  });
  it('never takes over a folder that it did not make', () => { rmSync(home, { recursive: true }); const own = Film.open(dir, plan()); own.close(); rmSync(join(dir, 'film.json')); writeFileSync(join(dir, 'mine.txt'), 'x'); expect(codeOf(() => Film.open(dir, plan()))).toBe('film.folder'); });
  it('sets frames aside instead of deleting them', async () => {
    const a = Film.open(dir, plan());
    for (const f of [0, 1, 2]) await a.put(f, picture(f));
    await a.settled();
    expect(a.setAside(1, 'now')).toBe(2);
    expect(a.finished(0, 9)).toEqual([0]);
    expect(readdirSync(join(dir, 'set-aside-now'))).toHaveLength(2);
    a.close();
  });
  it('refuses a film that the disk cannot hold', () => { const a = Film.open(dir, plan({ width: 8192, height: 8192 })); expect(codeOf(() => a.room(10_000_000))).toBe('film.disk'); a.close(); });
  it('sees a single changed pixel', async () => {
    const a = Film.open(dir, plan());
    await a.put(7, picture(7)); await a.settled();
    expect(await a.compare(7, picture(7))).toBeNull();
    const other = picture(7); other[4 * (8 * 2 + 3) + 1] ^= 1;
    expect(await a.compare(7, other)).toMatch(/frame 7 .* first of 1 changed pixels is x 3, y 2/);
    a.close();
  });
});

describe('explanations', () => {
  it('name the first difference and the likely reason', () => {
    expect(firstDifference({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBeNull();
    expect(firstDifference({ a: [1, { c: 2 }] }, { a: [1, {}] })).toBe('a.1.c: 2 before, absent now');
    expect(reasons(machine, { ...machine, driver: 'e' }, true)).toBe('the GPU driver changed from d to e');
    expect(reasons(machine, machine, true)).toMatch(/simulation does not replay/);
    expect(spans([0, 1, 2, 7, 9, 10])).toBe('0-2, 7, 9-10');
  });
});
