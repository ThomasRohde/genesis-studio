import { describe, expect, it } from 'vitest';
import type { FrameView } from '@genesis/render';
import type { Engine } from '../src/engine.ts';
import { goesOn, LivePicture, Pace, sightOf } from '../src/live.ts';

const see = (time: number, x = 0, turn = 0, document = 'a'): ReturnType<typeof sightOf> => sightOf(document, { camera: () => ({ position: [x, 0, 0], target: [x + Math.sin(turn) * 10, 0, -Math.cos(turn) * 10], focalLength: 35, fStop: 8 }), time, shutter: 0 } as unknown as FrameView);

describe('a moving picture', () => {
  it('goes on from the one before while time and camera move smoothly', () => {
    const r = goesOn(see(1), see(1.04, 0.1, 0.02), 0);
    expect(r.follows).toBe(true); expect(r.dt).toBeCloseTo(0.04);
    expect(goesOn(see(1), see(1), 0)).toEqual({ follows: true, dt: 0 });
  });
  it('begins anew after a cut, a jump in time or another scene', () => {
    expect(goesOn(null, see(0), 0).follows).toBe(false);
    expect(goesOn(see(1), see(1.04, 0, 1), 0).follows).toBe(false);
    expect(goesOn(see(1), see(1.04, 8), 0).follows).toBe(false);
    expect(goesOn(see(1), see(4), 0).follows).toBe(false);
    expect(goesOn(see(1), see(0.5), 0).follows).toBe(false);
    expect(goesOn(see(1), see(1.04, 0, 0, 'b'), 0).follows).toBe(false);
  });
  it('goes on over the seam of a loop', () => {
    const r = goesOn(see(9.98), see(0.02), 10);
    expect(r.follows).toBe(true); expect(r.dt).toBeCloseTo(0.04);
  });
});

describe('the size of a moving picture', () => {
  const run = (p: Pace, ms: number, n: number, top = 5): number => { for (let i = 0; i < n; i++) p.tick(ms, 24, top); return p.at; };
  it('goes down when pictures come late, sooner when they come very late', () => {
    expect(run(new Pace(3), 40, 5)).toBe(3); expect(run(new Pace(3), 40, 6)).toBe(2);
    expect(run(new Pace(3), 200, 2)).toBe(2); expect(run(new Pace(3), 200, 50)).toBe(0);
  });
  it('goes up with ample room and stops at the top', () => { expect(run(new Pace(3), 10, 24)).toBe(3); expect(run(new Pace(3), 10, 25)).toBe(4); expect(run(new Pace(3), 10, 500)).toBe(5); });
  it('stays where it fits', () => { expect(run(new Pace(3), 27, 500)).toBe(3); });
  it('does not get smaller for a simulation that takes the time', () => {
    const p = new Pace(3); for (let i = 0; i < 100; i++) p.tick(100, 24, 5, 85); expect(p.at).toBe(3);
    for (let i = 0; i < 6; i++) p.tick(110, 24, 5, 85); expect(p.at).toBe(2);
  });
  it('keeps to a smallest size', () => { const p = new Pace(5); for (let i = 0; i < 100; i++) p.tick(200, 24, 8, 0, 3); expect(p.at).toBe(3); expect(p.late).toBeGreaterThan(12); });
  it('counts how long the smallest size is too slow', () => { const p = new Pace(0); run(p, 70, 13); expect(p.late).toBe(13); run(p, 20, 1); expect(p.late).toBe(0); });
});

describe('a picture with a simple sky', () => {
  it('gets its clouds as soon as they are there, although the traced picture still waits for its shaders', async () => {
    let clouds = (): void => undefined, drawn = 0;
    const better = new Promise<void>((y) => { clouds = y; }), texture = {} as GPUTexture;
    const engine = { firstPreview: async () => ({ texture, better: drawn++ === 0 ? better : null }), gpu: { device: { queue: { onSubmittedWorkDone: async () => undefined } } } } as unknown as Engine;
    const live = Object.assign(Object.create(LivePicture.prototype) as object, { engine, tooSlow: new Set(), shown: { scene: '', pose: '', revision: '' }, waits: null, kind: 'preview', key: '', samples: 0, touched: 0, prepared: async () => false }) as unknown as LivePicture;
    const cooked = { revision: '1', document: { name: 'a' }, scene: { instances: [], lights: [] } } as unknown as Parameters<LivePicture['draw']>[0], view = { camera: () => ({}), time: 0, width: 64, height: 64 } as unknown as FrameView;
    const look = async (): Promise<boolean> => (await live.draw(cooked, view, { playing: false, moved: false } as Parameters<LivePicture['draw']>[2])).texture !== null;
    expect([await look(), await look(), await look()]).toEqual([true, false, false]);
    clouds(); await better; await Promise.resolve();
    expect([await look(), await look()]).toEqual([true, false]);
  });
});
