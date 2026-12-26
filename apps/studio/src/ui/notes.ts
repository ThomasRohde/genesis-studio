import type { Music } from '@genesis/agent/mix';

export type Note = Music['notes'][number];
export type Draft = { music: Music; at: number; frames: number; title: string };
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
