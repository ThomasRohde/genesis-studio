import { productionCommands } from './production-commands.ts';
import * as z from 'zod';
import { editSchema, value } from './edit-schema.ts';
import { launchCommands } from './launch-commands.ts';
import { modelCommands } from './model-commands.ts';
import { renderCommands } from './render-commands.ts';
import { webCommands } from './web-commands.ts';
import { settingsCommands } from './settings-commands.ts';
import { soundCommands } from './sound-commands.ts';
import { studioCommands } from './studio-commands.ts';
import { why, workCommands } from './work-commands.ts';

export { editSchema };

/**
 * One table describes every operation. The page executes them, the host forwards them, and the CLI and the MCP
 * server derive their arguments, help and schemas from it. Add an operation here and every client has it.
 */
const picture = {
  scene: z.string().optional().describe('Scene name. Defaults to the open scene. Naming one renders it as written in source and leaves the open scene alone.'),
  edits: z.array(editSchema).optional().describe('Temporary edits, applied for this render only.'),
  shot: z.string().optional().describe('Shot id. Defaults to the shot that covers the time.'),
  width: z.number().int().min(16).max(8192).optional().describe('Pixels. Without a size the picture takes its shape from the scene, and with one side the other follows.'),
  height: z.number().int().min(16).max(8192).optional(),
  samples: z.number().int().min(1).max(65536).default(48).describe('Paths per pixel. 32 for a look, 128 for judging, 256 or more for delivery.'),
  mode: z.enum(['final', 'preview']).default('final').describe('final is path traced. preview is the real-time look: instant, with shadows only from the sun or the strongest small lamp, without inter-reflections, motion blur or depth of field. It cannot show clouds, water, liquids and scenes made mostly of implicit shapes. Those are traced with 24 samples instead, and the result says so.'),
  denoise: z.number().min(0).max(4).default(2.5).describe('0 is off. Scenes in fog need 3 to 4.'),
  bounces: z.number().int().min(1).max(32).default(7),
};
/** Seconds that a look of an agent may draw. New shaders come on top. */
export const LOOK_SECONDS = { frame: 8, sheet: 12 } as const;
const within = z.number().min(0).max(3600).optional().describe(`Seconds for the drawing. In a slow scene the picture then gets fewer samples or a smaller size than you asked for, and the answer says so. New shaders come on top, once for each new thing. For an agent, a picture without \`out\` has ${LOOK_SECONDS.frame}, and a sheet ${LOOK_SECONDS.sheet} for all its pictures. 0 draws exactly what you ask for, as a picture with \`out\` always does.`);

const close = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), part: z.number().min(0.02).max(1).default(0.25) }).optional()
  .describe('Looks closely at one part of the picture, with the same camera, light and blur, and draws it as large as a whole picture. x and y are its middle, from the left and from the top, 0 to 1. part is how much of the width it takes: 0.25 shows a quarter.');
const depth = z.union([z.literal(8), z.literal(16)]).default(8).describe('Bits per channel of the PNG. 16 keeps smooth gradients smooth in 10-bit video (h265, prores) and in later grading. Frames are two to three times as large.');
const transparent = z.boolean().default(false).describe('Leaves out the environment behind the scene and gives every pixel an alpha. Colour is straight, not premultiplied. Floors and walls are part of the scene: switch them off with an edit.');
const projectName = z.string().regex(/^[a-z0-9-]+$/).describe('Small letters, digits and hyphens.');
const sourcePath = z.string().max(300).describe('Path inside the project, such as scenes/calibration.scene.ts.');
const draftText = z.string().max(524_288);
/** `destroys` marks commands that replace or remove something a person made. MCP clients ask before they run them. */
interface CommandSpec { readonly on: 'host' | 'page'; readonly about: string; readonly input: z.ZodType; readonly destroys?: true; /** Works only from a studio window, or only on the command line. The MCP server does not offer it. */ readonly by?: 'person' | 'terminal' }

