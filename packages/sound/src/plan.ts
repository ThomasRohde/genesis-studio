import { clamp, createRandom, cross, dot, GenesisError, length, normalize, sampleTrack, sub, type CameraPose, type EventsValue, type EventStream, type ParamTrack, type Vec3 } from '@genesis/sdk';
import { definePhrase, defineRoom, MATERIALS, type Phrase, type Note, type Body, type Heard, type Hit, type Instrument, type Sound, type Soundtrack } from './define.ts';
import type { ValuesOf } from './values.ts';

/**
 * Everything the synthesis needs, as plain numbers. It can be stored, compared and sent to a worker, and the same plan
 * always gives the same samples. The state before a round of work is kept as a plan, so it can still be played when the code has changed.
 */
export interface Mode { readonly hz: number; /** Seconds until 60 dB down. */ readonly decay: number; readonly gain: number }
/** Start, length of the contact, and strength at the left and the right ear. */
export type Touch = readonly [t: number, contact: number, left: number, right: number];
export interface Bank { readonly modes: readonly Mode[]; readonly touches: readonly Touch[] }
/** Travelled distance in grains, and strength at both ears, at even steps of time. */
export interface Track { readonly grains: number; readonly seed: number; readonly points: readonly (readonly [distance: number, left: number, right: number])[] }
export interface Tone {
  readonly instrument: Instrument; readonly t: number; readonly hz: number; readonly hold: number;
  readonly left: number; readonly right: number; readonly attack: number; readonly release: number; readonly colour: number;
}
export interface Voice { readonly tones?: readonly Tone[]; readonly id: string; readonly title: string; readonly level: number; readonly banks: readonly Bank[]; readonly tracks: readonly Track[] }
export interface Plan { readonly version: 1; readonly scene: string; readonly duration: number; readonly loop: boolean; readonly voices: readonly Voice[]; readonly room: ValuesOf<'room'>; readonly level: number }

export interface Stage {
  readonly duration: number; readonly loop: boolean; readonly seed: number; readonly metresPerUnit: number;
  /** The camera of the cut at a moment. */
  readonly pose: (t: number) => CameraPose;
  /** A stream by the name that sounds use, such as `train.ring`. */
  readonly stream: (name: string) => EventStream | undefined;
  readonly names: readonly string[];
  /** A value of the scene by its name, such as `light.key`. */
  readonly value?: (name: string) => Swell | undefined;
}
/** An animated value as a strength from 0 to 1, where 1 is its highest moment in the film. */
export interface Swell { readonly title: string; readonly at: (t: number) => number }

/** Ratios of a bar that is free at both ends, and how much of each partial a strike off the middle wakes. */
const PARTIALS = [1, 2.756, 5.404, 8.933, 13.345], WAKES = [1, 0.72, 0.5, 0.34, 0.22].map((x, _, a) => x / a.reduce((s, y) => s + y, 0));
export const pitchOf = (b: Body): number => (1.028 * MATERIALS[b.material] * (b.values.thick / 1000)) / (b.values.long / 1000) ** 2;
export const modesOf = (b: Body, semitones = 0): Mode[] => PARTIALS.map((r, k) => ({ hz: pitchOf(b) * r * 2 ** (semitones / 12), decay: b.values.ring / (1 + 0.5 * k), gain: WAKES[k] })).filter((m) => m.hz < 20000);
/** Seconds that two surfaces touch, from 2.5 ms for felt to 0.075 ms for hard steel. */
export const contactTime = (hardness: number): number => 0.0025 * 0.03 ** hardness;

/** Surfaces that meet this fast, in metres per second, count as strength 1. It is the speed of a watch, not of an engine. */
const USUAL = 0.02, STEP = 0.01;
const fine = (x: number): number => +x.toPrecision(7);

function phraseVoice(s: Phrase, duration: number, swells: (t: number) => number): Voice {
  const { tempo, level, attack, release, colour } = s.values, beat = 60 / tempo;
  const tones = s.notes.filter((n) => n.beat * beat < duration).map((n): Tone => {
    const t = n.beat * beat, amplitude = (n.level ?? 1) * swells(t), pan = ((n.pan ?? 0) + 1) * Math.PI / 4;
    return { t, instrument: s.instrument, hz: 440 * 2 ** ((n.pitch - 69) / 12), hold: n.beats * beat,
      left: amplitude * Math.cos(pan), right: amplitude * Math.sin(pan), attack, release, colour };
  });
  return { id: s.id, title: s.title, level, tones, banks: [], tracks: [] };
}

/** The same synthesis as a scene phrase, on the film clock. No scene, camera or simulation is required. */
export interface Music {
  readonly instrument: Instrument; readonly notes: readonly Note[];
  readonly tempo: number; readonly attack: number; readonly release: number; readonly colour: number;
  readonly decay: number; readonly amount: number;
}

