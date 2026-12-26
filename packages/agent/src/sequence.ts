import * as z from 'zod';
import { GenesisError } from '@genesis/sdk';
import { HIDDEN } from './scene-data.ts';

/** Cuts, holds and overlaps are integer film frames. The first frame is zero, the end is exclusive. */
const frame = z.number().int().min(0).max(999_999);
const length = frame.min(1);
export const clipId = z.string().regex(/^c-[0-9a-f]{12}$/);
const title = z.string().trim().min(1).max(160).refine((s) => !HIDDEN.test(s) && !/[\n\r\t]/.test(s));
const shot = z.string().min(1).max(200).refine((s) => !HIDDEN.test(s));
const scene = z.string().regex(/^s-[0-9a-f]{12}$/);
const clip = z.strictObject({ id: clipId, splitFrom: clipId.optional(), scene, shot, from: frame, frames: length, hold: frame, over: frame });
export const sequence = z.strictObject({
  clips: z.array(clip).max(512).refine((a) => new Set(a.map((x) => x.id)).size === a.length),
  moments: z.array(z.strictObject({ frame, title })).max(1000).refine((a) => a.every((m, i) => !i || m.frame > a[i - 1].frame)),
  fade: frame,
});
export type Sequence = z.infer<typeof sequence>;
export type Clip = z.infer<typeof clip>;
export const emptySequence = (): Sequence => ({ clips: [], moments: [], fade: 0 });
const timing = {
  from: frame.optional().describe('First source frame on the film clock. Defaults to the start of this shot.'),
  frames: length.optional().describe('Moving frames. Defaults to the remaining length of this shot.'),
  hold: frame.optional().describe('Extra frames of the final image.'),
  over: frame.optional().describe('Overlap the end of the previous clip by this many frames for a dissolve. First clip fades from black.'),
};
const before = clipId.optional().describe('Insert before this clip. Omit for the end.');
export const cutEdit = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('insert'), scene, shot, ...timing, before }),
  z.strictObject({ op: z.literal('update'), clip: clipId, shot: shot.optional(), ...timing }),
  z.strictObject({ op: z.literal('split'), clip: clipId, offset: length.describe('Frames from the start of the clip to the cut.') }),
  z.strictObject({ op: z.literal('duplicate'), clip: clipId }),
  z.strictObject({ op: z.literal('move'), clip: clipId, before }),
  z.strictObject({ op: z.literal('remove'), clip: clipId }),
  z.strictObject({ op: z.literal('mark'), frame, title }),
  z.strictObject({ op: z.literal('unmark'), frame }),
  z.strictObject({ op: z.literal('fade'), frames: frame.describe('Fade the end to black over this many frames.') }),
]);
export type CutEdit = z.infer<typeof cutEdit>;
export interface CutSource {
  id: string; title: string; duration: number;
  shots: readonly { id: string; start: number; end: number }[];
}
export interface Placed extends Clip { at: number; until: number }
export interface Timeline { clips: Placed[]; total: number; fade: number }

/** The one calculation used for editing, preview, cues and rendering. */
export function timeline(cut: Sequence): Timeline {
  let total = 0;
  const clips = cut.clips.map((c, i) => {
    const at = total - (i ? c.over : 0);
    total = at + c.frames + c.hold;
    return { ...c, at, until: total };
  });
  return { clips, total, fade: cut.fade };
}
interface Sample { clip: Placed; frame: number }
export interface Playhead extends Sample { previous?: Sample; mix: number }
const sample = (clip: Placed, t: number): Sample => ({ clip, frame: clip.from + Math.min(t - clip.at, clip.frames - 1) });
export function currentAt(line: Timeline, t: number): Playhead | undefined {
  if (!Number.isInteger(t) || t < 0 || t >= line.total) return;
  const i = line.clips.findLastIndex((c) => c.at <= t), c = line.clips[i], n = t - c.at;
  if (i > 0 && n < c.over) return { ...sample(c, t), previous: sample(line.clips[i - 1], t), mix: (n + 1) / (c.over + 1) };
  const mix = n < c.over ? n / c.over : t >= line.total - line.fade ? (line.total - t - 1) / line.fade : 1;
  return { ...sample(c, t), mix };
}
export function timecode(n: number, fps: number): string {
  const sec = Math.floor(n / fps), h = Math.floor(sec / 3600);
  return (h ? h + ':' : '') + [Math.floor(sec / 60) % 60, sec % 60, n % fps].map((x, i) => String(x).padStart(i === 2 && fps > 100 ? 3 : 2, '0')).join(':');
}

