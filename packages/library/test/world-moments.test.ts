import { describe, expect, it } from 'vitest';
import { growLand } from '../src/world/land.ts';
import { hourMoments, landMoments, rockMoments, skyMoments } from '../src/world/moments.ts';
import { throwBombs } from '../src/world/bombs.ts';
import { ERUPTION, STRIKES } from '../src/world/day.ts';
import { land as generator } from '../src/world/index.ts';
import type { ContactStream, EventsValue } from '@genesis/sdk';

const q = Object.fromEntries(Object.entries(generator.params).map(([k, v]) => [k, (v as { default: number }).default])) as Record<string, number>;
const land = growLand({ seed: q['seed'], cells: 256, radius: q['radius'], wedge: q['wedge'], coast: q['coast'], seaDepth: q['seaDepth'], peak: q['peak'], crater: q['crater'], flows: [q['flowA'], q['flowB']] });
const of = (e: EventsValue, name: string) => (e.streams[name] as ContactStream).events();

describe('the moments of the small world', () => {
  it('puts every cause before its effect', () => {
    const ground = landMoments(land, 24, 'test'), rocks = of(rockMoments(throwBombs(land, 200, 66, 46, 'test'), land, 46, 24), 'fall');
    expect(of(ground, 'blast')[0].t).toBe(ERUPTION);
    expect(rocks.length).toBeGreaterThan(50); expect(rocks[0].t).toBeGreaterThan(ERUPTION);
    for (const e of of(ground, 'lava')) expect(e.t).toBeGreaterThan(ERUPTION);
    expect(of(ground, 'rain').every((e, i, a) => e.t >= 0 && e.t < 24 && (i === 0 || e.t >= a[i - 1].t))).toBe(true);
  });
  it('follows the length of the film', () => {
    const sky = skyMoments(48);
    expect(of(sky, 'lightning').map((e) => e.t)).toEqual(STRIKES.map((s) => s.at * 2));
    expect(of(sky, 'sunset')[0].t).toBeLessThan(of(sky, 'sunrise')[0].t);
    expect(of(hourMoments(() => [0, 0, 0], 48), 'hour')).toHaveLength(24);
  });
});
