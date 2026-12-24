import * as z from 'zod';

/**
 * One table describes every operation. The page executes them, the host forwards them, and the CLI and the MCP
 * server derive their arguments, help and schemas from it. Add an operation here and every client has it.
 */
const triple = z.tuple([z.number(), z.number(), z.number()]);
const value = z.union([z.number(), z.boolean(), z.string(), triple]);
const nodeRef = z.object({ node: z.string(), output: z.string() });
const node = z.object({
  id: z.string(), generator: z.string(), label: z.string().optional(), params: z.record(z.string(), value).optional(),
  inputs: z.record(z.string(), z.union([nodeRef, z.array(nodeRef)])).optional(), seed: z.number().optional(), enabled: z.boolean().optional(),
});
const ease = z.union([z.enum(['hold', 'linear', 'smooth', 'in', 'out']), z.tuple([z.number().min(0).max(1), z.number(), z.number().min(0).max(1), z.number()])])
  .describe('Shape of the way to the next key. Four numbers are the handles x1, y1, x2, y2 of a cubic Bézier, as in CSS.');
const track = z.object({ node: z.string(), param: z.string(), keys: z.array(z.object({ t: z.number(), value, ease: ease.optional() })).min(1) });
const shot = z.object({ id: z.string(), start: z.number(), end: z.number(), camera: nodeRef, label: z.string().optional() });

export const editSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('set-param'), node: z.string(), param: z.string(), value }),
  z.object({ op: z.literal('reset-param'), node: z.string(), param: z.string() }),
  z.object({ op: z.literal('add-node'), value: node }),
  z.object({ op: z.literal('remove-node'), node: z.string() }),
  z.object({ op: z.literal('update-node'), node: z.string(), value: node.omit({ id: true }).partial() }),
  z.object({ op: z.literal('set-track'), value: track }),
  z.object({ op: z.literal('remove-track'), node: z.string(), param: z.string() }),
  z.object({ op: z.literal('set-shots'), value: z.array(shot) }),
  z.object({ op: z.literal('set-output'), value: z.array(nodeRef) }),
  z.object({ op: z.literal('set-grade'), value: z.object({ exposure: z.number(), contrast: z.number(), saturation: z.number(), temperature: z.number(), bloom: z.number(), vignette: z.number(), grain: z.number() }).partial() }),
  z.object({ op: z.literal('set-scene'), value: z.object({ name: z.string(), title: z.string(), description: z.string(), seed: z.number(), duration: z.number(), fps: z.number(), loop: z.boolean(), shutter: z.number(), metresPerUnit: z.number() }).partial() }),
]);

const picture = {
  scene: z.string().optional().describe('Scene name. Defaults to the open scene. Naming one renders it as written in source and leaves the open scene alone.'),
  edits: z.array(editSchema).optional().describe('Temporary edits, applied for this render only.'),
  shot: z.string().optional().describe('Shot id. Defaults to the shot that covers the time.'),
  width: z.number().int().min(16).max(8192).default(960),
  height: z.number().int().min(16).max(8192).default(540),
  samples: z.number().int().min(1).max(65536).default(48).describe('Paths per pixel. 32 for a look, 128 for judging, 256 or more for delivery.'),
  mode: z.enum(['final', 'preview']).default('final').describe('final is path traced. preview is the real-time look: instant, without shadows, inter-reflections, motion blur or depth of field.'),
  denoise: z.number().min(0).max(4).default(2.5).describe('0 is off. Scenes in fog need 3 to 4.'),
  bounces: z.number().int().min(1).max(32).default(7),
};

