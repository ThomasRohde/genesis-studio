import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { defineBody, defineMelody, defineMix, defineRoom, defineSoundtrack, defineStrike, networkOf, SPECS, type Plan, type ValueSpec } from '@genesis/sound';
import { fit, graphOfPart, layout, onPath, since } from '../src/sound/draw.ts';
import { placeIn } from '../src/sound/player.ts';
import { keyOf, nextRender, type Kept } from '../src/sound/room.ts';
import { difference, dragged, goalText, named, stepped, title } from '../src/sound/words.ts';

const plate = defineBody({ id: 'plate', title: 'Plate', material: 'steel', values: { thick: 4, long: 100, ring: 0.2 } }), bars = defineBody({ id: 'bars', title: 'Bars', material: 'glass', values: { thick: 5, long: 130, ring: 3 } });
const teeth = defineStrike({ id: 'teeth', title: 'Gear teeth', on: ['train.ring', 'train.sun'], body: plate, values: { hardness: 0.8, uneven: 0.3, level: 0.2 } });
const music = defineMelody({ id: 'music', title: 'Music', on: ['train.sun'], body: bars, scale: [0, 2, 4, 7, 9], values: { every: 3, stride: 2, hardness: 0.1, level: 0.3 } });
const net = networkOf(defineSoundtrack({ scene: 'x', title: 'X', sounds: [teeth, music], room: defineRoom({ id: 'room', title: 'Room', values: { decay: 1, amount: 0.2 } }), mix: defineMix({ id: 'mix', title: 'Mix', values: { level: 0.8, distance: 0.8 } }) }));