function problem(message: string): never { throw new GenesisError({ code: 'sequence.edit', message, severity: 'error' }); }
interface Fault { key: string; excess: number; message: string }
function faults(cut: Sequence, sources: readonly CutSource[], fps: number): Fault[] {
  const { clips, total } = timeline(cut), issues: Fault[] = [];
  const check = (key: string, excess: number, message: string) => { if (excess > 0) issues.push({ key, excess, message }); };
  check('length', total - 999_999, 'Keep the cut under one million frames.');
  clips.forEach((c, i) => {
    const s = sources.find((v) => v.id === c.scene), where = `Clip ${i + 1}`;
    if (!s?.shots.some((v) => v.id === c.shot)) check(c.id + '/shot/' + c.shot, 1, `${where} needs the shot “${c.shot}”. Choose a camera in the sequence.`);
    if (s) check(c.id + '/end', c.from + c.frames - Math.round(s.duration * fps), `${where} runs past the end of ${s.title}. Trim it or hold its final frame.`);
    check(c.id + '/over', 1 + c.over + (clips[i + 1]?.over ?? cut.fade) - c.frames - c.hold, `${where} needs at least one full frame between transitions. Shorten a fade or dissolve.`);
  });
  if (!clips.length) check('empty', cut.fade, 'Add a clip before fading out.');
  return issues;
}
export function cutProblems(cut: Sequence, sources: readonly CutSource[], fps: number): string[] {
  return faults(cut, sources, fps).map((v) => v.message);
}
export interface ClipCopy { source: string; created: string; split?: number; /** The clip before the split. */ was?: Placed }
export function editSequence(original: Sequence, changes: readonly CutEdit[], sources: readonly CutSource[], fps: number, next: () => string, copies?: ClipCopy[]): Sequence {
  const cut = structuredClone(original), { clips } = cut;
  const find = (id?: string): number => {
    if (!id) return clips.length;
    const i = clips.findIndex((c) => c.id === id);
    return i < 0 ? problem('This clip is gone. Refresh the film first.') : i;
  };
  for (const e of changes) {
    if (e.op === 'mark' || e.op === 'unmark') {
      cut.moments = cut.moments.filter((m) => m.frame !== e.frame);
      if (e.op === 'mark') {
        if (e.frame >= timeline(cut).total) problem('Choose a frame inside the film.');
        cut.moments.push({ frame: e.frame, title: e.title }); cut.moments.sort((a, b) => a.frame - b.frame);
      }
    } else if (e.op === 'fade') cut.fade = e.frames;
    else if (e.op === 'insert') {
      const camera = sources.find((s) => s.id === e.scene)?.shots.find((s) => s.id === e.shot);
      if (!camera) problem('Choose a shot from a scene in this film.');
      const from = e.from ?? Math.round(camera.start * fps), frames = e.frames ?? Math.round(camera.end * fps) - from;
      if (frames < 1) problem('Choose at least one frame to add.');
      clips.splice(find(e.before), 0, { id: next(), scene: e.scene, shot: e.shot, from, frames, hold: e.hold ?? 0, over: e.over ?? 0 });
    } else {
      const i = find(e.clip), c = clips[i];
      if (e.op === 'remove') { clips.splice(i, 1); if (!clips.length) cut.fade = 0; }
      if (e.op === 'move' && e.before !== c.id) { clips.splice(i, 1); clips.splice(find(e.before), 0, c); }
      if (e.op === 'duplicate') {
        const id = next();
        copies?.push({ source: c.id, created: id });
        clips.splice(i + 1, 0, { ...c, id, splitFrom: undefined });
      }
      if (e.op === 'update') for (const k of ['shot', 'from', 'frames', 'over', 'hold'] as const) {
        if (e[k] !== undefined) Object.assign(c, { [k]: e[k] });
      }
      if (e.op === 'split') {
        if (e.offset >= c.frames || e.offset <= c.over) problem('Split inside a moving shot, after its transition.');
        const id = next();
        copies?.push({ source: c.id, created: id, split: e.offset, was: timeline(cut).clips[i] });
        clips.splice(i + 1, 0, { ...c, id, splitFrom: c.splitFrom ?? c.id, from: c.from + e.offset, frames: c.frames - e.offset, over: 0 });
        c.frames = e.offset; c.hold = 0;
      }
    }
  }
  // The scene may have got shorter or lost a camera. Repair one clip at a time.
  const parsed = sequence.parse(cut), before = new Map(faults(original, sources, fps).map((v) => [v.key, v.excess]));
  for (const f of faults(parsed, sources, fps)) if (f.excess > (before.get(f.key) ?? 0)) problem(f.message);
  return parsed;
}
