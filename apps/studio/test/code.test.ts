import { expect, test } from 'vitest';
import { distance, explain } from '../src/code/explain.ts';
import { curve, heldBy } from '../src/code/graph.ts';
import { digitsOf, edited, probeFinish, renamed, stepOf, turnable, writeNumber } from '../src/code/probe.ts';
import { fill, placeIn, templateAt, templates, toFile, toText } from '../src/code/templates.ts';
import { allWords, word } from '../src/code/words.ts';
import { argumentsOf, callAt, constantOf, expressionAt, namesAt, outline, statementAt } from '../src/code/wgsl.ts';

const file = `const N = 4;
const HEAD = /* wgsl */ \`struct Item { a: f32, }\`;
export const make = (id: string): string => /* wgsl */ \`\${HEAD}
fn \${id}_main(p: vec3f) -> f32 { return p.x * \${N}.0 + \${other({ a: '}' })}; }\`;
`;

test('finds templates and their holes, also with braces and quotes inside', () => {
  const t = templates(file);
  expect(t).toHaveLength(2);
  expect(t[1].holes.map((h) => h.name)).toEqual(['HEAD', 'id', 'N', "other({ a: '}' })"]);
  expect(templateAt(file, file.indexOf('_main'))).toEqual(t[1]);
  expect(templateAt(file, 3)).toBeNull();
});

test('a running shader gives the values of the holes, and positions lead back to the file', () => {
  const t = templates(file)[1], shader = 'const X = 1;struct Item { a: f32, }\nfn wave_main(p: vec3f) -> f32 { return p.x * 4.0 + 2.5; }\nfn end() {}', placed = placeIn(file, t, shader)!;
  expect(Object.fromEntries(placed.values)).toMatchObject({ id: 'wave', N: '4', "other({ a: '}' })": '2.5' });
  const s = fill(file, t, placed);
  expect(s.whole).toBe(true); expect(s.text).toBe(shader);
  const at = file.indexOf('p.x');
  expect(s.text.slice(toText(s, at)!, toText(s, at)! + 3)).toBe('p.x'); expect(toFile(s, toText(s, at)!)).toBe(at);
  expect(toFile(s, s.text.indexOf('wave') + 1)).toBeNull();
});

test('a template without a running shader says when a value is missing', () => {
  const s = fill(file, templates(file)[1], null);
  expect(s.whole).toBe(false); expect(s.text).toContain('struct Item'); expect(s.text).toContain('p.x * 4.0');
});

test('a search for a template that is not there ends soon', () => {
  const many = `/* wgsl */ \`${'${a} ${b};'.repeat(30)} never\``, began = performance.now();
  expect(placeIn(many, templates(many)[0], 'x = 1; '.repeat(8000))).toBeNull();
  expect(performance.now() - began).toBeLessThan(500);
});

const code = `// Adds.
// Twice.
fn add(a: f32, b: f32) -> f32 { return a + b; }
struct Surface { base: vec3f, roughness: f32, /* 0 is a mirror */ }
var<private> total: f32;
fn main(s: ptr<function, Surface>) {
  let q = (*s).base.xy * 2.0;
  for (var i = 0; i < 4; i++) { let w = add(q.x, f32(i)); total += w; }
  if (q.x > 0.5) { return; } else if (q.y > max(q.x, 0.25)) { total = 0.0; }
}`, o = outline(code), at = (text: string, plus = 0): number => code.indexOf(text) + plus;

test('reads functions, structs and globals', () => {
  expect(o.fns.map((f) => [f.name, f.params.length, f.returns, f.about])).toEqual([['add', 2, 'f32', 'Adds. Twice.'], ['main', 1, null, '']]);
  expect(o.structs[0].members.map((m) => m.name)).toEqual(['base', 'roughness']); expect(o.globals).toMatchObject([{ name: 'total', type: 'f32' }]);
});
test('takes the value that a word belongs to', () => {
  const value = (p: number): string => { const e = expressionAt(o, p)!; return code.slice(e.from, e.to); };
  expect(value(at('.base.xy', 2))).toBe('(*s).base'); expect(value(at('.xy', 2))).toBe('(*s).base.xy'); expect(value(at('add(q', 1))).toBe('add(q.x, f32(i))'); expect(value(at('0.25', 1))).toBe('0.25');
});
test('finds statements, also in loops and chains of else', () => {
  const s = (p: number): string => { const x = statementAt(o, p)!; return code.slice(x.from, x.to); };
  expect(s(at('add(q'))).toBe('let w = add(q.x, f32(i));'); expect(s(at('i < 4'))).toMatch(/^for/);
  const chain = statementAt(o, at('max('))!; expect(code.slice(chain.before)).toMatch(/^if \(q\.x > 0\.5\)/);
});
test('knows the names in reach and the call around a place', () => {
  expect(namesAt(o, at('total += w')).map((n) => n.name)).toEqual(['w', 'i', 'q', 's', 'total']); expect(namesAt(o, at('if (q.x')).map((n) => n.name)).toEqual(['q', 's', 'total']);
  expect(callAt(o, at('f32(i)'))).toMatchObject({ name: { text: 'add' }, index: 1 }); expect(argumentsOf(o, code, at('add(q'))).toEqual(['q.x', 'f32(i)']);
  expect(constantOf('-(1.0 + 3f) / 2')).toBe(-2); expect(constantOf('a.x')).toBeNull();
});

