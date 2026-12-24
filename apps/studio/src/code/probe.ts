import type { Lens } from './lens.ts';
import { fill, placeIn, templateAt, templates, toFile, toText, type Shader } from './templates.ts';
import { outline, statementAt } from './wgsl.ts';

/** Changed copies of a scene's shaders: one that reports a value instead of a colour, and one with a number to drag. */

export interface Program { readonly id: string; readonly wgsl: string }
/** What the picture shows where the value was never computed. */
export const NOWHERE = -1e30;
export const PROBE = 'genesis_shown';
/** How the numbers of a value become three. */
const THREE: readonly (readonly [RegExp, (e: string) => string, number])[] = [
  [/^(f32|abstract-float|f16)$/, (e) => `vec3f(f32(${e}))`, 1], [/^(i32|u32|abstract-int)$/, (e) => `vec3f(f32(${e}))`, 1], [/^bool$/, (e) => `vec3f(select(0.0, 1.0, ${e}))`, 1],
  [/^vec2</, (e) => `vec3f(vec2f(${e}), 0.0)`, 2], [/^vec3</, (e) => `vec3f(${e})`, 3], [/^vec4</, (e) => `vec4f(${e}).xyz`, 3],
];
export interface Shown { readonly type: string; /** Numbers per point: 1, 2 or 3. */ readonly parts: number; /** The programs of the scene that compute the value, each with its changed copy. */ readonly programs: ReadonlyMap<string, string> }

/** The texts of a template in every program of the scene that contains it, with the edits that are not saved. */
function placesOf(source: string, disk: string, at: number, programs: readonly Program[]): { program: Program; shader: Shader }[] {
  const t = templateAt(source, at), now = templates(source), old = templates(disk), i = now.findIndex((x) => x.from === t?.from);
  if (!t || i < 0) return [];
  const before = old[now.length === old.length || source.slice(0, t.from) === disk.slice(0, t.from) ? i : i + old.length - now.length];
  if (!before) return [];
  return programs.flatMap((program) => { const placed = placeIn(disk, before, program.wgsl), shader = placed && fill(source, t, placed); return shader?.whole ? [{ program, shader }] : []; });
}
/** The programs of the scene with the edits of a file in them, found by comparing texts. For code that only runs with a GPU. */
export function edited(source: string, disk: string, programs: readonly Program[]): Map<string, string> {
  const now = templates(source), old = templates(disk), out = new Map<string, string>();
  if (now.length !== old.length) return out;
  now.forEach((t, i) => {
    if (source.slice(t.from, t.to) === disk.slice(old[i].from, old[i].to)) return;
    for (const p of programs) { const placed = placeIn(disk, old[i], out.get(p.id) ?? p.wgsl), shader = placed && fill(source, t, placed); if (shader?.whole) out.set(p.id, shader.text); }
  });
  return out;
}
/** Gives everything that a program declares a name of its own, so that the copy can stand beside the original. */
export function renamed(wgsl: string, prefix: string): string {
  const o = outline(wgsl), own = new Set([...o.fns, ...o.structs, ...o.globals].map((x) => x.name));
  let out = '', from = 0;
  o.tokens.forEach((t, i) => { if (t.kind === 'word' && own.has(t.text) && o.tokens[i - 1]?.text !== '.') { out += wgsl.slice(from, t.from) + prefix; from = t.from; } });
  return out + wgsl.slice(from);
}

