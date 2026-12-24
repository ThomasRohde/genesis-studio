import { curve, heldBy, pictureOf } from './graph.ts';
import type { Fix } from './explain.ts';
import { imported, importFix, pieces, spotOf } from './js.ts';
import { monaco, TSL } from './monaco.ts';
import { inOrder, SLOTS, tslWord } from './tsl.ts';
import { short } from './wgsl.ts';
import type { Word } from './words.ts';
import type { Made, Shader } from '../sketch/report.ts';

/** What stands under the cursor in a sketch. */
export interface TslSubject {
  readonly name: string; readonly from: number; readonly to: number; readonly word: Word | null; /** Written behind a dot. */ readonly method: boolean;
  /** The node that this word made, when the sketch has run. */
  readonly made: Made | null; readonly number: number | null; readonly args: readonly (number | null)[];
}
/** What the editor's helpers need from an open sketch. */
export interface Paper { readonly teach: boolean; readonly made: readonly Made[]; readonly names: readonly string[]; readonly methods: readonly string[]; readonly findings: readonly { readonly from: number; readonly to: number; readonly message: string; readonly fix?: Fix }[] }

export function tslAt(text: string, at: number, made: readonly Made[]): TslSubject | null {
  const all = pieces(text), i = all.findIndex((x) => (x.kind === 'word' || x.kind === 'number') && x.from <= at && x.to >= at);
  if (i < 0) return null;
  const t = all[i], method = all[i - 1]?.text === '.', spot = spotOf(text, t.from), of = (name: string): Made | null => { const s = name === '' ? spot : null; return (s && made.find((m) => m.line === s.line && m.column === s.column)) ?? null; };
  const base = { name: t.text, from: t.from, to: t.to, method };
  if (t.kind === 'number') return { ...base, word: null, made: null, number: Number(t.text.replaceAll('_', '')), args: [] };
  // A name that the sketch gave to a value stands for the last node on the way to it.
  let own = of('');
  if (!own) { const d = all.findIndex((x, k) => x.text === t.text && /^(const|let)$/.test(all[k - 1]?.text ?? '') && all[k + 1]?.text === '='); if (d >= 0) own = lastOf(all, d + 2, text, made); }
  const args: (number | null)[] = [];
  if (all[i + 1]?.text === '(') { let depth = 0, first = i + 2; for (let k = i + 1; k < all.length; k++) { const s = all[k].text; if ('([{'.includes(s)) depth++; else if (')]}'.includes(s)) depth--; if ((depth === 1 && s === ',') || depth === 0) { if (k > first) { const v = text.slice(all[first].from, all[k - 1].to).replace(/^float\(([^()]+)\)$/, '$1'); args.push(v.trim() && Number.isFinite(Number(v)) ? Number(v) : null); } first = k + 1; if (depth === 0) break; } } }
  const word = tslWord(t.text, method);
  return word || own ? { ...base, word, made: own, number: null, args: word ? inOrder(t.text, method, args) : [] } : null;
}
/** The node that the statement from piece `i` on ends with. */
function lastOf(all: ReturnType<typeof pieces>, i: number, text: string, made: readonly Made[]): Made | null {
  let depth = 0, found: Made | null = null;
  for (let k = i; k < all.length; k++) {
    const s = all[k].text;
    if ('([{'.includes(s)) depth++; else if (')]}'.includes(s)) { if (--depth < 0) break; } else if (depth === 0 && (s === ';' || s === ',')) break;
    if (depth === 0 && all[k].kind === 'word') { const p = spotOf(text, all[k].from); found = made.find((m) => m.line === p.line && m.column === p.column) ?? found; }
  }
  return found;
}

