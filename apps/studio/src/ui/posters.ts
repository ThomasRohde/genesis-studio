import type { SceneDocument } from '@genesis/sdk';
import { formatOf, ratioOf } from './format.ts';

/** Small pictures of scenes for the start page. The browser keeps them, so a scene is drawn again only when it has changed. */
export interface PosterStore { getItem(k: string): string | null; setItem(k: string, v: string): void }
interface Kept { readonly of: string; readonly url: string }
const W = 320, H = 176, at = (id: string): string => `genesis.poster.${id}`;

/** Fits the shape of the scene into the frame of a card. Multiples of 8 suit the tracer. */
export function posterSize(d: Pick<SceneDocument, 'aspect'>): { width: number; height: number } {
  const r = ratioOf(formatOf(d)), eight = (x: number): number => Math.max(64, Math.round(x / 8) * 8);
  return r >= W / H ? { width: W, height: eight(W / r) } : { width: eight(H * r), height: H };
}
/** Well into the scene, because many begin dark or empty. A simulation would have to run up to there, so it shows its start. */
export function posterTime(d: Pick<SceneDocument, 'duration' | 'fps'>, stateful: boolean): number { return stateful ? 0 : Math.round(d.duration * 0.4 * d.fps) / d.fps; }

/** A short mark of a document that changes with it. */
export function markOf(d: SceneDocument): string {
  let h = 0x811c9dc5;
  for (const c of JSON.stringify(d)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}
export function keptPoster(store: PosterStore, id: string): Kept | null {
  try { const k = JSON.parse(store.getItem(at(id)) ?? 'null') as Kept | null; return typeof k?.url === 'string' && k.url.startsWith('data:image/') ? k : null; } catch { return null; }
}
/** A full or closed store costs only the memory of the picture. */
export function keepPoster(store: PosterStore, id: string, k: Kept): void { try { store.setItem(at(id), JSON.stringify(k)); } catch { /* it is drawn again next time */ } }
