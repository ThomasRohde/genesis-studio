import { partsOf, type AnyPart, type Soundtrack } from './define.ts';
import type { EventStream } from '@genesis/sdk';
import type { Swell } from './plan.ts';
import { SPECS, type Family, type ValueSpec } from './values.ts';

/** The soundtrack as boxes and lines: event, strike or friction, body, room, mix. The code is the source, this is a view of it. */
export type Column = 'event' | 'sound' | 'body' | 'room' | 'mix';
export interface NetworkValue extends ValueSpec { /** Such as `teeth.hardness`. Commands and the editor use this name. */ readonly id: string; readonly name: string; readonly value: number }
export interface NetworkBox { readonly id: string; readonly column: Column; readonly family: Family | 'event'; readonly title: string; readonly says: string; readonly values: readonly NetworkValue[]; /** Sounds that pass through this box. */ readonly sounds: readonly string[] }
export interface Network { readonly boxes: readonly NetworkBox[]; readonly lines: readonly (readonly [from: string, to: string])[] }

const FAMILY: Record<Family, { column: Column; says: string }> = {
  strike: { column: 'sound', says: 'Strike' }, roll: { column: 'sound', says: 'Friction' }, melody: { column: 'sound', says: 'Melody rule' },
  phrase: { column: 'sound', says: 'Musical phrase' },
  bar: { column: 'body', says: 'Ringing body' }, room: { column: 'room', says: 'Echoes of the space' }, mix: { column: 'mix', says: 'Everything together' },
};
export const valuesOf = (p: AnyPart): NetworkValue[] => Object.entries(SPECS[p.family] as Record<string, ValueSpec>).map(([name, spec]) => ({ ...spec, name, id: `${p.id}.${name}`, value: (p.values as unknown as Record<string, number>)[name] }));

export function networkOf(track: Soundtrack, stream: (name: string) => EventStream | undefined = () => undefined, value: (name: string) => Swell | undefined = () => undefined): Network {
  const boxes: NetworkBox[] = [], lines: [string, string][] = [], all = track.sounds.map((s) => s.id);
  for (const name of new Set(track.sounds.flatMap((s) => s.on))) {
    const found = stream(name);
    boxes.push({ id: name, column: 'event', family: 'event', title: found?.title ?? name, says: found?.says ?? 'The scene does not have this event', values: [], sounds: track.sounds.filter((s) => s.on.includes(name)).map((s) => s.id) });
  }
  for (const name of new Set(track.sounds.flatMap((s) => (s.with === undefined ? [] : [s.with])))) boxes.push({ id: name, column: 'event', family: 'event', title: value(name)?.title ?? name, says: value(name) ? 'Sounds grow and fade with it' : 'The scene does not have this value', values: [], sounds: track.sounds.filter((s) => s.with === name).map((s) => s.id) });
  for (const p of partsOf(track)) {
    const f = FAMILY[p.family], through = p.family === 'bar' ? track.sounds.filter((s) => s.body === p).map((s) => s.id) : p.family === 'room' || p.family === 'mix' ? all : [p.id];
    boxes.push({ id: p.id, column: f.column, family: p.family, title: p.title, says: p.family === 'bar' ? `Bar of ${p.material}` : p.family === 'phrase' ? `${p.instrument} · ${p.notes.length} notes` : f.says, values: valuesOf(p), sounds: through });
  }
  for (const s of track.sounds) { for (const e of s.on) lines.push([e, s.id]); if (s.with !== undefined) lines.push([s.with, s.id]); lines.push([s.id, s.body?.id ?? track.room.id]); }
  for (const b of new Set(track.sounds.flatMap((s) => s.body ? [s.body] : []))) lines.push([b.id, track.room.id]);
  lines.push([track.room.id, track.mix.id]);
  return { boxes, lines };
}