export function musicPlan(music: Music, duration: number): Plan {
  const { instrument, notes, tempo, attack, release, colour, decay, amount } = music;
  const phrase = definePhrase({ id: 'notes', title: 'Music', instrument, notes,
    values: { tempo, attack, release, colour, level: .34 } });
  const room = defineRoom({ id: 'hall', title: 'Room', values: { decay, amount } });
  return { version: 1, scene: 'music', loop: false, duration, room: room.values, level: 1,
    voices: [phraseVoice(phrase, duration, () => 1)] };
}

export function planOf(track: Soundtrack, stage: Stage): Plan {
  const streams = (s: Sound): EventStream[] => s.on.map((name) => {
    const found = stage.stream(name), want = s.family === 'roll' ? 'sliding' : 'contacts';
    if (!found) throw new GenesisError({ severity: 'error', code: 'sound.stream', message: `${s.title} listens to "${name}", which the scene does not have`, path: s.id, hint: `streams: ${stage.names.join(', ') || 'none'}` });
    if (found.kind !== want) throw new GenesisError({ severity: 'error', code: 'sound.stream', message: `${s.title} needs ${want}, but "${name}" gives ${found.kind}`, path: s.id });
    return found;
  });
  const swell = (s: Sound): ((t: number) => number) => {
    if (s.with === undefined) return () => 1;
    const found = stage.value?.(s.with);
    if (!found) throw new GenesisError({ severity: 'error', code: 'sound.with', message: `${s.title} swells with "${s.with}", which is not a number in the scene`, path: s.id, hint: 'name a node and one of its parameters, such as light.key' });
    return found.at;
  };
  const film = usualDistance(stage), scales = track.mix.scales === true, now = (p: CameraPose): number => (scales ? length(sub(p.target, p.position)) : film), listen = (at: Vec3, t: number, by: number): { left: number; right: number } => { const p = stage.pose(t), e = hear(p, at, now(p), track.mix.values.distance); return { left: e.left * by, right: e.right * by }; };
  const force = (speed: number): number => clamp((speed * stage.metresPerUnit) / USUAL, 0, 4);
  return {
    version: 1, scene: track.scene, duration: stage.duration, loop: stage.loop, level: track.mix.values.level, room: { ...track.room.values },
    voices: track.sounds.map((s): Voice => {
      const random = createRandom(`${stage.seed}/sound/${s.id}`), found = streams(s), swells = swell(s), ears = (at: Vec3, t: number): { left: number; right: number } => listen(at, t, swells(t));
      if (s.family === 'phrase') {
        return phraseVoice(s, stage.duration, swells);
      }
      if (s.family === 'roll') return { id: s.id, title: s.title, level: s.values.level, banks: [{ modes: modesOf(s.body), touches: [] }], tracks: found.flatMap((st, i) => (st.kind === 'sliding' ? Array.from({ length: st.parts }, (_, part): Track => {
        const n = Math.round(stage.duration / STEP), at = Array.from({ length: n + 1 }, (_, k) => st.sample((k * stage.duration) / n, part));
        let way = 0;
        const ways = at.map((x, k) => (k === 0 ? 0 : (way += ((x.speed + at[k - 1].speed) / 2) * (stage.duration / n))));
        // A whole number of grains closes the loop.
        const grains = Math.max(1, Math.round((way * stage.metresPerUnit * 1000) / s.values.grain)), k0 = way > 0 ? grains / way : 0;
        return { grains, seed: random.stream(`${i}/${part}`).seed, points: at.map((x, k) => { const e = ears(x.at, (k * stage.duration) / n), f = force(x.speed); return [fine(ways[k] * k0), fine(e.left * f), fine(e.right * f)] as const; }) };
      }) : [])) };
      const all = found.flatMap((st) => (st.kind === 'contacts' ? st.events() : [])).sort((a, b) => a.t - b.t || a.part - b.part);
      // Several parts can meet in one moment. A melody plays that moment once.
      const heard: Heard[] = (s.family === 'melody' ? all.filter((e, i) => i === 0 || e.t - all[i - 1].t > 1e-3).filter((_, i) => i % s.values.every === 0) : all).map((e, index) => ({ ...e, index }));
      const banks = new Map<number, Touch[]>();
      for (const e of heard) {
        const usually: Hit = s.family === 'melody' ? { level: 1, hardness: s.values.hardness, pitch: s.scale[(e.index * s.values.stride) % s.scale.length], after: 0 } : { level: force(e.speed) * (1 + s.values.uneven * random.range(-0.6, 0.6)), hardness: clamp(s.values.hardness + s.values.uneven * random.range(-0.15, 0.15), 0, 1), pitch: 0, after: 0 };
        const own = s.family === 'melody' ? s.play?.(e, s.values) : s.play?.(e, s.values);
        for (const one of own === null ? [] : Array.isArray(own) ? (own as readonly Partial<Hit>[]) : [own as Partial<Hit> | undefined]) {
          const hit = { ...usually, ...one }, late = e.t + hit.after;
          if (![hit.level, hit.hardness, hit.pitch, hit.after].every(Number.isFinite) || hit.after < 0) throw new GenesisError({ severity: 'error', code: 'sound.play', message: `play of ${s.title} did not return numbers for contact ${e.index}`, path: s.id, ...(hit.after < 0 ? { hint: 'a note cannot come before its event' } : {}) });
          if (late >= stage.duration && !stage.loop) continue;
          const t = late % stage.duration, ear = ears(e.at, scales ? e.t : t);
          // A sound that swells is often silent. What nobody can hear needs no place in the plan.
          if (ear.left * hit.level === 0 && ear.right * hit.level === 0) continue;
          const touches = banks.get(hit.pitch) ?? [];
          touches.push([fine(t), fine(contactTime(clamp(hit.hardness, 0, 1))), fine(ear.left * hit.level), fine(ear.right * hit.level)]);
          banks.set(hit.pitch, touches);
        }
      }
      return { id: s.id, title: s.title, level: s.values.level, tracks: [], banks: [...banks].map(([pitch, touches]) => ({ modes: modesOf(s.body, pitch), touches })) };
    }),
  };
}

