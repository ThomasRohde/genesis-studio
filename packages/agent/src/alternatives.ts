import type { SceneDocument, SceneEdit } from '@genesis/sdk';
import { currentAt, cutProblems, editSequence, timeline, type ClipCopy, type Timeline } from './sequence.ts';
import { changeMix, followCut, type Recording } from './mix.ts';
import { filmError as fail, still, type Comment, type PickChange, type Review, type Snapshot, type TakeInfo } from './production.ts';
import type { Proposal } from './production-commands.ts';
import { backEdits, changesOf, changeText, placeName, same, type Change } from './work-changes.ts';

/** Use the live registry to check exactly the same edits as a scene trial. */
export type Trial = (doc: SceneDocument, edits: SceneEdit[]) => Promise<SceneDocument>;
const cards = (s: Snapshot) => s.sources.map(({ id, document, score }) => ({ id, title: document.title, duration: document.duration, shots: document.shots, score }));
function checked(state: Snapshot): Snapshot {
  const { cut, sources } = still.parse(state);
  const [problem] = cutProblems(cut.sequence, cards(state), cut.fps);
  if (problem) throw fail('combine', problem);
  for (const { source } of cut.mix.tracks) if ('scene' in source && !sources.find((s) => s.id === source.scene)?.score.length)
    throw fail('combine', 'Choose the score that this soundtrack needs.');
  for (const link of cut.mix.links) {
    const clip = cut.sequence.clips.find((c) => c.id === link.clip);
    if (!clip || !sources.find((s) => s.id === clip.scene)?.score.length)
      throw fail('combine', 'Choose a compatible sequence and soundtrack together.');
  }
  return { cut, sources };
}

export async function vary(original: Snapshot, edit: Proposal, trial: Trial, idFor: (type: string) => string, recording: (name: string) => Recording): Promise<Snapshot> {
  const state = structuredClone(original), { cut } = state;
  for (const { scene, edits } of edit.picture ?? []) {
    const s = state.sources.find((v) => v.id === scene);
    if (!s) throw fail('scene', 'Choose a scene of this take.');
    const d = await trial(s.document, edits as SceneEdit[]);
    if (d.name !== s.document.name) throw fail('scene', 'The working name belongs to the film.');
    s.document = d;
  }
  const sources = cards(state), copies: ClipCopy[] = [];
  if (edit.cut?.length) {
    cut.sequence = editSequence(cut.sequence, edit.cut, sources, cut.fps, () => idFor('c'), copies);
    cut.mix = followCut(cut.mix, cut.sequence, copies);
  }
  if (edit.audio?.length) cut.mix = changeMix(cut.mix, edit.audio, timeline(cut.sequence), sources, cut.fps, () => idFor('a'), recording);
  if (same(state, original)) throw fail('same', 'This take is identical. Try a different change.');
  return checked(state);
}

