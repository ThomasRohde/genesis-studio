import { GenesisError, type Contact } from '@genesis/sdk';
import { SPECS, type Family, type ValuesOf, type ValueSpec } from './values.ts';

/**
 * A soundtrack is code: sounds that listen to events of the scene, bodies that ring, a room and a mix. The numbers in
 * `values` are written as plain numbers, because the studio and the agents find and change them there.
 */
interface Part<F extends Family> { readonly family: F; readonly id: string; readonly title: string; readonly values: ValuesOf<F> }

/** Speed of sound along a bar, in metres per second. It follows from stiffness and density. */
export const MATERIALS = { steel: 5050, brass: 3480, bronze: 3650, glass: 5300, sapphire: 10000 } as const;
export type MaterialName = keyof typeof MATERIALS;
export interface Body extends Part<'bar'> { readonly material: MaterialName }
export interface Room extends Part<'room'> {}
export interface Mix extends Part<'mix'> { /** Distances count against what the camera looks at in that moment, not over the whole film. For a scene whose size changes on the way, such as an endless descent. */ readonly scales?: boolean }

/** What one contact becomes. Whatever a `play` function leaves out keeps its usual value. */
export interface Hit { readonly level: number; readonly hardness: number; /** Semitones above the pitch of the body. */ readonly pitch: number; /** Seconds after the event, such as the end of a movement that begins with it. */ readonly after: number }
export interface Heard extends Contact { /** Counts the contacts of this sound from 0. */ readonly index: number; /** When the movement that begins here comes to its end, if the scene says so. */ readonly until?: number }
/** One note, several for a chord or a run, or null for silence. */
export type Played = Partial<Hit> | readonly Partial<Hit>[] | null;
/** `with` names a value of the scene that is animated, such as `light.key`. The sound swells and fades with it. */
interface Swells { readonly with?: string }
export interface Strike extends Part<'strike'>, Swells { /** Streams of the scene as `node.stream`, such as `train.ring`. */ readonly on: readonly string[]; readonly body: Body; readonly play?: (e: Heard, v: ValuesOf<'strike'>) => Played }
export interface Roll extends Part<'roll'>, Swells { readonly on: readonly string[]; readonly body: Body }
export interface Melody extends Part<'melody'>, Swells { readonly on: readonly string[]; readonly body: Body; /** Semitones above the pitch of the body. */ readonly scale: readonly number[]; readonly play?: (e: Heard, v: ValuesOf<'melody'>) => Played }
export type Instrument = 'felt' | 'organ' | 'glass' | 'bowed';
/** Beat zero is the first sample. Pitch is a MIDI note number, with fractional semitones allowed. */
export interface Note { beat: number; beats: number; pitch: number; level?: number; pan?: number }
export interface Phrase extends Part<'phrase'>, Swells {
  readonly instrument: Instrument; readonly notes: readonly Note[];
  readonly on: readonly string[]; readonly body?: never;
}
export type Sound = Strike | Roll | Melody | Phrase;
export interface Soundtrack { readonly scene: string; readonly title: string; readonly sounds: readonly Sound[]; readonly room: Room; readonly mix: Mix }

const bad = (path: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code: 'sound.value', message, path, ...(hint ? { hint } : {}) });
function checked<F extends Family, P extends Part<F>>(family: F, part: Omit<P, 'family'>): P {
  const p = part as unknown as Part<F>, specs = SPECS[family] as Record<string, ValueSpec>, values = p.values as Record<string, number>;
  if (!/^[a-z][a-z0-9-]*$/.test(p.id)) throw bad(p.id, `"${p.id}" is not an id`, 'use small letters, digits and hyphens');
  for (const k of Object.keys(values)) if (!specs[k]) throw bad(`${p.id}.${k}`, `${p.title} has no value "${k}"`, `values: ${Object.keys(specs).join(', ')}`);
  for (const [k, s] of Object.entries(specs)) {
    const v = values[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(`${p.id}.${k}`, `${p.title} needs a number for "${k}"`);
    if (v < s.min || v > s.max || (s.whole && !Number.isInteger(v))) throw bad(`${p.id}.${k}`, `${k} is ${v}, and it must be ${s.whole ? 'a whole number ' : ''}from ${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ''}`);
  }
  return { ...part, family } as unknown as P;
}
export const defineBody = (b: Omit<Body, 'family'>): Body => checked<'bar', Body>('bar', b);
export const defineStrike = (s: Omit<Strike, 'family'>): Strike => checked<'strike', Strike>('strike', s);
export const defineRoll = (s: Omit<Roll, 'family'>): Roll => checked<'roll', Roll>('roll', s);
export const defineMelody = (s: Omit<Melody, 'family'>): Melody => checked<'melody', Melody>('melody', s);
export function definePhrase(s: Omit<Phrase, 'family' | 'on'>): Phrase {
  if (!['felt', 'organ', 'glass', 'bowed'].includes(s.instrument) || !Array.isArray(s.notes) || s.notes.length > 8192)
    throw bad(s.id, 'Choose an instrument and up to 8192 notes.');
  for (const [i, n] of s.notes.entries()) {
    const { beat, beats, pitch, level = 1, pan = 0 } = n;
    if (![beat, beats, pitch, level, pan].every(Number.isFinite) || beat < 0 || beats <= 0 || beats > 1024 ||
        pitch < 0 || pitch > 127 || level < 0 || level > 1 || Math.abs(pan) > 1) throw bad(s.id, `Check the time, pitch and level of note ${i + 1}.`);
  }
  return checked<'phrase', Phrase>('phrase', { ...s, on: [] });
}
export const defineRoom = (r: Omit<Room, 'family'>): Room => checked<'room', Room>('room', r);
export const defineMix = (m: Omit<Mix, 'family'>): Mix => checked<'mix', Mix>('mix', m);
export function defineSoundtrack(s: Soundtrack): Soundtrack {
  const seen = new Map<string, unknown>();
  for (const p of partsOf(s)) {
    if (seen.has(p.id) && seen.get(p.id) !== p) throw bad(p.id, `two parts are called "${p.id}"`);
    seen.set(p.id, p);
  }
  return s;
}
export type AnyPart = Sound | Body | Room | Mix;
/** Sounds first, then their bodies, the room and the mix. */
export const partsOf = (s: Soundtrack): AnyPart[] => [...s.sounds, ...new Set(s.sounds.flatMap((x) => x.body ? [x.body] : [])), s.room, s.mix];
/** Names of the define functions, for tools that look for values in source text. */
export const DEFINERS: Readonly<Record<string, Family>> = { definePhrase: 'phrase', defineBody: 'bar', defineStrike: 'strike', defineRoll: 'roll', defineMelody: 'melody', defineRoom: 'room', defineMix: 'mix' };