/** Middle of the distances at which the film is in focus. A part at this distance is as loud as its sound says. */
function usualDistance(stage: Stage): number {
  const all = Array.from({ length: 48 }, (_, i) => { const p = stage.pose(((i + 0.5) / 48) * stage.duration); return length(sub(p.target, p.position)); }).sort((a, b) => a - b);
  return all[24];
}
/** The camera is the ear. Loudness falls with distance, and the place across the frame decides the side. */
export function hear(p: CameraPose, at: Vec3, usual: number, share: number): { left: number; right: number } {
  const to = sub(at, p.position), far = Math.max(1e-6, length(to)), forward = normalize(sub(p.target, p.position)), right = normalize(cross(forward, p.up ?? [0, 1, 0]));
  const gain = Math.min(4, usual / far) ** share, depth = Math.max(far * 0.2, dot(to, forward)), across = clamp((dot(to, right) / depth) * (p.focalLength / 18), -1, 1) * 0.6 * share;
  const a = ((across + 1) * Math.PI) / 4;
  return { left: gain * Math.cos(a), right: gain * Math.sin(a) };
}

/** What a cooked scene offers. The shape is small, so that this package needs nothing of the runtime. */
export interface CookedLike<S> {
  readonly document: { readonly duration: number; readonly loop: boolean; readonly seed: number; readonly metresPerUnit: number; readonly nodes: readonly { readonly id: string; readonly generator: string; readonly label?: string; readonly params?: object }[]; readonly tracks?: readonly ParamTrack[] };
  shotAt(t: number): S;
  pose(shot: S, t: number): CameraPose;
  outputOf(r: { readonly node: string; readonly output: string }): unknown;
}
/**
 * Strength of an animated value. A light is energy, and energy is the square of an amplitude, so the root makes a sound
 * exactly as strong as the light. A value that nobody animates is always at its highest.
 */
function swellOf(d: CookedLike<unknown>['document'], name: string): Swell | undefined {
  const dot = name.indexOf('.'), id = name.slice(0, dot), param = name.slice(dot + 1), node = d.nodes.find((n) => n.id === id), track = d.tracks?.find((t) => t.node === id && t.param === param);
  if (!node || dot < 1) return undefined;
  const title = `${node.label ?? id}, ${param}`;
  if (!track) return { title, at: () => 1 };
  const at = (t: number): number => { const v = sampleTrack(track, t); return typeof v === 'number' ? Math.max(0, v) : NaN; }, top = Math.max(...Array.from({ length: 481 }, (_, i) => at((i / 480) * d.duration)), ...track.keys.map((k) => at(k.t)));
  return Number.isFinite(top) ? { title, at: (t) => (top > 0 ? Math.sqrt(Math.min(1, at(t) / top)) : 0) } : undefined;
}
/**
 * Collects the events of every node that has some, the camera of the cut and the animated values. Name the whole document
 * when only a part of it is cooked, so that sounds can swell with parts that make no sound.
 */
export function stageOf<S>(cooked: CookedLike<S>, whole: CookedLike<S>['document'] = cooked.document): Stage {
  const d = cooked.document, streams = new Map<string, EventStream>();
  for (const n of d.nodes) {
    let events: EventsValue | undefined;
    try { events = cooked.outputOf({ node: n.id, output: 'events' }) as EventsValue | undefined; } catch { /* A node that is not part of the picture is not cooked. */ }
    if (events?.kind === 'events') for (const [name, s] of Object.entries(events.streams)) streams.set(`${n.id}.${name}`, s);
  }
  return { duration: d.duration, loop: d.loop, seed: d.seed, metresPerUnit: d.metresPerUnit, pose: (t) => cooked.pose(cooked.shotAt(t), t), stream: (n) => streams.get(n), names: [...streams.keys()], value: (n) => swellOf(whole, n) };
}