export const commands = {
  'host.status': { on: 'host', about: 'Adapter, open scene and running jobs.', input: z.object({}) },
  'host.stop': { on: 'host', about: 'Stops the render host and its browser. Refused while a studio window is open.', input: z.object({ force: z.boolean().default(false).describe('Stops it although a studio window is open.') }) },
  'studio.open': { on: 'host', about: 'Opens the studio window. It shares its open scene with the CLI and MCP, so edits from either side appear at once.', input: z.object({}) },
  'scene.list': { on: 'page', about: 'Scenes in the project.', input: z.object({}) },
  'scene.open': { on: 'page', about: 'Opens a scene for editing.', input: z.object({ scene: z.string() }) },
  'scene.create': { on: 'page', about: 'Opens a complete scene document that you supply.', input: z.object({ document: z.record(z.string(), z.unknown()) }) },
  'scene.get': { on: 'page', about: 'The open scene document.', input: z.object({}) },
  'scene.edit': { on: 'page', about: 'Applies edits to the open scene as one undoable step. All or nothing.', input: z.object({ edits: z.array(editSchema).min(1), label: z.string().optional(), why }) },
  'scene.use': { on: 'host', about: 'Says where you work: in a studio window, or beside them on a scene of your own that no person sees. Without it you work in the window that was in front when you began, and you stay there.', input: z.object({ window: z.string().describe('Id of a window from host.status, or "beside".'), bring: z.boolean().default(false).describe('Takes the scene that you have open now along.') }) },
  'scene.kept': { on: 'host', about: 'Scenes with edits that were never saved, from closed windows, from agents, and from work that made room for another scene. With an id it gives the document, for scene.create.', input: z.object({ id: z.string().optional() }) },
  'scene.recover': { on: 'host', by: 'person', about: 'Restores a closed window with its original save target and conflict check.', input: z.object({ id: z.string() }) },
  'scene.forget': { on: 'host', about: 'Drops a kept scene.', by: 'person', input: z.object({ id: z.string() }) },
  'scene.undo': { on: 'page', about: 'Undoes the last step, if you made it.', input: z.object({}) },
  'scene.redo': { on: 'page', about: 'Redoes the last undone step, if you made it.', input: z.object({}) },
  'scene.history': { on: 'page', about: 'Who changed what, newest last.', input: z.object({}) },
  'scene.validate': { on: 'page', about: 'Checks structure, parameters, loop closure and GPU errors.', input: z.object({ scene: z.string().optional() }) },
  'scene.inspect': { on: 'page', about: 'Instance sets, triangle counts, lights, cook times and memory of a scene.', input: z.object({ scene: z.string().optional() }) },
  'camera.inspect': { on: 'page', about: 'What the cameras of a scene show and how they feel, without a render. It names the objects in the picture and those outside or almost outside, with the side, the distance, the times and a place where they would be seen, so ask it after you have placed something. Also speed across the picture, jolts, the range that is sharp, focal lengths. One report per shot.', input: z.object({ scene: z.string().optional(), shot: z.string().optional(), edits: picture.edits }) },
  'scene.save': { on: 'host', about: 'Saves the open scene as JSON under scenes/saved. An earlier file of that name is kept as a version.', input: z.object({ name: z.string().regex(/^[a-z0-9-]+$/) }) },
  'project.list': { on: 'host', about: 'Saved scenes, newest first, with the number of earlier versions.', input: z.object({}) },
  'project.save': {
    on: 'host', about: 'Saves a scene document as a project. The text it replaces is kept as a version. For the open scene use scene.save.', destroys: true,
    input: z.object({ name: projectName, document: z.record(z.string(), z.unknown()), base: z.string().nullable().describe('Hash that the project had when you read it. Null for a new project. A project that changed since is not overwritten.') }),
  },
  'project.versions': { on: 'host', about: 'Earlier versions of a project, newest first.', input: z.object({ name: projectName }) },
  'project.read': { on: 'host', about: 'The document of a project or of one of its versions, and the hash to save with.', input: z.object({ name: projectName, version: z.string().optional() }) },
  'project.score': { on: 'host', by: 'person', about: 'Checks a score against a saved scene, then makes an independent copy for it.', input: z.object({ name: projectName, from: projectName, base: z.string() }) },
  'project.remove': { on: 'host', about: 'Moves a project to scenes/saved/.removed. Nothing is deleted.', destroys: true, input: z.object({ name: projectName }) },
  'project.accept': { on: 'host', by: 'person', about: 'Brings in a project file that the person has looked at, with or without its code.', input: z.object({ id: z.string().regex(/^[0-9a-f]{64}$/), code: z.boolean(), recordings: z.array(z.string().regex(/^(?:sound|import)-[a-f0-9]{64}$/)).max(128).optional() }) },
  'project.refuse': { on: 'host', by: 'person', about: 'Forgets a project file that waits for an answer.', input: z.object({ id: z.string().regex(/^[0-9a-f]{64}$/) }) },
  'scene.guide': { on: 'host', about: 'How to make a scene that people love: a rough version within a minute, then idea, framing, light, materials, movement and what to look for. Read it before you begin a new scene.', input: z.object({}) },
  'source.list': { on: 'host', about: 'Source files that can be read, which of them can be written, and the generators they define.', input: z.object({}) },
  'source.read': { on: 'host', about: 'Text and hash of a source file.', input: z.object({ path: sourcePath }) },
  'source.remove': { on: 'host', by: 'person', about: 'Takes a file out of packages/library/src/made, so that its code no longer runs. Its text stays in packages/library/.removed. Refused while something uses it.', input: z.object({ path: sourcePath, anyway: z.boolean().default(false).describe('Although projects or other files use it.') }) },
  'source.check': { on: 'host', about: 'Type-checks a draft of a source file without saving it.', input: z.object({ path: sourcePath, text: draftText }) },
  'source.trial': { on: 'host', about: 'Bundles the library with a draft of one file, for the sandbox of the studio. The host does not run it.', input: z.object({ path: sourcePath, text: draftText }) },
  'source.guide': { on: 'host', about: 'How to write a new generator: the steps, a whole example, the rules, and where to read on. Read it before you write code.', input: z.object({}) },
  'source.write': {
    on: 'host', about: 'Writes a source file under scenes, packages/library/src or packages/simulation/src. A new generator goes into packages/library/src/made/<name>.ts and is listed by itself. A new file that several generators share goes there too. The draft is tried first: types, a run in a sandbox and the shader compiler. With an error nothing is written, and you get each problem with its line.', destroys: true,
    input: z.object({ path: sourcePath, text: draftText, why, base: z.string().nullable().describe('Hash from source.read. Null for a new file. A file that changed since is not overwritten.') }),
  },
  'generators.list': { on: 'page', about: 'Every generator with its summary.', input: z.object({ category: z.string().optional() }) },
  'generators.describe': { on: 'page', about: 'Parameters as JSON Schema, ports, notes, cost and examples of one generator.', input: z.object({ id: z.string() }) },
  'render.frame': { on: 'host', about: 'Path traces one picture and saves it as PNG.', input: z.object({ ...picture, close, within, depth, transparent, time: z.number().min(0).default(0), out: z.string().optional().describe('PNG path inside the project.') }) },
  'render.sheet': {
    on: 'host', about: 'Contact sheet: one picture per time, shot, variation seed or parameter value.',
    input: z.object({
      ...picture, close, within, samples: picture.samples.default(24), time: z.number().min(0).default(0), columns: z.number().int().min(1).max(12).optional(), out: z.string().optional(),
      times: z.array(z.number()).optional(), shots: z.array(z.string()).optional(),
      variations: z.object({ seeds: z.array(z.number().int()), amount: z.number().min(0).max(1).default(0.25), nodes: z.array(z.string()).optional() }).optional(),
      sweep: z.object({ node: z.string(), param: z.string(), values: z.array(value) }).optional(),
    }),
  },
  'render.video': {
    on: 'host', about: 'Starts a job that renders frame by frame and encodes with ffmpeg. Returns a job id. Finished frames stay in a folder next to the file, so the same command with the same out continues a film that stopped, and another codec needs no new render.',
    input: z.object({ ...picture, depth, transparent, from: z.number().min(0).default(0), to: z.number().optional(), fps: z.number().min(1).max(120).optional(), codec: z.enum(['h264', 'h265', 'prores', 'ffv1', 'vp9']).default('h264').describe('A transparent film needs prores, vp9 or ffv1.'),
      out: z.string().optional().describe('Video path inside the project. The frames of out/a.mp4 live in out/a.frames.'),
      redoFrom: z.number().min(0).optional().describe('Seconds. Finished frames from here on are set aside, not deleted, and rendered again.') }),
  },
  'film.reel': {
    on: 'host', about: 'Joins parts of finished films into one, after the list of cuts in reels/<name>.reel.json. Renders nothing. Next to the video it leaves <name>.cues.json, which says where every cut lies, for a sound track.',
    input: z.object({
      name: projectName, codec: z.enum(['h264', 'h265', 'prores', 'ffv1', 'vp9']).default('h264'), out: z.string().optional().describe('Video path inside the project.'),
      sound: z.string().optional().describe('Sound file for the whole reel. It takes the place of the one in the list.'),
      draft: z.boolean().default(false).describe('Leaves out clips whose film is not there yet, instead of refusing.'),
    }),
  },
  'job.pause': { on: 'host', about: 'Pause a production export in your queue and release its frames. Wait for job.status to say paused.', input: z.strictObject({ id: z.string() }) },
  'job.resume': { on: 'host', about: 'Resume one of your paused production exports from its saved cut. Follow the returned job id.', input: z.strictObject({ id: z.string() }) },
  'job.status': { on: 'host', about: 'Progress of a job. While running, phase queued reports jobs ahead. A sequence can be paused or stopped before the complete output appears.', input: z.object({ id: z.string() }) },
  ...productionCommands,
  ...renderCommands,
  ...soundCommands,
  ...workCommands,
  ...launchCommands,
  ...modelCommands,
  ...studioCommands,
  ...settingsCommands,
  ...webCommands,
  'job.cancel': { on: 'host', about: 'Stops a job. Finished frames stay. A production export publishes only a complete film. A single scene may save a partial video.', input: z.object({ id: z.string() }) },
} as const satisfies Record<string, CommandSpec>;

