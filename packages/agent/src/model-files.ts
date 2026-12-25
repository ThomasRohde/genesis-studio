/**
 * Several files in one body: four bytes with the length of a JSON list of names and sizes, the list, then the bytes of the files
 * one after the other. The window, the command line and the process that reads models all speak it, so it needs neither Node nor a page.
 */
export interface NamedBytes { readonly name: string; readonly bytes: Uint8Array }
export const MODEL_FILES = 16;
const HEAD = 16 << 10;

export function packFiles(files: readonly NamedBytes[]): Uint8Array<ArrayBuffer> {
  const list = new TextEncoder().encode(JSON.stringify(files.map((f) => ({ name: f.name.slice(0, 200), size: f.bytes.length })))), out = new Uint8Array(4 + list.length + files.reduce((n, f) => n + f.bytes.length, 0));
  new DataView(out.buffer).setUint32(0, list.length, true); out.set(list, 4);
  let at = 4 + list.length;
  for (const f of files) { out.set(f.bytes, at); at += f.bytes.length; }
  return out;
}
/** Null when the body is not what `packFiles` makes. */
export function unpackFiles(body: Uint8Array, most = MODEL_FILES): NamedBytes[] | null {
  const size = body.length < 4 ? 0 : new DataView(body.buffer, body.byteOffset, 4).getUint32(0, true);
  if (size === 0 || size > HEAD || 4 + size > body.length) return null;
  let list: unknown;
  try { list = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + size))); } catch { return null; }
  if (!Array.isArray(list) || list.length === 0 || list.length > most) return null;
  const files: NamedBytes[] = [];
  let at = 4 + size;
  for (const x of list as ({ name?: unknown; size?: unknown } | null)[]) {
    if (typeof x?.name !== 'string' || typeof x.size !== 'number' || !Number.isInteger(x.size) || x.size < 0 || at + x.size > body.length) return null;
    files.push({ name: x.name.slice(0, 200), bytes: body.subarray(at, at + x.size) }); at += x.size;
  }
  return at === body.length ? files : null;
}
