import type { ImportedModel, MapImage, MapWrap, Material, MaterialMaps, MeshData, TextureMap, Vec3 } from '@genesis/sdk';
import { cleanImage, NoImage, showable, texelBytes, type StoredImage } from './images.ts';
import { damaged, MODEL_LIMITS, modelError, plainName } from './limits.ts';

/**
 * The studio's own file for a model: a short text that describes the parts, then plain numbers. Whatever a stranger's file
 * held besides shape and material values never gets this far. A file can come with a copy of the project, so the reader
 * checks everything again.
 */
const MAGIC = 0x4c444d47, HEAD = 12;
/** Models without images are written as they always were, so that the same file from outside keeps its name. */
const PLAIN_VERSION = 1, IMAGE_VERSION = 2;
/** Name of a model and its content, such as `teapot-3fa9c1d2e4b5`. It becomes a file name, so nothing else may pass. */
export const MODEL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{12}$/;

/** The maps of a material in the file, where an image is a number. */
export interface RawMap { readonly image: number; readonly wrap?: readonly [MapWrap, MapWrap]; readonly nearest?: boolean }
export interface RawMaps { readonly base?: RawMap; readonly surface?: RawMap; readonly normal?: RawMap & { readonly scale?: number }; readonly emission?: RawMap; readonly cutoff?: number }
export type RawMaterial = Omit<Material, 'maps'> & { readonly maps?: RawMaps };

/** What a model says about itself, without its numbers. */
export interface ModelInfo {
  readonly title: string;
  /** Name and kind of the file that it came from. */
  readonly source: string;
  readonly triangles: number;
  readonly vertices: number;
  /** Width, height and depth in the unit of the file. The longest of them is 1 in the studio. */
  readonly size: Vec3;
  readonly min: Vec3;
  readonly max: Vec3;
  /** What was left out or changed, in sentences for a person. */
  readonly notes: readonly string[];
  readonly parts: readonly { readonly name: string; readonly triangles: number; readonly vertices: number; readonly material: RawMaterial }[];
  /** Size at which each image is shown, and its bytes in the file. */
  readonly images?: readonly { readonly type: MapImage['type']; readonly width: number; readonly height: number; readonly bytes: number }[];
}
export interface RawModel extends Omit<ModelInfo, 'triangles' | 'vertices' | 'parts' | 'images'> {
  readonly parts: readonly { readonly name: string; readonly material: RawMaterial; readonly positions: Float32Array; readonly normals: Float32Array; readonly indices: Uint32Array; /** There whenever the material has maps. */ readonly uvs?: Float32Array }[];
  readonly images?: readonly StoredImage[];
}

const padded = (n: number): number => (n + 3) & ~3;
const bodyBytes = (m: Pick<ModelInfo, 'parts' | 'images'>): number => m.parts.reduce((n, p) => n + p.vertices * (p.material.maps ? 32 : 24) + p.triangles * 12, 0) + (m.images ?? []).reduce((n, i) => n + padded(i.bytes), 0);
export function encodeModel(m: RawModel): Uint8Array<ArrayBuffer> {
  const { parts, images = [], ...rest } = m;
  const info: ModelInfo = {
    ...rest, triangles: parts.reduce((n, p) => n + p.indices.length / 3, 0), vertices: parts.reduce((n, p) => n + p.positions.length / 3, 0),
    parts: parts.map((p) => ({ name: p.name, triangles: p.indices.length / 3, vertices: p.positions.length / 3, material: p.material })),
    ...(images.length ? { images: images.map((i) => ({ type: i.type, width: i.width, height: i.height, bytes: i.bytes.length })) } : {}),
  };
  const text = new TextEncoder().encode(JSON.stringify(info)), start = HEAD + padded(text.length);
  const out = new Uint8Array(start + bodyBytes(info));
  new Uint32Array(out.buffer, 0, 3).set([MAGIC, images.length ? IMAGE_VERSION : PLAIN_VERSION, text.length]);
  out.fill(32, HEAD, start); out.set(text, HEAD);
  let at = start;
  for (const p of parts) for (const a of [p.positions, p.normals, ...(p.uvs ? [p.uvs] : []), p.indices]) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at); at += a.byteLength; }
  for (const i of images) { out.set(i.bytes, at); at += padded(i.bytes.length); }
  return out;
}

