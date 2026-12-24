import { heldBy, pictureOf } from './graph.ts';
import { LANGUAGE, monaco } from './monaco.ts';
import type { Fix } from './explain.ts';
import type { Lens } from './lens.ts';
import { headline, subjectAt } from './subject.ts';
import { templateAt } from './templates.ts';
import { allWords, SURFACE, word, type Word } from './words.ts';
import { callAt, namesAt, short } from './wgsl.ts';

/** What the editor's helpers need to know about an open file. Positions are offsets into its text. */
export interface Page { readonly lens: Lens; readonly disk: string; /** Explanations are on. */ readonly teach: boolean; readonly findings: readonly { readonly from: number; readonly to: number; readonly message: string; readonly fix?: Fix }[] }
type Range = monaco.IRange;
const Kind = monaco.languages.CompletionItemKind;
const rangeOf = (m: monaco.editor.ITextModel, from: number, to: number): Range => { const a = m.getPositionAt(from), b = m.getPositionAt(to); return { startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column }; };
const about = (w: Word): monaco.IMarkdownString => ({ value: [`\`\`\`${LANGUAGE}\n${w.forms.join('\n')}\n\`\`\``, w.say, ...(w.note ? [w.note] : []), ...(w.plot ? [`![Graph of ${w.name}](${pictureOf(w.plot, w.plot.k ?? [])})`] : [])].join('\n\n') });
/** Puts a name in the text with places for its arguments. */
const callText = (name: string, args: readonly string[]): string => `${name}(${args.map((a, i) => `\${${i + 1}:${a}}`).join(', ')})`;
const argsOf = (form: string): string[] => (/\((.*?)\)(?: ->|$)/.exec(form)?.[1] ?? '').split(/,\s*(?![^<]*>)/).filter(Boolean).map((p) => p.split(':')[0].trim());

