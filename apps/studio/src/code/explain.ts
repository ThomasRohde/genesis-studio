import type { Complaint } from './compiler.ts';
import { allWords, FOREIGN, SURFACE, word } from './words.ts';
import { argumentsOf, fnAt, lex, namesAt, short, statementAt, type Outline } from './wgsl.ts';

export interface Fix { readonly label: string; readonly from: number; readonly to: number; readonly text: string }
/** Why the compiler stops, in words for a person who learns the language, and a repair where one is clear. */
export interface Reason { readonly say: string; readonly fix?: Fix }

const NUMBER = /^(f32|f16|i32|u32|abstract-float|abstract-int)$/;
const PARTS = /^vec([234])<(.+)>$/;
/** How many letters must change to turn one word into another. Two letters in the wrong order count once. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0.3 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
export function nearest(name: string, among: Iterable<string>): string | null {
  let best: string | null = null, least = Math.max(1, Math.min(2.4, name.length / 3)) + 0.01;
  for (const x of among) { const d = distance(name, x); if (d < least && x !== name) { best = x; least = d; } }
  return best;
}
const a = (type: string): string => { const t = type === 'abstract-float' ? 'number with a point' : short(type); return `${/^([aeio]|f\d)/i.test(t) ? 'an' : 'a'} ${t}`; };
/** Turns a value into another number type. A plain literal is only written differently. */
function converted(text: string, to: string): string {
  const t = text.trim(), whole = /^\d+$/.test(t), point = /^(\d+)\.0*$/.exec(t);
  if (/^(f32|f16)$/.test(to) && whole) return `${t}.0`;
  if (to === 'i32' && point) return point[1];
  if (to === 'u32' && (point || whole)) return `${point?.[1] ?? t}u`;
  const vec = PARTS.exec(to);
  return vec ? `vec${vec[2] === 'f32' ? `${vec[1]}f` : vec[2] === 'i32' ? `${vec[1]}i` : vec[2] === 'u32' ? `${vec[1]}u` : `${vec[1]}<${vec[2]}>`}(${t})` : `${to}(${t})`;
}