type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => { if (typeof x !== 'object' || x === null || Array.isArray(x)) throw damaged('its description cannot be read'); return x as Bag; };
const num = (x: unknown, lo: number, hi: number): number => { if (typeof x !== 'number' || !(x >= lo && x <= hi)) throw damaged('a number in its description is out of range'); return x; };
const triple = (x: unknown, lo: number, hi: number): Vec3 => { if (!Array.isArray(x) || x.length !== 3) throw damaged('its description cannot be read'); return [num(x[0], lo, hi), num(x[1], lo, hi), num(x[2], lo, hi)]; };
const WRAPS: readonly unknown[] = ['repeat', 'mirror', 'clamp'];
function checkedMaps(x: unknown, images: number): RawMaps {
  const m = bag(x), one = (key: string): RawMap | null => {
    if (m[key] === undefined) return null;
    const t = bag(m[key]), image = num(t['image'], 0, images - 1), wrap = t['wrap'];
    if (!Number.isInteger(image) || (wrap !== undefined && !(Array.isArray(wrap) && wrap.length === 2 && wrap.every((w) => WRAPS.includes(w))))) throw damaged('an image in its description is wrong');
    return { image, ...(wrap ? { wrap: [(wrap as MapWrap[])[0], (wrap as MapWrap[])[1]] as const } : {}), ...(t['nearest'] === true ? { nearest: true } : {}) };
  };
  const base = one('base'), surface = one('surface'), normal = one('normal'), emission = one('emission'), scale = normal && bag(m['normal'])['scale'];
  if (!base && !surface && !normal && !emission) throw damaged('an image in its description is wrong');
  return { ...(base ? { base } : {}), ...(surface ? { surface } : {}), ...(normal ? { normal: { ...normal, ...(scale === undefined ? {} : { scale: num(scale, -100, 100) }) } } : {}), ...(emission ? { emission } : {}), ...(m['cutoff'] === undefined ? {} : { cutoff: num(m['cutoff'], 0, 1) }) };
}
/** Only values that a file may set. Shaders above all cannot come in this way. */
export function checkedMaterial(x: unknown, images = 0): RawMaterial {
  const m = bag(x), some = (key: string, lo: number, hi: number): object => (m[key] === undefined ? {} : { [key]: num(m[key], lo, hi) });
  return {
    name: plainName(m['name'], 'material'), baseColor: triple(m['baseColor'], 0, 1), metallic: num(m['metallic'], 0, 1), roughness: num(m['roughness'], 0, 1),
    ...some('ior', 1, 3), ...some('transmission', 0, 1), ...some('coat', 0, 1), ...some('coatRoughness', 0, 1), ...some('dispersion', 5, 120),
    ...(m['thin'] === true ? { thin: true } : {}), ...(m['absorption'] === undefined ? {} : { absorption: triple(m['absorption'], 0, 1e6) }), ...(m['emission'] === undefined ? {} : { emission: triple(m['emission'], 0, 1e5) }),
    ...(m['maps'] === undefined ? {} : { maps: checkedMaps(m['maps'], images) }),
  };
}

const HEADER_BYTES = 1 << 20;
/** Reads the description. `bytes` may be only the start of the file. */
export function readInfo(bytes: Uint8Array): { info: ModelInfo; start: number; length: number } {
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEAD || head.getUint32(0, true) !== MAGIC) throw damaged('it is not a model of the studio');
  const version = head.getUint32(4, true);
  if (version !== PLAIN_VERSION && version !== IMAGE_VERSION) throw modelError('model.version', 'this model was written by another version of the studio', 'bring in the original file again');
  const size = head.getUint32(8, true);
  if (size > HEADER_BYTES || HEAD + size > bytes.length) throw damaged('its description is cut off');
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(HEAD, HEAD + size))); } catch { throw damaged('its description cannot be read'); }
  const j = bag(parsed), list = j['parts'], whole = (x: unknown, hi: number): number => { const n = num(x, 1, hi); if (!Number.isInteger(n)) throw damaged('a count is not a whole number'); return n; };
  if (!Array.isArray(list) || list.length === 0 || list.length > MODEL_LIMITS.parts) throw damaged('its list of parts is wrong');
  const given = version === IMAGE_VERSION ? j['images'] : undefined;
  if (version === IMAGE_VERSION && (!Array.isArray(given) || given.length === 0 || given.length > MODEL_LIMITS.images)) throw damaged('its list of images is wrong');
  const images = ((given ?? []) as unknown[]).map((x) => { const i = bag(x), type = i['type']; if (type !== 'image/png' && type !== 'image/jpeg' && type !== 'image/webp') throw damaged('an image in its description is wrong'); return { type, width: whole(i['width'], MODEL_LIMITS.imageShown), height: whole(i['height'], MODEL_LIMITS.imageShown), bytes: whole(i['bytes'], MODEL_LIMITS.imageBytes) } as const; });
  if (images.reduce((n, i) => n + i.bytes, 0) > MODEL_LIMITS.imageBytes || images.reduce((n, i) => n + texelBytes(i.width, i.height), 0) > MODEL_LIMITS.texels) throw damaged('its images are larger than they may be');
  const parts = list.map((x) => { const p = bag(x); return { name: plainName(p['name'], 'part'), triangles: whole(p['triangles'], MODEL_LIMITS.triangles), vertices: whole(p['vertices'], MODEL_LIMITS.vertices), material: checkedMaterial(p['material'], images.length) }; });
  const triangles = parts.reduce((n, p) => n + p.triangles, 0), vertices = parts.reduce((n, p) => n + p.vertices, 0);
  if (triangles > MODEL_LIMITS.triangles || vertices > MODEL_LIMITS.vertices) throw damaged('it holds more than a model may');
  const notes = Array.isArray(j['notes']) ? j['notes'].slice(0, 40).map((n) => (typeof n === 'string' ? n.replace(/\p{Cc}+/gu, ' ').slice(0, 400) : '')).filter(Boolean) : [];
  const start = HEAD + padded(size);
  return { info: { title: plainName(j['title'], 'Model'), source: plainName(j['source'], 'file'), triangles, vertices, size: triple(j['size'], 0, Number.MAX_VALUE), min: triple(j['min'], -2, 2), max: triple(j['max'], -2, 2), notes, parts, ...(images.length ? { images } : {}) }, start, length: start + bodyBytes({ parts, images }) };
}