export interface Difference { key: string; group: string; label: string; detail: string }
export interface Comparison { info: TakeInfo; changes: Difference[]; timing: Timeline; fps: number; scenes: { id: string; document: SceneDocument }[] }
interface Option { item: Difference; scene?: string; setting?: Change }
/** Only the server determines what can be chosen. A client submits take ids and setting keys, never files. */
function options(before: Snapshot, other: Snapshot): Option[] {
  const values: Option[] = [];
  for (const now of before.sources) {
    const next = other.sources.find((s) => s.id === now.id);
    if (!next) continue;
    const scene = now.id, group = now.document.title;
    const labels = (key: string) => next.document.nodes.find((n) => n.id === key)?.label;
    for (const setting of changesOf(now.document, next.document)) {
      if (setting.place === '~scene.name') continue;
      values.push({ item: { key: scene + '/' + setting.place, group, label: placeName(setting.place, labels), detail: changeText(setting).slice(0, 400) }, scene, setting });
    }
    if (!same(now.score, next.score)) values.push({ scene, item: { key: scene + '/~score', group, label: 'Scene score',
      detail: next.score.length ? `${next.score.length} source files` : 'Silence' } });
  }
  const { cut: a } = before, { cut: b } = other;
  if (!same(a.sequence, b.sequence)) values.push({ item: { key: 'sequence', group: 'Film', label: 'Sequence', detail: `${b.sequence.clips.length} clips · ${timeline(b.sequence).total} frames` } });
  if (!same(a.mix, b.mix)) values.push({ item: { key: 'mix', group: 'Film', label: 'Soundtrack', detail: `${b.mix.tracks.length} independent tracks · ${b.mix.master} dB` } });
  return values;
}
export function compare(before: Snapshot, other: Snapshot, info: TakeInfo, includeDocuments: boolean): Comparison {
  return { info, changes: options(before, other).map((x) => x.item), timing: timeline(other.cut.sequence), fps: other.cut.fps,
    scenes: includeDocuments ? other.sources.map(({ id, document }) => ({ id, document })) : [] };
}
export interface Take { info: TakeInfo; state: Snapshot }
export async function combine(before: Snapshot, takes: Map<string, Take>, picks: PickChange[], trial: Trial) {
  const catalogs = new Map([...takes].map(([key, t]) => [key, new Map(options(before, t.state).map((o) => [o.item.key, o]))]));
  const keys = new Set<string>(), state = structuredClone(before), changed = new Set<string>();
  const edits = new Map<string, Change[]>();
  const choices = picks.map(({ take, key }) => {
    const o = catalogs.get(take)?.get(key), t = takes.get(take);
    if (!o || !t || keys.has(key)) throw fail('choice', 'Select one version of each change. Refresh the comparison if it has changed.');
    keys.add(key);
    if (key === 'sequence') state.cut.sequence = t.state.cut.sequence;
    if (key === 'mix') state.cut.mix = t.state.cut.mix;
    if (o.scene) {
      const scene = o.scene;
      changed.add(scene);
      if (o.setting) {
        const { place, was, now } = o.setting;
        const batch = edits.get(scene) ?? [];
        // Back to the chosen value of this field, including all of its animation.
        batch.push({ place, was: now, now: was }); edits.set(scene, batch);
      } else {
        const score = t.state.sources.find((s) => s.id === scene)!.score;
        state.sources.find((s) => s.id === scene)!.score = score;
        state.cut.scenes.find((s) => s.id === scene)!.scored = !!score.length;
      }
    }
    return { take, key, title: t.info.title, label: `${o.item.group} · ${o.item.label} · ${o.item.detail}`.slice(0, 1400) };
  });
  for (const [id, batch] of edits) {
    const s = state.sources.find((v) => v.id === id)!;
    const result = await trial(s.document, backEdits(batch));
    const actual = changesOf(s.document, result);
    if (actual.length !== batch.length || actual.some((a) => !batch.some((b) => b.place === a.place && same(a.now, b.was))))
      throw fail('combine', 'This selection also changes a related setting. Choose the object and its settings together.');
    s.document = result;
  }
  return { state: checked(state), changed, choices };
}

export function anchorAt(snapshot: Snapshot, note: Extract<Comment, { op: 'comment' }>): Review['threads'][number]['anchor'] {
  const { frame, node, area, take } = note, hit = currentAt(timeline(snapshot.cut.sequence), frame);
  if (!hit) throw fail('comment', 'Choose a frame in this cut.');
  const { clip } = hit;
  if (node && !snapshot.sources.find((s) => s.id === clip.scene)?.document.nodes.some((n) => n.id === node))
    throw fail('comment', 'Choose an object in this scene.');
  const held = frame - clip.at - (hit.frame - clip.from);
  return { clip: clip.id, splitFrom: clip.splitFrom, held: held || undefined, frame, scene: clip.scene, shot: clip.shot, source: hit.frame, node, area, take };
}
export function located(review: Review, timing: Timeline, scenes: { id: string; picture: string }[]) {
  return review.threads.map((t) => {
    const { anchor: a } = t;
    if (a.take) return { ...t, now: a.frame };
    const matches = timing.clips.filter((x) => (x.splitFrom ?? x.id) === (a.splitFrom ?? a.clip) &&
      x.scene === a.scene && x.shot === a.shot && a.source >= x.from && a.source < x.from + x.frames &&
      (!a.held || (a.source === x.from + x.frames - 1 && x.hold >= a.held)));
    const c = matches.find((x) => x.id === a.clip) ?? (matches.length === 1 ? matches[0] : null);
    const changed = !!a.picture && a.picture !== scenes.find((s) => s.id === a.scene)?.picture;
    return { ...t, changed, now: c ? c.at + a.source - c.from + (a.held ?? 0) : null };
  });
}
