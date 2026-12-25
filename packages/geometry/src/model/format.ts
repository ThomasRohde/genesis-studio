import type { ImportedModel, Material, MeshData, Vec3 } from '@genesis/sdk';
import { damaged, MODEL_LIMITS, modelError, plainName } from './limits.ts';

/**
 * The studio's own file for a model: a short text that describes the parts, then plain numbers. Whatever a stranger's file
 * held besides shape and material values never gets this far. A file can come with a copy of the project, so the reader
 * checks everything again.
 */
const MAGIC = 0x4c444d47, VERSION = 1, HEAD = 12;
/** Name of a model and its content, such as `teapot-3fa9c1d2e4b5`. It becomes a file name, so nothing else may pass. */
export const MODEL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{12}$/;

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
  readonly parts: readonly { readonly name: string; readonly triangles: number; readonly vertices: number; readonly material: Material }[];
}
export interface RawModel extends Omit<ModelInfo, 'triangles' | 'vertices' | 'parts'> {
  readonly parts: readonly { readonly name: string; readonly material: Material; readonly positions: Float32Array; readonly normals: Float32Array; readonly indices: Uint32Array }[];
}

const padded = (n: number): number => (n + 3) & ~3;
export function encodeModel(m: RawModel): Uint8Array<ArrayBuffer> {
  const { parts, ...rest } = m;
  const info: ModelInfo = {
    ...rest, triangles: parts.reduce((n, p) => n + p.indices.length / 3, 0), vertices: parts.reduce((n, p) => n + p.positions.length / 3, 0),
    parts: parts.map((p) => ({ name: p.name, triangles: p.indices.length / 3, vertices: p.positions.length / 3, material: p.material })),
  };
  const text = new TextEncoder().encode(JSON.stringify(info)), start = HEAD + padded(text.length);
  const out = new Uint8Array(start + info.vertices * 24 + info.triangles * 12);
  new Uint32Array(out.buffer, 0, 3).set([MAGIC, VERSION, text.length]);
  out.fill(32, HEAD, start); out.set(text, HEAD);
  let at = start;
  for (const p of parts) for (const a of [p.positions, p.normals, p.indices]) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at); at += a.byteLength; }
  return out;
}

type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => { if (typeof x !== 'object' || x === null || Array.isArray(x)) throw damaged('its description cannot be read'); return x as Bag; };
const num = (x: unknown, lo: number, hi: number): number => { if (typeof x !== 'number' || !(x >= lo && x <= hi)) throw damaged('a number in its description is out of range'); return x; };
const triple = (x: unknown, lo: number, hi: number): Vec3 => { if (!Array.isArray(x) || x.length !== 3) throw damaged('its description cannot be read'); return [num(x[0], lo, hi), num(x[1], lo, hi), num(x[2], lo, hi)]; };
/** Only values that a file may set. Shaders above all cannot come in this way. */
export function checkedMaterial(x: unknown): Material {
  const m = bag(x), some = (key: string, lo: number, hi: number): object => (m[key] === undefined ? {} : { [key]: num(m[key], lo, hi) });
  return {
    name: plainName(m['name'], 'material'), baseColor: triple(m['baseColor'], 0, 1), metallic: num(m['metallic'], 0, 1), roughness: num(m['roughness'], 0, 1),
    ...some('ior', 1, 3), ...some('transmission', 0, 1), ...some('coat', 0, 1), ...some('coatRoughness', 0, 1), ...some('dispersion', 5, 120),
    ...(m['thin'] === true ? { thin: true } : {}), ...(m['absorption'] === undefined ? {} : { absorption: triple(m['absorption'], 0, 1e6) }), ...(m['emission'] === undefined ? {} : { emission: triple(m['emission'], 0, 1e5) }),
  };
}

const HEADER_BYTES = 1 << 20;
/** Reads the description. `bytes` may be only the start of the file. */
export function readInfo(bytes: Uint8Array): { info: ModelInfo; start: number; length: number } {
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEAD || head.getUint32(0, true) !== MAGIC) throw damaged('it is not a model of the studio');
  if (head.getUint32(4, true) !== VERSION) throw modelError('model.version', 'this model was written by another version of the studio', 'bring in the original file again');
  const size = head.getUint32(8, true);
  if (size > HEADER_BYTES || HEAD + size > bytes.length) throw damaged('its description is cut off');
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(HEAD, HEAD + size))); } catch { throw damaged('its description cannot be read'); }
  const j = bag(parsed), list = j['parts'], whole = (x: unknown, hi: number): number => { const n = num(x, 1, hi); if (!Number.isInteger(n)) throw damaged('a count is not a whole number'); return n; };
  if (!Array.isArray(list) || list.length === 0 || list.length > MODEL_LIMITS.parts) throw damaged('its list of parts is wrong');
  const parts = list.map((x) => { const p = bag(x); return { name: plainName(p['name'], 'part'), triangles: whole(p['triangles'], MODEL_LIMITS.triangles), vertices: whole(p['vertices'], MODEL_LIMITS.vertices), material: checkedMaterial(p['material']) }; });
  const triangles = parts.reduce((n, p) => n + p.triangles, 0), vertices = parts.reduce((n, p) => n + p.vertices, 0);
  if (triangles > MODEL_LIMITS.triangles || vertices > MODEL_LIMITS.vertices) throw damaged('it holds more than a model may');
  const notes = Array.isArray(j['notes']) ? j['notes'].slice(0, 40).map((n) => (typeof n === 'string' ? n.replace(/\p{Cc}+/gu, ' ').slice(0, 400) : '')).filter(Boolean) : [];
  const start = HEAD + padded(size);
  return { info: { title: plainName(j['title'], 'Model'), source: plainName(j['source'], 'file'), triangles, vertices, size: triple(j['size'], 0, Number.MAX_VALUE), min: triple(j['min'], -2, 2), max: triple(j['max'], -2, 2), notes, parts }, start, length: start + vertices * 24 + triangles * 12 };
}

export function decodeModel(id: string, bytes: Uint8Array<ArrayBuffer>): ImportedModel {
  const { info, start, length } = readInfo(bytes);
  if (bytes.length !== length) throw damaged('its length does not fit its description');
  // Numbers need an address that is a multiple of four.
  const b = bytes.byteOffset % 4 === 0 ? bytes : bytes.slice();
  let at = b.byteOffset + start;
  const parts = info.parts.map((p, i) => {
    const positions = new Float32Array(b.buffer, at, p.vertices * 3); at += p.vertices * 12;
    const normals = new Float32Array(b.buffer, at, p.vertices * 3); at += p.vertices * 12;
    const indices = new Uint32Array(b.buffer, at, p.triangles * 3); at += p.triangles * 12;
    // The box has a longest side of 1, so a point far outside of it is a fault, and so is a value that is no number.
    for (let k = 0; k < positions.length; k++) if (!(Math.abs(positions[k]) <= 2 && Math.abs(normals[k]) <= 1.01)) throw damaged(`a point of "${p.name}" lies outside of the model`);
    for (let k = 0; k < indices.length; k++) if (indices[k] >= p.vertices) throw damaged(`a triangle of "${p.name}" uses a point that does not exist`);
    const mesh: MeshData = { kind: 'mesh', key: `${id}/${i}`, positions, normals, indices };
    return { name: p.name, mesh, material: p.material };
  });
  return { id, title: info.title, min: info.min, max: info.max, parts };
}
