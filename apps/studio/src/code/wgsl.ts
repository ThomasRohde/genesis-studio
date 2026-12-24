/** Just enough of WGSL's grammar to know what a person points at. The compiler decides about everything else. */

export interface Token { readonly kind: 'word' | 'number' | 'sign' | 'comment'; readonly text: string; readonly from: number; readonly to: number }
export const NUMBER = /0[xX][0-9a-fA-F]+[iu]?|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fhiu]?/y;
export function lex(s: string): Token[] {
  const out: Token[] = [];
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    let kind: Token['kind'] = 'sign', to = i + 1;
    if (s.startsWith('//', i)) { kind = 'comment'; to = s.indexOf('\n', i); if (to < 0) to = s.length; } else if (s.startsWith('/*', i)) {
      kind = 'comment'; let depth = 0; to = i;
      do { if (s.startsWith('/*', to)) { depth++; to += 2; } else if (s.startsWith('*/', to)) { depth--; to += 2; } else to++; } while (depth > 0 && to < s.length);
    } else if (/[A-Za-z_]/.test(c)) { kind = 'word'; while (to < s.length && /\w/.test(s[to])) to++; } else {
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(s);
      // In `v.0` a digit cannot start a number, but WGSL has no such member.
      if (m) { kind = 'number'; to = i + m[0].length; }
    }
    out.push({ kind, text: s.slice(i, to), from: i, to }); i = to;
  }
  return out;
}
export const KEYWORDS = new Set('alias break case const const_assert continue continuing default diagnostic discard else enable false fn for if let loop override requires return struct switch true var while'.split(' '));

export interface Param { readonly name: string; readonly type: string }
export interface Fn { readonly name: string; readonly at: number; readonly params: readonly Param[]; readonly returns: string | null; /** Positions of the braces around the body. */ readonly open: number; readonly close: number; /** Comment above it. */ readonly about: string }
export interface Struct { readonly name: string; readonly at: number; readonly members: readonly (Param & { readonly about: string })[] }
export interface Named { readonly name: string; readonly what: 'let' | 'var' | 'const' | 'param' | 'override' | 'alias'; readonly at: number; readonly type?: string }
export interface Outline { readonly tokens: readonly Token[]; readonly fns: readonly Fn[]; readonly structs: readonly Struct[]; readonly globals: readonly Named[] }

const said = (comment: string): string => comment.replace(/^\/\/+\s?|^\/\*+\s?|\s*\*+\/$/g, '').trim();
export function outline(text: string): Outline {
  const all = lex(text), t = all.filter((x) => x.kind !== 'comment'), fns: Fn[] = [], structs: Struct[] = [], globals: Named[] = [];
  const match = (i: number, open: string, shut: string): number => { let depth = 0; for (; i < t.length; i++) { if (t[i].text === open) depth++; else if (t[i].text === shut && --depth === 0) return i; } return t.length - 1; };
  const slice = (a: number, b: number): string => (b > a ? text.slice(t[a].from, t[b - 1].to) : '');
  /** Splits at commas outside brackets of every kind. */
  const list = (a: number, b: number): [number, number][] => { const out: [number, number][] = []; let depth = 0, from = a; for (let i = a; i < b; i++) { if ('(<['.includes(t[i].text)) depth++; else if (')>]'.includes(t[i].text)) depth--; else if (t[i].text === ',' && depth === 0) { out.push([from, i]); from = i + 1; } } if (from < b) out.push([from, b]); return out; };
  const member = (a: number, b: number): Param | null => { let i = a; while (t[i]?.text === '@') { i += 2; if (t[i]?.text === '(') i = match(i, '(', ')') + 1; } return i + 2 < b + 1 && t[i + 1]?.text === ':' ? { name: t[i].text, type: slice(i + 2, b) } : null; };
  for (let i = 0; i < t.length; i++) {
    const x = t[i], name = t[i + 1];
    if (x.text === 'fn' && name?.kind === 'word') {
      const shut = match(i + 2, '(', ')'); let open = shut + 1;
      while (open < t.length && t[open].text !== '{') open++;
      if (open >= t.length) break;
      const close = match(open, '{', '}'), arrow = t[shut + 1]?.text === '-' ? shut + 3 : -1, back = arrow < 0 ? null : slice(t[arrow]?.text === '@' ? match(arrow + 2, '(', ')') + 1 : arrow, open);
      // Only the lines right above belong to it.
      const above: string[] = [];
      for (let k = all.indexOf(x) - 1, edge = x.from; k >= 0 && all[k].kind === 'comment' && (text.slice(all[k].to, edge).match(/\n/g)?.length ?? 0) <= 1; k--) { above.unshift(said(all[k].text)); edge = all[k].from; }
      fns.push({ name: name.text, at: name.from, params: list(i + 3, shut).flatMap(([a, b]) => member(a, b) ?? []), returns: back, open: t[open].from, close: t[close].text === '}' ? t[close].from : text.length, about: above.join(' ') });
      i = close;
    } else if (x.text === 'struct' && name) {
      const open = i + 2, close = match(open, '{', '}');
      structs.push({ name: name.text, at: name.from, members: list(open + 1, close).flatMap(([a, b]) => { const m = member(a, b); if (!m) return []; const end = t[b - 1].to, line = text.indexOf('\n', end), note = all.find((c) => c.kind === 'comment' && c.from >= end && c.from < (line < 0 ? text.length : line)); return [{ ...m, about: note && !/[a-z]/i.test(text.slice(end, note.from)) ? said(note.text) : '' }]; }) });
      i = close;
    } else if (x.text === 'var' || x.text === 'const' || x.text === 'override' || x.text === 'alias') {
      let k = i + 1;
      if (t[k]?.text === '<') k = match(k, '<', '>') + 1;
      let end = k; while (end < t.length && t[end].text !== ';' && t[end].text !== '=') end++;
      if (t[k]?.kind === 'word') globals.push({ name: t[k].text, what: x.text, at: t[k].from, ...(t[k + 1]?.text === ':' ? { type: slice(k + 2, end) } : {}) });
      i = end;
    }
  }
  return { tokens: t, fns, structs, globals };
}