export type { FrameStorage } from './storage.ts';
export type { Verification } from './manifest.ts';
export type { RenderFile, RenderItem, RenderJob } from './renders.ts';
export type { MediaInfo } from './media.ts';
export { PERMISSIONS, type Permission, type SettingsView } from './settings-commands.ts';
export type { Measured, Speed, WindowNews, WindowReport } from './studio-commands.ts';
export type CommandName = keyof typeof commands;
export type CommandInput<N extends CommandName> = z.output<(typeof commands)[N]['input']>;

/** Page-only call behind every host render. The pixels travel separately over HTTP. */
export interface PageRender { scene?: string | undefined; /** Used instead of a named scene. */ document?: unknown; edits?: unknown[] | undefined; variation?: { seed: number; amount: number; nodes?: string[] }; shot?: string; time: number; width: number; height: number; samples: number; denoise: number; bounces: number; mode: 'final' | 'preview'; close?: { x: number; y: number; part: number }; depth?: 8 | 16; transparent?: boolean; /** Seconds for the drawing. */ within?: number; keepSize?: boolean; upload: string }
export interface PageRenderResult { ms: number; /** The size that it really has. */ width: number; height: number; samples: number; spent?: { building: number; shaders: number; drawing: number }; note?: string; variedParams?: Record<string, Record<string, unknown>> }

export type { WebPage } from './web-commands.ts';
export type RpcResult = { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly diagnostics: readonly { severity: string; code: string; message: string; path?: string; hint?: string; details?: string }[] };
