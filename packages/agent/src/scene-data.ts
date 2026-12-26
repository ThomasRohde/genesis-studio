import * as z from 'zod';

/** Text that shows something else than it does: controls, directions of writing, and signs without a width. */
export const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff9-\ufffb]|[\u{e0000}-\u{e0fff}]/u;
/** Names that Windows gives to devices. */
export const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)\.ts$/;
/** Words that the studio shows as its own text. A stranger wrote them, so they stay on one line and hide nothing. */
const words = (most: number) => z.string().max(most).transform((x) => x.replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim());
const nodeId = z.string().max(200).regex(/^[a-z][a-z0-9-]*$/), reference = z.object({ node: nodeId, output: z.string().max(200) });
const value = z.union([z.number(), z.boolean(), z.string().max(100_000), z.tuple([z.number(), z.number(), z.number()])]);
/** No honest scene is deeper. It looks without calling itself, because a deep one would end that. */
export function isShallow(x: unknown): boolean {
  let row: unknown[] = [x];
  for (let deep = 0; row.length > 0; deep++) { if (deep > 12) return false; row = row.flatMap((v) => (typeof v === 'object' && v !== null ? Object.values(v) : [])); }
  return true;
}
/** Only what the host and the first look at the scene rely on. The studio checks the rest against its generators. */
export const scene = z.looseObject({
  genesis: z.literal(1), name: z.string().max(200), title: words(200).transform((x) => x || 'Without a title'), description: words(4000).optional(),
  nodes: z.array(z.looseObject({ id: nodeId, generator: z.string().max(200), label: words(400).optional(), params: z.record(z.string(), value).optional(), inputs: z.record(z.string(), z.union([reference, z.array(reference)])).optional() })).max(5000),
  output: z.array(reference).max(5000), shots: z.array(z.looseObject({ id: z.string().max(200), label: words(400).optional(), start: z.number(), end: z.number(), camera: reference })).max(1000),
  tracks: z.array(z.looseObject({ node: nodeId, param: z.string().max(200), keys: z.array(z.looseObject({ t: z.number(), value })).max(100_000) })).max(5000).optional(),
}).superRefine((d, no) => {
  const ids = new Set(d.nodes.map((n) => n.id)), used = [...d.output, ...d.shots.map((s) => s.camera), ...(d.tracks ?? []), ...d.nodes.flatMap((n) => Object.values(n.inputs ?? {}).flat())];
  if (ids.size !== d.nodes.length) no.addIssue({ code: 'custom', message: 'twice', path: ['nodes'] });
  if (used.some((r) => !ids.has(r.node))) no.addIssue({ code: 'custom', message: 'unknown', path: ['connections'] });
});
