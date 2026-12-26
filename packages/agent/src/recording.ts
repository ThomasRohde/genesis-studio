import { mkdirSync, realpathSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';

const link = z.object({
  type: z.literal('resource_link'), uri: z.string().startsWith('sediment://'),
  name: z.string().regex(/^(sound|music)-[0-9]{1,3}(?:\.[0-9])?s-[a-f0-9]{12}\.(wav|dat|latents)$/),
  mimeType: z.string(), size: z.number().int().positive(),
  _meta: z.object({ 'openai/downloadUrl': z.string().regex(/^https:\/\/sdmnt[a-z0-9]+\.oaiusercontent\.com\//) }),
});
export const recording = z.object({ links: z.array(link).min(1).max(2) });
type Resource = z.output<typeof link>;

/** Only original Sound attachments, never a user-provided destination or a redirect. */
async function bytes(item: Resource): Promise<Buffer> {
  const wav = item.name.endsWith('.wav');
  if (item.mimeType !== (wav ? 'audio/wav' : 'application/octet-stream') || item.size > (wav ? 116000000 : 10485760)) throw new Error('Unexpected Sound attachment.');
  const url = new URL(item._meta['openai/downloadUrl']);
  if (url.protocol !== 'https:' || !/^sdmnt[a-z0-9]+\.oaiusercontent\.com$/.test(url.host) || url.username || url.password) throw new Error('Unexpected Sound host.');
  const reply = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (reply.status !== 200 || !reply.body) throw new Error('Missing Sound attachment.');
  const out = Buffer.alloc(item.size);
  let count = 0;
  for await (const chunk of reply.body) {
    if (count + chunk.length > item.size) throw new Error('Oversized Sound attachment.');
    out.set(chunk, count); count += chunk.length;
  }
  if (count !== item.size || (wav && (out.toString('ascii', 0, 4) !== 'RIFF' || out.toString('ascii', 8, 12) !== 'WAVE'))) throw new Error('Incomplete Sound attachment.');
  return out;
}

export async function collect(root: string, links: Resource[]) {
  const base = links[0].name.split('.').slice(0, -1).join('.');
  if (links.some((item) => !item.name.startsWith(base + '.'))) throw new Error('Unmatched recording.');
  const saved: string[] = [];
  for (const item of links) {
    const name = item.name.replace(/\.latents$/, '.dat');
    let dir = realpathSync(root);
    for (const part of ['out', 'sound', name.endsWith('.wav') ? 'takes' : 'continuations']) {
      dir = join(dir, part);
      if (!existsSync(dir)) mkdirSync(dir);
      if (realpathSync(dir) !== dir) throw new Error('Use regular Sound folders.');
    }
    const file = join(dir, name);
    writeFileSync(file, await bytes(item), { flag: 'wx', mode: 0o600 });
    saved.push(name);
  }
  return saved;
}
