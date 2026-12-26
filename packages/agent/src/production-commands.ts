import * as z from 'zod';
import { audioId, mixEdit } from './mix.ts';
import { editSchema } from './edit-schema.ts';
import { cutEdit } from './sequence.ts';
import { comment, decide, pick, filmId, noteOf, revision, takeId, titleOf } from './production.ts';

const film = { id: filmId.describe('Stable film id from production.list.'), base: revision.describe('Latest revision from production.read. Refresh after a picture or sound edit.') };
const source = z.string().max(200).regex(/^[a-z0-9-]+$/).describe('A scene or saved project name. A copy goes into the film.');
const reason = z.string().trim().min(1).max(400).optional().describe('Why this helps the film.');
const notes = z.discriminatedUnion('op', [z.strictObject({ op: z.literal('title'), title: titleOf }), z.strictObject({ op: z.literal('brief'), brief: noteOf })]);
const side = z.number().int().multipleOf(2).min(16).max(8192).optional();
export const deliver = z.strictObject({
  ...film, take: takeId.optional().describe('Render this named take instead of the current film.'), sound: z.boolean().default(true).describe('Include the saved soundtrack if there are audible tracks.'), width: side, height: side, mode: z.enum(['preview', 'final']).default('preview'),
  samples: z.number().int().min(1).max(65536).default(48), denoise: z.number().min(0).max(4).default(2.5), bounces: z.number().int().min(1).max(32).default(7),
  depth: z.union([z.literal(8), z.literal(16)]).default(8), codec: z.enum(['h264', 'h265', 'prores', 'ffv1', 'vp9']).default('h264'),
});
export type Delivery = z.infer<typeof deliver>;
export const proposal = z.strictObject({
  title: titleOf, note: noteOf.min(1).describe('What is different and why.'), from: takeId.optional().describe('Parent take. Omit for the saved film.'),
  picture: z.array(z.strictObject({ scene: z.string().regex(/^s-[0-9a-f]{12}$/), edits: z.array(editSchema).min(1).max(512) })).max(128).optional(),
  cut: z.array(cutEdit).max(512).optional(), audio: z.array(mixEdit).max(128).optional(),
});
export type Proposal = z.infer<typeof proposal>;
export const productionCommands = {
  'production.propose': { on: 'host', about: 'Make a named alternative without touching the working film. Use scene ids with picture edits, sequence edits in cut and mix edits in audio. Branch with from. Read the new base for the next operation.', input: proposal.extend(film) },
  'production.compare': { on: 'host', about: 'List the changed settings relative to the saved film. Render each take with sequence.render and the take id to see or hear it.', input: z.strictObject({ ...film, takes: z.array(takeId).min(1).max(3) }) },
  'production.note': { on: 'host', about: 'Comment on a film frame or reply to a review thread. The area uses fractions from the top left. The person closes a thread.', input: z.strictObject({ ...film, note: comment }) },
  'production.decide': { on: 'host', by: 'person', about: 'Close or reopen a discussion, set a take aside or restore it.', input: z.strictObject({ ...film, decision: decide }) },
  'production.adopt': { on: 'host', by: 'person', about: 'Apply selected changes from one or more takes as one reversible step.', input: z.strictObject({ ...film, picks: z.array(pick).min(1).max(512), why: noteOf.min(1).max(1800) }) },
  'production.list': { on: 'host', about: 'Editable films on this computer, including earlier productions.', input: z.object({}) },
  'production.read': { on: 'host', about: 'Direction, scenes, camera shots, timing, dependencies, issues, named takes and current revision. Use the scene name in scene.open and sound.state.', input: z.strictObject({ id: filmId }) },
  'production.create': { on: 'host', about: 'Start a film from independent copies of one or more scenes and their sound. Uses the open scene when scenes is omitted. Never changes the originals.', input: z.strictObject({ title: titleOf, brief: noteOf.optional(), fps: z.number().int().min(1).max(120).optional(), scenes: z.array(source).min(1).max(128).optional(), firstCut: z.boolean().optional().describe("Start with all camera shots in scene order. Omit for an empty sequence.") }) },
  'production.add': { on: 'host', about: 'Copy a scene into the film. Leave scene out for the open picture.', input: z.strictObject({ ...film, scene: source.optional(), why: reason }) },
  'mix.edit': { on: 'host', about: 'Edit production sound in one reversible step. Run production.read first. Link follows a clip, lead and tail extend it. Add a track on the film clock with exactly one of scene, take (a WAV from sound.takes) or music. Music has an instrument, tempo in beats per minute and notes with beat, beats, pitch and optional level and pan. Set music replaces the notes and instrument of a music source. Track times use film frames. Volumes in dB. Set or remove by track id. Muting changes the export.', input: z.strictObject({ ...film, changes: z.array(mixEdit).min(1).max(128), why: reason }) },
  'mix.render': { on: 'host', about: 'Make an audition of the film soundtrack with levels, warnings and clipping counts. Give its path to sound.review to listen. Solo isolates a track, even if muted, for this audition only. Save writes a 24-bit WAV in Sound.', input: z.strictObject({ ...film, solo: audioId.optional(), save: z.boolean().default(false) }) },
  'sequence.plan': { on: 'host', about: 'Look for finished frames for each clip, without starting a render. Use the same settings for sequence.render. Set findPreview to also look for a verified playable preview at any size.', input: deliver.extend({ findPreview: z.boolean().optional() }) },
  'sequence.render': { on: 'host', about: 'Render this saved cut to a new film in Renders. Defaults to a small preview. Final uses the path tracer. Follow job.status and review the resulting film. A stopped cut can continue from its cached frames.', input: deliver },
  'sequence.edit': { on: 'host', about: 'Edit a saved film in one reversible step. Use scene and shot ids from production.read. Times are integer frames at film fps counting from zero. The end frame is exclusive. Use timing in the result to check the cut.', input: z.strictObject({ ...film, changes: z.array(cutEdit).min(1).max(512), why: reason }) },
  'production.edit': { on: 'host', about: 'Rename a film or set its creative direction. Preserve decisions and constraints in the brief.', input: z.strictObject({ ...film, change: notes, why: reason }) },
  'production.checkpoint': { on: 'host', about: 'Keep a named take of the film including its saved picture and sound sources. Save open edits first.', input: z.strictObject({ ...film, title: titleOf, note: noteOf.optional() }) },
  'production.copy': { on: 'host', about: 'Make an independent film, optionally starting from a named take. The original, sources and earlier takes stay intact.', input: z.strictObject({ ...film, title: titleOf, take: takeId.optional() }) },
  'production.history': { on: 'host', by: 'person', about: 'Undo or redo a film edit.', input: z.strictObject({ ...film, op: z.enum(['undo', 'redo']) }) },
} as const;
