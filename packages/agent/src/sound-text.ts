import { parseSync } from 'vite';
import { DEFINERS, SPECS, type Family, type ValueSpec } from '@genesis/sound';
import { GenesisError } from '@genesis/sdk';

/** Finds and changes the numbers of a soundtrack in its source text. Nothing is run, so half-written code cannot do harm here. */
export interface Place { readonly id: string; readonly path: string; readonly value: number; /** As it is written. */ readonly text: string; readonly start: number; readonly end: number; readonly line: number; readonly column: number; readonly endColumn: number }
export interface PartPlace { readonly id: string; readonly path: string; readonly family: Family; readonly line: number }
export interface Found { readonly parts: readonly PartPlace[]; readonly values: readonly Place[] }

type Node = { type: string; start: number; end: number } & Record<string, unknown>;
const isNode = (x: unknown): x is Node => typeof x === 'object' && x !== null && typeof (x as Node).type === 'string';
const keyOf = (p: Node): string => { const k = p['key'] as Node; return String(k['name'] ?? k['value']); };
const properties = (o: unknown): Map<string, Node> => new Map(isNode(o) && o.type === 'ObjectExpression' ? (o['properties'] as Node[]).filter((p) => p.type === 'Property' && !p['computed']).map((p) => [keyOf(p), p['value'] as Node]) : []);
function numberOf(n: Node): number | null {
  if (n.type === 'Literal' && typeof n['value'] === 'number') return n['value'];
  const inner = n['argument'];
  return n.type === 'UnaryExpression' && n['operator'] === '-' && isNode(inner) && typeof inner['value'] === 'number' ? -inner['value'] : null;
}

export function findValues(path: string, text: string): Found {
  const parsed = parseSync(path, text);
  if (parsed.errors.length) throw new GenesisError({ severity: 'error', code: 'sound.syntax', message: `${path} does not parse: ${parsed.errors[0].message}`, path });
  const lines = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lines.push(i + 1);
  const at = (offset: number): { line: number; column: number } => { let lo = 0, hi = lines.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lines[mid] <= offset) lo = mid; else hi = mid - 1; } return { line: lo + 1, column: offset - lines[lo] + 1 }; };
  const parts: PartPlace[] = [], values: Place[] = [];
  const visit = (n: unknown): void => {
    if (Array.isArray(n)) { n.forEach(visit); return; }
    if (!isNode(n)) return;
    const callee = n['callee'], family = n.type === 'CallExpression' && isNode(callee) && callee.type === 'Identifier' ? (Object.hasOwn(DEFINERS, String(callee['name'])) ? DEFINERS[String(callee['name'])] : undefined) : undefined;
    if (family) {
      const given = properties((n['arguments'] as Node[])[0]), id = given.get('id')?.['value'];
      if (typeof id === 'string') {
        parts.push({ id, path, family, line: at(n.start).line });
        for (const [name, v] of properties(given.get('values'))) { const x = numberOf(v); if (x !== null) values.push({ id: `${id}.${name}`, path, value: x, text: text.slice(v.start, v.end), start: v.start, end: v.end, ...at(v.start), endColumn: at(v.end).column }); }
      }
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'type' && typeof v === 'object') visit(v);
  };
  visit(parsed.program);
  return { parts, values };
}

/** Limits of a value, or an error that says what is wrong with the number. */
export function checkValue(family: Family, id: string, to: number): void {
  const name = id.slice(id.indexOf('.') + 1), s = (SPECS[family] as Record<string, ValueSpec>)[name];
  if (!s) throw new GenesisError({ severity: 'error', code: 'sound.value', message: `there is no value "${id}"`, path: id });
  if (!Number.isFinite(to) || to < s.min || to > s.max || (s.whole && !Number.isInteger(to))) throw new GenesisError({ severity: 'error', code: 'sound.range', message: `${id} must be ${s.whole ? 'a whole number ' : ''}from ${s.min} to ${s.max}${s.unit ? ` ${s.unit}` : ''}, not ${to}`, path: id });
}
/** Six digits are more than an ear can tell apart, and the code stays readable. */
export const numeral = (x: number): string => String(+x.toPrecision(6));
export const replaceValue = (text: string, p: Place, to: number): string => text.slice(0, p.start) + numeral(to) + text.slice(p.end);