/** Null when the value cannot become a colour or no program of the scene computes it. */
export async function showValue(lens: Lens, source: string, disk: string, value: { readonly from: number; readonly to: number }, programs: readonly Program[], knob: Digits | null = null): Promise<Shown | { readonly why: string }> {
  const sight = await lens.look(source, disk, value.from), from = sight && toText(sight.shader, value.from), to = sight && toText(sight.shader, value.to);
  const typed = sight && from !== null && to !== null ? await lens.typed(sight, { from, to }) : null, place = typed && toFile(sight!.shader, typed.place);
  if (!typed || place === null) return { why: 'The value cannot be read at this place.' };
  const how = THREE.find(([type]) => type.test(typed.type));
  if (!how) return { why: `A ${typed.type.replace(/<.*/, '')} has too many parts for a colour. Choose one of its parts.` };
  const made = new Map<string, string>();
  for (const { program, shader } of placesOf(source, disk, value.from, programs)) {
    const a = toText(shader, value.from), b = toText(shader, value.to), p = toText(shader, place);
    if (a === null || b === null || p === null) continue;
    // A number that is being dragged can stand anywhere in the text, also inside the value.
    const k = knob && toText(shader, knob.from), part = (x: number, y: number): string => (k !== null && k >= x && k < y ? `${shader.text.slice(x, k)}frame.knob${shader.text.slice(k + knob!.to - knob!.from, y)}` : shader.text.slice(x, y));
    made.set(program.id, renamed(`${part(0, p)} genesis_value = ${how[1](part(a, b))}; ${part(p, shader.text.length)}`, 'shown_'));
  }
  return made.size ? { type: typed.type, parts: how[2], programs: made } : { why: 'No shader of the open scene contains this value.' };
}
/** A finish that runs a changed copy and paints what it noted. */
export function probeFinish(id: string, wgsl: string, kind: 'finish' | 'implicit'): Program {
  const name = `${PROBE}_${id}`, value = `genesis_value_${id}`, run = kind === 'finish' ? `var copy = *s; shown_${id}(&copy, a, b);` : `let unused = shown_${id}((*s).p, a, b);`;
  return { id: name, wgsl: `var<private> ${value}: vec3f;\n${wgsl.replace(/\bgenesis_value\b/g, value)}\nfn ${name}(s: ptr<function, Surface>, a: vec4f, b: vec4f) { ${value} = vec3f(${NOWHERE}); ${run} (*s).base = ${value}; }` };
}

// ---------------------------------------------------------------- numbers to drag
export interface Digits { readonly from: number; readonly to: number; readonly value: number; /** Digits behind the point. */ readonly places: number; readonly tail: string; readonly whole: boolean }
/** Reads a number as it is written. Hexadecimal and exponents stay out, because nobody drags those. */
export function digitsOf(text: string, from: number): Digits | null {
  const m = /^(\d+\.\d*|\.\d+|\d+)([fhiu]?)$/.exec(text);
  return m ? { from, to: from + text.length, value: Number(m[1]), places: m[1].split('.')[1]?.length ?? 0, tail: m[2], whole: !m[1].includes('.') && !/[fh]/.test(m[2]) } : null;
}
/** One step of a drag: a hundredth of the number, or its last written digit when that is finer. */
export const stepOf = (d: Digits): number => (d.whole ? 1 : Math.min(d.places > 0 ? 10 ** -d.places : 1, 10 ** Math.floor(Math.log10(Math.max(d.value, 0.01)) - 1.5)));
export function writeNumber(d: Digits, value: number): string {
  if (d.whole) return `${Math.max(0, Math.round(value))}${d.tail}`;
  const places = Math.max(1, d.places, Math.round(-Math.log10(stepOf(d)))), text = Math.max(0, value).toFixed(places);
  // At least as many digits as before, and no zeros beyond them.
  let end = text.length; while (text[end - 1] === '0' && end - 1 - text.indexOf('.') > Math.max(1, d.places)) end--;
  return text.slice(0, end) + d.tail;
}
/** The programs with `frame.knob` in the place of one number. Null when the number has to be known before the shader runs. */
export function turnable(source: string, disk: string, d: Digits, programs: readonly Program[]): ReadonlyMap<string, string> | null {
  if (d.whole) return null;
  const made = new Map<string, string>();
  for (const { program, shader } of placesOf(source, disk, d.from, programs)) {
    const a = toText(shader, d.from), o = outline(shader.text), st = a === null ? null : statementAt(o, a);
    // Constants have no running shader behind them, and a loop whose end moves can hold the GPU.
    if (a === null || !st || /^(const|for|while|loop|switch|case)$/.test(o.tokens.find((t) => t.from === st.from)?.text ?? '')) continue;
    made.set(program.id, `${shader.text.slice(0, a)}frame.knob${shader.text.slice(a + d.to - d.from)}`);
  }
  return made.size ? made : null;
}
