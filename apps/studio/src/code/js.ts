import { distance, explain, nearest, type Fix } from './explain.ts';
import type { Fault, Spot } from '../sketch/report.ts';
import { SLOTS, tslNames } from './tsl.ts';
import { outline } from './wgsl.ts';

/** Just enough JavaScript to find words, calls and operators in a sketch. Positions are offsets from 0. */
export interface Piece { readonly kind: 'word' | 'number' | 'text' | 'sign'; readonly text: string; readonly from: number; readonly to: number }
const RULES = [/\s+|\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)/y, /[A-Za-z_$][\w$]*/y, /0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*\.?[\d_]*|\.\d+)(?:[eE][+-]?\d+)?/y, /'(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\[^]|[^`\\])*`?/y, /=>|\.\.\.|\*\*=?|[<>]=|[=!]==?|&&|\|\||\?\?|\?\.|\+\+|--|[-+*/%&|^]=|[^]/y];
const KINDS = [null, 'word', 'number', 'text', 'sign'] as const;
export function pieces(s: string): Piece[] {
  const out: Piece[] = [];
  for (let i = 0; i < s.length;) for (let r = 0; r < RULES.length; r++) { RULES[r].lastIndex = i; const m = RULES[r].exec(s); if (!m) continue; const kind = KINDS[r]; if (kind) out.push({ kind, text: m[0], from: i, to: i + m[0].length }); i += m[0].length; break; }
  return out;
}
export const offsetOf = (text: string, at: Spot): number => { let i = 0; for (let l = 1; l < at.line; l++) { const n = text.indexOf('\n', i); if (n < 0) return text.length; i = n + 1; } return Math.min(text.length, i + at.column - 1); };
export const spotOf = (text: string, at: number): Spot => { const before = text.slice(0, at); return { line: before.split('\n').length, column: at - before.lastIndexOf('\n') }; };