export function decodeModel(id: string, bytes: Uint8Array<ArrayBuffer>): ImportedModel {
  const { info, start, length } = readInfo(bytes);
  if (bytes.length !== length) throw damaged('its length does not fit its description');
  // Numbers need an address that is a multiple of four.
  const b = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
  let at = b.byteOffset + start, end = b.byteOffset + length;
  const images = (info.images ?? []).toReversed().map((i): Omit<MapImage, 'key'> => {
    end -= padded(i.bytes);
    try {
      const clean = cleanImage(new Uint8Array(b.buffer, end, i.bytes));
      if (clean.type !== i.type || !showable(clean.width, clean.height, i.width, i.height)) throw new NoImage('damaged');
      return { type: i.type, bytes: clean.bytes as Uint8Array<ArrayBuffer>, width: i.width, height: i.height };
    } catch (e) { if (e instanceof NoImage) throw damaged('an image in it is not what its description says'); throw e; }
  }).toReversed().map((i, k): MapImage => ({ key: `${id}#${k}`, ...i }));
  const mapped = ({ image, ...rest }: RawMap): TextureMap => ({ image: images[image], ...rest });
  const filled = ({ maps, ...rest }: RawMaterial): Material => (maps ? { ...rest, maps: { ...(maps.base ? { base: mapped(maps.base) } : {}), ...(maps.surface ? { surface: mapped(maps.surface) } : {}), ...(maps.normal ? { normal: mapped(maps.normal) } : {}), ...(maps.emission ? { emission: mapped(maps.emission) } : {}), ...(maps.cutoff === undefined ? {} : { cutoff: maps.cutoff }) } satisfies MaterialMaps } : rest);
  const parts = info.parts.map((p, i) => {
    const positions = new Float32Array(b.buffer, at, p.vertices * 3); at += p.vertices * 12;
    const normals = new Float32Array(b.buffer, at, p.vertices * 3); at += p.vertices * 12;
    const uvs = p.material.maps ? new Float32Array(b.buffer, at, p.vertices * 2) : null; at += uvs ? p.vertices * 8 : 0;
    const indices = new Uint32Array(b.buffer, at, p.triangles * 3); at += p.triangles * 12;
    // The box has a longest side of 1, so a point far outside of it is a fault, and so is a value that is no number.
    for (let k = 0; k < positions.length; k++) if (!(Math.abs(positions[k]) <= 2 && Math.abs(normals[k]) <= 1.01)) throw damaged(`a point of "${p.name}" lies outside of the model`);
    if (uvs) for (const x of uvs) if (!(Math.abs(x) <= 1e5)) throw damaged(`an image of "${p.name}" has no place`);
    for (let k = 0; k < indices.length; k++) if (indices[k] >= p.vertices) throw damaged(`a triangle of "${p.name}" uses a point that does not exist`);
    const mesh: MeshData = { kind: 'mesh', key: `${id}/${i}`, positions, normals, indices, ...(uvs ? { uvs } : {}) };
    return { name: p.name, mesh, material: filled(p.material) };
  });
  return { id, title: info.title, min: info.min, max: info.max, parts };
}