export const commands = {
  'host.status': { on: 'host', about: 'Adapter, open scene and running jobs.', input: z.object({}) },
  'host.stop': { on: 'host', about: 'Stops the render host and its browser.', input: z.object({}) },
  'studio.open': { on: 'host', about: 'Opens the studio window. It shares its open scene with the CLI and MCP, so edits from either side appear at once.', input: z.object({}) },
  'scene.list': { on: 'page', about: 'Scenes in the project.', input: z.object({}) },
  'scene.open': { on: 'page', about: 'Opens a scene for editing.', input: z.object({ scene: z.string() }) },
  'scene.create': { on: 'page', about: 'Opens a complete scene document that you supply.', input: z.object({ document: z.record(z.string(), z.unknown()) }) },
  'scene.get': { on: 'page', about: 'The open scene document.', input: z.object({}) },
  'scene.edit': { on: 'page', about: 'Applies edits to the open scene as one undoable step. All or nothing.', input: z.object({ edits: z.array(editSchema).min(1), label: z.string().optional() }) },
  'scene.undo': { on: 'page', about: 'Undoes the last step.', input: z.object({}) },
  'scene.redo': { on: 'page', about: 'Redoes the last undone step.', input: z.object({}) },
  'scene.history': { on: 'page', about: 'Who changed what, newest last.', input: z.object({}) },
  'scene.validate': { on: 'page', about: 'Checks structure, parameters, loop closure and GPU errors.', input: z.object({ scene: z.string().optional() }) },
  'scene.inspect': { on: 'page', about: 'Instance sets, triangle counts, lights, cook times and memory of a scene.', input: z.object({ scene: z.string().optional() }) },
  'scene.save': { on: 'host', about: 'Saves the open scene as JSON under scenes/saved.', input: z.object({ name: z.string().regex(/^[a-z0-9-]+$/) }) },
  'generators.list': { on: 'page', about: 'Every generator with its summary.', input: z.object({ category: z.string().optional() }) },
  'generators.describe': { on: 'page', about: 'Parameters as JSON Schema, ports, notes, cost and examples of one generator.', input: z.object({ id: z.string() }) },
  'render.frame': { on: 'host', about: 'Path traces one picture and saves it as PNG.', input: z.object({ ...picture, time: z.number().min(0).default(0), out: z.string().optional().describe('PNG path inside the project.') }) },
  'render.sheet': {
    on: 'host', about: 'Contact sheet: one picture per time, shot, variation seed or parameter value.',
    input: z.object({
      ...picture, width: picture.width.default(480), height: picture.height.default(270), samples: picture.samples.default(24), time: z.number().min(0).default(0), columns: z.number().int().min(1).max(12).optional(), out: z.string().optional(),
      times: z.array(z.number()).optional(), shots: z.array(z.string()).optional(),
      variations: z.object({ seeds: z.array(z.number().int()), amount: z.number().min(0).max(1).default(0.25), nodes: z.array(z.string()).optional() }).optional(),
      sweep: z.object({ node: z.string(), param: z.string(), values: z.array(value) }).optional(),
    }),
  },
  'render.video': {
    on: 'host', about: 'Starts a job that renders frame by frame and encodes with ffmpeg. Returns a job id.',
    input: z.object({ ...picture, width: picture.width.default(1280), height: picture.height.default(720), from: z.number().min(0).default(0), to: z.number().optional(), fps: z.number().min(1).max(120).optional(), codec: z.enum(['h264', 'h265', 'prores', 'ffv1']).default('h264'), out: z.string().optional() }),
  },
  'job.status': { on: 'host', about: 'Progress of a job.', input: z.object({ id: z.string() }) },
  'job.cancel': { on: 'host', about: 'Stops a job. Finished frames are kept in the file.', input: z.object({ id: z.string() }) },
} as const satisfies Record<string, { on: 'host' | 'page'; about: string; input: z.ZodType }>;

export type CommandName = keyof typeof commands;
export type CommandInput<N extends CommandName> = z.output<(typeof commands)[N]['input']>;

/** Page-only call behind every host render. The pixels travel separately over HTTP. */
export interface PageRender { scene?: string | undefined; /** Used instead of a named scene. */ document?: unknown; edits?: unknown[] | undefined; variation?: { seed: number; amount: number; nodes?: string[] }; shot?: string; time: number; width: number; height: number; samples: number; denoise: number; bounces: number; mode: 'final' | 'preview'; upload: string }
export interface PageRenderResult { ms: number; samples: number; variedParams?: Record<string, Record<string, unknown>> }

export type RpcResult = { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly diagnostics: readonly { severity: string; code: string; message: string; path?: string; hint?: string }[] };