export function explain(c: Complaint, text: string, o: Outline): Reason {
  const m = c.message.split('\n')[0], here = text.slice(c.from, c.to), tokens = o.tokens, i = tokens.findIndex((t) => t.to > c.from);
  const replace = (label: string, with_: string, from = c.from, to = c.to): Fix => ({ label, from, to, text: with_ });
  let r: RegExpExecArray | null;

  if ((r = /unresolved (call target|value|type|identifier) '(.+?)'/.exec(m))) {
    const [, what, name] = r, from = text.indexOf(name, Math.max(0, c.from)), at = from >= 0 && from <= c.to + 1 ? from : c.from, to = at + name.length, wgsl = FOREIGN[name];
    if (name === 'mod' || name === 'fmod') { const args = argumentsOf(o, text, at), end = args.length === 2 ? text.indexOf(')', text.indexOf(args[1], at + 4) + args[1].length) + 1 : 0; return { say: 'WGSL has no mod function. The % sign gives the rest of a division. For negative numbers the result is negative too.', ...(end > 0 ? { fix: replace(`Write ${args[0]} % ${args[1]}`, `(${args.map((x) => (/^[\w.]+$/.test(x) ? x : `(${x})`)).join(' % ')})`, at, end) } : {}) }; }
    if (wgsl) return { say: `${name} comes from another shader language. WGSL calls it ${wgsl}.`, fix: replace(`Change to ${wgsl}`, wgsl, at, to) };
    const calls = [...o.fns.map((f) => f.name), ...allWords().filter((w) => w.kind === 'function' || w.kind === 'type').map((w) => w.name)], types = [...o.structs.map((s) => s.name), ...allWords().filter((w) => w.kind === 'type').map((w) => w.name)];
    const near = nearest(name, what === 'call target' ? calls : what === 'type' ? types : [...namesAt(o, at).map((n) => n.name), ...o.fns.map((f) => f.name)]);
    const say = what === 'call target' ? `There is no function with the name ${name}.` : what === 'type' ? `There is no type with the name ${name}.` : `Nothing with the name ${name} exists here. A name can be used only after its let or var, and only inside the same pair of braces.`;
    return near ? { say: `${say} Did you mean ${near}?`, fix: replace(`Change to ${near}`, near, at, to) } : { say };
  }
  if ((r = /cannot assign to '?(let|const|override) ('?)([\w]+)/.exec(m)) || (r = /cannot assign to (let|const) (')(\w+)/.exec(m))) {
    const name = r[3], at = namesAt(o, c.from).find((n) => n.name === name), k = tokens.findIndex((t) => t.from === at?.at) - 1, before = tokens[k];
    return { say: `${name} was made with ${r[1]}, so it cannot change. Use var for a value that changes.`, ...(before && (before.text === 'let' || before.text === 'const') ? { fix: replace(`Make ${name} a var`, 'var', before.from, before.to) } : {}) };
  }
  if (/cannot assign to (value|parameter)/.test(m) || /parameters are immutable/.test(c.message)) return { say: 'The parameters of a function cannot change. Copy the value into a var first, and change that one.' };
  if ((r = /cannot assign '(.+?)' to '(.+?)'/.exec(m))) return numbers(r[1], r[2], 'The value and the variable must have the same type.');
  if ((r = /^expected '(.)' for (.+)/.exec(m)) || (r = /^expected '(.)'/.exec(m))) {
    const st = tokens[i], first = statementAt(o, c.from), start = tokens.find((t) => first && t.from >= first.from), second = start && tokens[tokens.indexOf(start) + 1];
    // `float a = 1.0;` is how other languages declare a variable.
    if (start && second?.kind === 'word' && (FOREIGN[start.text] || word(start.text)?.kind === 'type')) return { say: 'WGSL does not start with the type. Write let for a value that stays, or var for one that changes. The type comes from the value.', fix: replace(`Write let ${second.text}`, 'let', start.from, start.to) };
    if (r[1] === ';') { const p = tokens[tokens.findIndex((t) => t.from >= c.from) - 1] ?? tokens.at(-1); return { say: 'Every statement ends with a semicolon.', ...(p ? { fix: replace('Add the semicolon', ';', p.to, p.to) } : {}) }; }
    if (r[1] === '=' ) return { say: 'The compiler expects a statement here, such as a = b; or a call. A value alone does nothing.' };
    if (r[1] === '<') return { say: `${here || 'This type'} needs the type of its parts, such as vec3<f32>, or the short form vec3f.` };
    if (r[1] === ',') return { say: 'A comma or a closing bracket is missing in this call.' };
    return { say: r[1] === '}' || r[1] === ')' || r[1] === ']' ? `A ${r[1]} is missing. Each opening bracket needs a closing one.` : r[1] === '{' ? 'A block in braces must follow. WGSL needs the braces even around a single line.' : `The compiler expects ${r[1]} here${st ? ` before ${st.text}` : ''}.` };
  }
  if ((r = /no matching overload for 'operator (\S+) \((.+)\)'/.exec(m))) {
    const [left, right] = parts(r[2]), l = PARTS.exec(left ?? ''), q = PARTS.exec(right ?? ''), op = r[1];
    if (right === undefined) return { say: `${op} does not work on ${a(left)}.` };
    if (l && q && l[1] !== q[1]) return { say: `These vectors have different sizes: ${short(left)} and ${short(right)}. Take some parts, such as .xy, or build a larger vector.` };
    const base = (t: string): string => PARTS.exec(t)?.[2] ?? t;
    if (base(left) !== base(right) && NUMBER.test(base(left)) && NUMBER.test(base(right))) {
      // Whole numbers become numbers with a point, because nothing gets lost that way.
      const float = /f/.test(base(left)) && !/int/.test(base(left)), mid = operator(op), side = mid && (float ? { from: mid.to, to: c.to, type: right, want: base(left) } : { from: c.from, to: mid.from, type: left, want: base(right) });
      const vec = side ? PARTS.exec(side.type) : null, want = side ? (vec ? `vec${vec[1]}<${side.want.replace('abstract-float', 'f32')}>` : side.want.replace('abstract-float', 'f32')) : '', old = side ? text.slice(side.from, side.to) : '';
      return { say: `${a(left)[0].toUpperCase()}${a(left).slice(1)} and ${a(right)} do not mix. WGSL never converts numbers by itself, so convert one side.`, ...(side && old.trim() ? { fix: replace(`Convert to ${short(want)}`, old.replace(old.trim(), converted(old, want)), side.from, side.to) } : {}) };
    }
    return { say: `${op} does not work between ${a(left)} and ${a(right)}.` };
  }
  if ((r = /cannot (?:initialize '\w+' of type|convert value of type) '(.+?)' (?:with value of|to) type '(.+?)'/.exec(m))) { const init = /initialize/.test(m); return numbers(init ? r[2] : r[1], init ? r[1] : r[2], init ? 'The value does not fit the type that stands behind the name.' : 'The value has another type than the one that is needed here.'); }
  if ((r = /type mismatch for argument (\d+) in call to '(\w+)', expected '(.+?)', got '(.+?)'/.exec(m))) return numbers(r[4], r[3], `Argument ${r[1]} of ${r[2]} must be ${a(r[3])}, and this is ${a(r[4])}.`);
  if ((r = /too (many|few) arguments in call to '(\w+)', expected (\d+), got (\d+)/.exec(m))) { const f = o.fns.find((x) => x.name === r![2]); return { say: `${r[2]} takes ${r[3]} ${r[3] === '1' ? 'argument' : 'arguments'}, not ${r[4]}${f ? `: ${f.params.map((p) => `${p.name}: ${p.type}`).join(', ')}` : ''}.` }; }
  if ((r = /no matching (?:call to|constructor for) '(\w+)(?:<.+?>)?\((.*)\)'/.exec(m))) {
    const name = r[1], given = parts(r[2]), known = word(name), at = text.indexOf(name, c.from), args = argumentsOf(o, text, at), size = given.map((g) => PARTS.exec(g)).find(Boolean);
    if (name === 'atan' && given.length === 2) return { say: 'atan takes one number. The form with y and x is atan2.', fix: replace('Change to atan2', 'atan2', at, at + 4) };
    if (known?.kind === 'function' && size && given.some((g) => NUMBER.test(g)) && args.length === given.length && !/^(mix|dot|cross|refract|select)$/.test(name)) {
      const open = text.indexOf('(', at), end = text.indexOf(args.at(-1)!, open) + args.at(-1)!.length, list = args.map((x, k) => (NUMBER.test(given[k]) ? `vec${size[1]}f(${x})` : x)).join(', ');
      return { say: `${name} works part by part, so every argument needs the same size. A single number becomes a vector with vec${size[1]}f(…).`, fix: replace('Make the numbers vectors', `(${list}`, open, end) };
    }
    if (known?.kind === 'type') return { say: `${name} cannot be made from ${given.length ? given.map(short).join(', ') : 'nothing'}. ${/^vec(\d)/.test(name) ? `It needs one number for all parts, or ${/^vec(\d)/.exec(name)![1]} numbers in total. Shorter vectors count with their parts.` : ''}`.trim() };
    if (known?.kind === 'function' && args.length === given.length && given.every((g) => NUMBER.test(g)) && given.some((g) => g === 'i32' || g === 'u32') && known.forms[0].includes('T')) {
      const open = text.indexOf('(', at), end = text.indexOf(args.at(-1)!, open) + args.at(-1)!.length;
      return { say: `The arguments of ${name} must all have the same type. WGSL never converts numbers by itself.`, fix: replace('Convert to f32', `(${args.map((x, k) => (given[k] === 'i32' || given[k] === 'u32' ? converted(x, 'f32') : x)).join(', ')}`, open, end) };
    }
    return { say: `${name} does not take these arguments: ${given.map(short).join(', ') || 'none'}.${known ? ` It is written ${known.forms.join(' or ')}.` : ''}` };
  }
  if ((r = /condition must be (?:a )?bool, got (.+)/.exec(m))) { const type = r[1].replace(/'/g, ''); return { say: `A condition must be true or false, and this is ${a(type)}. Compare it with something.`, ...(NUMBER.test(type) && here.trim() ? { fix: replace('Compare with 0', `${here} != ${/f/.test(type) && !/int/.test(type) ? '0.0' : type === 'u32' ? '0u' : '0'}`) } : {}) }; }
  if (/invalid character found/.test(m)) return text.slice(c.from, c.from + 1) === '?' || here.includes('?') ? { say: 'WGSL has no a ? b : c. Write select(b_if_false, a_if_true, condition). The value for false comes first.' } : { say: 'This character does not belong into WGSL. Quotes and text do not exist in shaders.' };
  if ((r = /invalid (?:mixing of )?vector swizzle/.exec(m))) return { say: 'The parts of a vector are x, y, z and w, or r, g, b and a. Do not mix both kinds in one word.' };
  if ((r = /struct member (\w+) not found/.exec(m))) { const near = nearest(r[1], o.structs.flatMap((s) => s.members.map((x) => x.name))), at = text.indexOf(r[1], c.from); return { say: `This struct has no member ${r[1]}.${near ? ` Did you mean ${near}?${SURFACE[near] ? ` ${SURFACE[near]}` : ''}` : ''}`, ...(near && at >= 0 ? { fix: replace(`Change to ${near}`, near, at, at + r[1].length) } : {}) }; }
  if (/requires a const-expression/.test(m)) { const st = statementAt(o, c.from), first = tokens.find((t) => st && t.from >= st.from); return { say: 'const is only for values that are known before the shader runs. This one depends on something that comes later, so use let.', ...(first?.text === 'const' ? { fix: replace('Use let', 'let', first.from, first.to) } : {}) }; }
  if (/missing return/.test(m)) { const f = fnAt(o, c.from) ?? o.fns.find((x) => c.from <= x.close && c.to >= x.at); return { say: `The function promises ${f?.returns ? a(f.returns) : 'a value'}, but one way through it ends without a return.` }; }
  if (/return statement type must match/.test(m)) { const f = fnAt(o, c.from), got = /'(.+?)'/.exec(m)?.[1]; return { say: `The function promises ${f?.returns ? a(f.returns) : 'no value'}${got ? `, and this line gives back ${a(got)}` : ''}.` }; }
  if (/out of bounds/.test(m)) return { say: 'Counting starts at 0, so the last place is one less than the size.' };
  if ((r = /ignoring return value of builtin '(\w+)'/.exec(m))) return { say: `${r[1]} gives back a new value and changes nothing. Do something with the result, such as let x = ${r[1]}(…);` };
  if (/cyclic dependency/.test(m)) return { say: 'A function cannot call itself in WGSL, not even through another function. Use a loop.' };
  if (/must provide an address space/.test(m)) return { say: 'A var outside of a function must say where it lives. var<private> gives every thread its own.', ...(tokens[i]?.text === 'var' ? { fix: replace('Write var<private>', 'var<private>', tokens[i].from, tokens[i].to) } : {}) };
  if ((r = /redefinition of '(\w+)'|redeclaration of '(\w+)'/.exec(m))) return { say: `${r[1] ?? r[2]} exists already in the same block. Choose another name, or leave out the let to change it.` };
  if (/uniformity|must only be called from uniform control flow/.test(m)) return { say: 'This function compares neighbouring pixels, so all of them must reach it. Call it before the if, and use the result inside.' };
  return { say: '' };

  /** A number of the wrong kind in the range of the complaint, or behind the equals sign when it is about a whole statement. */
  function numbers(got: string, want: string, say: string): Reason {
    const both = (NUMBER.test(got) && NUMBER.test(want)) || (PARTS.test(want) && (NUMBER.test(got) || PARTS.exec(got)?.[1] === PARTS.exec(want)![1]));
    if (!both) return { say: `${say}${say.includes(short(want)) ? '' : ` Needed is ${a(want)}, and this is ${a(got)}.`}` };
    const st = statementAt(o, c.from), eq = /initialize|cannot assign/.test(m) ? tokens.find((t) => st && t.text === '=' && t.from >= c.from && t.from < st.to) : undefined, from = eq ? eq.to : c.from, to = eq ? (text[st!.to - 1] === ';' ? st!.to - 1 : st!.to) : c.to, value = text.slice(from, to), trimmed = value.trim();
    return { say: `${say}${say.includes(short(want)) ? '' : ` Needed is ${a(want)}, and this is ${a(got)}.`} WGSL never converts numbers by itself.`, ...(trimmed ? { fix: replace(`Write ${converted(trimmed, want)}`, value.replace(trimmed, converted(trimmed, want)), from, to) } : {}) };
  }
  /** The operator between two sides, outside of brackets. */
  function operator(op: string): { from: number; to: number } | null { let depth = 0; const within = lex(text.slice(c.from, c.to)); for (let k = within.length - 1; k > 0; k--) { const t = within[k]; if (')]'.includes(t.text)) depth++; else if ('(['.includes(t.text)) depth--; else if (depth === 0 && op.startsWith(t.text)) { const start = op.length > 1 && within[k - 1].text === op[0] ? within[k - 1].from : t.from; return { from: c.from + start, to: c.from + start + op.length }; } } return null; }
}
/** Splits a list of types at the commas that are not inside of `<…>`. */
function parts(list: string): string[] { const out: string[] = []; let depth = 0, from = 0; for (let i = 0; i < list.length; i++) { if (list[i] === '<') depth++; else if (list[i] === '>') depth--; else if (list[i] === ',' && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1; } } const last = list.slice(from).trim(); return last ? [...out, last] : out; }
