import type { Vec3 } from '@genesis/sdk';
import { ModelBuilder, PLAIN, type Look } from './build.ts';
import type { RawMap, RawMaps } from './format.ts';
import { damaged, MODEL_LIMITS, modelError, plainName } from './limits.ts';

/**
 * glTF 2.0, as one GLB or as a .gltf with the files beside it. Shapes, material values and images are read. Every number
 * in the file is checked before it is used, and an address in the file is never opened: a buffer has to be in the file or
 * among the files that the person picked.
 */
type Bag = Record<string, unknown>;
type Numbers = Float64Array;
const isBag = (x: unknown): x is Bag => typeof x === 'object' && x !== null && !Array.isArray(x);
const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? x : []);
const whole = (x: unknown, what: string, hi = 2 ** 32): number => { if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x > hi) throw damaged(`${what} is not a sensible number`); return x; };
const finite = (x: unknown, or: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : or);
const unit = (x: unknown, or: number): number => Math.min(1, Math.max(0, finite(x, or)));

/** Extensions that change nothing about shape or plain values, or that are read below. */
const KNOWN = new Set(['KHR_mesh_quantization', 'KHR_texture_transform', 'KHR_materials_unlit', 'KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_transmission', 'KHR_materials_volume', 'KHR_materials_clearcoat', 'KHR_materials_dispersion', 'KHR_materials_specular', 'KHR_materials_sheen', 'KHR_materials_iridescence', 'KHR_materials_anisotropy', 'KHR_materials_variants', 'KHR_materials_diffuse_transmission', 'KHR_lights_punctual', 'KHR_texture_basisu', 'EXT_texture_webp', 'EXT_texture_avif', 'KHR_animation_pointer', 'KHR_xmp_json_ld', 'KHR_node_visibility']);
const PACKED = new Set(['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression']);

const COMPONENTS: Record<number, { bytes: number; read: (v: DataView, at: number) => number; full: number }> = {
  5120: { bytes: 1, read: (v, at) => v.getInt8(at), full: 127 },
  5121: { bytes: 1, read: (v, at) => v.getUint8(at), full: 255 },
  5122: { bytes: 2, read: (v, at) => v.getInt16(at, true), full: 32767 },
  5123: { bytes: 2, read: (v, at) => v.getUint16(at, true), full: 65535 },
  5125: { bytes: 4, read: (v, at) => v.getUint32(at, true), full: 4294967295 },
  5126: { bytes: 4, read: (v, at) => v.getFloat32(at, true), full: 1 },
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function chunks(bytes: Uint8Array): { text: Uint8Array; binary: Uint8Array | null } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20) throw damaged('it ends too early');
  if (v.getUint32(4, true) !== 2) throw modelError('model.version', `this is glTF version ${v.getUint32(4, true)}, and the studio reads version 2`, 'export it again as glTF 2.0');
  const end = v.getUint32(8, true);
  if (end > bytes.length) throw damaged('it ends too early');
  let text: Uint8Array | null = null, binary: Uint8Array | null = null;
  for (let at = 12; at + 8 <= end;) {
    const size = v.getUint32(at, true), kind = v.getUint32(at + 4, true);
    if (at + 8 + size > end) throw damaged('a section is longer than the file');
    const part = bytes.subarray(at + 8, at + 8 + size);
    if (kind === 0x4e4f534a) text ??= part; else if (kind === 0x004e4942) binary ??= part;
    at += 8 + size + ((4 - (size % 4)) % 4);
  }
  if (!text) throw damaged('it has no description');
  return { text, binary };
}

function inline(uri: string): Uint8Array {
  const comma = uri.indexOf(','), head = uri.slice(5, comma);
  if (comma < 0) throw damaged('data inside the file cannot be read');
  try {
    if (!/;base64$/i.test(head)) return new TextEncoder().encode(decodeURIComponent(uri.slice(comma + 1)));
    const raw = atob(uri.slice(comma + 1)), out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  } catch { throw damaged('data inside the file cannot be read'); }
}