export const fnAt = (o: Outline, at: number): Fn | null => o.fns.find((f) => at > f.open && at <= f.close) ?? null;

/** A statement and the places around it where another one may stand. */
export interface Statement { readonly from: number; readonly to: number; readonly before: number; /** Right behind the brace of its own block, where a loop's variable exists. */ readonly inside: number | null; readonly after: number | null }
export function statementAt(o: Outline, at: number): Statement | null {
  const f = fnAt(o, at);
  if (!f) return null;
  const t = o.tokens, blocks: { start: number }[] = [];
  let i = t.findIndex((x) => x.from === f.open) + 1, paren = 0, start = i, chain = -1;
  for (; i < t.length && t[i].from <= f.close; i++) {
    const x = t[i];
    if (x.text === '(' || x.text === '[') paren++; else if (x.text === ')' || x.text === ']') paren--;
    if (paren > 0) continue;
    if (x.text === '{') {
      const word = t[start]?.text;
      if (word !== 'else') chain = word === 'case' || word === 'default' ? (blocks.at(-1)?.start ?? start) : start;
      if (start < i && at >= t[start].from && at <= x.from) return { from: t[start].from, to: t[i - 1].to, before: t[chain].from, inside: x.to, after: null };
      blocks.push({ start: chain }); start = i + 1;
    } else if (x.text === '}') {
      // A line without its semicolon at the end of a block still counts.
      if (start < i && at >= t[start].from && at <= x.from) return { from: t[start].from, to: t[i - 1].to, before: t[start].from, inside: null, after: null };
      const b = blocks.pop(); if (b) chain = b.start;
      start = i + 1;
    } else if (x.text === ';') {
      if (at >= (t[start]?.from ?? 0) && at <= x.to) return { from: t[start].from, to: x.to, before: t[start].from, inside: null, after: ['return', 'break', 'continue', 'discard'].includes(t[start].text) ? null : x.to };
      start = i + 1;
    }
  }
  return null;
}

/** Names that can be used at a position, the nearest first. */
export function namesAt(o: Outline, at: number): Named[] {
  const f = fnAt(o, at), found: (Named & { depth: number })[] = [];
  if (f) {
    let depth = 0, paren = 0;
    const t = o.tokens;
    for (let i = t.findIndex((x) => x.from === f.open); i < t.length && t[i].from < at; i++) {
      const x = t[i].text;
      if (x === '{') depth++; else if (x === '}') { depth--; while (found.length && found.at(-1)!.depth > depth) found.pop(); } else if (x === '(') paren++; else if (x === ')') paren--;
      else if ((x === 'let' || x === 'var' || x === 'const') && t[i + 1]?.kind === 'word' && t[i + 1].to < at) {
        let end = i + 2, type: string | undefined;
        if (t[end]?.text === ':') { const a = t[end + 1].from; while (t[end] && t[end].text !== '=' && t[end].text !== ';') end++; type = o.tokens.slice(0, end).filter((y) => y.from >= a).map((y) => y.text).join(''); }
        found.push({ name: t[i + 1].text, what: x, at: t[i + 1].from, depth: depth + (paren > 0 ? 1 : 0), ...(type ? { type } : {}) });
      }
    }
  }
  const seen = new Set<string>();
  return [...found.reverse().map(({ depth: _, ...n }) => n), ...(f?.params ?? []).map((p): Named => ({ name: p.name, what: 'param', at: f!.at, type: p.type })), ...o.globals].filter((n) => !seen.has(n.name) && seen.add(n.name));
}

