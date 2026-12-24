import type { Plot } from './words.ts';

export interface Curve { readonly path: string; readonly x: (v: number) => number; readonly y: (v: number) => number; readonly back: (px: number) => number; readonly range: { readonly x: readonly [number, number]; readonly y: readonly [number, number] }; readonly w: number; readonly h: number }
/** The values of the arguments that stay still. Numbers from the code win over the examples in the table. */
export function heldBy(plot: Plot, given: readonly (number | null)[]): number[] {
  const at = plot.at ?? 0;
  return (plot.k ?? []).map((example, i) => given[i < at ? i : i + 1] ?? example);
}
const EDGE = 4;
export function curve(plot: Plot, k: readonly number[], w: number, h: number): Curve {
  // The window widens when the code uses numbers far outside of the example.
  const [x0, x1] = plot.x ?? [0, 1], wide = plot.same ? k : [];
  let a = Math.min(x0, ...wide), b = Math.max(x1, ...wide);
  if (a !== x0 || b !== x1) { const pad = (b - a) * 0.12; if (a !== x0) a -= pad; if (b !== x1) b += pad; }
  const n = 160, points = Array.from({ length: n + 1 }, (_, i) => { const v = a + ((b - a) * i) / n; return [v, plot.f(v, k)] as const; });
  const finite = points.map((p) => p[1]).filter(Number.isFinite);
  let [c, d] = plot.y ?? [0, 1];
  if (plot.k?.some((v, i) => v !== k[i]) && finite.length) { c = Math.min(...finite); d = Math.max(...finite); const pad = (d - c || 1) * 0.12; c -= pad; d += pad; }
  const x = (v: number): number => EDGE + ((v - a) / (b - a)) * (w - 2 * EDGE), y = (v: number): number => EDGE + ((d - v) / (d - c)) * (h - 2 * EDGE);
  let path = '', down = false;
  for (const [v, f] of points) {
    if (!Number.isFinite(f)) { down = false; continue; }
    const py = Math.min(h * 2, Math.max(-h, y(f)));
    path += `${down ? 'L' : 'M'}${x(v).toFixed(1)} ${py.toFixed(1)}`; down = true;
  }
  return { path, x, y, back: (px) => a + ((px - EDGE) / (w - 2 * EDGE)) * (b - a), range: { x: [a, b], y: [c, d] }, w, h };
}
export const tidy = (v: number): string => (Math.abs(v) >= 1000 ? v.toFixed(0) : String(+v.toFixed(Math.abs(v) < 0.1 ? 3 : 2)));
/** A graph as an address that an image can show, for places that take no markup. */
export function pictureOf(plot: Plot, k: readonly number[], w = 260, h = 92): string {
  const c = curve(plot, k, w, h), zero = c.y(0), left = c.x(0), text = (x: number, y: number, s: string, end = 'start'): string => `<text x="${x}" y="${y}" text-anchor="${end}">${s}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + 14}" viewBox="0 0 ${w} ${h + 14}"><style>text{font:10px Consolas,monospace;fill:#9a9a9a}</style><rect width="${w}" height="${h}" fill="#1d1d1d"/>${zero > 0 && zero < h ? `<path d="M0 ${zero.toFixed(1)}H${w}" stroke="#454545"/>` : ''}${left > 0 && left < w ? `<path d="M${left.toFixed(1)} 0V${h}" stroke="#454545"/>` : ''}<path d="${c.path}" fill="none" stroke="#ececec" stroke-width="1.8"/>${text(2, h + 11, tidy(c.range.x[0]))}${text(w - 2, h + 11, tidy(c.range.x[1]), 'end')}${text(4, 11, tidy(c.range.y[1]))}${text(4, h - 4, tidy(c.range.y[0]))}</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}