/** Only the last part of an address, to look for among the files that were picked. */
function nameIn(uri: string): string { let name = uri; try { name = decodeURIComponent(uri); } catch { /* the name as it stands */ } return name.split(/[\\/]/).at(-1)!; }

/** Where the images of a material lie: which list of places, moved, turned and scaled. */
interface Lay { readonly set: number; readonly m: readonly [number, number, number, number, number, number] }
/** Column by column, as glTF has it. */
type Matrix = readonly number[];
const ONE: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function times(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return out;
}
function localOf(node: Bag): Matrix {
  const m = node['matrix'];
  if (m !== undefined) { if (!Array.isArray(m) || m.length !== 16 || !m.every((x) => Number.isFinite(x))) throw damaged('an object has no valid place'); return m as number[]; }
  const read = (key: string, or: readonly number[]): readonly number[] => { const x = node[key]; if (x === undefined) return or; if (!Array.isArray(x) || x.length !== or.length || !x.every((q) => Number.isFinite(q))) throw damaged('an object has no valid place'); return x as number[]; };
  const t = read('translation', [0, 0, 0]), s = read('scale', [1, 1, 1]), q = read('rotation', [0, 0, 0, 1]), l = Math.hypot(...q) || 1, [x, y, z, w] = q.map((k) => k / l);
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

export function readGltf(b: ModelBuilder, main: Uint8Array, beside: ReadonlyMap<string, Uint8Array>): void {
  const isGlb = main.length >= 4 && new DataView(main.buffer, main.byteOffset, 4).getUint32(0, true) === 0x46546c67;
  const { text, binary } = isGlb ? chunks(main) : { text: main, binary: null };
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(text).replace(/^\uFEFF/, '').replace(/[\0 ]+$/, '')); } catch { throw damaged('its description cannot be read'); }
  if (!isBag(parsed)) throw damaged('its description cannot be read');
  const g = parsed, version = isBag(g['asset']) ? g['asset']['version'] : undefined;
  if (typeof version !== 'string' || !version.startsWith('2.')) throw modelError('model.version', 'this is not a glTF 2.0 file', 'export it again as glTF 2.0');
  for (const e of list(g['extensionsRequired'])) {
    if (PACKED.has(String(e))) throw modelError('model.compressed', 'the shapes in this file are compressed (Draco or meshopt), and the studio cannot unpack that', 'export it again without mesh compression');
    if (!KNOWN.has(String(e))) throw modelError('model.extension', `the file needs an extension that the studio does not know: ${plainName(e, 'unnamed')}`, 'export it again as plain glTF 2.0');
  }
  const at = (key: string, i: unknown, what: string): Bag => { const all = list(g[key]), x = all[whole(i, `the number of ${what}`)]; if (!isBag(x)) throw damaged(`${what} is missing`); return x; };

  const buffers = new Map<number, Uint8Array>();
  const buffer = (i: number): Uint8Array => {
    const old = buffers.get(i);
    if (old) return old;
    const x = at('buffers', i, 'a block of data'), uri = x['uri'];
    let data: Uint8Array | null = null;
    if (uri === undefined) data = i === 0 ? binary : null;
    else if (typeof uri === 'string' && /^data:/i.test(uri)) data = inline(uri);
    else if (typeof uri === 'string') {
      const name = nameIn(uri);
      data = beside.get(name.toLowerCase()) ?? null;
      if (!data) throw modelError('model.files', `the file needs "${plainName(name, 'another file')}", which was not picked with it`, 'pick both files together, or export the model as one .glb file, which holds everything');
    }
    if (!data || data.length < whole(x['byteLength'], 'the length of a block of data')) throw damaged('a block of data is missing or too short');
    buffers.set(i, data);
    return data;
  };
  const view = (i: unknown): { data: Uint8Array; stride: number } => {
    const v = at('bufferViews', i, 'a part of the data');
    if (isBag(v['extensions']) && Object.keys(v['extensions']).some((e) => PACKED.has(e))) throw modelError('model.compressed', 'the shapes in this file are compressed (meshopt), and the studio cannot unpack that', 'export it again without mesh compression');
    const data = buffer(whole(v['buffer'], 'the number of a block of data')), from = whole(v['byteOffset'] ?? 0, 'an offset'), length = whole(v['byteLength'], 'a length'), stride = whole(v['byteStride'] ?? 0, 'a distance', 252);
    if (from + length > data.length) throw damaged('a part of the data lies outside of the file');
    return { data: data.subarray(from, from + length), stride };
  };
  const raw = (i: unknown, from: number, n: number, width: number, type: number, out: Numbers, places: Numbers | null, normalized: boolean): void => {
    const { data, stride } = view(i), c = COMPONENTS[type], step = places === null && stride > 0 ? stride : c.bytes * width;
    if (step < c.bytes * width || from + (n - 1) * step + c.bytes * width > data.length) throw damaged('a list of numbers lies outside of its data');
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    for (let k = 0; k < n; k++) for (let j = 0; j < width; j++) { const q = c.read(v, from + k * step + j * c.bytes); out[(places ? places[k] : k) * width + j] = normalized ? Math.max(-1, q / c.full) : q; }
  };
  /** The count is known before any memory is taken. */
  const sizeOf = (i: unknown): number => whole(at('accessors', i, 'a list of numbers')['count'], 'a count');
  const accessor = (i: unknown, width: number, most: number): Numbers => {
    const a = at('accessors', i, 'a list of numbers'), n = whole(a['count'], 'a count'), type = whole(a['componentType'], 'a kind of number'), c = COMPONENTS[type];
    if (n < 1 || !c || WIDTH[String(a['type'])] !== width) throw damaged('a list of numbers has the wrong kind');
    if (n > most) throw damaged('a list of numbers is longer than anything that uses it');
    const out = new Float64Array(n * width), share = a['normalized'] === true;
    if (a['bufferView'] !== undefined) raw(a['bufferView'], whole(a['byteOffset'] ?? 0, 'an offset'), n, width, type, out, null, share);
    const sparse = a['sparse'];
    if (isBag(sparse)) {
      const m = whole(sparse['count'], 'a count', n), ix = sparse['indices'], vs = sparse['values'];
      if (!isBag(ix) || !isBag(vs) || m < 1) throw damaged('a list of numbers is incomplete');
      const kind = whole(ix['componentType'], 'a kind of number'), places = new Float64Array(m);
      if (![5121, 5123, 5125].includes(kind)) throw damaged('a list of numbers has the wrong kind');
      raw(ix['bufferView'], whole(ix['byteOffset'] ?? 0, 'an offset'), m, 1, kind, places, new Float64Array(m).map((_, k) => k), false);
      for (const x of places) if (x >= n) throw damaged('a list of numbers is incomplete');
      raw(vs['bufferView'], whole(vs['byteOffset'] ?? 0, 'an offset'), m, width, type, out, places, share);
    }
    return out;
  };

  const seen = { lines: 0, morphs: false, skins: false, sheets: false, soft: false, lights: false, colours: false };
  /** Every image of a texture is read once. What cannot be used is left out with a word, because the shape is still worth having. */
  const mapOf = (x: Bag, colour: boolean): RawMap | null => {
    const t = at('textures', x['index'], 'an image'), more = isBag(t['extensions']) ? t['extensions'] : {}, webp = isBag(more['EXT_texture_webp']) ? more['EXT_texture_webp']['source'] : undefined, source = webp ?? t['source'];
    const image = b.shelf.take(`${String(source ?? `texture ${String(x['index'])}`)}`, colour, () => {
      if (source === undefined) return new Uint8Array(0);
      const i = at('images', source, 'an image'), uri = i['uri'];
      if (i['bufferView'] !== undefined) return view(i['bufferView']).data;
      if (typeof uri !== 'string') return new Uint8Array(0);
      if (/^data:/i.test(uri)) return inline(uri);
      const name = nameIn(uri);
      return beside.get(name.toLowerCase()) ?? plainName(name, 'an image without a name');
    });
    if (image === null) return null;
    const s = t['sampler'] === undefined ? {} : at('samplers', t['sampler'], 'an image'), way = (k: string): 'repeat' | 'mirror' | 'clamp' => (s[k] === 33071 ? 'clamp' : s[k] === 33648 ? 'mirror' : 'repeat'), wrap = [way('wrapS'), way('wrapT')] as const;
    return { image, ...(wrap.some((w) => w !== 'repeat') ? { wrap } : {}), ...(s['magFilter'] === 9728 ? { nearest: true } : {}) };
  };
  const layOf = (x: Bag): Lay => {
    const t = isBag(x['extensions']) && isBag(x['extensions']['KHR_texture_transform']) ? x['extensions']['KHR_texture_transform'] : {}, two = (k: string, or: number): [number, number] => { const q = t[k]; return Array.isArray(q) ? [finite(q[0], or), finite(q[1], or)] : [or, or]; };
    const [ox, oy] = two('offset', 0), [sx, sy] = two('scale', 1), a = finite(t['rotation'], 0), c = Math.cos(a), s = Math.sin(a);
    return { set: whole(t['texCoord'] ?? x['texCoord'] ?? 0, 'the number of a list of places', 64), m: [c * sx, s * sy, ox, -s * sx, c * sy, oy] };
  };
  const named = (x: unknown): Bag | null => (isBag(x) && typeof x['index'] === 'number' ? x : null);
  const three = (x: unknown, or: Vec3): Vec3 => (Array.isArray(x) && x.length >= 3 ? [Math.max(0, finite(x[0], or[0])), Math.max(0, finite(x[1], or[1])), Math.max(0, finite(x[2], or[2]))] : or);
  const materials = new Map<string, { name: string; look: Look; lay: Lay | null }>();
  /** Clear glass shows no colour of its own, so an image with colours would only take room. */
  const isClear = (m: Bag): boolean => { const e = isBag(m['extensions']) ? m['extensions'] : {}, t = e['KHR_materials_transmission'], pbr = m['pbrMetallicRoughness'], f = isBag(pbr) ? pbr['baseColorFactor'] : null; return (isBag(t) && unit(t['transmissionFactor'], 0) >= 0.5) || (m['alphaMode'] === 'BLEND' && Array.isArray(f) && unit(f[3], 1) < 0.6); };
  const colourMap = (m: Bag): Bag | null => (isBag(m['pbrMetallicRoughness']) && !isClear(m) ? named(m['pbrMetallicRoughness']['baseColorTexture']) : null);
  const lookOf = (i: unknown, tint: Vec3 | null, placed: (set: number) => boolean): { name: string; look: Look; lay: Lay | null } => {
    const m: Bag = i === undefined ? {} : at('materials', i, 'a material'), pbr = isBag(m['pbrMetallicRoughness']) ? m['pbrMetallicRoughness'] : {}, extra = isBag(m['extensions']) ? m['extensions'] : {};
    const found = { base: colourMap(m), surface: named(pbr['metallicRoughnessTexture']), normal: named(m['normalTexture']), emission: three(m['emissiveFactor'], [0, 0, 0]).some((x) => x > 0) ? named(m['emissiveTexture']) : null }, all = [found.base, found.normal, found.surface, found.emission].filter((x) => x !== null);
    // The mesh has one place for each point, so all images of a material have to lie in the same way.
    const first = all.map(layOf).find((l) => placed(l.set)) ?? null, key = `${String(i)}|${first?.set}|${tint?.map((x) => x.toFixed(3)).join() ?? ''}`, old = materials.get(key);
    if (old) return old;
    const part = (name: string): Bag | null => (isBag(extra[name]) ? extra[name] : null);
    const same = JSON.stringify(first), take = (x: Bag | null, colour: boolean): RawMap | null => { if (!x) return null; const lay = layOf(x); if (!placed(lay.set)) { b.shelf.leave('flat', String(x['index'])); return null; } if (JSON.stringify(lay) !== same) { b.shelf.leave('place', String(x['index'])); return null; } return mapOf(x, colour); };
    const base_ = take(found.base, true), normal = take(found.normal, false), surface = take(found.surface, false), glow_ = take(found.emission, true), coloured = found.base && !base_, worn = found.surface && !surface, glowing = found.emission && !glow_;
    if (named(m['occlusionTexture'])) b.shelf.leave('shadow', '');
    for (const e of Object.values(extra)) if (isBag(e)) for (const [k, x] of Object.entries(e)) if (k.endsWith('Texture') && named(x)) b.shelf.leave('special', String((x as Bag)['index']));
    const factor = Array.isArray(pbr['baseColorFactor']) ? pbr['baseColorFactor'] : [1, 1, 1, 1], t = tint ?? [1, 1, 1];
    // Where the picture with the colours is left out, its factor is nearly always plain white, which would glare.
    const base = three(factor, [1, 1, 1]).map((x, k) => Math.min(1, x * t[k] * (coloured ? 0.6 : 1))) as unknown as Vec3;
    let look: Look = i === undefined && !tint ? PLAIN : { baseColor: base, metallic: worn ? 0 : unit(pbr['metallicFactor'], 1), roughness: worn ? 0.6 : unit(pbr['roughnessFactor'], 1) };
    const strength = Math.max(0, finite(part('KHR_materials_emissive_strength')?.['emissiveStrength'], 1)), glow = three(m['emissiveFactor'], [0, 0, 0]).map((x) => Math.min(1e5, x * strength)) as unknown as Vec3;
    if (!glowing && glow.some((x) => x > 0)) look = { ...look, emission: glow };
    const ior = part('KHR_materials_ior')?.['ior'];
    if (typeof ior === 'number' && ior >= 1 && ior <= 3) look = { ...look, ior };
    const coat = unit(part('KHR_materials_clearcoat')?.['clearcoatFactor'], 0);
    if (coat > 0) look = { ...look, coat, coatRoughness: unit(part('KHR_materials_clearcoat')?.['clearcoatRoughnessFactor'], 0) };
    const through = unit(part('KHR_materials_transmission')?.['transmissionFactor'], 0), alpha = m['alphaMode'] === 'BLEND' ? unit(factor[3], 1) : 1;
    if (through >= 0.5) {
      const volume = part('KHR_materials_volume'), solid = finite(volume?.['thicknessFactor'], 0) > 0;
      look = { ...look, metallic: 0, transmission: 1, ior: look.ior ?? 1.5 };
      if (!solid) { look = { ...look, thin: true }; seen.sheets = true; }
      else {
        const far = finite(volume!['attenuationDistance'], 0), left = three(volume!['attenuationColor'], [1, 1, 1]);
        if (far > 0 && left.some((x) => x < 1)) look = { ...look, absorption: left.map((x) => Math.max(0, -Math.log(Math.max(1e-4, Math.min(1, x))) / far)) as unknown as Vec3 };
        const spread = finite(part('KHR_materials_dispersion')?.['dispersion'], 0);
        if (spread > 0) look = { ...look, dispersion: Math.min(120, Math.max(5, 20 / spread)) };
      }
    } else if (alpha < 0.6) { look = { ...look, metallic: 0, transmission: 1, ior: look.ior ?? 1.5, thin: true }; seen.sheets = true; }
    const soft = m['alphaMode'] === 'BLEND', holes = base_ && b.shelf.images[base_.image].alpha && !look.transmission && (soft || m['alphaMode'] === 'MASK');
    if (holes && soft) seen.soft = true;
    const strong = finite(m['normalTexture'] && isBag(m['normalTexture']) ? m['normalTexture']['scale'] : 1, 1);
    const maps: RawMaps = { ...(base_ ? { base: base_ } : {}), ...(surface ? { surface } : {}), ...(normal ? { normal: { ...normal, ...(strong === 1 ? {} : { scale: Math.min(100, Math.max(-100, strong)) }) } } : {}), ...(glow_ ? { emission: glow_ } : {}), ...(holes ? { cutoff: Math.min(1, (soft ? 0.5 : unit(m['alphaCutoff'], 0.5)) / Math.max(1e-3, unit(factor[3], 1))) } : {}) };
    if (Object.keys(maps).length) look = { ...look, maps };
    const made = { name: plainName(m['name'], i === undefined ? 'plain' : `material ${Number(i) + 1}`), look, lay: look.maps ? first : null };
    materials.set(key, made);
    return made;
  };

  const nodes = list(g['nodes']);
  if (nodes.length > MODEL_LIMITS.nodes) throw modelError('model.size', `the model has more than ${MODEL_LIMITS.nodes.toLocaleString('en-US')} objects`, 'join objects in the program that it comes from');
  const scenes = list(g['scenes']), scene = scenes[scenes.length ? whole(g['scene'] ?? 0, 'the number of the scene') : 0];
  const children = (n: Bag): number[] => list(n['children']).map((c) => whole(c, 'the number of an object', nodes.length - 1));
  let roots: number[];
  if (isBag(scene)) roots = list(scene['nodes']).map((c) => whole(c, 'the number of an object', nodes.length - 1));
  else { const inner = new Set(nodes.flatMap((n) => (isBag(n) ? children(n) : []))); roots = nodes.map((_, i) => i).filter((i) => !inner.has(i)); }
  // Every object has one parent, so meeting one twice means that the tree is no tree.
  const world = new Map<number, Matrix>(), order: number[] = [];
  const open: [number, Matrix][] = roots.map((i): [number, Matrix] => [i, ONE]).reverse();
  while (open.length) {
    const [i, parent] = open.pop()!;
    if (world.has(i)) throw damaged('an object is a part of itself or has two parents');
    const n = at('nodes', i, 'an object'), m = times(parent, localOf(n));
    world.set(i, m); order.push(i);
    if (isBag(n['extensions']) && n['extensions']['KHR_lights_punctual']) seen.lights = true;
    for (const c of children(n).reverse()) open.push([c, m]);
  }

  // Images with colours come first, so that they are the last to go when there are too many.
  const shapes = new Set(order.map((i) => at('nodes', i, 'an object')['mesh']).filter((x) => x !== undefined));
  for (const s of shapes) for (const x of list(at('meshes', s, 'a shape')['primitives'])) {
    const map = isBag(x) && x['material'] !== undefined ? colourMap(at('materials', x['material'], 'a material')) : null, places = isBag(x) && isBag(x['attributes']) ? x['attributes'] : {};
    if (map && places[`TEXCOORD_${layOf(map).set}`] !== undefined) mapOf(map, true);
  }
  for (const i of order) {
    const n = at('nodes', i, 'an object');
    if (n['mesh'] === undefined) continue;
    const mesh = at('meshes', n['mesh'], 'a shape'), m = world.get(i)!;
    const joints = n['skin'] === undefined ? null : ((): Matrix[] => {
      const skin = at('skins', n['skin'], 'a skeleton'), bones = list(skin['joints']).map((j) => whole(j, 'the number of a bone', nodes.length - 1));
      if (bones.length === 0 || bones.length > 4096) throw damaged('a skeleton has no bones or too many');
      const back = skin['inverseBindMatrices'] === undefined ? null : accessor(skin['inverseBindMatrices'], 16, 65536);
      if (back && back.length < bones.length * 16) throw damaged('a skeleton is incomplete');
      seen.skins = true;
      return bones.map((j, k) => { const w = world.get(j) ?? ONE; return back ? times(w, Array.from(back.subarray(k * 16, k * 16 + 16))) : w; });
    })();
    for (const x of list(mesh['primitives'])) {
      if (!isBag(x)) throw damaged('a shape is incomplete');
      const mode = whole(x['mode'] ?? 4, 'a kind of shape', 6), attributes = isBag(x['attributes']) ? x['attributes'] : {};
      if (mode < 4) { seen.lines++; continue; }
      if (isBag(x['extensions']) && Object.keys(x['extensions']).some((e) => PACKED.has(e)) && attributes['POSITION'] !== undefined && at('accessors', attributes['POSITION'], 'a list of numbers')['bufferView'] === undefined) throw modelError('model.compressed', 'the shapes in this file are compressed (Draco), and the studio cannot unpack that', 'export it again without mesh compression');
      if (attributes['POSITION'] === undefined) continue;
      if (list(x['targets']).length) seen.morphs = true;
      const points = sizeOf(attributes['POSITION']), corners = x['indices'] === undefined ? points : sizeOf(x['indices']), triangles = mode === 4 ? Math.floor(corners / 3) : Math.max(0, corners - 2);
      if (triangles === 0) continue;
      b.reserve(triangles);
      // A file may keep one long list of points for many small shapes, so its length is held to the bytes and not to the triangles.
      const positions = accessor(attributes['POSITION'], 3, MODEL_LIMITS.vertices * 2), given = attributes['NORMAL'] === undefined ? null : accessor(attributes['NORMAL'], 3, points);
      if (given && given.length !== positions.length) throw damaged('a shape has a different number of points and directions');
      const ix = x['indices'] === undefined ? null : accessor(x['indices'], 1, corners);
      if (ix) for (const v of ix) if (v >= points) throw damaged('a triangle uses a point that does not exist');
      const indices = new Uint32Array(triangles * 3), corner = (k: number): number => (ix ? ix[k] : k);
      for (let t = 0; t < triangles; t++) {
        const [p, q, r] = mode === 4 ? [t * 3, t * 3 + 1, t * 3 + 2] : mode === 5 ? (t % 2 ? [t + 1, t, t + 2] : [t, t + 1, t + 2]) : [t + 1, t + 2, 0];
        indices[t * 3] = corner(p); indices[t * 3 + 1] = corner(q); indices[t * 3 + 2] = corner(r);
      }
      let tint: Vec3 | null = null;
      if (attributes['COLOR_0'] !== undefined) {
        const four = at('accessors', attributes['COLOR_0'], 'a list of numbers')['type'] === 'VEC4' ? 4 : 3, c = accessor(attributes['COLOR_0'], four, points), sum = [0, 0, 0], used = c.length / four;
        for (let k = 0; k < c.length; k += four) for (let j = 0; j < 3; j++) sum[j] += c[k + j] / used;
        tint = sum.map((s) => Math.min(1, Math.max(0, s))) as unknown as Vec3;
        seen.colours = true;
      }
      const bend = (M: Matrix, k: number, w: number, p: number[], d: number[]): void => {
        const px = positions[k], py = positions[k + 1], pz = positions[k + 2];
        for (let j = 0; j < 3; j++) p[j] += w * (M[j] * px + M[4 + j] * py + M[8 + j] * pz + M[12 + j]);
        if (!given) return;
        // Directions turn with the cofactors, which also holds for uneven and mirrored scales.
        const [a, e, f] = [given[k], given[k + 1], given[k + 2]];
        d[0] += w * ((M[5] * M[10] - M[6] * M[9]) * a + (M[2] * M[9] - M[1] * M[10]) * e + (M[1] * M[6] - M[2] * M[5]) * f);
        d[1] += w * ((M[6] * M[8] - M[4] * M[10]) * a + (M[0] * M[10] - M[2] * M[8]) * e + (M[2] * M[4] - M[0] * M[6]) * f);
        d[2] += w * ((M[4] * M[9] - M[5] * M[8]) * a + (M[1] * M[8] - M[0] * M[9]) * e + (M[0] * M[5] - M[1] * M[4]) * f);
      };
      const which = joints && attributes['JOINTS_0'] !== undefined && attributes['WEIGHTS_0'] !== undefined ? { j: accessor(attributes['JOINTS_0'], 4, points), w: accessor(attributes['WEIGHTS_0'], 4, points) } : null;
      if (which && (which.j.length !== points * 4 || which.w.length !== points * 4)) throw damaged('a shape has a different number of points and bones');
      // Many small shapes may share one long list of points. Each keeps only its own.
      const own = new Int32Array(points).fill(-1), used: number[] = [];
      for (let k = 0; k < indices.length; k++) { const v = indices[k]; if (own[v] < 0) { own[v] = used.length; used.push(v); } indices[k] = own[v]; }
      const moved = new Float64Array(used.length * 3), normals = given ? new Float32Array(used.length * 3) : null;
      let sign = 0;
      const det = (M: Matrix): number => M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
      for (let u = 0; u < used.length; u++) {
        const v = used[u], p = [0, 0, 0], d = [0, 0, 0];
        const total = which ? which.w[v * 4] + which.w[v * 4 + 1] + which.w[v * 4 + 2] + which.w[v * 4 + 3] : 0;
        if (which && total > 0) for (let k = 0; k < 4; k++) { const w = which.w[v * 4 + k] / total; if (w === 0) continue; const J = joints![which.j[v * 4 + k]]; if (!J) throw damaged('a shape uses a bone that does not exist'); bend(J, v * 3, w, p, d); if (sign === 0) sign = det(J); }
        else { bend(m, v * 3, 1, p, d); if (sign === 0) sign = det(m); }
        moved[u * 3] = p[0]; moved[u * 3 + 1] = p[1]; moved[u * 3 + 2] = p[2];
        // A mirror turns the cofactors against the outside.
        if (normals) { const l = (Math.hypot(d[0], d[1], d[2]) || 1) * (sign < 0 ? -1 : 1); normals[u * 3] = d[0] / l; normals[u * 3 + 1] = d[1] / l; normals[u * 3 + 2] = d[2] / l; }
      }
      if (sign < 0) for (let t = 0; t < indices.length; t += 3) { const q = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = q; }
      const { name, look, lay } = lookOf(x['material'], tint, (set) => attributes[`TEXCOORD_${set}`] !== undefined);
      let uvs: Float32Array | null = null;
      if (lay) {
        const given = accessor(attributes[`TEXCOORD_${lay.set}`], 2, points), [a, c, e, d, f, g] = lay.m;
        if (given.length !== points * 2) throw damaged('a shape has a different number of points and places');
        uvs = new Float32Array(used.length * 2);
        for (let u = 0; u < used.length; u++) { const p = given[used[u] * 2], q = given[used[u] * 2 + 1]; uvs[u * 2] = a * p + c * q + e; uvs[u * 2 + 1] = d * p + f * q + g; }
      }
      b.add(name, look, moved, normals, indices, uvs);
    }
  }
  if (seen.colours) b.notes.push('Colours painted on single points became one average colour for each part.');
  if (seen.sheets) b.notes.push('See-through materials without a thickness became thin glass.');
  if (seen.soft) b.notes.push('Images that fade out are cut off at half their strength, because a surface is there or it is not.');
  if (seen.skins) b.notes.push('A figure with a skeleton stands in its resting pose.');
  if (seen.morphs) b.notes.push('Shapes that can change their form keep their basic form.');
  if (list(g['animations']).length) b.notes.push('Movement in the file was left out.');
  if (seen.lights) b.notes.push('Lights in the file were left out.');
  if (seen.lines) b.notes.push('Lines and single points were left out, because only surfaces can be shown.');
}
