import * as z from 'zod';

/** The edits of a scene, for every command that takes some. In a file of its own, because the table of commands is put together from several. */
const triple = z.tuple([z.number(), z.number(), z.number()]);
export const value = z.union([z.number(), z.boolean(), z.string(), triple]);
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
  z.object({ op: z.literal('set-key').describe('The value of an animated parameter at one time. Without an animation it starts one.'), node: z.string(), param: z.string(), t: z.number().min(0), value, ease: ease.optional() }),
  z.object({ op: z.literal('move-track').describe('Moves a whole animation and keeps its shape.'), node: z.string(), param: z.string(), by: z.union([z.number(), triple]).describe('Added to every key.') }),
  z.object({ op: z.literal('set-shots'), value: z.array(shot) }),
  z.object({ op: z.literal('set-output'), value: z.array(nodeRef) }),
  z.object({ op: z.literal('set-grade'), value: z.object({ exposure: z.number(), contrast: z.number(), saturation: z.number(), temperature: z.number(), bloom: z.number(), vignette: z.number(), grain: z.number(), paint: z.number().min(0).max(1), brush: z.number().min(0.3).max(3) }).partial() }),
  z.object({ op: z.literal('set-scene'), value: z.object({ name: z.string(), title: z.string(), description: z.string(), seed: z.number(), duration: z.number(), fps: z.number(), loop: z.boolean(), shutter: z.number(), metresPerUnit: z.number() }).partial() }),
]);