test('a dragged number stays in its range and lands on a number that reads well', () => {
  const hard = SPECS.strike.hardness as ValueSpec, long = SPECS.bar.long as ValueSpec, every = SPECS.melody.every as ValueSpec;
  expect([dragged(0.8, hard, -30), dragged(0.8, hard, 500), dragged(0.8, hard, -30, true)]).toEqual([0.7, 1, 0.79]);
  expect([dragged(100, long, 300), dragged(100, long, 20), dragged(100, long, 20, true)]).toEqual([600, 130, 103]);
  expect(dragged(3, every, 26)).toBe(5);
  // Each press changes what is shown, also at the small end of a wide range.
  for (const [s, v] of [[SPECS.bar.ring, 0.01], [SPECS.bar.ring, 0.2], [SPECS.roll.grain, 0.05], [long, 100], [every, 3], [hard, 0.8]] as [ValueSpec, number][]) expect(stepped(v, s, 1)).toBeGreaterThan(v);
});
test('ids become titles, also those of streams, which have a dot of their own', () => {
  expect(['train.ring', 'teeth', 'teeth.hardness', 'gone.x'].map((id) => title(named(net.boxes, id)))).toEqual(['train.ring', 'Gear teeth', 'Gear teeth, hardness', 'gone.x']);
});
test('differences and goals are said with numbers and without praise', () => {
  const a = { peak: -6, loudness: -20, brightness: 3400, pitch: 420 };
  expect(difference(a, { ...a, brightness: 2100, loudness: -21.2 })).toBe('Darker: 3.4 kHz to 2.1 kHz, 1.2 dB quieter.');
  expect(difference(a, { ...a, brightness: 3270, loudness: -13 })).toBe('Darker: 3.4 kHz to 3.3 kHz, 7.0 dB louder.'); expect(difference({ ...a, brightness: 2046 }, { ...a, brightness: 1960, loudness: -21 })).toBe('1.0 dB quieter.');
  expect(difference(a, a)).toBe('No difference that can be measured.');
  expect(goalText({ measure: 'brightness', sound: 'teeth', max: 2000 }, 'Gear teeth', { value: 2100, met: false })).toBe('Brightness of Gear teeth: at most 2.0 kHz. It is 2.1 kHz now, so this is not reached yet.');
});
test('the path of a sound through the network is its own', () => {
  const lit = (sound: string): string[] => net.lines.filter(([a, b]) => onPath(net, a, b, sound)).map((l) => l.join(' '));
  expect(lit('music')).toEqual(['train.sun music', 'music bars', 'bars room', 'room mix']);
  expect(lit('teeth')).toEqual(['train.ring teeth', 'train.sun teeth', 'teeth plate', 'plate room', 'room mix']);
});
test('boxes stand in five columns and never on each other, also in a small panel', () => {
  for (const [w, h] of [[1200, 420], [500, 120]]) {
    const l = layout(net, w, h);
    expect(new Set(l.boxes.map((b) => b.x)).size).toBe(5);
    for (const a of l.boxes) { expect(a.x + l.bw <= l.w && a.y >= 0 && a.y + l.bh <= l.h).toBe(true); for (const b of l.boxes) if (a !== b && a.x === b.x) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(l.bh); }
  }
});
test('the network comes to rest at every size, also at sizes with half pixels', () => {
  const least = layout(net, 0, 0), bar = 10;
  for (const scale of [1, 1.25, 1.5, 1.75, 2]) for (let i = -40; i <= 40; i++) for (const [width, height] of [[least.w + i / scale, 900], [1600, least.h + i / scale], [least.w + i / scale, least.h + i / scale], [least.w + i / scale, least.h + bar]]) {
    const f = fit(net, width, height, bar), free = { w: width - (f.down ? bar : 0), h: height - (f.across ? bar : 0) };
    // A bar comes only when something is out of reach, and never when all fits.
    expect([f.across, f.down]).toEqual([Math.floor(free.w) < least.w, Math.floor(free.h) < least.h]);
    if (!f.across) expect(f.w).toBeLessThanOrEqual(free.w);
    if (!f.down) expect(f.h).toBeLessThanOrEqual(free.h);
  }
});
test('an open list can be read: every select and every entry has a background of its own', () => {
  const src = fileURLToPath(new URL('../src/', import.meta.url)), css = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css')).map((f) => readFileSync(src + f, 'utf8')).join('\n');
  expect(css).toMatch(/option, optgroup \{ background: var\(--raised\); \}/);
  const clear = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, who, what]) => /\bselect\b/.test(who.replace(/\/\*[^]*?\*\//g, '')) && /background(-color)?:\s*(none|transparent)/.test(what)).map(([, who]) => who.trim());
  expect(clear).toEqual([]);
});
test('a graph changes with every number that it stands for', () => {
  const base = graphOfPart(plate, plate.values);
  for (const v of [{ ring: 1 }, { thick: 8 }, { long: 60 }]) expect(graphOfPart(plate, { ...plate.values, ...v })).not.toBe(base);
  expect(graphOfPart(teeth, { ...teeth.values, hardness: 0.2 })).not.toBe(graphOfPart(teeth, teeth.values));
  expect(graphOfPart(music, { ...music.values, every: 6 })).not.toBe(graphOfPart(music, music.values));
  expect(base).not.toMatch(/NaN|Infinity/);
});
test('time runs across the seam of the loop', () => {
  expect([placeIn(23, 2, 24), placeIn(0, 0, 24), placeIn(5, 48, 24)]).toEqual([1, 0, 5]);
  const at = [{ t: 1 }, { t: 23.5 }] as never;
  expect([since(at, 0.5, 24), since(at, 2, 24), since([], 2, 24)]).toEqual([1, 1, Infinity]);
});
test('what a person hears is computed first, and nothing twice', () => {
  const plan = (n: string): Plan => ({ voices: [{ id: 'teeth' }, { id: 'music' }], scene: n }) as never, before = plan('before'), now = plan('now'), have = new Map<string, Kept>(), order: string[] = [];
  for (let w; (w = nextRender({ before, now }, have, { side: 'before', only: 'music' }, 'music'));) { order.push(keyOf(w.side, w.only)); have.set(keyOf(w.side, w.only), { of: w.plan, sound: null as never }); }
  expect(order).toEqual(['before/music', 'now/music', 'now/', 'before/']);
  expect(nextRender({ before, now: plan('newer') }, have, { side: 'now', only: null }, 'music')).toMatchObject({ side: 'now', only: null });
  expect(nextRender({ before: null, now: null }, new Map(), { side: 'now', only: null }, null)).toBeNull();
});
