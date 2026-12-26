import * as z from 'zod';
import { GenesisError } from '@genesis/sdk';
import { clipId, type Timeline, type Sequence, type ClipCopy } from './sequence.ts';
import { HIDDEN } from './scene-data.ts';

const frame = z.number().int().min(0).max(999_999), frames = frame.min(1), db = z.number().min(-80).max(18);
export const audioId = z.string().regex(/^[ac]-[0-9a-f]{12}$/);
const trackId = z.string().regex(/^a-[0-9a-f]{12}$/);
const scene = z.string().regex(/^s-[0-9a-f]{12}$/);
const title = z.string().trim().min(1).max(120).refine((s) => !HIDDEN.test(s) && !/[\n\r\t]/.test(s));
const take = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,100}\.wav$/i);
const role = z.enum(['effects', 'ambience', 'music', 'voice']);
const points = z.array(z.strictObject({ frame, db })).max(128).refine((a) => a.every((k, i) => !i || k.frame > a[i - 1].frame));
const levels = { gain: db, mute: z.boolean(), fadeIn: frame, fadeOut: frame };
const link = z.strictObject({ clip: clipId, lead: frame, tail: frame, ...levels, fadeIn: frame.optional(), fadeOut: frame.optional(),
  // How much of a split sound lies in the pieces around this one, while a fade runs across the join.
  before: frames.optional(), after: frames.optional() });
const unit = z.number().min(0).max(1);
const notes = z.array(z.strictObject({
  beat: z.number().min(0).max(100_000).describe('Start beat. Zero is the beginning of the phrase.'),
  beats: z.number().positive().max(1024).describe('Duration in beats. Notes may overlap.'),
  pitch: z.number().min(0).max(127).describe('MIDI pitch. Middle C is 60. Fractional semitones are allowed.'),
  level: unit.optional(), pan: z.number().min(-1).max(1).optional(),
})).min(1).max(8192);
const music = z.strictObject({
  instrument: z.enum(['felt', 'glass', 'organ', 'bowed']), notes,
  tempo: z.number().min(20).max(300).default(96), attack: z.number().min(.001).max(4).default(.012),
  release: z.number().min(.01).max(10).default(.85), colour: unit.default(.56),
  decay: z.number().min(.1).max(8).default(1.7), amount: unit.default(.18),
});
export type Music = z.infer<typeof music>;
const track = z.strictObject({ id: trackId, title, role, at: frame, from: frame, frames, ...levels, points,
  source: z.union([z.strictObject({ scene }), z.strictObject({ music }), z.strictObject({ take, hash: z.string().regex(/^[a-f0-9]{64}$/), kind: z.enum(['Imported', 'Generated']) })]) });
export const mix = z.strictObject({ master: db,
  links: z.array(link).max(512).refine((a) => new Set(a.map((x) => x.clip)).size === a.length),
  tracks: z.array(track).max(128).refine((a) => new Set(a.map((x) => x.id)).size === a.length),
});
export type Mix = z.infer<typeof mix>;
export type Track = Mix['tracks'][number];
export const musicSeconds = 300;
export const fitsMusic = (m: Mix, fps: number) => m.tracks.every((t) =>
  !('music' in t.source) || t.from + t.frames <= musicSeconds * fps);
export type Recording = Extract<Track['source'], { take: string }>;
export interface Lane extends Omit<Track, 'role'> {
  role: Track['role'] | 'scene';
  lead: number; tail: number; before?: number; after?: number;
}
export interface SoundScene { id: string; title: string; duration: number; score: readonly unknown[] }
export const emptyMix = (): Mix => ({ master: 0, links: [], tracks: [] });
const fader = { gain: db.optional().describe('Gain in dB. 0 is unchanged.'), mute: z.boolean().optional(), fadeIn: frame.optional(), fadeOut: frame.optional() };
const control = { ...fader, points: points.optional().describe('A level curve. Increasing frame offsets from the start of this sound and additional dB at each key.') };
export const mixEdit = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('master'), gain: db }),
  z.strictObject({ op: z.literal('link'), clip: clipId, ...fader, lead: frame.optional(), tail: frame.optional(), reset: z.boolean().optional() }),
  z.strictObject({ op: z.literal('add'), scene: scene.optional(), take: take.optional(), music: music.optional(), title, role, at: frame, from: frame.optional(), frames, ...control }),
  z.strictObject({ op: z.literal('set'), track: trackId, music: music.optional(), title: title.optional(), role: role.optional(), at: frame.optional(), from: frame.optional(), frames: frames.optional(), ...control }),
  z.strictObject({ op: z.literal('remove'), track: trackId }),
]);
export type MixEdit = z.infer<typeof mixEdit>;
const bad = (message: string): never => { throw new GenesisError({ code: 'mix.edit', message, severity: 'error' }); };
const base = { gain: 0, mute: false, tail: 0, lead: 0 };

