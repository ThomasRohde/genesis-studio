import type { DownloadItem, Session, WebContents } from 'electron';
import { existsSync, mkdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

/** What the page hears when a file of its own is written, or is not. `url` tells it which one. */
export interface Saved { readonly url: string; readonly name: string; readonly state: 'saved' | 'cancelled' | 'failed'; /** False when the person chose another folder. */ readonly downloads: boolean }

/** A name that no file has yet, numbered like in a browser. `taken` are the files that are being written. */
export function freeName(folder: string, name: string, taken: ReadonlySet<string> = new Set()): string {
  const end = extname(name), start = name.slice(0, name.length - end.length);
  for (let n = 1; ; n++) { const at = join(folder, n === 1 ? name : `${start} (${n})${end}`); if (!existsSync(at) && !taken.has(at.toLowerCase())) return at; }
}
/** Kinds of files that the studio itself writes. Anything else could come from a scene, so Windows asks the person where it goes. */
export const isOurs = (url: string, name: string, origin: string): boolean => url.startsWith(`blob:${origin}/`) && /^[^.\\/:*?"<>|\u0000-\u001f][^\\/:*?"<>|\u0000-\u001f]{0,180}\.(html|genesis)$/i.test(name);

const last = new WeakMap<WebContents, string>();
/** The file that this window wrote last. */
export const lastSaved = (c: WebContents): string | undefined => last.get(c);

/** Puts the files of the studio into the Downloads folder, without a question and never over another file. Each one needs a press of the person. */
export function takeDownloads(s: Session, folder: string, origin: () => string, press: (c: WebContents) => boolean, tell: (c: WebContents, x: Saved) => void): void {
  const taken = new Set<string>();
  s.on('will-download', (e, item: DownloadItem, c) => {
    if (e.defaultPrevented) return;
    const url = item.getURL();
    let path = '';
    if (isOurs(url, item.getFilename(), origin()) && press(c)) try { mkdirSync(folder, { recursive: true }); path = freeName(folder, item.getFilename(), taken); taken.add(path.toLowerCase()); item.setSavePath(path); } catch (x) { console.error('the Downloads folder cannot be used', x); path = ''; }
    item.once('done', (_e, state) => {
      taken.delete(path.toLowerCase());
      if (c.isDestroyed()) return;
      const at = item.getSavePath();
      if (state === 'completed') last.set(c, at);
      tell(c, { url, name: basename(at) || item.getFilename(), state: state === 'completed' ? 'saved' : state === 'cancelled' ? 'cancelled' : 'failed', downloads: path !== '' && path === at });
    });
  });
}
