import { createRandom, defineGenerator, p, xform, type Material, type Xform } from '@genesis/sdk';
import { moving, UNIT_SPHERE } from '../instances.ts';
import { DAY, ERUPTION, eruption } from './day.ts';
import type { Land } from './land.ts';
import { rockMoments } from './moments.ts';

interface Bomb { readonly at: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly size: number; readonly until: number }

/** Lumps of melt that the vent throws out. Each flies on a parabola until it meets the land or the sea. */
export function throwBombs(l: Land, count: number, speed: number, gravity: number, seed: string): Bomb[] {
  const r = createRandom(seed), out: Bomb[] = [], y0 = l.options.peak * 0.92;
  const jets = Array.from({ length: 9 }, () => ({ turn: r.next() * Math.PI * 2, lean: 0.08 + 0.5 * r.next(), v: r.range(0.75, 1.1) }));
  for (let i = 0; i < count; i++) {
    // Nearly half of them leave with the blast, the others with the later pulses.
    let at = ERUPTION + 0.03 + 0.4 * r.next() ** 1.5; if (i > count * 0.45) for (let k = 0; k < 20; k++) { at = ERUPTION + 0.4 + 6 * r.next(); if (r.next() < eruption(at) ** 3) break; }
    const jet = jets[r.int(0, jets.length - 1)], turn = jet.turn + r.gaussian(0, 0.28), lean = Math.abs(jet.lean + r.gaussian(0, 0.09)), v = speed * jet.v * (0.35 + 0.8 * Math.sqrt(r.next())), vx = Math.cos(turn) * Math.sin(lean) * v, vz = Math.sin(turn) * Math.sin(lean) * v, vy = Math.cos(lean) * v, size = 0.05 + 0.26 * r.next() ** 5;
    let s = 0.15; for (; s < 8; s += 0.02) { const x = vx * s, z = vz * s, y = y0 + vy * s - 0.5 * gravity * s * s; if (y < (Math.hypot(x, z) > l.options.radius || l.fromCut(x, z) < 0 ? -45 : Math.max(0, l.heightAt(x, z)))) break; }
    out.push({ at, vx, vy, vz, size, until: s });
  }
  return out;
}
/** Seconds after which a lump has cooled to the next, darker colour. */
const AGES = [0, 0.45, 1, 1.7, 9] as const, HEAT: readonly (readonly [number, number, number])[] = [[1, 0.42, 0.1], [0.62, 0.17, 0.026], [0.3, 0.055, 0.006], [0.1, 0.012, 0.001]];

export const bombs = defineGenerator({
  id: 'world.bombs', version: '1.1.0', category: 'world',
  title: 'Glowing rocks from the crater', summary: 'Lumps of melt that a blast throws out of the vent. They fly on parabolas, cool from yellow to dark red and end where they meet land or sea.',
  tags: ['volcano', 'eruption', 'ballistic'], temporal: 'closed-form', cost: { cookMs: 30, instances: 1000 },
  params: {
    count: p.int(700, { min: 0, max: 2000, group: 'Rocks' }), speed: p.float(66, { min: 5, max: 200, unit: 'units/s', group: 'Rocks' }), gravity: p.float(46, { min: 1, max: 200, group: 'Rocks' }),
    size: p.float(1, { min: 0.1, max: 5, group: 'Rocks' }), glow: p.float(14, { min: 0, max: 200, group: 'Look' }),
  },
  inputs: { land: { type: 'land', required: true } }, outputs: { scene: { type: 'scene' }, events: { type: 'events', description: 'Where and when the rocks come down.' } },
  cook({ params: q, inputs, context }) {
    const l = inputs.land as Land, all = throwBombs(l, q.count, q.speed, q.gravity, `bombs ${context.random.seed}`), y0 = l.options.peak * 0.92, away: Xform = xform().translate(0, -30, 0).scale(1e-3);
    const events = rockMoments(all, l, q.gravity, context.duration);
    if (all.length === 0) return { outputs: { scene: { kind: 'scene', lights: [], instances: [] }, events } };
    const instances = HEAT.map((c, k) => {
      const material: Material = { name: `melt ${k + 1}`, baseColor: [0.05, 0.045, 0.045], metallic: 0, roughness: 0.9, emission: [c[0] * q.glow, c[1] * q.glow, c[2] * q.glow] };
      return moving(`rocks ${k + 1}`, UNIT_SPHERE, material, all.length, (time, i) => {
        const b = all[i], s = (((time * DAY) / context.duration) % DAY) - b.at; if (s < Math.max(AGES[k], 0) || s >= AGES[k + 1] || s > b.until) return away;
        return xform().translate(b.vx * s, y0 + b.vy * s - 0.5 * q.gravity * s * s, b.vz * s).scale(b.size * q.size);
      });
    });
    return { outputs: { scene: { kind: 'scene', lights: [], instances }, events } };
  },
});
