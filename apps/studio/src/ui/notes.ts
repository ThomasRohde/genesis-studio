import type { MixEdit, Music, Track } from '@genesis/agent/mix';

export type Note = Music['notes'][number];
export type Draft = { music: Music; at: number; frames: number; title: string };
export type ScoreDraft = { draft: Draft; track?: Track };
export const instruments = { felt: 'Felt piano', glass: 'Glass', organ: 'Organ', bowed: 'Bowed strings' };
export const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const pitchName = (pitch: number) => {
  const name = Math.round(pitch), cents = Math.round(100 * (pitch - name));
  return names[name % 12] + (Math.floor(name / 12) - 1) + (cents ? ` ${cents > 0 ? '+' : ''}${cents}¢` : '');
};
export const initial = (): Music => ({
  instrument: 'felt', tempo: 96, attack: .008, release: 1.15, colour: .53, decay: 1.8, amount: .21,
  notes: [{ beat: 0, beats: .9, pitch: 62, level: .76 }, { beat: 1, beats: .46, pitch: 69, level: .6 },
    { beat: 1.5, beats: 1.5, pitch: 65, level: .54 }, { beat: 3, beats: .8, pitch: 64, level: .48 }],
});
export const pageSize = 16, rows = 24;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const pageOf = (beat: number) => Math.floor(Math.max(0, beat) / pageSize) * pageSize;
export const bottom = (pitch: number) => clamp(Math.floor(pitch) - rows / 2, 0, 128 - rows);
export const noteAt = (x: number, y: number, beat: number, low: number, step: number) => ({
  beat: beat + clamp(Math.floor(x * pageSize / step) * step, 0, pageSize - step),
  pitch: low + rows - 1 - clamp(Math.floor(y * rows), 0, rows - 1),
});
export const beatFrame = (beat: number, fps: number, tempo: number, start: number) =>
  start + Math.round(beat * 60 * fps / tempo);
export const frameBeat = (frame: number, fps: number, tempo: number, start: number) =>
  (frame - start) * tempo / (60 * fps);
export function nextBeat(note: Note, page: number): number | undefined {
  const b = note.beat < page || note.beat >= page + pageSize ? page : note.beat + note.beats;
  return b <= 100000 ? b : undefined;
}

/** The editor writes only the name, position, length and phrase. Let concurrent fader changes stand. */
export function scoreConflict(original: Track | undefined, tracks: Track[]): boolean {
  if (!original) return false;
  const now = tracks.find((t) => t.id === original.id);
  return !now || now.title !== original.title || now.at !== original.at || now.frames !== original.frames ||
    now.from !== original.from || JSON.stringify(now.source) !== JSON.stringify(original.source);
}

export function scoreEdit(draft: Draft, copy: boolean, original?: Track): MixEdit {
  const fields = { ...draft, title: draft.title.trim() };
  if (!original) return { op: 'add', role: 'music', ...fields };
  if (!copy) return { op: 'set', track: original.id, ...fields };
  const { role, gain, from, fadeIn, fadeOut, points } = original;
  return { op: 'add', ...fields, role, gain, from, fadeIn, fadeOut, points, mute: true,
    title: fields.title.slice(0, 112) + ' · Draft' };
}
