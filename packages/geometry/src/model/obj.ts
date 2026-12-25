import earcut from 'earcut';
import type { Vec3 } from '@genesis/sdk';
import { ModelBuilder, PLAIN, type Look } from './build.ts';
import { count, damaged, MODEL_LIMITS, plainName } from './limits.ts';
import { CREASE } from './stl.ts';

const linear = (c: number): number => { const x = Math.min(1, Math.max(0, c)); return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function* lines(bytes: Uint8Array): Generator<string[]> {
  const text = new TextDecoder('utf-8').decode(bytes);
  let held = '';
  for (let at = 0; at < text.length;) {
    let end = text.indexOf('\n', at);
    if (end < 0) end = text.length;
    const line = text.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    if (line.endsWith('\\')) { held += `${line.slice(0, -1)} `; if (held.length > 1 << 20) throw damaged('a line never ends'); continue; }
    const words = (held + line).trim().split(/\s+/);
    held = '';
    if (words[0] && !words[0].startsWith('#')) yield words;
  }
}

interface Library { readonly looks: Map<string, Look>; textures: number; sheets: boolean }
function readMtl(bytes: Uint8Array, out: Library): void {
  let name = '', v: Record<string, number[]> = {};
  const done = (): void => {
    if (!name) return;
    const one = (key: string): number | undefined => (Number.isFinite(v[key]?.[0]) ? v[key][0] : undefined), rgb = (key: string): Vec3 | null => { const x = v[key]; return x && Number.isFinite(x[0]) ? [x[0], Number.isFinite(x[1]) ? x[1] : x[0], Number.isFinite(x[2]) ? x[2] : x[0]] : null; };
    const kd = rgb('Kd'), ns = one('Ns'), clear = one('d') ?? (one('Tr') === undefined ? 1 : 1 - one('Tr')!), ke = rgb('Ke'), ni = one('Ni');
    const clamp = (x: number): number => Math.min(1, Math.max(0, x));
    let look: Look = {
      baseColor: kd ? (kd.map((c) => linear(c) * (v['map_Kd'] ? 0.6 : 1)) as unknown as Vec3) : PLAIN.baseColor,
      metallic: clamp(one('Pm') ?? 0),
      // The old shininess, as Blender and most others turn it into a roughness.
      roughness: clamp(one('Pr') ?? (ns === undefined ? 0.5 : 1 - Math.sqrt(Math.min(1000, Math.max(0, ns)) / 1000))),
    };
    if (ke && ke.some((x) => x > 0) && !v['map_Ke']) look = { ...look, emission: ke.map((x) => Math.min(1e5, Math.max(0, x))) as unknown as Vec3 };
    if (ni !== undefined && ni > 1 && ni <= 3) look = { ...look, ior: ni };
    if (clear < 0.6) { look = { ...look, metallic: 0, transmission: 1, thin: true, ior: look.ior ?? 1.5 }; out.sheets = true; }
    if (out.looks.size < 10_000) out.looks.set(name, look);
  };
  for (const [key, ...rest] of lines(bytes)) {
    if (key === 'newmtl') { done(); name = rest.join(' '); v = {}; continue; }
    if (/^(map_|bump$|disp$|norm$|refl$|decal$)/i.test(key)) out.textures++;
    if (/^[A-Za-z_]{1,8}$/.test(key)) v[key] = rest.map(Number);
  }
  done();
}

export function readObj(b: ModelBuilder, main: Uint8Array, beside: ReadonlyMap<string, Uint8Array>): void {
  const library: Library = { looks: new Map(), textures: 0, sheets: false };
  for (const [name, bytes] of beside) if (name.endsWith('.mtl')) readMtl(bytes, library);
  const v: number[] = [], vn: number[] = [];
  interface Group { readonly smooth: number[]; readonly directions: number[]; readonly flat: number[] }
  const groups = new Map<string, Group>();
  const group = (name: string): Group => { let g = groups.get(name); if (!g) groups.set(name, (g = { smooth: [], directions: [], flat: [] })); return g; };
  let now = '', missing = false, other = false, broken = 0;
  const index = (word: string | undefined, length: number): number => {
    if (!word) return -1;
    const n = Number(word), i = n < 0 ? length + n : n - 1;
    if (!Number.isInteger(n) || i < 0 || i >= length) throw damaged('a surface uses a point that does not exist');
    return i;
  };
  for (const [key, ...rest] of lines(main)) {
    if (key === 'v') { for (let k = 0; k < 3; k++) { const x = Number(rest[k]); if (rest[k] === undefined || !Number.isFinite(x)) throw damaged('a point has no place'); v.push(x); } if (v.length > MODEL_LIMITS.vertices * 6) throw damaged('it has more points than any model that fits'); }
    else if (key === 'vn') for (let k = 0; k < 3; k++) vn.push(Number(rest[k]));
    else if (key === 'usemtl') { now = rest.join(' '); if (!library.looks.has(now)) missing = true; }
    else if (key === 'l' || key === 'p' || key === 'curv' || key === 'surf') other = true;
    else if (key === 'f') {
      if (rest.length < 3) { broken++; continue; }
      b.reserve(rest.length - 2);
      const at = rest.map((w) => index(w.split('/')[0], v.length / 3)), nn = rest.map((w) => index(w.split('/')[2], vn.length / 3)), directed = nn.every((i) => i >= 0), g = group(now);
      for (const c of cut(v, at)) {
        const to = directed ? g.smooth : g.flat;
        to.push(v[at[c] * 3], v[at[c] * 3 + 1], v[at[c] * 3 + 2]);
        if (directed) g.directions.push(vn[nn[c] * 3], vn[nn[c] * 3 + 1], vn[nn[c] * 3 + 2]);
      }
    }
  }
  for (const [name, g] of groups) {
    const look = library.looks.get(name) ?? PLAIN, title = plainName(name, 'plain');
    if (g.smooth.length) b.add(title, look, new Float64Array(g.smooth), new Float32Array(g.directions), Uint32Array.from({ length: g.smooth.length / 3 }, (_, i) => i));
    if (g.flat.length) b.addSoup(title, look, new Float64Array(g.flat), CREASE);
  }
  if (missing) b.notes.push(library.looks.size ? 'Some materials are not in the .mtl file, so those parts are plain grey.' : 'The materials of this model are in a .mtl file, which was not picked with it, so it is plain grey. Pick both files together to get its colours.');
  if (library.textures) b.notes.push(`${count(library.textures, 'texture')} ${library.textures === 1 ? 'was' : 'were'} left out. The studio uses only the plain colours and values of the materials.`);
  if (library.sheets) b.notes.push('See-through materials became thin glass.');
  if (other) b.notes.push('Lines, single points and curved patches were left out, because only triangles and flat surfaces can be shown.');
  if (broken) b.notes.push(`${count(broken, 'surface')} with fewer than three corners ${broken === 1 ? 'was' : 'were'} left out.`);
}

/** Triangles of a flat surface, which may be hollow, as positions in the list of its corners. */
function cut(v: readonly number[], at: readonly number[]): number[] {
  if (at.length === 3) return [0, 1, 2];
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < at.length; i++) {
    const a = at[i] * 3, b = at[(i + 1) % at.length] * 3;
    nx += (v[a + 1] - v[b + 1]) * (v[a + 2] + v[b + 2]); ny += (v[a + 2] - v[b + 2]) * (v[a] + v[b]); nz += (v[a] - v[b]) * (v[a + 1] + v[b + 1]);
  }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), [p, q, up] = az >= ax && az >= ay ? [0, 1, nz] : ax >= ay ? [1, 2, nx] : [2, 0, ny];
  const o = at[0] * 3, found = earcut(at.flatMap((i) => [v[i * 3 + p] - v[o + p], v[i * 3 + q] - v[o + q]]));
  if (found.length === 0) return Array.from({ length: at.length - 2 }, (_, i) => [0, i + 1, i + 2]).flat();
  // earcut has its own idea of the direction, and the outside must stay the outside.
  const area = (i: number): number => { const [a, b, c] = [at[found[i]] * 3, at[found[i + 1]] * 3, at[found[i + 2]] * 3]; return (v[b + p] - v[a + p]) * (v[c + q] - v[a + q]) - (v[c + p] - v[a + p]) * (v[b + q] - v[a + q]); };
  let sum = 0;
  for (let i = 0; i < found.length; i += 3) sum += area(i);
  if (sum * up < 0) for (let i = 0; i < found.length; i += 3) { const c = found[i + 1]; found[i + 1] = found[i + 2]; found[i + 2] = c; }
  return found;
}
