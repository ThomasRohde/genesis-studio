import type { Lens, Sight } from './lens.ts';
import { toFile } from './templates.ts';
import { SURFACE, word, type Plot } from './words.ts';
import { argumentsOf, constantOf, namesAt, short, type Expression } from './wgsl.ts';

/** Everything the studio can say about one word of a shader. Positions belong to the file. */
export interface Subject {
  readonly name: string; readonly from: number; readonly to: number;
  /** Type of the value, if it is one. */
  readonly type: string | null;
  readonly forms: readonly string[];
  readonly say: string; readonly note?: string;
  readonly plot?: Plot;
  /** Arguments as they stand in the code, and their values where they are plain numbers. */
  readonly args: readonly { readonly name: string; readonly text: string; readonly value: number | null }[];
  /** The value that can be shown in the picture. */
  readonly value: { readonly text: string; readonly from: number; readonly to: number } | null;
  /** Set for a number that is written in the code. */
  readonly number: number | null;
}
const WHAT = { let: 'A value with a name. It stays the same until the end of its block.', var: 'A variable that can change.', const: 'A constant, known before the shader runs.', param: 'A parameter. The caller gives its value, and it cannot change in here.', override: 'A constant that JavaScript sets.', alias: 'Another name for a type.' };
const NUMBERS: Readonly<Record<string, string>> = { 'abstract-float': 'A number with a point. It fits wherever an f32 is needed.', 'abstract-int': 'A whole number. It fits wherever an i32, u32 or f32 is needed.' };
const paramNames = (form: string): string[] => (/\((.*?)\)(?: ->|$)/.exec(form)?.[1] ?? '').split(/,\s*(?![^<]*>)/).filter(Boolean).map((p) => p.split(':')[0].trim());

export async function subjectAt(lens: Lens, source: string, disk: string, at: number): Promise<Subject | null> {
  const s = await lens.look(source, disk, at), e = s && lens.expression(s);
  return s && e ? about(lens, s, e) : null;
}
async function about(lens: Lens, s: Sight, e: Expression): Promise<Subject | null> {
  const { text } = s.shader, { token } = e, from = toFile(s.shader, token.from), to = toFile(s.shader, token.to);
  if (from === null || to === null) return null;
  const before = s.outline.tokens[s.outline.tokens.indexOf(token) - 1]?.text, base = { from, to, args: [], number: null, value: null, type: null, forms: [] } as const;
  if (before === '@') { const w = word(`@${token.text}`); return w ? { ...base, name: w.name, forms: w.forms, say: w.say, ...(w.note ? { note: w.note } : {}) } : null; }
  const known = word(token.text), own = s.outline.fns.find((f) => f.name === token.text), isKey = known && (known.kind === 'keyword' || known.kind === 'type') && !e.member;
  if (isKey && !(e.call && known.kind === 'type')) return { ...base, name: known.name, forms: known.forms, say: known.say, ...(known.note ? { note: known.note } : {}) };
  if (own && !e.member && (e.call || token.from === own.at)) {
    const type = own.returns, form = `${own.name}(${own.params.map((p) => `${p.name}: ${p.type}`).join(', ')})${type ? ` -> ${type}` : ''}`, given = e.call ? argumentsOf(s.outline, text, token.from) : [];
    return { ...base, name: own.name, type: e.call ? type : null, forms: [form], say: own.about || 'A function of this shader.', args: given.map((t, i) => ({ name: own.params[i]?.name ?? '', text: t, value: constantOf(t) })), value: e.call ? valueOf(s, e) : null };
  }
  const type = await lens.typeOf(s, e), value = type && !/^(ptr|texture|sampler)/.test(type) ? valueOf(s, e) : null;
  if (known && !e.member) {
    const names = paramNames(known.forms[0]), args = argumentsOf(s.outline, text, token.from).map((t, i) => ({ name: names[i] ?? '', text: t, value: constantOf(t) }));
    return { ...base, name: known.name, type, forms: known.forms, say: known.say, ...(known.note ? { note: known.note } : {}), ...(known.plot ? { plot: known.plot } : {}), args, value };
  }
  if (token.kind === 'number') return { ...base, name: token.text, type, say: type ? NUMBERS[type] ?? '' : 'A number.', number: constantOf(token.text), value: null };
  const named = namesAt(s.outline, token.from).find((n) => n.name === token.text) ?? (s.outline.tokens.some((t) => t.from === token.from && /^(let|var|const)$/.test(before ?? '')) ? { what: before as 'let' } : null);
  if (e.member) {
    const struct = s.outline.structs.find((x) => x.members.some((m) => m.name === token.text)), m = struct?.members.find((x) => x.name === token.text), swizzle = /^([xyzw]{1,4}|[rgba]{1,4})$/.test(token.text) && !(m && struct?.name === 'Surface' && SURFACE[token.text]);
    if (swizzle && type) return { ...base, name: `.${token.text}`, type, say: token.text.length === 1 ? `Part ${'xyzw'.includes(token.text) ? 'xyzw'.indexOf(token.text) + 1 : 'rgba'.indexOf(token.text) + 1} of the vector.` : `Takes ${token.text.length} parts of the vector: ${[...token.text].join(', ')}.`, note: 'x, y, z, w and r, g, b, a are two names for the same four parts. They can stand in any order and can repeat, such as .xxy.', value };
    return { ...base, name: `.${token.text}`, type: type ?? m?.type ?? null, say: (struct?.name === 'Surface' && SURFACE[token.text]) || m?.about || (struct ? `A member of ${struct.name}.` : ''), value };
  }
  if (!named && !type) return null;
  return { ...base, name: token.text, type: type ?? (named && 'type' in named ? named.type ?? null : null), say: named ? WHAT[named.what] : '', value };
}
function valueOf(s: Sight, e: Expression): Subject['value'] {
  const from = toFile(s.shader, e.from), to = toFile(s.shader, e.to);
  return from === null || to === null || to <= from ? null : { text: s.shader.text.slice(e.from, e.to), from, to };
}
/** The line above everything else: a name and what it is. */
export const headline = (s: Subject): string => (s.type && !(s.forms.length && s.args.length) ? `${s.name}: ${short(s.type)}` : s.forms[0] ?? s.name);
