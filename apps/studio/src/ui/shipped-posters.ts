import type { SceneDocument } from '@genesis/sdk';
import { posterFile } from './posters.ts';

/** Pictures that were drawn when the desktop app was built, see apps/desktop/build/posters.ts. A copy of the source has none, and the window draws them then. */
const files = import.meta.glob<string>('../../posters/*.webp', { eager: true, query: '?url', import: 'default' });
const found = new WeakMap<SceneDocument, readonly [string | null, string | null]>();
export function shippedPoster(d: SceneDocument, large = false): string | null {
  let both = found.get(d);
  if (!both) found.set(d, both = [files[`../../posters/${posterFile(d)}`] ?? null, files[`../../posters/${posterFile(d, true)}`] ?? null]);
  return both[large ? 1 : 0];
}
