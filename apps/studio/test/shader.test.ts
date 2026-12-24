import { describe, expect, it } from 'vitest';
import { capLoops } from '../src/code/loops.ts';
import { findLine } from '../src/ui/shader.ts';
import { decode } from '../src/ui/sandbox.ts';

describe('capLoops', () => {
  it('ends every kind of loop and keeps the lines', () => {
    const src = 'fn f(n: u32) -> f32 {\n  var a = 0.0;\n  for (var i = 0u; i < n; i++) { // for { {\n    while a < 3.0 { a += 1.0; }\n  }\n  loop { a += 1.0; if (a > 9.0) { break; } }\n  return a;\n}', out = capLoops(src, 'my.program');
    expect(out.split('\n')).toHaveLength(src.split('\n').length + 1);
    expect(out.match(/break; \}/g)).toHaveLength(4);
    expect(out.match(/var turns_\d = 0u/g)).toHaveLength(3);
    expect(out.endsWith('\nvar<private> spent_my_program: u32;')).toBe(true); // directives must stay first
    const plain = out.replace(/\/\/.*$/gm, '');
    expect(plain.split('{').length).toBe(plain.split('}').length);
  });
  it('leaves words in comments and names alone', () => { const s = 'fn a() { /* for (;;) { /* loop {} */ } */ let forest = 1; let my_loop = 2; }'; expect(capLoops(s, 'a')).toBe(s); });
});
describe('findLine', () => {
  const file = ['import x;', 'const w = `', '  let a = 1.0;', '  let b = ${n};', '  let c = a;', '}`;', '  let a = 1.0;', '  other;'];
  it('uses the neighbours to choose between equal lines', () => { expect(findLine(['let a = 1.0;', 'let b = 4;', 'let c = a;'], 0, file)).toBe(2); });
  it('counts on from the line above when a value was inserted', () => { expect(findLine(['let a = 1.0;', 'let b = 4;', 'let c = a;'], 1, file)).toBe(3); });
  it('says so when there is nothing alike', () => { expect(findLine(['nothing like it'], 0, file)).toBeNull(); });
});
it('decodes source maps', () => { expect(decode('AAAA,SAASA;;ACCT')).toEqual([[[0, 0, 0, 0], [9, 0, 0, 9]], [], [[0, 1, 1, 0]]]); });
