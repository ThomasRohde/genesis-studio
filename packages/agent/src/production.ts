import { emptyMix, fitsMusic, mix, type Lane } from './mix.ts';
import { clipId, emptySequence, sequence, type Timeline } from './sequence.ts';
import { MODEL_ID } from '@genesis/geometry/model';
import * as z from 'zod';
import { GenesisError, type SceneDocument, type Shot } from '@genesis/sdk';
import { DEVICE, HIDDEN, isShallow, scene } from './scene-data.ts';

/** Only the locator changes when a copy is made. Scene, shot and take ids are local to the film. */
export const filmId = z.string().regex(/^f-[0-9a-f]{16}$/);
export const sceneId = z.string().regex(/^s-[0-9a-f]{12}$/);
export const takeId = z.string().regex(/^t-[0-9a-f]{12}$/);
export const revision = z.string().regex(/^[0-9a-f]{64}$/);
const selection = z.array(takeId).max(1000);
export const packageChoice = z.union([
  selection.transform((takes) => ({ takes, review: false, base: undefined })),
  z.strictObject({ takes: selection, review: z.boolean(), base: revision }),
]);
export const titleOf = z.string().trim().min(1).max(160).refine((s) => !HIDDEN.test(s) && !/[\n\r\t]/.test(s));
export const noteOf = z.string().trim().max(8000).refine((s) => !HIDDEN.test(s));
export { locator, ownerOf } from './film-keys.ts';
export const filmError = (reason: string, message: string, hint?: string): GenesisError => new GenesisError({ severity: 'error', code: 'production.' + reason, message, ...(hint ? { hint } : {}) });

const unique = (items: { id: string }[]): boolean => new Set(items.map((x) => x.id)).size === items.length;
const by = z.enum(['person', 'agent', 'imported']);
const time = z.number().int().nonnegative();
const threadKey = z.string().regex(/^r-[a-f0-9]{12}$/);
const decisionKey = z.string().regex(/^d-[a-f0-9]{12}$/);
const point = z.number().min(0).max(1);
const patch = z.strictObject({ x: point, y: point, w: point, h: point }).refine((p) => p.x + p.w <= 1.00001 && p.y + p.h <= 1.00001);
const anchor = z.strictObject({ frame: time, clip: clipId, splitFrom: clipId.optional(), held: time.optional(), scene: sceneId, shot: titleOf, source: time,
  picture: revision.optional(), take: takeId.optional(), node: titleOf.optional(), area: patch.optional() });
const words = noteOf.min(1).max(1800);
const thread = z.strictObject({
  id: threadKey, anchor, closed: z.boolean(), posts: z.array(z.strictObject({ by, text: words, at: time })).min(1).max(100),
});
export const pick = z.strictObject({ take: takeId, key: z.string().max(512).min(1).refine((s) => !HIDDEN.test(s)) });
const choice = pick.extend({ title: titleOf, label: z.string().max(1400).refine((s) => !HIDDEN.test(s)) });
const decision = z.strictObject({ id: decisionKey, at: time, why: words, choices: z.array(choice).min(1).max(512), by });
const review = z.strictObject({
  threads: z.array(thread).max(1000).refine(unique), declined: z.array(takeId).max(1000),
  decisions: z.array(decision).max(1000).refine(unique),
});
export type Review = z.infer<typeof review>;
export const blankReview = (): Review => ({ threads: [], declined: [], decisions: [] });
export const comment = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('comment'), frame: time, take: takeId.optional(), node: titleOf.optional(), area: patch.optional(), text: words }),
  z.strictObject({ op: z.literal('reply'), thread: threadKey, text: words }),
]);
export type Comment = z.infer<typeof comment>;
export const decide = z.discriminatedUnion('op', [
  z.strictObject({ op: z.enum(['resolve', 'reopen']), thread: threadKey }),
  z.strictObject({ op: z.enum(['decline', 'restore']), take: takeId }),
]);
export type Decision = z.infer<typeof decide>;
export type PickChange = z.infer<typeof pick>;
const link = z.strictObject({ id: sceneId, origin: z.string().max(200).regex(/^[a-z0-9-]+$/), scored: z.boolean(), edition: z.string().regex(/^e-[0-9a-f]{12}$/).optional() });
export const filmCut = z.strictObject({
  title: titleOf, brief: noteOf, directionBy: z.enum(['person', 'agent', 'imported']).default('imported'), fps: z.number().int().min(1).max(120),
  chosen: decisionKey.optional(), sequence: sequence.default(emptySequence), mix: mix.default(emptyMix),
  scenes: z.array(link).min(1).max(128).refine(unique),
}).refine((cut) => fitsMusic(cut.mix, cut.fps), 'Music cues can be up to five minutes long, including any source offset.');
export type FilmCut = z.infer<typeof filmCut>;
export type SceneLink = z.infer<typeof link>;
export const takeInfo = z.strictObject({ id: takeId, title: titleOf, note: noteOf, at: time, from: takeId.optional(), by: by.optional(), automatic: z.boolean().optional(), digest: revision.optional() });
export type TakeInfo = z.infer<typeof takeInfo>;
const history = z.strictObject({ token: z.string().regex(/^[0-9a-f]{24}$/), why: titleOf, cut: filmCut });
export const ledger = z.strictObject({
  format: z.literal(1), id: filmId, serial: z.number().int().nonnegative(), current: filmCut, review: review.optional(),
  past: z.array(history).max(64), future: z.array(history).max(64), takes: z.array(takeInfo).max(1000).refine(unique),
});
export type Ledger = z.infer<typeof ledger>;