export function connectLanguage(page: (m: monaco.editor.ITextModel) => Page | null): void {
  const all = monaco.languages;
  all.registerHoverProvider(LANGUAGE, {
    provideHover: async (m, at) => {
      const p = page(m), s = p && (await subjectAt(p.lens, m.getValue(), p.disk, m.getOffsetAt(at)));
      if (!s || m.isDisposed()) return null;
      const contents = [`\`\`\`${LANGUAGE}\n${headline(s)}\n\`\`\``];
      if (p.teach) {
        if (s.say) contents.push(s.say);
        if (s.note) contents.push(s.note);
        if (s.number !== null) contents.push('Hold Alt and drag to change it. The picture follows.');
        if (s.plot) contents.push(`![Graph of ${s.name}](${pictureOf(s.plot, heldBy(s.plot, s.args.map((a) => a.value)))})`);
      }
      return { range: rangeOf(m, s.from, s.to), contents: contents.map((value) => ({ value })) };
    },
  });
  all.registerSignatureHelpProvider(LANGUAGE, {
    signatureHelpTriggerCharacters: ['(', ','],
    provideSignatureHelp: async (m, at) => {
      const p = page(m), s = p && (await p.lens.look(m.getValue(), p.disk, m.getOffsetAt(at))), call = s && s.at >= 0 ? callAt(s.outline, s.at) : null;
      if (!s || !call) return null;
      const own = s.outline.fns.find((f) => f.name === call.name.text), known = word(call.name.text), forms = own ? [`${own.name}(${own.params.map((x) => `${x.name}: ${x.type}`).join(', ')})${own.returns ? ` -> ${own.returns}` : ''}`] : known?.forms;
      if (!forms) return null;
      const signatures = forms.map((label) => { let from = label.indexOf('(') + 1; const inside = /\((.*?)\)(?: ->|$)/.exec(label)?.[1] ?? ''; return { label, parameters: inside.split(/,\s*(?![^<]*>)/).filter(Boolean).map((x) => { const start = label.indexOf(x, from); from = start + x.length; return { label: [start, from] as [number, number] }; }), ...(p.teach && (own?.about || known) ? { documentation: { value: own ? own.about : [known!.say, known!.note].filter(Boolean).join(' ') } } : {}) }; });
      return { value: { signatures, activeSignature: Math.max(0, signatures.findIndex((x) => x.parameters.length > call.index)), activeParameter: call.index }, dispose: () => undefined };
    },
  });
  all.registerCompletionItemProvider(LANGUAGE, {
    triggerCharacters: ['.', '@'],
    provideCompletionItems: async (m, at) => {
      const p = page(m), text = m.getValue(), here = m.getOffsetAt(at);
      if (!p || !templateAt(text, here)) return { suggestions: [] };
      const w = m.getWordUntilPosition(at), range = { startLineNumber: at.lineNumber, endLineNumber: at.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn }, start = m.getOffsetAt({ lineNumber: at.lineNumber, column: w.startColumn }), before = text[start - 1];
      const s = await p.lens.look(text, p.disk, here);
      if (!s || s.at < 0) return { suggestions: [] };
      const item = (label: string, kind: monaco.languages.CompletionItemKind, detail: string, more: Partial<monaco.languages.CompletionItem> = {}): monaco.languages.CompletionItem => ({ label, kind, detail, insertText: label, range, ...more });
      const helped = (x: Word): Partial<monaco.languages.CompletionItem> => (p.teach ? { documentation: about(x) } : {});
      if (before === '@') return { suggestions: allWords().filter((x) => x.kind === 'attribute').map((x) => item(x.name.slice(1), Kind.Property, x.forms[0], helped(x))) };
      if (before === '.') {
        // The word before the dot is what matters, and it is complete.
        const dot = s.at - (here - start) - 1, left = dot > 0 ? p.lens.expression({ ...s, at: dot }) ?? bracketed(s.shader.text, dot) : null;
        const type = left && (await p.lens.typeOf(s, left)), vec = type && /^vec([234])</.exec(type), struct = type && s.outline.structs.find((x) => x.name === type.replace(/^ptr<\w+, (\w+).*$/, '$1'));
        if (vec) { const n = +vec[1], sets = ['x', 'y', 'z', 'w'].slice(0, n), more = [...(n > 2 ? ['xy', 'xz', 'yz'] : ['yx']), ...(n > 3 ? ['xyz'] : []), ...(n > 2 ? ['r', 'g', 'b', 'a'].slice(0, n) : []), ...(n > 3 ? ['rgb'] : [])]; return { suggestions: [...sets, ...more].map((x, i) => item(x, Kind.Field, x.length > 1 ? `vec${x.length}` : 'one part', { sortText: String(i).padStart(2, '0') })) }; }
        return { suggestions: struct ? struct.members.map((x) => item(x.name, Kind.Field, short(x.type), p.teach && (SURFACE[x.name] || x.about) ? { documentation: { value: (struct.name === 'Surface' && SURFACE[x.name]) || x.about } } : {})) : [] };
      }
      const seen = new Set<string>(), out: monaco.languages.CompletionItem[] = [], add = (i: monaco.languages.CompletionItem): void => { if (!seen.has(i.label as string)) { seen.add(i.label as string); out.push(i); } };
      const snippet = { insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, command: { id: 'editor.action.triggerParameterHints', title: '' } };
      for (const n of namesAt(s.outline, s.at)) add(item(n.name, n.what === 'const' ? Kind.Constant : Kind.Variable, n.type ? `${n.what} ${short(n.type)}` : n.what, { sortText: `0${n.name}` }));
      for (const f of s.outline.fns) add(item(f.name, Kind.Function, `${f.returns ? `gives ${short(f.returns)}` : 'function'}`, { ...snippet, insertText: callText(f.name, f.params.map((x) => x.name)), sortText: `1${f.name}`, ...(p.teach && f.about ? { documentation: { value: f.about } } : {}) }));
      for (const x of allWords()) {
        if (x.kind === 'function') add(item(x.name, Kind.Function, x.forms[0], { ...snippet, insertText: callText(x.name, argsOf(x.forms[0])), sortText: `2${x.name}`, ...helped(x) }));
        else if (x.kind === 'type' || x.kind === 'keyword') add(item(x.name, x.kind === 'type' ? Kind.Struct : Kind.Keyword, x.forms[0], { sortText: `3${x.name}`, ...helped(x) }));
      }
      return { suggestions: out };
    },
  });
  all.registerCodeActionProvider(LANGUAGE, {
    provideCodeActions: (m, range, context) => {
      const p = page(m), from = m.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }), to = m.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn });
      const actions = (p?.findings ?? []).filter((f) => f.fix && f.from <= to && f.to >= from).map((f): monaco.languages.CodeAction => ({ title: f.fix!.label, kind: 'quickfix', isPreferred: true, diagnostics: context.markers.filter((k) => k.message.startsWith(f.message)), edit: { edits: [{ resource: m.uri, versionId: m.getVersionId(), textEdit: { range: rangeOf(m, f.fix!.from, f.fix!.to), text: f.fix!.text } }] } }));
      return { actions, dispose: () => undefined };
    },
  });
}
/** The value before a dot that follows a closing bracket, such as `(*s)` or `noise(p)`. */
function bracketed(text: string, dot: number): { from: number; to: number } | null {
  let depth = 0, i = dot - 1;
  if (text[i] !== ')' && text[i] !== ']') return null;
  for (; i >= 0; i--) { if (text[i] === ')' || text[i] === ']') depth++; else if ((text[i] === '(' || text[i] === '[') && --depth === 0) break; }
  while (i > 0 && /[\w.]/.test(text[i - 1])) i--;
  return i < 0 ? null : { from: i, to: dot };
}