/** Messages as the compiler of Chrome writes them. The range is given as text. */
const wrong: readonly (readonly [line: string, message: string, range: string, repaired: string | null])[] = [
  ['let c = lerp(1.0, 2.0, x);', "unresolved call target 'lerp'", 'lerp', 'let c = mix(1.0, 2.0, x);'],
  ['let c = lenght(p);', "unresolved call target 'lenght'", 'lenght', 'let c = length(p);'],
  ['let c = mod(x, 2.0);', "unresolved call target 'mod'", 'mod', 'let c = (x % 2.0);'],
  ['let c = i * 2.5;', "no matching overload for 'operator * (i32, abstract-float)'", 'i * 2.5', 'let c = f32(i) * 2.5;'],
  ['x = 2.0;', "cannot assign to 'let x'", 'x', null],
  ['let c: f32 = i;', "cannot initialize 'let' of type 'f32' with value of type 'i32'", 'c', 'let c: f32 = f32(i);'],
  ['q.x = i;', "cannot assign 'i32' to 'f32'", '=', 'q.x = f32(i);'],
  ['let c = pow(p, 2.2);', "no matching call to 'pow(vec3<f32>, abstract-float)'", 'pow(p, 2.2)', 'let c = pow(p, vec3f(2.2));'],
  ['float c = 1.0;', "expected '=' for assignment", 'c', 'let c = 1.0;'],
  ['if (i) { q.x = 1.0; }', 'if statement condition must be bool, got i32', 'i', 'if (i != 0) { q.x = 1.0; }'],
  ['const c = x * 2.0;', 'const initializer requires a const-expression, but expression is a runtime-expression', 'x', 'let c = x * 2.0;'],
];
test.each(wrong)('explains and repairs %s', (line, message, range, repaired) => {
  const text = `fn f(p: vec3f, i: i32) { var q = p; let x = 1.0;\n  ${line}\n}`, start = text.indexOf(line), from = start + (/^\w$/.test(range) ? line.search(new RegExp(`\\b${range}\\b`)) : line.indexOf(range)), r = explain({ severity: 'error', message, from, to: from + range.length }, text, outline(text));
  expect(r.say).not.toBe('');
  if (repaired) expect(text.slice(0, r.fix!.from) + r.fix!.text + text.slice(r.fix!.to)).toContain(repaired); else expect(r.fix!.text).toBe('var');
});
test('swapped letters count once', () => { expect(distance('lenght', 'length')).toBe(1); });

test('every graph has a curve, with the numbers of the code in it', () => {
  for (const w of allWords()) if (w.plot) expect(curve(w.plot, w.plot.k ?? [], 260, 90).path.length, w.name).toBeGreaterThan(200);
  const step = word('smoothstep')!.plot!;
  expect(heldBy(step, [0.3, null, null])).toEqual([0.3, 0.8]); expect(curve(step, [0, 8], 260, 90).range.x[1]).toBeGreaterThan(8);
});

test('a copy of a shader gets names of its own, and members keep theirs', () => {
  expect(renamed('const K = 2.0; struct Hit { p: vec3f } fn a_help(p: f32) -> f32 { return p * K; } fn a(s: Hit) -> f32 { return a_help(s.p.x); }', 'x_')).toBe('const x_K = 2.0; struct x_Hit { p: vec3f } fn x_a_help(p: f32) -> f32 { return p * x_K; } fn x_a(s: x_Hit) -> f32 { return x_a_help(s.p.x); }');
  const two = ['a', 'b'].map((id) => probeFinish(id, `fn shown_${id}() { genesis_value = vec3f(1.0); }`, 'finish').wgsl).join('\n');
  expect(two.match(/var<private> genesis_value_[ab]:/g)).toHaveLength(2); expect(two).not.toMatch(/genesis_value\b(?!_)/);
});
test('numbers are written the way they stood', () => {
  const write = (text: string, value: number): string => writeNumber(digitsOf(text, 0)!, value);
  expect(write('1.75', 1.2)).toBe('1.20'); expect(write('9.0', 12)).toBe('12.0'); expect(write('3u', 4.6)).toBe('5u'); expect(write('.5', 0.25)).toBe('0.25'); expect(write('2f', 2.5)).toBe('2.5f'); expect(write('0.3', -1)).toBe('0.0');
  expect(stepOf(digitsOf('0.022', 0)!)).toBeLessThanOrEqual(0.001); expect(digitsOf('0x10', 0)).toBeNull(); expect(digitsOf('1e-4', 0)).toBeNull();
});
test('a number that a person drags becomes the knob, except where the compiler needs it', () => {
  const source = 'const w = /* wgsl */ `\nfn fin_a(s: f32) -> f32 {\n  const n = 3.0; let k = s * 0.25;\n  for (var i = 0.0; i < 4.5; i += 1.0) { }\n  return k + 2;\n}`;', wgsl = source.slice(source.indexOf('\n'), source.lastIndexOf('`')), programs = [{ id: 'fin_a', wgsl }];
  const turn = (text: string): string | undefined => { const from = source.indexOf(text); return turnable(source, source, digitsOf(text, from)!, programs)?.get('fin_a'); };
  expect(turn('0.25')).toContain('let k = s * frame.knob;'); expect(turn('3.0')).toBeUndefined(); expect(turn('4.5')).toBeUndefined(); expect(turn('2')).toBeUndefined();
  expect(edited(source.replace('0.25', '0.75'), source, programs).get('fin_a')).toBe(wgsl.replace('0.25', '0.75')); expect(edited(source, source, programs).size).toBe(0);
});
