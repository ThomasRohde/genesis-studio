import { contacts, createRandom, smoothstep, type Contact, type EventStream, type EventsValue, type Vec3 } from '@genesis/sdk';
import { DAY, DRY, ERUPTION, eruption, filling, LAVA_SPEED, night, RAIN, raining, SPENT, STRIKES, sunDirection } from './day.ts';
import type { Land } from './land.ts';

/** A moment of the day, with its strength. `until` tells when the movement that begins there comes to its end. */
export interface Deed extends Contact { readonly weight: number; readonly until?: number }

/** Drops that are heard of all that fall. */
const DROPS = 1100;
/** Way of the melt from the chamber to the rim, in units. */
const CONDUIT = 60;

/** What the ground does. `pace` turns seconds of the day into seconds of the film. */
export function landMoments(l: Land, duration: number, seed: string): EventsValue {
  const film = duration / DAY, vent: Vec3 = [0, l.options.peak * 0.92, 0], dayOf = (t: number): number => t / film;
  const streams = l.entries.slice(0, 4).map((e) => ({ at: [e.x, 0, e.z] as Vec3, from: ERUPTION + e.at / LAVA_SPEED }));
  const rain = (): Deed[] => {
    const r = createRandom(seed), out: Deed[] = [];
    while (out.length < DROPS) {
      const t = RAIN + (DRY - RAIN) * r.next(); if (r.next() > raining(t)) continue;
      const a = r.next() * Math.PI * 2, far = l.options.radius * Math.sqrt(r.next()), x = Math.cos(a) * far, z = Math.sin(a) * far;
      if (l.fromCut(x, z) < 0) continue;
      const ground = l.heightAt(x, z);
      out.push({ t: t * film, at: [x, Math.max(0, ground), z], speed: 30 / film, part: ground < 0 ? 1 : 0, weight: 0.4 + 0.6 * r.next() });
    }
    return out;
  };
  const steam = (t: number, e: { from: number }): number => smoothstep(e.from - 0.1, e.from + 0.5, t) * (1 - smoothstep(15.5, 18, t));
  return { kind: 'events', streams: {
    melt: { kind: 'sliding', title: 'Melt in the conduit', says: 'The melt rises before the eruption and rushes out while it lasts', parts: 1,
      sample: (time) => { const t = dayOf(time), rise = Math.max(0, filling(Math.min(t + 0.02, DAY - 1e-6)) - filling(Math.max(0, t - 0.02))) / 0.04; return { at: vent, speed: (CONDUIT * rise + 18 * eruption(t)) / film }; } } satisfies EventStream,
    blast: contacts('Eruption', 'The crater breaks open', () => [{ t: ERUPTION * film, until: SPENT * film, at: vent, speed: 92 / film, part: 0, weight: 1 } as Deed]),
    lava: contacts('Lava meets the sea', 'A stream of lava reaches the coast and the water boils', () => streams.map((e, part): Deed => ({ t: e.from * film, until: 18 * film, at: e.at, speed: LAVA_SPEED / film, part, weight: 1 }))),
    steam: { kind: 'sliding', title: 'Steam', says: 'Steam rises where the lava runs into the sea', parts: streams.length, sample: (time, part) => ({ at: streams[part].at, speed: (12 * steam(dayOf(time), streams[part])) / film }) } satisfies EventStream,
    rain: contacts('Drops', 'Rain falls on the land (part 0) and on the sea (part 1)', rain),
  } };
}

/** What the sky does. */
export function skyMoments(duration: number): EventsValue {
  const film = duration / DAY, high = (t: number): number => sunDirection(t)[1];
  /** The moment at which the sun climbs to a height, or sinks to it. */
  const at = (level: number, from: number, to: number): number => { const up = high(to) > high(from); let a = from, b = to; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if ((high(m) > level) === up) b = m; else a = m; } return b; };
  const far = (t: number): Vec3 => { const d = sunDirection(t); return [d[0] * 100, d[1] * 100, d[2] * 100]; };
  return { kind: 'events', streams: {
    lightning: contacts('Lightning', 'A strike to the ground (part 0) or inside the cloud (part 1)', () => STRIKES.map((s): Deed => ({ t: s.at * film, at: [s.x, s.top * (s.hidden ? 1 : 0.5), s.z], speed: 200 / film, part: s.hidden ? 1 : 0, weight: s.power / 1.6 }))),
    sunset: contacts('Sunset', 'The sun goes below the sea', () => { const t = at(0, 9.6, 14.8); return [{ t: t * film, at: far(t), speed: 1, part: 0, weight: 1 } as Deed]; }),
    sunrise: contacts('Sunrise', 'The sun comes up, and climbs until the rainbow stands in the rain', () => { const t = at(0, 14.8, 21), full = at(0.45, t, 23); return [{ t: t * film, until: full * film, at: far(t), speed: 1, part: 0, weight: 1 } as Deed]; }),
  } };
}

/** The bead that shows where the sun stands runs over the marks of the ring. The weight is the height of the sun: 0 in the depth of the night, 1 at noon. */
export function hourMoments(bead: (time: number) => Vec3, duration: number): EventsValue {
  const film = duration / DAY, turn = (h: number): number => { const [x, , z] = sunDirection(h); return ((Math.atan2(-z, x) / (Math.PI * 2)) * DAY + DAY) % DAY; };
  return { kind: 'events', streams: {
    hour: contacts('Hours', 'The bead of the sun runs over a mark of the ring', () => {
      const first = Math.ceil(turn(0) - 1e-9) - turn(0);
      return Array.from({ length: DAY }, (_, i): Deed => { const h = first + i, t = h * film; return { t, at: bead(t), speed: (2 * Math.PI * 100) / duration, part: i, weight: Math.max(0, Math.min(1, 0.5 + 0.6 * sunDirection(h)[1])) * (1 - 0.3 * night(h)) }; });
    }),
  } };
}

/** Lumps that come down again: on land (part 0) or in the sea (part 1). What falls into the cut is not heard. */
export function rockMoments(all: readonly { readonly at: number; readonly vx: number; readonly vy: number; readonly vz: number; readonly size: number; readonly until: number }[], l: Land, gravity: number, duration: number): EventsValue {
  const film = duration / DAY, y0 = l.options.peak * 0.92;
  const fall = (): Deed[] => all.flatMap((b): Deed[] => {
    const s = b.until, x = b.vx * s, z = b.vz * s, y = y0 + b.vy * s - 0.5 * gravity * s * s;
    if (s >= 7.99 || y < -5 || b.at + s >= DAY) return [];
    return [{ t: (b.at + s) * film, at: [x, y, z], speed: Math.hypot(b.vx, b.vy - gravity * s, b.vz) / film, part: l.heightAt(x, z) < 0 ? 1 : 0, weight: Math.min(1, b.size / 0.31) }];
  });
  return { kind: 'events', streams: { fall: contacts('Rocks fall', 'A glowing rock hits the land (part 0) or the sea (part 1)', fall) } };
}