/** The WGSL of three.js, written the way a person would. Only for showing it. */
export const neat = (wgsl: string): string => short(wgsl).replace(/\( +/g, '(').replace(/ +\)/g, ')').replace(/\d+\.\d{5,}/g, (n) => String(+Number(n).toFixed(4))).replace(/\t/g, '  ').replace(/ \+\+/g, '++');
export const TYPES: Readonly<Record<string, string>> = { float: 'f32', int: 'i32', uint: 'u32', bool: 'bool', color: 'vec3f', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f' };

/** The part of a shader that comes from the sketch, with the lines of the sketch in front of each line. */
export interface Listing { readonly text: string; /** For each line shown: lines of the sketch, and the name in the margin. */ readonly from: readonly (readonly number[])[]; readonly margin: readonly string[] }
export function listing(vertex: Shader, fragment: Shader, whole: boolean): Listing {
  const text: string[] = [], from: (readonly number[])[] = [], margin: string[] = [], put = (t: string, f: readonly number[] = [], m = ''): void => { text.push(t); from.push(f); margin.push(m); };
  for (const [title, s] of [['Vertex shader, runs for each corner of the shape', vertex], ['Fragment shader, runs for each point of the picture', fragment]] as const) {
    const lines = s.text.split('\n');
    if (whole) { if (text.length) put(''); put(`// ${title}`); lines.forEach((l, i) => put(neat(l), s.from[i], String(i + 1))); continue; }
    if (!s.from.some((f) => f.length)) continue;
    if (text.length) put('');
    put(`// ${title}`);
    // Braces around a kept line stay, so that loops can be recognised.
    let depth = 0; const kept: number[] = [];
    lines.forEach((l, i) => { const open = (l.match(/\{/g) ?? []).length, shut = (l.match(/\}/g) ?? []).length; if (s.from[i].length) { put(neat(l).replace(/^ {2}/, ''), s.from[i], String(s.from[i][0])); if (open > shut) kept.push(depth); } depth += open - shut; if (shut > open && kept.at(-1) === depth) { kept.pop(); put(neat(l).replace(/^ {2}/, '')); } });
  }
  return { text: text.join('\n'), from, margin };
}

const Kind = monaco.languages.CompletionItemKind;
const rangeOf = (m: monaco.editor.ITextModel, from: number, to: number): monaco.IRange => { const a = m.getPositionAt(from), b = m.getPositionAt(to); return { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }; };
export const tslHeadline = (s: TslSubject): string => (s.word?.kind === 'function' || s.word?.kind === 'type' ? s.word.forms[0] : `${s.name}${s.made ? `: ${s.made.type}` : ''}`);
const drawn = (w: Word, args: readonly (number | null)[]): string => (w.plot && curve(w.plot, heldBy(w.plot, args), 10, 10) ? `![Graph of ${w.name}](${pictureOf(w.plot, heldBy(w.plot, args))})` : '');

export function connectTsl(paper: (m: monaco.editor.ITextModel) => Paper | null): void {
  const all = monaco.languages;
  all.registerHoverProvider(TSL, {
    provideHover: (m, at) => {
      const p = paper(m), s = p && tslAt(m.getValue(), m.getOffsetAt(at), p.made);
      if (!s) return null;
      const say = !p.teach ? [] : [s.word?.say, s.word?.note, s.number !== null ? 'Hold Alt and drag to change it. The picture follows.' : '', s.word ? drawn(s.word, s.args) : ''];
      return { range: rangeOf(m, s.from, s.to), contents: [`\`\`\`${TSL}\n${tslHeadline(s)}\n\`\`\``, ...say, s.made ? `As WGSL, ${TYPES[s.made.type] ?? short(s.made.type)}:\n\`\`\`${'wgsl-result'}\n${neat(s.made.wgsl)}\n\`\`\`` : ''].filter((x): x is string => !!x).map((value) => ({ value })) };
    },
  });
  all.registerCompletionItemProvider(TSL, {
    triggerCharacters: ['.'],
    provideCompletionItems: (m, at) => {
      const p = paper(m), text = m.getValue(), w = m.getWordUntilPosition(at), start = m.getOffsetAt({ lineNumber: at.lineNumber, column: w.startColumn }), range = { startLineNumber: at.lineNumber, endLineNumber: at.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn };
      if (!p) return { suggestions: [] };
      const about = (x: Word | null): Partial<monaco.languages.CompletionItem> => (x && p.teach ? { documentation: { value: [x.say, x.note, drawn(x, [])].filter(Boolean).join('\n\n') } } : {});
      const call = { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet };
      if (text[start - 1] === '.') {
        const parts = ['x', 'y', 'z', 'w', 'xy', 'xyz', 'rgb'].map((x, i): monaco.languages.CompletionItem => ({ label: x, kind: Kind.Field, detail: x.length > 1 ? `vec${x.length}` : 'one part', insertText: x, range, sortText: `1${i}` }));
        return { suggestions: [...p.methods.map((n): monaco.languages.CompletionItem => { const x = tslWord(n, true); return { label: n, kind: Kind.Method, detail: x?.forms[0] ?? '', insertText: `${n}($1)`, ...call, range, sortText: `${x ? 0 : 2}${n}`, ...about(x) }; }), ...parts] };
      }
      const { names: has, put } = imported(text), line = text.slice(text.lastIndexOf('\n', start - 1) + 1, start), inImport = put !== null && start <= put + 1;
      const own = [...new Set(pieces(text).filter((x, i, l) => x.kind === 'word' && /^(const|let)$/.test(l[i - 1]?.text ?? '')).map((x) => x.text))].map((n): monaco.languages.CompletionItem => ({ label: n, kind: Kind.Variable, detail: 'in this sketch', insertText: n, range, sortText: `0${n}` }));
      const slots = /export\s+const\s+$/.test(line) ? SLOTS.map((n): monaco.languages.CompletionItem => ({ label: n, kind: Kind.Property, detail: 'part of the material', insertText: `${n} = `, range, sortText: `0${n}`, ...about(tslWord(n)) })) : [];
      if (slots.length) return { suggestions: slots };
      return { suggestions: [...own, ...p.names.filter((n) => /^[a-zA-Z]/.test(n)).map((n): monaco.languages.CompletionItem => {
        const x = tslWord(n), fix = has.has(n) || inImport ? null : importFix(text, n), calls = x ? x.forms[0].startsWith(`${n}(`) : false;
        return { label: n, kind: x?.kind === 'type' ? Kind.Struct : calls ? Kind.Function : Kind.Variable, detail: x ? x.forms[0] : 'three/tsl', insertText: calls && !inImport ? `${n}($1)` : n, ...(calls && !inImport ? call : {}), range, sortText: `${x ? 1 : 3}${n}`, ...(fix ? { additionalTextEdits: [{ range: rangeOf(m, fix.from, fix.to), text: fix.text }] } : {}), ...about(x) };
      })] };
    },
  });
  all.registerCodeActionProvider(TSL, {
    provideCodeActions: (m, range, context) => {
      const p = paper(m), from = m.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }), to = m.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn });
      return { actions: (p?.findings ?? []).filter((f) => f.fix && f.from <= to && f.to >= from).map((f): monaco.languages.CodeAction => ({ title: f.fix!.label, kind: 'quickfix', isPreferred: true, diagnostics: context.markers.filter((k) => k.message.startsWith(f.message)), edit: { edits: [{ resource: m.uri, versionId: m.getVersionId(), textEdit: { range: rangeOf(m, f.fix!.from, f.fix!.to), text: f.fix!.text } }] } })), dispose: () => undefined };
    },
  });
}