/** The names that a sketch takes from TSL, with the place where another one can be added. */
export function imported(text: string): { readonly names: ReadonlySet<string>; readonly put: number | null } {
  const names = new Set<string>(); let put: number | null = null;
  for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]three\/tsl['"]/g)) { for (const x of m[1].split(',')) { const n = x.trim().split(/\s+as\s+/)[0]; if (n) names.add(n); } const inside = m.index + m[0].indexOf('{') + 1; put ??= inside + m[1].trimEnd().length; }
  return { names, put };
}
export function importFix(text: string, name: string): Fix {
  const { names, put } = imported(text);
  return put === null ? { label: `Import ${name}`, from: 0, to: 0, text: `import { ${name} } from 'three/tsl';\n` } : { label: `Import ${name}`, from: put, to: put, text: `${names.size && !/,\s*$/.test(text.slice(0, put)) ? ',' : ''} ${name}` };
}

const METHOD: Readonly<Record<string, string>> = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '%': 'mod', '**': 'pow', '<': 'lessThan', '>': 'greaterThan', '<=': 'lessThanEqual', '>=': 'greaterThanEqual', '+=': 'addAssign', '-=': 'subAssign', '*=': 'mulAssign', '/=': 'divAssign' };
const RANK: Readonly<Record<string, number>> = { '**': 4, '*': 3, '/': 3, '%': 3, '+': 2, '-': 2, '<': 1, '>': 1, '<=': 1, '>=': 1 };
const OPEN = '([{', SHUT = ')]}';
/** The bracket that belongs to the one at `i`. */
function partner(p: readonly Piece[], i: number, way: 1 | -1): number {
  const [into, out] = way > 0 ? [OPEN, SHUT] : [SHUT, OPEN];
  for (let depth = 0; i >= 0 && i < p.length; i += way) { if (into.includes(p[i].text)) depth++; else if (out.includes(p[i].text) && --depth === 0) return i; }
  return -1;
}
const FLOW = /^(return|if|while|const|let|var|default|else|typeof|new)$/;
/** Last piece of a value that starts at `i`, such as `uv().sub(0.5).x`, or -1. */
function valueEnd(p: readonly Piece[], i: number): number {
  if (p[i]?.text === '-') i++;
  let end = !p[i] ? -1 : OPEN.includes(p[i].text) ? partner(p, i, 1) : p[i].kind === 'sign' ? -1 : i;
  while (end >= 0 && p[end + 1]) { const next = p[end + 1].text; if (next === '.' && p[end + 2]?.kind === 'word') end += 2; else if (next === '(' || next === '[') end = partner(p, end + 1, 1); else break; }
  return end;
}
/** First piece of a value that ends at `i`, or -1. */
function valueStart(p: readonly Piece[], i: number): number {
  for (;;) {
    if (!p[i] || (p[i].kind === 'word' && FLOW.test(p[i].text))) return -1;
    let start = i;
    if (SHUT.includes(p[i].text)) { start = partner(p, i, -1); if (start < 0) return -1; const front = p[start - 1]; if (front && ((front.kind === 'word' && !FLOW.test(front.text)) || SHUT.includes(front.text))) { i = start - 1; continue; } } else if (p[i].kind === 'sign') return -1;
    if (p[start - 1]?.text === '.') { i = start - 2; continue; }
    return start;
  }
}
/** The same, with neighbours that a stronger operator ties to the value. */
function reach(p: readonly Piece[], at: number, way: 1 | -1, rank: number): number {
  const step = way > 0 ? valueEnd : valueStart;
  let end = step(p, at + way);
  while (end >= 0 && (RANK[p[end + way]?.text ?? ''] ?? 0) > rank) { const next = step(p, end + 2 * way); if (next < 0) break; end = next; }
  return end;
}
/** Writes the operator at a place as the method that TSL has for it. */
export function asMethod(text: string, at: number): { readonly sign: string; readonly fix: Fix | null } | null {
  const p = pieces(text), i = p.findIndex((x) => x.kind === 'sign' && x.from <= at && x.to > at), name = METHOD[p[i]?.text ?? ''];
  if (i < 0 || !name) return null;
  const sign = p[i].text, before = p[i - 1], minus = sign === '-' && (!before || (before.kind === 'sign' && !SHUT.includes(before.text)) || before.text === 'return'), rank = RANK[sign] ?? 0;
  const b = reach(p, i, 1, rank), right = text.slice(p[i + 1]?.from ?? 0, p[b].to);
  if (b < 0) return { sign, fix: null };
  if (minus) return { sign, fix: { label: `Write ${brief(`${paren(right)}.negate()`)}`, from: p[i].from, to: p[b].to, text: `${paren(right)}.negate()` } };
  const a = reach(p, i, -1, rank);
  if (a < 0) return { sign, fix: null };
  const left = text.slice(p[a].from, before.to), swaps = sign === '+' || sign === '*', num = /^[\d.]+$/.test(left);
  const put = num ? (swaps ? `${paren(right)}.${name}(${left})` : `float(${left}).${name}(${partner(p, i + 1, 1) === b && right.startsWith('(') ? right.slice(1, -1) : right})`) : `${paren(left)}.${name}(${partner(p, i + 1, 1) === b && right.startsWith('(') ? right.slice(1, -1) : right})`;
  return { sign, fix: { label: `Write ${brief(put)}`, from: p[a].from, to: p[b].to, text: put } };
}
const brief = (s: string): string => (s.length > 44 ? `${s.slice(0, 42)}…` : s);
/** Operators that stand outside of all brackets. */
function topSigns(s: string): string { let depth = 0, out = ''; for (const x of pieces(s)) { if (OPEN.includes(x.text)) depth++; else if (SHUT.includes(x.text)) depth--; else if (depth === 0 && x.kind === 'sign' && x.text !== '.') out += x.text; } return out; }
const paren = (s: string): string => (topSigns(s) || /^[\d.]+$/.test(s) ? `(${s})` : s);
const wordAt = (text: string, at: number): Piece | null => pieces(text).find((x) => x.kind === 'word' && x.from <= at && x.to >= at) ?? null;

