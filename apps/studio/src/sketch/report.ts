/** Messages between the studio and the closed-off page that runs a sketch. The studio treats everything that comes back as text from a stranger. */

/** A place in the sketch. Lines and columns count from 1. */
export interface Spot { readonly line: number; readonly column: number }
/** One node of the sketch: where it was written, the type that it has and the WGSL that it became. */
export interface Made extends Spot { readonly type: string; readonly wgsl: string; readonly stage: 'vertex' | 'fragment' }
/** A finished shader, and for each of its lines the lines of the sketch that it came from, the most important first. */
export interface Shader { readonly text: string; readonly from: readonly (readonly number[])[] }
export interface Fault extends Partial<Spot> { readonly message: string; readonly severity: 'error' | 'warning' }
/** What the picture shows of a value: its type and the numbers that black and white stand for. */
export interface Showing { readonly type: string; readonly low: number; readonly high: number; /** The value under the mouse. */ readonly here: readonly number[] | null; readonly found: boolean }

export type Order =
  | { readonly do: 'run'; readonly id: number; readonly code: string; /** A word whose value the picture shows from the first frame on. */ readonly show: Spot | null }
  | { readonly do: 'show'; readonly at: Spot | null }
  | { readonly do: 'play'; readonly on: boolean };
export type Report =
  | { readonly is: 'ready'; readonly names: readonly string[]; readonly methods: readonly string[] }
  | { readonly is: 'ran'; readonly id: number; readonly made: readonly Made[]; readonly vertex: Shader; readonly fragment: Shader; readonly moves: boolean; readonly ms: number }
  | { readonly is: 'fault'; readonly id: number; readonly faults: readonly Fault[] }
  | { readonly is: 'beat'; readonly ms: number; /** Share of the pixels, below 1 for a heavy sketch. */ readonly share: number }
  | { readonly is: 'showing'; readonly showing: Showing | null };

const MARK = /\/\*#([\d,]+)\*\//g;
/** Takes the notes out of a shader that say which line of the sketch each line came from. */
export function unmark(marked: string): Shader {
  const from: number[][] = [];
  const text = marked.split('\n').map((line) => { const own = new Set<number>(); const clean = line.replace(MARK, (_, list: string) => { for (const n of list.split(',')) own.add(Number(n)); return ''; }); from.push([...own]); return clean; }).join('\n');
  return { text, from };
}
/** Puts the note before the first word of a piece of code. */
export function mark(code: string, lines: Iterable<number>): string {
  const list = [...lines];
  return list.length === 0 || /^\s*(\}|else\b|$)/.test(code) ? code : code.replace(/^\s*/, (space) => `${space}/*#${list.join(',')}*/`);
}
/** Lets a sketch import three.js by its usual names, on the same lines and columns as before wherever other code stands. */
export function linked(code: string, tsl: string, three: string): string {
  return code.replace(/((?:^|\n)\s*import\b[^'"`;]*?\bfrom\s*)(['"])(three\/tsl|three\/webgpu|three)\2/g, (_, head: string, q: string, name: string) => `${head}${q}${name === 'three/tsl' ? tsl : three}${q}`);
}
