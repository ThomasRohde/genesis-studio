import { contacts, defineGenerator, type Contact, type EventsValue, type EventStream, type ParamValue, type Vec3 } from '@genesis/sdk';
import { colony } from './colony.ts';

/** A moment in the life of the colony. `until` tells when the movement that begins there comes to its end. */
export interface ColonyMoment extends Contact { readonly weight: number; readonly until?: number }

/** The draw that decides whether a zone lights up by itself. It is `hash3` of the shader, first number only. */
export function draw(x: number, y: number, z: number): number {
  let a = (Math.imul(x, 1664525) + 1013904223) | 0, b = (Math.imul(y, 1664525) + 1013904223) | 0, c = (Math.imul(z, 1664525) + 1013904223) | 0;
  a = (a + Math.imul(b, c)) | 0; b = (b + Math.imul(c, a)) | 0; c = (c + Math.imul(a, b)) | 0;
  a ^= a >>> 16; b ^= b >>> 16; c ^= c >>> 16;
  a = (a + Math.imul(b, c)) | 0;
  return (a >>> 8) / 16777216;
}

type Live = (name: string) => (t: number) => number;
export interface ColonyShape { readonly radius: number; readonly grid: number; readonly stepsPerSecond: number; readonly seed: number; readonly duration: number; readonly centre: Vec3 }

/** Cells of the grid along each side of a zone, and steps that share one draw. Both as in the shader. */
const ZONE = 6, HELD = 4;
/** Ages that stand for all bodies when the light of the whole colony is estimated. */
const AGES = 96;

/** Seconds before the dark in which the blaze is looked for. */
const DARK = 2;

/** Bodies that a chemical shell holds stay near it, see `shell` in the shader. */
function shellDistance(p: Vec3, radius: number, lobes: number): number {
  const l = Math.max(Math.hypot(...p), 1e-3), x = p[0] / l, y = p[1] / l, z = p[2] / l;
  const lobe = 1 + lobes * (Math.sin(x * 3.1 + 1.7) * Math.sin(y * 2.7 + 0.4) + Math.sin(z * 3.7 - x * 2.1) * 0.6), outer = l - radius * 0.86 * lobe, inner = l - radius * 0.4 * (2 - lobe);
  return Math.abs(outer) < Math.abs(inner) ? outer : inner;
}

/**
 * What the colony does, as far as its rules tell it without a single body. Zones light up exactly where and when the shader
 * draws them. Whether bodies are there, and rested, only the simulation knows. The light of the whole colony is an estimate:
 * it assumes that a rested body waits longer for the next front when it needs more burning neighbours. It does not know
 * fronts that `torch` starts.
 */