/** A linked effect is placed by the picture. Independent sounds keep their position on the film clock. */
export function arrange(m: Mix, line: Timeline, scenes: readonly SoundScene[], fps: number): Lane[] {
  const lanes: Lane[] = [];
  for (const [i, c] of line.clips.entries()) {
    const scene = scenes.find((v) => v.id === c.scene);
    if (!scene?.score.length) continue;
    const link = m.links.find((v) => v.clip === c.id), lead = Math.min(link?.lead ?? 0, c.from, c.at);
    const tail = Math.max(0, Math.min(link?.tail ?? 0, Math.round(scene.duration * fps) - c.from - c.frames));
    const incoming = c.over, outgoing = line.clips[i + 1]?.over ?? line.fade;
    lanes.push({ id: c.id, source: { scene: c.scene }, title: scene.title, role: 'scene',
      at: c.at - lead, from: c.from - lead, frames: c.frames + lead + tail, lead, tail, points: [],
      gain: link?.gain ?? 0, mute: link?.mute ?? false, fadeIn: link?.fadeIn ?? incoming,
      ...(link?.before ? { before: link.before } : {}), ...(link?.after ? { after: link.after } : {}),
      fadeOut: link?.fadeOut ?? Math.max(0, outgoing - Math.max(0, c.hold - tail)) });
  }
  return lanes.concat(m.tracks.map((t) => ({ ...t, lead: 0, tail: 0 })));
}
/** Split carries the head and tail on the two outer edges. A fade that is longer than its piece runs on in the next one. Later dupes may themselves be split in the same edit. */
export function followCut(original: Mix, cut: Sequence, copies: ClipCopy[]): Mix {
  const m = structuredClone(original);
  for (const { source, created, split, was } of copies) {
    const v = m.links.find((x) => x.clip === source);
    if (!v) continue;
    const fresh = { ...v, clip: created };
    if (split !== undefined) {
      const head = split + Math.min(v.lead, was?.from ?? 0, was?.at ?? 0), rest = (was?.frames ?? split) - split + v.tail;
      v.after = (v.after ?? 0) + rest; fresh.before = (v.before ?? 0) + head;
      if ((v.fadeOut ?? 0) <= v.after) { delete v.fadeOut; delete v.after; }
      if ((fresh.fadeIn ?? 0) <= fresh.before) { delete fresh.fadeIn; delete fresh.before; }
      v.tail = fresh.lead = 0;
    }
    m.links.push(fresh);
  }
  m.links = m.links.filter((v) => cut.clips.some((c) => c.id === v.clip));
  return m;
}
export function changeMix(original: Mix, edits: MixEdit[], line: Timeline, scenes: readonly SoundScene[], fps: number,
  next: () => string, recording: (name: string) => Recording): Mix {
  const m = structuredClone(original);
  const score = (id: string) => scenes.find((s) => s.id === id && s.score.length) ?? bad('Choose a scene with sound code.');
  for (const e of edits) {
    if (e.op === 'master') m.master = e.gain;
    else if (e.op === 'link') {
      const { op: _op, clip, reset, ...values } = e;
      const c = line.clips.find((v) => v.id === clip) ?? bad('Choose a clip in this cut.');
      const s = score(c.scene);
      if ((e.lead ?? 0) > Math.min(c.at, c.from)) bad('Start the sound inside the scene and the film.');
      if ((e.tail ?? 0) > Math.round(s.duration * fps) - c.from - c.frames) bad('The tail runs past the end of the source scene.');
      const prior = m.links.find((x) => x.clip === clip);
      m.links = m.links.filter((x) => x.clip !== clip);
      if (!reset) {
        const next = { ...base, ...prior, clip, ...values };
        // A new fade belongs to this piece alone.
        if (e.fadeIn !== undefined) delete next.before;
        if (e.fadeOut !== undefined) delete next.after;
        m.links.push(next);
      }
    } else if (e.op === 'add') {
      const { op: _op, scene, take, music, ...fields } = e;
      if ([scene, take, music].filter(Boolean).length !== 1) bad('Choose one source, a scene score, an instrument or a recording.');
      const source = music ? { music } : take ? recording(take) : { scene: score(scene!).id };
      m.tracks.push({ id: next(), source, from: 0, gain: 0, mute: false, fadeIn: 0, fadeOut: 0, points: [], ...fields });
    } else {
      const { op, track } = e;
      const i = m.tracks.findIndex((v) => v.id === track);
      if (i < 0) bad('Choose an existing track.');
      if (op === 'remove') m.tracks.splice(i, 1);
      else {
        const { op: _kind, track: _id, music, ...fields } = e;
        if (music) {
          if (!('music' in m.tracks[i].source)) bad('Choose an instrument track to edit its notes.');
          m.tracks[i].source = { music };
        }
        Object.assign(m.tracks[i], fields);
      }
    }
    const t = e.op === 'add' ? m.tracks.at(-1) : e.op === 'set' ? m.tracks.find((v) => v.id === e.track) : undefined;
    if (t && (e.op === 'add' || e.op === 'set' && (e.at !== undefined || e.frames !== undefined || e.from !== undefined))) {
      if (t.at >= line.total) bad('Place this cue inside the film.');
      if ('scene' in t.source && t.from + t.frames > Math.round(score(t.source.scene).duration * fps)) bad('Trim this sound to fit the source scene.');
    }
  }
  if (m.tracks.length > 128) bad('Keep at most 128 independent tracks.');
  if (!fitsMusic(m, fps))
    bad('Keep each music cue within five minutes. Place another cue after it for a longer score.');
  return mix.parse(m);
}
