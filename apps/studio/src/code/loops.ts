/** Longest run of a single loop in a draft, and of all loops of one path together. */
const LOOP_LIMIT = 1024, PATH_LIMIT = 200_000;
/** Gives every loop an end, on the same lines as before. A GPU cannot be interrupted, so a draft must stop by itself. */
export function capLoops(wgsl: string, name: string, limit = PATH_LIMIT): string {
  const spent = `spent_${name.replace(/\W/g, '_')}`, inserts: { at: number; text: string }[] = [];
  const blank = maskComments(wgsl), close = (from: number, open: string, shut: string): number => { let depth = 0; for (let i = from; i < blank.length; i++) { if (blank[i] === open) depth++; else if (blank[i] === shut && --depth === 0) return i; } return -1; };
  let n = 0;
  for (const m of blank.matchAll(/\b(for|while|loop)\b/g)) {
    const word = m.index, head = m[1] === 'for' ? close(blank.indexOf('(', word), '(', ')') : word, open = head < 0 ? -1 : blank.indexOf('{', head), end = open < 0 ? -1 : close(open, '{', '}');
    if (end < 0) continue;
    const v = `turns_${n++}`;
    inserts.push({ at: word, text: `{ var ${v} = 0u; ` }, { at: open + 1, text: ` ${v} += 1u; ${spent} += 1u; if (${v} > ${LOOP_LIMIT}u || ${spent} > ${limit}u) { break; }` }, { at: end + 1, text: ' }' });
  }
  if (n === 0) return wgsl;
  let out = '', from = 0;
  // Loops that end at the same place close from the inside out, which is the order in which they were found reversed.
  for (const x of inserts.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at || a.i - b.i)) { out += wgsl.slice(from, x.at) + x.text; from = x.at; }
  // Last, because directives such as `enable f16;` must stay first.
  return `${out}${wgsl.slice(from)}\nvar<private> ${spent}: u32;`;
}
/** Same length, with comments turned into spaces. Block comments of WGSL nest. */
export function maskComments(s: string): string {
  let out = '';
  for (let i = 0; i < s.length;) {
    let end = i;
    if (s.startsWith('//', i)) { end = s.indexOf('\n', i); if (end < 0) end = s.length; } else if (s.startsWith('/*', i)) { let depth = 0; do { if (s.startsWith('/*', end)) { depth++; end += 2; } else if (s.startsWith('*/', end)) { depth--; end += 2; } else end++; } while (depth > 0 && end < s.length); }
    if (end > i) { out += s.slice(i, end).replace(/[^\n]/g, ' '); i = end; } else out += s[i++];
  }
  return out;
}