export interface Expression { readonly from: number; readonly to: number; /** The word or number under the pointer. */ readonly token: Token; /** Set when the token is the name of a call. */ readonly call: boolean; /** Set when the token follows a dot. */ readonly member: boolean }
/** The value that a person means when they point at a word: a name with what leads to it, or a whole call. */
export function expressionAt(o: Outline, at: number): Expression | null {
  const t = o.tokens, i = t.findIndex((x) => (x.kind === 'word' || x.kind === 'number') && at >= x.from && at <= x.to);
  if (i < 0) return null;
  const back = (k: number): number => { let depth = 0; for (; k >= 0; k--) { if (t[k].text === ')' || t[k].text === ']') depth++; else if ((t[k].text === '(' || t[k].text === '[') && --depth === 0) return k; } return 0; };
  let a = i, b = i;
  const member = t[i - 1]?.text === '.';
  while (t[a - 1]?.text === '.') { a -= 2; while (a > 0 && (t[a].text === ')' || t[a].text === ']')) { a = back(a); const p = t[a - 1]; if (p && (p.kind === 'word' && !KEYWORDS.has(p.text) || p.text === ')' || p.text === ']')) a--; else break; } }
  let next = i + 1;
  if (t[next]?.text === '<' && /^(vec[234]|mat[234]x[234]|array|bitcast|ptr|atomic)$/.test(t[i].text)) { let depth = 0; for (; next < t.length; next++) { if (t[next].text === '<') depth++; else if (t[next].text === '>' && --depth === 0) { next++; break; } } }
  const call = t[i].kind === 'word' && !KEYWORDS.has(t[i].text) && t[next]?.text === '(' && t[i - 1]?.text !== 'fn';
  if (call) { let depth = 0; for (b = next; b < t.length; b++) { if (t[b].text === '(') depth++; else if (t[b].text === ')' && --depth === 0) break; } b = Math.min(b, t.length - 1); }
  return { from: t[a].from, to: t[b].to, token: t[i], call, member };
}

/** Every argument of a call, given the position of its name. */
export function argumentsOf(o: Outline, text: string, name: number): string[] {
  const t = o.tokens; let i = t.findIndex((x) => x.from === name) + 1;
  while (i < t.length && t[i].text !== '(') i++;
  const out: string[] = []; let depth = 0, angle = 0, from = t[i]?.to ?? 0;
  for (; i < t.length; i++) {
    const x = t[i].text;
    if (x === '<' && /^(vec[234]|mat[234]x[234]|array)$/.test(t[i - 1].text)) angle++; else if (x === '>' && angle > 0) angle--;
    if (x === '(' || x === '[') depth++;
    else if ((x === ')' || x === ']') && --depth === 0) { const last = text.slice(from, t[i].from).trim(); if (last || out.length) out.push(last); break; } else if (x === ',' && depth === 1 && angle === 0) { out.push(text.slice(from, t[i].from).trim()); from = t[i].to; }
  }
  return out;
}
/** The call around a position, and which of its arguments the position is in. */
export function callAt(o: Outline, at: number): { readonly name: Token; readonly index: number } | null {
  const t = o.tokens; let depth = 0, index = 0, angle = 0;
  for (let i = t.findLastIndex((x) => x.from < at); i > 0; i--) {
    const x = t[i].text;
    if (x === ';' || x === '{' || x === '}') return null;
    if (x === ')' || x === ']') depth++; else if (x === '>') angle++; else if (x === '<') angle = Math.max(0, angle - 1);
    else if (x === '[') { if (depth-- === 0) return null; } else if (x === ',' && depth === 0) index++;
    else if (x === '(') {
      if (depth > 0) { depth--; continue; }
      let n = i - 1;
      if (t[n].text === '>') { while (n > 0 && t[n].text !== '<') n--; n--; }
      if (t[n]?.kind === 'word' && !KEYWORDS.has(t[n].text) && t[n - 1]?.text !== 'fn') return { name: t[n], index };
      index = 0;
    }
  }
  return null;
}

/** Value of an expression that is only made of numbers, or null. */
export function constantOf(text: string): number | null {
  const t = lex(text).filter((x) => x.kind !== 'comment'); let i = 0;
  const value = (): number => { const x = t[i++]; if (!x) return NaN; if (x.kind === 'number') return Number(x.text.replace(/[fhiu]$/, (m) => (/^0x/i.test(x.text) && m === 'f' ? m : ''))); if (x.text === '-') return -value(); if (x.text === '(') { const v = sum(); return t[i++]?.text === ')' ? v : NaN; } return NaN; };
  const product = (): number => { let v = value(); while (t[i]?.text === '*' || t[i]?.text === '/') { if (t[i++].text === '*') v *= value(); else v /= value(); } return v; };
  const sum = (): number => { let v = product(); while (t[i]?.text === '+' || t[i]?.text === '-') { if (t[i++].text === '+') v += product(); else v -= product(); } return v; };
  const v = sum();
  return i === t.length && Number.isFinite(v) ? v : null;
}

/** Names of types as people write them. */
export const short = (type: string): string => type.replace(/\bvec([234])<f32>/g, 'vec$1f').replace(/\bvec([234])<i32>/g, 'vec$1i').replace(/\bvec([234])<u32>/g, 'vec$1u').replace(/\bmat(\d)x(\d)<f32>/g, 'mat$1x$2f').replace(/\babstract-float\b/g, 'number').replace(/\babstract-int\b/g, 'whole number');
