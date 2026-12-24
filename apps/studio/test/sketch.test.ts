import { expect, test } from 'vitest';
import * as tsl from 'three/tsl';
import { asMethod, explainFault, importFix, imported, offsetOf, spotOf } from '../src/code/js.ts';
import type { Fix } from '../src/code/explain.ts';
import { inOrder, tslNames, tslWord } from '../src/code/tsl.ts';
import { EXAMPLES, FRESH } from '../src/sketch/examples.ts';
import { linked, mark, unmark } from '../src/sketch/report.ts';

const names = Object.keys(tsl), methods = ['add', 'sub', 'mul', 'length', 'smoothstep', 'toVar'];
const apply = (text: string, f: Fix | null | undefined): string => (f ? text.slice(0, f.from) + f.text + text.slice(f.to) : 'no repair');
const solved = (text: string, message: string, at: string, more = 0): string => { const p = spotOf(text, text.indexOf(at) + more); return apply(text, explainFault({ message, severity: 'error', ...p }, text, names, methods).fix); };

test('operators become the methods of TSL', () => {
  const turn = (s: string, sign: string): string => apply(s, asMethod(s, s.indexOf(` ${sign} `) + 1)?.fix);
  expect(turn('const a = uv() * 2;', '*')).toBe('const a = uv().mul(2);');
  expect(turn('const a = 2 * uv();', '*')).toBe('const a = uv().mul(2);');
  expect(turn('const a = 1 - uv().x;', '-')).toBe('const a = float(1).sub(uv().x);');
  expect(turn('const a = 1 / (b.x + 2);', '/')).toBe('const a = float(1).div(b.x + 2);');
  expect(turn('return a.b(c, [1]).x + d * 3;', '+')).toBe('return a.b(c, [1]).x.add(d * 3);');
  expect(turn('mix(a, b, c * 2 - d)', '-')).toBe('mix(a, b, (c * 2).sub(d))');
  expect(turn('if (x > 0.5) {', '>')).toBe('if (x.greaterThan(0.5)) {');
  expect(apply('sin(-x.y)', asMethod('sin(-x.y)', 4)?.fix)).toBe('sin(x.y.negate())');
  expect(asMethod('a = b;', 2)).toBeNull();
});
test('mistakes get a reason and a repair', () => {
  const s = "import { uv, sine } from 'three/tsl';\nexport const colorNode = uv() * 2;\nconst b = smothstep(0, 1, uv().lenght());\nconst c = cos(1);";
  expect(solved(s, 'TypeError: genesis:operator', '* 2')).toContain('uv().mul(2)');
  expect(solved(s, "SyntaxError: The requested module does not provide an export named 'sine'", 'import')).toContain('{ uv, sin }');
  expect(solved(s, 'ReferenceError: smothstep is not defined', 'smothstep')).toContain('smoothstep(0');
  expect(solved(s, 'ReferenceError: cos is not defined', 'cos')).toContain('{ uv, sine, cos }');
  expect(solved(s, 'TypeError: uv(...).lenght is not a function', 'lenght')).toContain('uv().length()');
  expect(solved('export const colorNod = uv();', 'genesis:export colorNod', 'export')).toBe('export const colorNode = uv();');
  expect(apply('sin(1)', importFix('sin(1)', 'sin'))).toBe("import { sin } from 'three/tsl';\nsin(1)");
  expect([...imported("import {\n  uv,\n  sin as s,\n} from 'three/tsl';").names]).toEqual(['uv', 'sin']);
  expect(offsetOf('ab\ncd', { line: 2, column: 2 })).toBe(4); expect(spotOf('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
});
test('every name that is explained exists in three.js', () => {
  const own = new Set(['shape', 'addAssign', 'subAssign', 'mulAssign', 'divAssign', 'toVar', 'toConst', 'toVarying', 'assign']);
  expect(tslNames().filter((n) => !own.has(n) && !/Node$/.test(n) && !(n in tsl))).toEqual([]);
});
test('a method takes its first argument in front of the dot', () => {
  expect(tslWord('sin', true)?.forms).toEqual(['x.sin()', 'sin(x)']);
  expect(tslWord('smoothstep')?.forms[1]).toBe('x.smoothstep(low, high)'); expect(tslWord('smoothstep')?.note).toContain('smoothstep(low, high, x)');
  expect(inOrder('smoothstep', true, [0, 1])).toEqual([0, 1, null]); expect(inOrder('clamp', true, [0, 1])).toEqual([null, 0, 1]);
});
test('lines of the shader remember the lines of the sketch', () => {
  const s = `fn main() {\n${mark('\ta = b;\n', [3, 4])}${mark('\t}\n', [5])}}`;
  expect(unmark(s)).toEqual({ text: 'fn main() {\n\ta = b;\n\t}\n}', from: [[], [3, 4], [], []] });
  expect(linked("import { uv } from 'three/tsl';\nimport * as T from \"three/webgpu\";\nconst a = 'three/tsl';", 'blob:1', 'blob:2')).toBe("import { uv } from 'blob:1';\nimport * as T from \"blob:2\";\nconst a = 'three/tsl';");
});
test('WGSL that is written inside of a sketch gets the explanations of the shader editor', () => {
  const s = "import { uv, wgslFn } from 'three/tsl';\nconst f = wgslFn(`\n  fn f(p: vec2f) -> f32 {\n    return lenght(p);\n  }\n`);";
  expect(solved(s, "WGSL: unresolved call target 'lenght'", 'lenght')).toContain('return length(p);');
});
test('the examples import what they use, and nothing else', () => {
  for (const x of [...EXAMPLES, { id: 'new', text: FRESH }]) {
    const { names: has } = imported(x.text), body = x.text.slice(x.text.indexOf("three/tsl'"));
    for (const n of has) { expect(n in tsl, `${x.id}: ${n} exists`).toBe(true); expect(new RegExp(`\\b${n}\\b`).test(body), `${x.id} uses ${n}`).toBe(true); }
  }
});
