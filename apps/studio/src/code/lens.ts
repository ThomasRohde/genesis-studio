import type { Check, Complaint } from './compiler.ts';
import { fill, placeIn, templateAt, templates, toText, type Placed, type Shader, type Template } from './templates.ts';
import { expressionAt, fnAt, outline, statementAt, type Expression, type Outline } from './wgsl.ts';

/** One template of a file as a complete shader. `at` is the asked position in the shader's text. */
export interface Sight { readonly template: Template; readonly shader: Shader; readonly outline: Outline; readonly at: number; /** The compiler accepts this shader as it is on disk, so what it says about an edit counts. */ readonly sure: boolean }
interface Recipe { readonly placed: Placed | null; readonly tail: string }

/** Looks through a TypeScript file at the WGSL in it. */
export class Lens {
  private readonly check: Check;
  private readonly shaders: () => readonly string[];
  private readonly version: () => number;
  private readonly tail: string;
  private readonly recipes = new Map<string, { recipe: Promise<Recipe | null>; version: number }>();
  constructor(check: Check, shaders: () => readonly string[], version: () => number, tail: string) { this.check = check; this.shaders = shaders; this.version = version; this.tail = tail; }

  /** How a template on disk becomes a shader that compiles: by itself, with values from a running shader, or inside one. */
  private recipe(disk: string, index: number): Promise<Recipe | null> {
    const key = `${index}|${disk}`, old = this.recipes.get(key), version = this.version();
    if (old && (old.version === version || old.version < 0)) return old.recipe;
    const entry = { version, recipe: this.find(disk, index).then((r) => { if (r) entry.version = -1; return r; }) };
    if (this.recipes.size > 60) this.recipes.delete(this.recipes.keys().next().value!);
    this.recipes.set(key, entry);
    return entry.recipe;
  }
  private async find(disk: string, index: number): Promise<Recipe | null> {
    const t = templates(disk)[index];
    if (!t) return null;
    const good = async (r: Recipe): Promise<boolean> => { const s = fill(disk, t, r.placed, r.tail); return s.whole && s.text.trim() !== '' && !(await this.check(s.text)).some((c) => c.severity === 'error'); };
    for (const tail of ['', this.tail]) if (await good({ placed: null, tail })) return { placed: null, tail };
    for (const shader of this.shaders()) {
      const p = placeIn(disk, t, shader);
      if (!p) continue;
      const values = { before: '', after: '', values: p.values };
      for (const r of [{ placed: values, tail: '' }, { placed: values, tail: this.tail }, { placed: p, tail: '' }]) if (await good(r)) return r;
    }
    return null;
  }
  /** `disk` is the text of the file before the edits. */
  async look(source: string, disk: string, at: number, template = templateAt(source, at)): Promise<Sight | null> {
    if (!template) return null;
    const now = templates(source), old = templates(disk), i = now.findIndex((t) => t.from === template.from);
    // Templates that came or went shift the others, so count from the nearer end.
    const index = now.length === old.length ? i : source.slice(0, template.from) === disk.slice(0, template.from) ? i : i + old.length - now.length;
    const recipe = await this.recipe(disk, index), shader = fill(source, template, recipe?.placed ?? null, recipe?.tail ?? this.tail);
    return { template, shader, outline: outline(shader.text), at: toText(shader, at) ?? -1, sure: recipe !== null && shader.whole };
  }
  /** What the compiler has against a shader. Null when it cannot judge it. */
  async complaints(s: Sight): Promise<readonly Complaint[] | null> { return s.sure ? this.check(s.shader.text) : null; }

  /** The type of an expression, in the compiler's own words. */
  async typeOf(s: Sight, e: { readonly from: number; readonly to: number }): Promise<string | null> {
    const { outline: o } = s, what = s.shader.text.slice(e.from, e.to), f = fnAt(o, e.from);
    if (!f) return o.globals.find((g) => g.name === what)?.type ?? o.fns.find((x) => e.from > x.at && e.from < x.open)?.params.find((p) => p.name === what)?.type ?? null;
    return (await this.typed(s, e))?.type ?? null;
  }
  /** The type, and a place for a statement that reads the value. */
  async typed(s: Sight, e: { readonly from: number; readonly to: number }): Promise<{ readonly type: string; readonly place: number } | null> {
    const { text } = s.shader, o = s.outline, f = fnAt(o, e.from), st = statementAt(o, e.from), what = text.slice(e.from, e.to);
    if (!f || !st) return null;
    const first = o.tokens.findIndex((t) => t.from >= st.from), next = o.tokens.findIndex((t) => t.from >= e.to), sign = o.tokens[next]?.text ?? '', then = o.tokens[next + 1];
    // A name on the left of an equals sign has its value only behind the statement.
    const made = /^(let|var|const)$/.test(o.tokens[first]?.text ?? '') && what === o.tokens[first + 1]?.text || e.from === st.from && (sign === '=' && then?.text !== '=' || /^[-+*/%&|^]$/.test(sign) && then?.text === '=' && then.from === o.tokens[next].to);
    for (const place of made ? [st.after, st.inside] : [st.before, st.inside, st.after]) {
      if (place === null) continue;
      // The rest of the function goes, so half a line that somebody is typing does no harm.
      const depth = o.tokens.reduce((n, t) => (t.from < f.open || t.from >= place ? n : t.text === '{' ? n + 1 : t.text === '}' ? n - 1 : n), 0);
      const code = `${text.slice(0, place)} let genesis_asks: bool = ${what};${'}'.repeat(Math.max(1, depth))}${text.slice(f.close + 1)}`;
      const bad = (await this.check(code)).find((c) => c.severity === 'error');
      if (!bad || /^missing return/.test(bad.message)) return { type: 'bool', place };
      const m = /of type 'bool' with value of type '(.+)'$/m.exec(bad.message) ?? /cannot convert value of type '(.+?)' to type 'bool'/.exec(bad.message);
      if (m) return { type: m[1], place };
    }
    return null;
  }
  expression(s: Sight): Expression | null { return s.at < 0 ? null : expressionAt(s.outline, s.at); }
}
