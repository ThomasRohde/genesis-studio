import { defineGenerator, p, type AnyGenerator } from '@genesis/sdk';
import { growLand } from './land.ts';
import { island } from './island.ts';
import { forest } from './forest.ts';
import { sky } from './sky.ts';
import { dayRing } from './ring.ts';
import { weather } from './weather.ts';
import { bombs } from './bombs.ts';
import { landMoments } from './moments.ts';

export const land = defineGenerator({
  id: 'world.land', version: '1.1.0', category: 'world',
  title: 'Eroded volcanic land',
  summary: 'Grows a round island: uplift and rivers carve old mountains, a young volcano rises between them, and lava finds its way to the sea.',
  notes: 'Runs on the processor. Every other world generator reads its result, so one seed gives one consistent world.',
  tags: ['terrain', 'erosion', 'volcano', 'rivers'], temporal: 'static', cost: { cookMs: 5000 },
  params: {
    seed: p.int(7, { min: 0, max: 9999, group: 'World' }),
    detail: p.int(1536, { min: 256, max: 2048, step: 128, group: 'World', description: 'Samples along each side of the map.' }),
    radius: p.float(100, { min: 60, max: 100, group: 'World', locked: true }), wedge: p.float(86, { min: 20, max: 170, unit: '°', group: 'World', description: 'Angle of the piece that is cut out around +Z.' }),
    coast: p.float(62, { min: 30, max: 80, group: 'Land', description: 'Mean radius of the coast.' }), seaDepth: p.float(15, { min: 4, max: 24, group: 'Land' }),
    peak: p.float(40, { min: 15, max: 60, group: 'Volcano' }), crater: p.float(4.6, { min: 2, max: 9, group: 'Volcano' }),
    flowA: p.float(-160, { min: -360, max: 360, unit: '°', group: 'Volcano', description: 'Azimuth at which the first stream leaves the crater.' }), flowB: p.float(-12, { min: -360, max: 360, unit: '°', group: 'Volcano' }),
  },
  inputs: {}, outputs: { land: { type: 'land' }, events: { type: 'events', description: 'What the ground does in one day: melt, eruption, lava in the sea, steam and rain.' } },
  cook: ({ params: q, context }) => { const land = growLand({ seed: q.seed, cells: q.detail, radius: q.radius, wedge: q.wedge, coast: q.coast, seaDepth: q.seaDepth, peak: q.peak, crater: q.crater, flows: [q.flowA, q.flowB] }); return { outputs: { land, events: landMoments(land, context.duration, `rain ${context.random.seed}`) } }; },
});

export { island, forest, sky, dayRing, weather, bombs };
export const worldGenerators: readonly AnyGenerator[] = [land, island, forest, sky, dayRing, weather, bombs];
