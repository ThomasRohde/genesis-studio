import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

/**
 * Whether GitHub has a newer release, and whether a download is the file that the owner of the release key signed.
 *
 * The program has no Windows certificate, so Windows does not check who made it. The app does that itself: a release brings
 * `update.json`, which names the installer, its size and its hash, and `update.json.sig`, a signature that only the holder of the
 * private key can make. Whoever gets into the GitHub account can publish files, but no file that this app would install.
 */
export interface Release { readonly version: string; readonly file: string; readonly size: number; readonly sha512: string; readonly notes: string }
export const MANIFEST = 'update.json', SIGNATURE = 'update.json.sig';
const LARGEST = 2 ** 31;

const numbers = (v: string): number[] | null => { const m = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(v); return m && m.slice(1).map(Number); };
export function isNewer(a: string, than: string): boolean {
  const x = numbers(a), y = numbers(than);
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}
/** Reads what a release says about itself. Throws on anything unusual, because these bytes come from the network. */
export function readRelease(bytes: Buffer): Release {
  const m = JSON.parse(bytes.toString('utf8')) as Partial<Record<keyof Release, unknown>>;
  if (typeof m.version !== 'string' || !numbers(m.version)) throw new Error('the release does not say its version');
  if (m.file !== `Genesis-Studio-Setup-${m.version}.exe`) throw new Error('the release names a file that does not belong to it');
  if (typeof m.size !== 'number' || !Number.isInteger(m.size) || m.size <= 0 || m.size > LARGEST || typeof m.sha512 !== 'string' || !/^[0-9a-f]{128}$/.test(m.sha512)) throw new Error('the release does not describe its file');
  return { version: m.version, file: m.file, size: m.size, sha512: m.sha512, notes: typeof m.notes === 'string' ? m.notes.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').slice(0, 1500) : '' };
}
export function isSigned(bytes: Buffer, signature: string, key: string): boolean {
  if (!key || !/^[A-Za-z0-9+/]{86}==$/.test(signature.trim())) return false;
  try { return verify(null, bytes, createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), Buffer.from(signature.trim(), 'base64')); } catch { return false; }
}
export async function matches(path: string, r: Release): Promise<boolean> {
  if ((await stat(path)).size !== r.size) return false;
  const h = createHash('sha512');
  for await (const c of createReadStream(path)) h.update(c as Buffer);
  return h.digest('hex') === r.sha512;
}
/** GitHub sends a download on to its own file servers, and nowhere else. */
export const allowed = (url: string): boolean => { try { const u = new URL(url); return u.protocol === 'https:' && !u.port && !u.username && (u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com')); } catch { return false; } };
