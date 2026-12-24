import type { SceneDocument } from '@genesis/sdk';

/** Shapes of the picture that the studio offers, as width by height. */
const COMMON: Readonly<Record<string, number>> = { '16:9': 16 / 9, '2.39:1': 2.39, '1:1': 1, '4:5': 0.8, '9:16': 9 / 16 };

export function ratioOf(format: string): number { const [w, h] = format.split(':').map(Number); return COMMON[format] ?? (w > 0 && h > 0 ? w / h : COMMON['16:9']); }
/** The shape that the cameras of a scene were made for. */
export function formatOf(d: Pick<SceneDocument, 'aspect'>): string {
  if (!d.aspect) return '16:9';
  const [w, h] = d.aspect, r = w / h;
  return Object.keys(COMMON).find((f) => Math.abs(COMMON[f] / r - 1) < 0.005) ?? `${w}:${h}`;
}
/** What a person can choose: the common shapes, and that of the scene when it is another one. */
export function formatsFor(d: Pick<SceneDocument, 'aspect'>): readonly string[] { return [...new Set([...Object.keys(COMMON), formatOf(d)])]; }
/** The shape after another document opens. A choice of the person stays, unless the new cameras ask for something else. */
export function nextFormat(now: string, old: Pick<SceneDocument, 'name' | 'aspect'>, next: Pick<SceneDocument, 'name' | 'aspect'>): string {
  return formatOf(old) !== formatOf(next) || (next.aspect && old.name !== next.name) ? formatOf(next) : now;
}
