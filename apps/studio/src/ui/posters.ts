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
/** Where a scene of the studio shows best, in seconds. */
const BEST: Readonly<Record<string, number>> = {
  'perpetual-machine': 7.5, 'perpetual-machine-vertical': 7.5, 'infinite-cathedral': 15, 'light-laboratory': 18.5, 'perfect-order': 13, 'world-engine': 15,
  emergence: 28, 'emergence-vertical': 28, 'emergence-lit-heart': 33, 'liquid-alchemy': 14,
};
/** Any other scene is shown well inside, because many begin dark or empty. */
export function posterTime(d: Pick<SceneDocument, 'name' | 'duration' | 'fps'>): number { return Math.round(Math.min(BEST[d.name] ?? d.duration * 0.4, d.duration) * d.fps) / d.fps; }

/**
 * A short mark of a document and of the moment that its poster shows. It changes with both. The build makes it in Node and the page in a
 * browser, and their sines may differ in the last digit, so numbers count with nine.
 */
export function markOf(d: SceneDocument): string {
  let h = 0x811c9dc5;
  for (const c of `${JSON.stringify(d, (_k, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(9)) : v))} ${posterTime(d)}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(36);
}
/** The desktop app brings posters of its scenes. The name of the file has the mark, so a picture of an older scene is never shown. */
export const LARGE = 1920, CARD = 640;
export const posterFile = (d: SceneDocument, large = false): string => `${d.name}.${markOf(d)}${large ? '.large' : ''}.webp`;
export function keptPoster(store: PosterStore, id: string): Kept | null {
  try { const k = JSON.parse(store.getItem(at(id)) ?? 'null') as Kept | null; return typeof k?.url === 'string' && k.url.startsWith('data:image/') ? k : null; } catch { return null; }
}
/** A full or closed store costs only the memory of the picture. */
export function keepPoster(store: PosterStore, id: string, k: Kept): void { try { store.setItem(at(id), JSON.stringify(k)); } catch { /* it is drawn again next time */ } }