export interface Read { readonly from: number; readonly to: number; readonly message: string; readonly say?: string; readonly fix?: Fix }
/** Says what a mistake in a sketch means and how to repair it. */
export function explainFault(f: Fault, text: string, names: readonly string[], methods: readonly string[]): Read {
  const at = f.line === undefined ? null : offsetOf(text, { line: f.line, column: f.column ?? 1 }), known = names.length ? names : tslNames();
  const line = at === null ? null : f.column ? { from: at, to: Math.max(at + 1, wordAt(text, at)?.to ?? at + 1) } : { from: at + (/^\s*/.exec(text.slice(at))?.[0].length ?? 0), to: text.indexOf('\n', at) < 0 ? text.length : text.indexOf('\n', at) };
  const here = line ?? { from: 0, to: 0 }, message = f.message.replace(/^(\w*Error): /, ''), rename = (w: { from: number; to: number }, to: string): Fix => ({ label: `Change to ${to}`, from: w.from, to: w.to, text: to });
  if (/genesis:operator/.test(message) && at !== null) {
    const m = asMethod(text, at), asks = /\b(if|while)\s*\([^\n]*$/.test(text.slice(0, at).split('\n').at(-1) ?? '');
    return { ...here, message: `JavaScript cannot use ${m ? m.sign : 'an operator'} with a node`, say: asks ? 'JavaScript decides this once, while the shader is being built, and a node has no value yet. Use If(condition, () => { … }) and write the comparison as a method.' : `A node is a piece of a shader and not a number, so ${m?.sign ?? 'the operator'} has no meaning for it. TSL has a method instead.`, ...(m?.fix ? { fix: m.fix } : {}) };
  }
  const missing = /^(\w+) is not defined/.exec(message)?.[1];
  if (missing) {
    const w = { from: here.from, to: here.from + missing.length };
    if (known.includes(missing)) return { ...w, message, say: `${missing} is a part of TSL, but this sketch does not import it.`, fix: importFix(text, missing) };
    const near = nearest(missing, [...known, ...pieces(text).filter((x) => x.kind === 'word' && x.text !== missing).map((x) => x.text)]);
    return { ...w, message, say: `Nothing here has the name ${missing}.${near ? ` Did you mean ${near}?` : ''}`, ...(near ? { fix: rename(w, near) } : {}) };
  }
  const wanted = /does not provide an export named '(\w+)'/.exec(message)?.[1];
  if (wanted) {
    const w = pieces(text).find((x) => x.kind === 'word' && x.text === wanted) ?? here, near = nearest(wanted, known);
    return { from: w.from, to: w.to, message: `three/tsl has no ${wanted}`, say: `TSL has nothing with the name ${wanted}.${near ? ` Did you mean ${near}?` : ''}`, ...(near ? { fix: rename(w, near) } : {}) };
  }
  const method = /(?:\.|^)(\w+) is not a function/.exec(message)?.[1];
  if (method && at !== null) {
    const w = pieces(text).find((x) => x.text === method && x.from >= at - 1) ?? here, near = nearest(method, methods);
    return { from: w.from, to: w.to, message: `${method} is not a function`, say: text[w.from - 1] === '.' ? `Nodes have no method with the name ${method}.${near ? ` Did you mean ${near}?` : ''}` : `${method} is a value and not a function, so leave the brackets away.`, ...(near && text[w.from - 1] === '.' ? { fix: rename(w, near) } : {}) };
  }
  if (/Assignment to constant/.test(message)) return { ...here, message, say: 'A const keeps its value. For a value that changes inside of the shader, make a variable with toVar() and change it with assign() or addAssign().' };
  if (/before initialization/.test(message)) return { ...here, message, say: 'This name is used above the line that defines it. Move the definition up.' };
  const export_ = /^genesis:export (\w+)/.exec(message)?.[1];
  if (export_) { const w = pieces(text).find((x) => x.text === export_) ?? here, near = SLOTS.find((s) => distance(s, export_) <= 3) ?? null; return { from: w.from, to: w.to, message: `The studio does not use ${export_}`, say: `A sketch hands over parts of a material, such as colorNode or positionNode. ${export_} is none of them.`, ...(near ? { fix: rename(w, near) } : {}) }; }
  const plain = /^genesis:not-a-node (\w+)/.exec(message)?.[1];
  if (plain) { const w = pieces(text).find((x) => x.text === plain) ?? here; return { from: w.from, to: w.to, message: `${plain} is not a node`, say: `${plain} has to be a node. Wrap a plain number, such as float(0.5) or color(0x336699).` }; }
  if (/^genesis:nothing/.test(message)) return { from: 0, to: 0, message: 'The sketch exports nothing to draw', say: 'Export a colour, so that there is something to see: export const colorNode = …' };
  if (/^genesis:shape/.test(message)) { const w = pieces(text).find((x) => x.text === 'shape') ?? here; return { from: w.from, to: w.to, message: 'Unknown shape', say: "The shape is one of 'screen', 'plane', 'sphere', 'box' and 'torus'." }; }
  if (/^genesis:heavy/.test(message)) return { ...here, message: 'The sketch is too heavy for the GPU', say: 'Even a tiny picture of it takes too long. Make its loops shorter, or let them do less. The last picture stays.' };
  if (/^genesis:lost/.test(message)) return { ...here, message: 'The GPU stopped the sketch', say: 'The sketch took too long for one picture. Make its loops shorter before you run it again.' };
  if (/^genesis:no-webgpu/.test(message)) return { ...here, message: 'This browser gives the sketch no WebGPU' };
  if (/^WGSL: /.test(message)) {
    // WGSL written by hand stands in a text of the sketch, and there the explanations of the shader editor fit.
    const t = at === null ? null : pieces(text).find((x) => x.kind === 'text' && x.from < here.from && x.to >= here.to), said = message.slice(6);
    if (!t) return { ...here, message: said, say: 'The WGSL that came from here has a mistake.' };
    const own = text.slice(t.from + 1, t.to - 1), start = t.from + 1, why = explain({ severity: 'error', message: said, from: here.from - start, to: here.to - start }, own, outline(own));
    return { ...here, message: said, say: why.say, ...(why.fix ? { fix: { ...why.fix, from: why.fix.from + start, to: why.fix.to + start } } : {}) };
  }
  return { ...here, message };
}
