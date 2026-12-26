import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, rmSync, mkdirSync, realpathSync, writeFileSync, existsSync } from 'node:fs';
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
async function bytes(item: Resource, signal: AbortSignal): Promise<Buffer> {
  const wav = item.name.endsWith('.wav');
  if (item.mimeType !== (wav ? 'audio/wav' : 'application/octet-stream') || item.size > (wav ? 116000000 : 10485760)) throw new Error('Unexpected Sound attachment.');
  const url = new URL(item._meta['openai/downloadUrl']);
  if (url.protocol !== 'https:' || !/^sdmnt[a-z0-9]+\.oaiusercontent\.com$/.test(url.host) || url.username || url.password) throw new Error('Unexpected Sound host.');
  const reply = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) });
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

export function folder(root: string, name: string): string {
  let dir = realpathSync(root);
  for (const part of ['out', 'sound', name]) {
    dir = join(dir, part);
    if (!existsSync(dir)) mkdirSync(dir);
    // The desktop working copy links out to the owner's Renders folder.
    // Only the desktop-provided target is trusted. Links below it are still refused.
    const expected = process.env['GENESIS_RENDERS'];
    if (part === 'out' && expected && realpathSync(dir) === realpathSync(expected)) dir = realpathSync(dir);
    if (realpathSync(dir) !== dir) throw new Error('Use regular Sound folders.');
  }
  return dir;
}

export const digest = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex');
export function approved(root: string, name: string) {
  if (!/^[a-z0-9][a-z0-9._-]{0,100}\.wav$/i.test(name)) throw new Error('Choose a WAV that sound_takes lists.');
  const file = join(folder(root, 'takes'), name);
  const receipt = file + '.json';
  if (![file, receipt].every((p) => lstatSync(p).isFile()) || lstatSync(file).size > 116000000) throw new Error('Invalid recording.');
  const data = readFileSync(file), { kind, hash } = JSON.parse(readFileSync(receipt, 'utf8'));
  if ((kind !== 'Imported' && kind !== 'Generated') || digest(data) !== hash) throw new Error('This recording changed after it came in. Import it again.');
  return { data, kind: kind as 'Imported' | 'Generated', hash: String(hash) };
}

export function saveTake(root: string, data: Buffer, name = 'import-' + randomUUID() + '.wav', continuation?: Buffer) {
  if (data.length > 116000000 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WAVE' ||
      !/^[a-z0-9][a-z0-9._-]{0,100}\.wav$/i.test(name)) throw new Error('Choose a WAV up to 116 MB.');
  const file = join(folder(root, 'takes'), name), made: string[] = [];
  const save = (path: string, body: Buffer | string): void => {
    writeFileSync(path, body, { flag: 'wx', mode: 0o600 });
    made.push(path);
  };
  try {
    if (continuation) save(join(folder(root, 'continuations'), name.slice(0, -4) + '.dat'), continuation);
    save(file, data);
    save(file + '.json', JSON.stringify({ kind: name.startsWith('import-') ? 'Imported' : 'Generated', hash: digest(data) }));
    return { take: name, continuation: !!continuation };
  } catch {
    for (const path of made) rmSync(path, { force: true });
    throw new Error('Could not save this recording. Check sound_takes.');
  }
}

export async function collect(root: string, links: Resource[], signal: AbortSignal, check: () => void) {
  const wav = links.find((item) => item.name.endsWith('.wav')), extra = links.find((item) => item !== wav);
  if (!wav || (extra && extra.name.replace(/\.(dat|latents)$/, '.wav') !== wav.name) || extra?.name.endsWith('.wav')) throw new Error('Unmatched recording.');
  const data = await bytes(wav, signal), continuation = extra && await bytes(extra, signal);
  check();
  return saveTake(root, data, wav.name, continuation);
}

type Brief = { description: string; seconds: number };
/** What the window shows about recordings: a question when the person wants to decide about each one, otherwise what is being made. */
export class Approvals {
  private readonly making = new Set<{ window: string | undefined; request: Brief & { id: string } }>();
  private pending?: { window: string; request: Brief & { id: string }; finish: (allow: boolean) => void } | undefined;
  view(window: string) {
    if (this.pending?.window === window) return { ...this.pending.request, asks: true };
    const now = [...this.making].filter((x) => x.window === undefined || x.window === window).at(-1);
    return now ? { ...now.request, asks: false } : null;
  }
  /** Shows a recording that is being made. Call the result when it is over. */
  tell(window: string | undefined, brief: Brief, changed: () => void): () => void {
    const entry = { window, request: { ...brief, id: randomUUID() } };
    this.making.add(entry); changed();
    return () => { this.making.delete(entry); changed(); };
  }
  decide(window: string, id: string, allow: boolean) {
    if (this.pending?.window !== window || this.pending.request.id !== id) throw new Error('No matching request in this window.');
    this.pending.finish(allow);
    return { allow };
  }
  ask(window: string, brief: Brief, signal: AbortSignal, changed: () => void): Promise<void> {
    signal.throwIfAborted();
    if (this.pending) throw new Error('Another recording is awaiting approval.');
    return new Promise((resolve, reject) => {
      const cancel = (): void => finish(false);
      const finish = (allow: boolean): void => {
        signal.removeEventListener('abort', cancel);
        this.pending = undefined;
        changed();
        if (allow) resolve(); else reject(new Error('The person refused this recording. Go on without it.'));
      };
      this.pending = { window, request: { ...brief, id: randomUUID() }, finish };
      signal.addEventListener('abort', cancel, { once: true });
      changed();
    });
  }
}
