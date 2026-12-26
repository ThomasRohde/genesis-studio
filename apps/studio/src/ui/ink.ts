/** Marks that a person draws on a picture, and how they look. The same strokes go on the screen and into the picture that the agent gets. */
export type Tool = 'pen' | 'arrow' | 'box' | 'words';
export type Dot = readonly [x: number, y: number];
/** Places go from 0 to 1 across the picture. An arrow points at its last place. */
export interface Ink { readonly kind: Tool; readonly dots: readonly Dot[]; readonly text?: string }

const RED = '#ff2f45', EDGE = '#ffffff';
/** Letters of a mark, as a part of the longest side. */
export const LETTERS = 1 / 38;
type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const letters = (long: number): string => `600 ${Math.max(13, long * LETTERS)}px "Segoe UI", system-ui, sans-serif`;

function path(c: Pen, one: Ink, w: number, h: number, thick: number): void {
  const at = one.dots.map(([x, y]) => [x * w, y * h] as const), [a] = at, z = at.at(-1)!;
  c.beginPath();
  if (one.kind === 'box') { c.rect(Math.min(a[0], z[0]), Math.min(a[1], z[1]), Math.abs(z[0] - a[0]), Math.abs(z[1] - a[1])); return; }
  c.moveTo(...a);
  if (one.kind === 'arrow') {
    const angle = Math.atan2(z[1] - a[1], z[0] - a[0]), head = Math.min(thick * 5, Math.hypot(z[0] - a[0], z[1] - a[1]) * 0.6);
    c.lineTo(...z);
    for (const side of [-1, 1]) { c.moveTo(...z); c.lineTo(z[0] - head * Math.cos(angle + side * 0.5), z[1] - head * Math.sin(angle + side * 0.5)); }
    return;
  }
  // Through the middles between the places, so that a quick hand draws no corners.
  for (let i = 1; i < at.length - 1; i++) c.quadraticCurveTo(...at[i], (at[i][0] + at[i + 1][0]) / 2, (at[i][1] + at[i + 1][1]) / 2);
  c.lineTo(...z);
}
/** Red with a white edge, so that a mark shows on any picture. */
export function draw(c: Pen, all: readonly Ink[], w: number, h: number): void {
  const long = Math.max(w, h), thick = Math.max(2.5, long / 300);
  c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.font = letters(long); c.textBaseline = 'middle';
  for (const one of all) for (const edge of [true, false]) {
    c.strokeStyle = edge ? EDGE : RED; c.lineWidth = edge ? thick * 1.9 : thick;
    if (one.kind !== 'words') { path(c, one, w, h, thick); c.stroke(); continue; }
    const [x, y] = one.dots[0];
    if (edge) c.strokeText(one.text!, x * w, y * h); else { c.fillStyle = RED; c.fillText(one.text!, x * w, y * h); }
  }
  c.restore();
}
/** Where a mark lies: from and to for an arrow, and otherwise the box that holds it. */
export function placeOf(one: Ink): [number, number, number, number] {
  const n = (x: number): number => +Math.min(1, Math.max(0, x)).toFixed(3), a = one.dots[0], z = one.dots.at(-1)!, xs = one.dots.map((d) => d[0]), ys = one.dots.map((d) => d[1]);
  return one.kind === 'arrow' ? [n(a[0]), n(a[1]), n(z[0]), n(z[1])] : [n(Math.min(...xs)), n(Math.min(...ys)), n(Math.max(...xs)), n(Math.max(...ys))];
}
/** Places in the picture that a mark speaks of. Words alone point at nothing. */
export function aimsOf(one: Ink): readonly Dot[] {
  if (one.kind === 'words') return [];
  if (one.kind === 'arrow') return [one.dots.at(-1)!];
  const [x0, y0, x1, y1] = placeOf(one), inside: Dot[] = [];
  for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) inside.push([x0 + ((x1 - x0) * (i + 0.5)) / 5, y0 + ((y1 - y0) * (k + 0.5)) / 5]);
  const a = one.dots[0], z = one.dots.at(-1)!, closed = one.kind === 'box' || (one.dots.length > 8 && Math.hypot(a[0] - z[0], a[1] - z[1]) < 0.35 * Math.hypot(x1 - x0, y1 - y0));
  // A line round a thing means the thing. An open line means what it runs over.
  return closed ? inside : one.dots.filter((_, i) => i % Math.max(1, Math.floor(one.dots.length / 12)) === 0);
}
/** Too small to be meant. */
export const isSlip = (one: Ink): boolean => { if (one.kind === 'words') return !one.text?.trim(); const [x0, y0, x1, y1] = placeOf(one); return Math.hypot(x1 - x0, y1 - y0) < 0.008; };
