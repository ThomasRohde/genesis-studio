/**
 * WGSL lives in template strings of TypeScript files, marked with a comment. This module finds the templates, puts real
 * values into their holes, and translates positions between the file and the shader text that the compiler sees.
 */

export interface Hole { readonly from: number; readonly to: number; /** The expression between the braces. */ readonly name: string }
/** `from` and `to` enclose the text between the backquotes. */
export interface Template { readonly from: number; readonly to: number; readonly holes: readonly Hole[] }

/** Position after the string or template that starts at `i`. */
function skipString(s: string, i: number): number {
  const q = s[i++];
  for (; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === q) return i + 1;
    else if (q === '`' && s.startsWith('${', i)) i = holeEnd(s, i) - 1;
    else if (q !== '`' && s[i] === '\n') return i;
  }
  return i;
}
/** Position after the brace that closes the hole that starts at `i`. */
function holeEnd(s: string, i: number): number {
  let depth = 1;
  for (i += 2; i < s.length;) {
    const c = s[i];
    if (c === '"' || c === "'" || c === '`') { i = skipString(s, i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return i + 1;
    i++;
  }
  return i;
}
export function templates(source: string): Template[] {
  return [...source.matchAll(/\/\*\s*wgsl\s*\*\/\s*`/g)].map((m) => {
    const from = m.index + m[0].length, holes: Hole[] = [];
    let i = from;
    while (i < source.length && source[i] !== '`') {
      if (source[i] === '\\') i += 2;
      else if (source.startsWith('${', i)) { const to = holeEnd(source, i); holes.push({ from: i, to, name: source.slice(i + 2, to - 1).trim() }); i = to; } else i++;
    }
    return { from, to: Math.min(i, source.length), holes };
  });
}
/** The innermost template around a position, also right at its ends. */
export function templateAt(source: string, at: number): Template | null {
  const all = templates(source).filter((t) => at >= t.from && at <= t.to && !t.holes.some((h) => at > h.from && at < h.to));
  return all.at(-1) ?? null;
}
const partsOf = (source: string, t: Template): string[] => { let from = t.from; const out = t.holes.map((h) => { const x = source.slice(from, h.from); from = h.to; return x; }); return [...out, source.slice(from, t.to)]; };

/** Where a template ended up in a finished shader, and what its holes were filled with. */
export interface Placed { readonly before: string; readonly after: string; readonly values: ReadonlyMap<string, string> }
/** Steps that one search may take. Short pieces between holes occur often, and a wrong guess has to be taken back. */
const PATIENCE = 4000;
export function placeIn(source: string, t: Template, shader: string): Placed | null {
  const parts = partsOf(source, t), last = parts.length - 1;
  if (parts.join('').trim().length < 12 || parts.some((p) => p.length > 5 && !shader.includes(p))) return null;
  let steps = 0;
  const follow = (hole: number, pos: number, values: ReadonlyMap<string, string>): { end: number; values: ReadonlyMap<string, string> } | null => {
    if (hole === last) return { end: pos, values };
    const { name } = t.holes[hole], part = parts[hole + 1], known = values.get(name);
    if (known !== undefined) return shader.startsWith(known + part, pos) ? follow(hole + 1, pos + known.length + part.length, values) : null;
    // A hole at the very end takes the rest.
    if (part === '' && hole + 1 === last) return { end: shader.length, values: new Map([...values, [name, shader.slice(pos)]]) };
    for (let i = shader.indexOf(part, pos); i >= 0 && steps++ < PATIENCE; i = shader.indexOf(part, i + 1)) {
      const r = follow(hole + 1, i + part.length, new Map([...values, [name, shader.slice(pos, i)]]));
      if (r) return r;
    }
    return null;
  };
  for (let i = shader.indexOf(parts[0]); i >= 0 && steps++ < PATIENCE; i = parts[0] === '' ? -1 : shader.indexOf(parts[0], i + 1)) {
    const r = follow(0, i + parts[0].length, new Map());
    if (r) return { before: shader.slice(0, i), after: shader.slice(r.end), values: r.values };
  }
  return null;
}

/** Shader text made from a template, with a table that leads back to the file. */
export interface Shader {
  readonly text: string;
  readonly spans: readonly { readonly file: number; readonly text: number; readonly length: number }[];
  /** False when a hole had to be guessed. The compiler's complaints then mean nothing. */
  readonly whole: boolean;
}
/** Consts of the same file that hold WGSL, by name. */
function neighbours(source: string): Map<string, Template> {
  const out = new Map<string, Template>();
  for (const t of templates(source)) { const m = /(?:const|let)\s+([\w$]+)\s*(?::[^=]*)?=\s*\/\*\s*wgsl\s*\*\/\s*`$/.exec(source.slice(Math.max(0, t.from - 160), t.from)); if (m) out.set(m[1], t); }
  return out;
}
export function fill(source: string, t: Template, placed: Placed | null, tail = ''): Shader {
  const spans: { file: number; text: number; length: number }[] = [], near = neighbours(source), numbers = new Map([...source.matchAll(/const\s+([\w$]+)\s*(?::\s*number)?\s*=\s*(-?[\d.]+(?:e-?\d+)?)\s*[;,]/g)].map((m) => [m[1], m[2]]));
  let text = placed?.before ?? '', whole = true, from = t.from;
  const plain = (x: Template, seen: readonly string[]): string => partsOf(source, x).map((p, i) => p + (x.holes[i] ? value(x.holes[i], source[x.holes[i].to] ?? '', source[x.holes[i].from - 1] ?? '', seen) : '')).join('');
  const value = (h: Hole, next: string, before: string, seen: readonly string[] = []): string => {
    const known = placed?.values.get(h.name) ?? numbers.get(h.name);
    if (known !== undefined) return known;
    const other = near.get(h.name);
    if (other && !seen.includes(h.name)) return plain(other, [...seen, h.name]);
    whole = false;
    // Part of a name, a number, or something that stands on its own.
    return /\w/.test(before) || /[a-z_]/i.test(next) && next !== 'u' && next !== 'f' && next !== 'i' ? 'hole' : /[\s(,+\-*/=<>[]/.test(before) && before !== '\n' && before !== '' ? '1' : '';
  };
  for (const h of [...t.holes, null]) {
    const to = h ? h.from : t.to;
    spans.push({ file: from, text: text.length, length: to - from });
    text += source.slice(from, to);
    if (h) { text += value(h, source[h.to] ?? '', source[h.from - 1] ?? ''); from = h.to; }
  }
  return { text: text + (placed?.after ?? '') + tail, spans, whole };
}
export function toText(s: Shader, file: number): number | null { for (const x of s.spans) if (file >= x.file && file <= x.file + x.length) return x.text + file - x.file; return null; }
export function toFile(s: Shader, text: number): number | null { for (const x of s.spans) if (text >= x.text && text <= x.text + x.length) return x.file + text - x.text; return null; }