export function colonyMoments(live: Live, c: ColonyShape): EventsValue {
  const { radius, duration, centre } = c, half = radius * 1.35, dt = 1 / c.stepsPerSecond, zones = Math.ceil(c.grid / ZONE);
  const v = Object.fromEntries(['speed', 'align', 'trail', 'chemistry', 'inoculate', 'shells', 'shellWidth', 'lobes', 'period', 'threshold', 'spark', 'flash', 'shine', 'attack'].map((k) => [k, live(k)])) as Record<string, (t: number) => number>;

  const sparks = (): ColonyMoment[] => {
    const out: ColonyMoment[] = [], places: { key: number; at: Vec3; far: number }[] = [];
    for (let z = 0; z < zones; z++) for (let y = 0; y < zones; y++) for (let x = 0; x < zones; x++) {
      const at = [x, y, z].map((k) => (((k + 0.5) * ZONE) / c.grid * 2 - 1) * half) as unknown as Vec3, far = Math.hypot(...at);
      if (far < radius) places.push({ key: x + y * 512 + z * 262144, at, far });
    }
    for (let i = 0; i * HELD * dt < duration; i++) {
      const t = i * HELD * dt, chance = v['spark'](t) * dt * HELD, weight = v['shine'](t);
      if (chance <= 0 || weight < 0.01) continue;
      const held = v['shells'](t) * Math.min(1, v['chemistry'](t)) > 0.5;
      for (const p of places) if (draw(p.key, c.seed + 7, i) < chance && !(held && Math.abs(shellDistance(p.at, radius, v['lobes'](t))) > v['shellWidth'](t))) out.push({ t, at: [centre[0] + p.at[0], centre[1] + p.at[1], centre[2] + p.at[2]], speed: v['speed'](t), part: (p.far < radius * 0.6 ? 1 : 0) + (held ? 2 : 0), weight });
    }
    return out;
  };

  let light: Float32Array | undefined;
  /** Mean light of the colony per step, from 0 to 1. */
  const glow = (): Float32Array => {
    if (light) return light;
    const n = Math.ceil(duration / dt) + 1, out = new Float32Array(n), ages = Array.from({ length: AGES }, (_, i) => (i / AGES) * v['period'](0));
    for (let i = 0; i < n; i++) {
      const t = i * dt, period = v['period'](t), wait = 5 * v['threshold'](t), flash = v['flash'](t), shine = v['shine'](t), attack = v['attack'](t);
      let sum = 0;
      for (let k = 0; k < AGES; k++) {
        ages[k] += dt;
        // The waits differ, so the ages stay spread out as they are among fronts that run through each other.
        if (ages[k] > period + wait * 2 * ((k * 0.618034 + i * 0.0017) % 1) && v['spark'](t) > 0) ages[k] = 0;
        const since = ages[k] / period;
        if (since < 1) sum += (shine * Math.min(1, since / attack) * Math.exp(-since * flash)) ** 2;
      }
      out[i] = sum / AGES;
    }
    return (light = out);
  };
  const glowAt = (t: number): number => { const g = glow(); return g[Math.max(0, Math.min(g.length - 1, Math.round(t / dt)))]; };

  /** From the moment a rule begins to count until it counts most. */
  const rise = (name: string, part: number): ColonyMoment[] => {
    const f = v[name], n = Math.ceil(duration * 60), all = Array.from({ length: n + 1 }, (_, i) => f((i / n) * duration)), top = Math.max(...all), low = Math.min(...all);
    if (top - low < 1e-6) return [];
    const from = all.findIndex((x) => x > low + 0.1 * (top - low)), to = all.findIndex((x) => x > low + 0.95 * (top - low));
    return [{ t: (from / n) * duration, until: (to / n) * duration, at: centre, speed: f((to / n) * duration), part, weight: 1 }];
  };
  /**
   * When the time to recover grows quickly, bodies that fired a moment ago are fresh again by that measure, and all of them
   * shine at once. Nobody fires after that, so the dark follows. Without this growth, light that ends only fades.
   */
  const blaze = (): ColonyMoment[] => {
    const g = glow(), most = Math.max(...g);
    let end = g.length - 1; while (end > 0 && g[end] <= 0.05 * most) end--;
    if (most <= 0 || end >= g.length - 2) return [];
    let top = end; for (let i = end; i > Math.max(0, end - DARK / dt); i--) if (g[i] > g[top]) top = i;
    let from = top; while (from > 0 && g[from] > 0.5 * g[top]) from--;
    if (g[top] < 0.5 * most || v['period'](end * dt) < 2 * v['period'](Math.max(0, from * dt - 0.5))) return [];
    return [{ t: from * dt, until: top * dt, at: centre, speed: 1, part: 0, weight: 1 }, { t: top * dt, until: end * dt, at: centre, speed: 1, part: 1, weight: 1 }];
  };

  return { kind: 'events', streams: {
    flight: { kind: 'sliding', title: 'Free flight', says: 'How fast the bodies fly where neither veins nor chemistry hold them', parts: 1, sample: (t) => ({ at: centre, speed: v['speed'](t) / (1 + v['trail'](t) + v['chemistry'](t)) }) } satisfies EventStream,
    order: contacts('A new order', 'A rule takes over: flying together (part 0), following trails (part 1), growing on the chemical skin (part 2)', () => [...rise('align', 0), ...rise('trail', 1), ...rise('chemistry', 2)]),
    spark: contacts('Sparks', 'A small zone of the shell (part 0) or of the heart (part 1) lights up by itself, and fronts may start there. Parts 2 and 3 are the same, once the chemistry holds the bodies', sparks),
    glow: { kind: 'sliding', title: 'Light of the colony', says: 'Estimated light of all bodies together. 1000 means that every body burns at its brightest', parts: 1, sample: (t) => ({ at: centre, speed: 1000 * glowAt(t) }) } satisfies EventStream,
    blaze: contacts('The whole colony burns', 'All bodies light up together (part 0), and from the brightest moment on the light dies (part 1)', blaze),
  } };
}

/**
 * Takes the place of `simulation.colony` where nobody needs a picture. It knows the same parameters, needs no graphics
 * card and says what happens and when.
 */
export const colonyVoice = defineGenerator({
  id: 'simulation.colony-voice', version: '1.0.0', category: 'simulation',
  title: 'Events of a colony',
  summary: 'Tells when the rules of a self-organising colony change, where it lights up by itself and how bright it is, without simulating a body.',
  notes: 'Sound uses it in place of simulation.colony, with the same parameters and tracks. Its scene is empty.',
  tags: ['events', 'sound', 'swarm'], temporal: 'closed-form',
  params: colony.params,
  inputs: {}, outputs: { scene: { type: 'scene' }, events: { type: 'events' } },
  cook({ params: q, signals: s, context }) {
    const live: Live = (name) => (t) => (s as unknown as Record<string, (t: number) => ParamValue>)[name](t) as number;
    return { outputs: {
      scene: { kind: 'scene', lights: [], instances: [] },
      events: colonyMoments(live, { radius: q.radius, grid: q.grid, stepsPerSecond: q.stepsPerSecond, seed: context.random.seed, duration: context.duration, centre: [q.x, q.y, q.z] }),
    } };
  },
});

/** Simulations that need the graphics card, and what tells their events without it. */
export const VOICES: Readonly<Record<string, string>> = { [colony.id]: colonyVoice.id };