/** A frozen document is a SceneDocument as understood by the same reader as a single-scene package. */
const scoreFile = z.strictObject({
  file: z.string().max(96).regex(/^[a-z0-9-]+\.ts$/).refine((n) => !DEVICE.test(n)),
  text: z.string().max(512 << 10).refine((t) => !HIDDEN.test(t)),
});
const scoreOf = z.array(scoreFile).max(64).refine((a) => !a.length || (a.some((f) => f.file === 'index.ts') && new Set(a.map((f) => f.file)).size === a.length));
const frozen = z.strictObject({
  id: sceneId, document: z.unknown().refine(isShallow).pipe(scene).transform((d) => d as unknown as SceneDocument), score: scoreOf,
});
export const still = z.strictObject({ cut: filmCut, sources: z.array(frozen).min(1).max(128) }).refine(({ cut, sources }) =>
  cut.scenes.length === sources.length && cut.scenes.every((l, i) => sources[i].id === l.id && (!l.scored || sources[i].score.length > 0)));
export type FrozenScene = z.infer<typeof frozen>;
export type Snapshot = z.infer<typeof still>;
export const archive = z.strictObject({
  format: z.literal(1), current: still, review: review.optional(), takes: z.array(z.strictObject({ info: takeInfo, state: still })).max(1000)
    .refine((t) => unique(t.map((x) => x.info))),
});
export type Archive = z.infer<typeof archive>;
export const changeFilm = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('title'), title: titleOf }),
  z.strictObject({ op: z.literal('brief'), brief: noteOf }),
  z.strictObject({ op: z.literal('undo') }), z.strictObject({ op: z.literal('redo') }),
]);
export type FilmChange = z.infer<typeof changeFilm>;

export interface SceneCard extends SceneLink {
  readonly aspect?: readonly [number, number]; readonly name: string; readonly title: string; readonly duration: number; readonly fps: number; readonly shots: readonly Shot[];
  readonly picture: string; readonly sound: string; readonly score: readonly string[];
  readonly models: readonly string[]; readonly generators: readonly string[]; readonly code: readonly string[];
}
export interface ProductionInfo { id: string; title: string; at: number; count: number; takes: number; shots?: number; frames?: number; fps?: number; problem?: string }
export interface ProductionView extends Omit<FilmCut, 'scenes'> {
  content: string; /** Stays the same while an edit changes only the sound or the named moments. */ picture: string; review: Review; comments: (Review['threads'][number] & { now: number | null; changed?: boolean })[];
  timing: Timeline; lanes: Lane[];
  id: string; base: string; scenes: SceneCard[]; takes: TakeInfo[]; problems: string[];
  undo?: string; redo?: string; skipped?: string[];
}
/* Both the lens and the listener follow this camera for the entire source range. */
export function inShot(d: SceneDocument, id?: string): SceneDocument {
  if (!id) return d;
  const shot = d.shots.find((s) => s.id === id);
  if (!shot) throw filmError('camera', 'Choose a shot from this scene.');
  return { ...d, shots: [{ id, camera: shot.camera, start: 0, end: d.duration }] };
}

export function usedModels(d: SceneDocument): string[] {
  return [...new Set(d.nodes.flatMap((n) => Object.values(n.params ?? {}).filter((v): v is string => typeof v === 'string' && MODEL_ID.test(v))))].sort();
}
/** Registry references are either id or id@major, exactly as in the scene SDK. */
export function neededGenerators(references: readonly string[], installed: ReadonlyMap<string, string>): string[] {
  return references.filter((ref) => {
    const [id, major] = ref.split('@'), version = installed.get(id);
    return !version || (major !== undefined && version.split('.')[0] !== major);
  });
}
