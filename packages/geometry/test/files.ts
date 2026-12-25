import { deflateSync, inflateSync } from 'node:zlib';
import { writePng, type Zip } from '../src/model/index.ts';

/** Small model files, made here byte by byte. Nothing in the tests comes from anywhere else. */
export const CUBE = { points: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], quads: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [1, 2, 6, 5], [0, 4, 7, 3]] } as const;
export const cubeTriangles = CUBE.quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);

export interface Gltf { [key: string]: unknown }
/** The usual cube as glTF with one block of data: 8 points as floats, then 36 corners as 16-bit numbers. */
export function cube(more: Gltf = {}): { json: Gltf; bin: Uint8Array } {
  const bin = new Uint8Array(8 * 12 + 36 * 2);
  new Float32Array(bin.buffer, 0, 24).set(CUBE.points.flat());
  new Uint16Array(bin.buffer, 96, 36).set(cubeTriangles.flat());
  return {
    bin, json: {
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }],
      bufferViews: [{ buffer: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }], buffers: [{ byteLength: bin.length }], ...more,
    },
  };
}
export function glb(json: Gltf, bin?: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json)), a = (text.length + 3) & ~3, b = bin ? (bin.length + 3) & ~3 : 0, out = new Uint8Array(20 + a + (bin ? 8 + b : 0)), v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true);
  v.setUint32(12, a, true); v.setUint32(16, 0x4e4f534a, true); out.fill(32, 20, 20 + a); out.set(text, 20);
  if (bin) { v.setUint32(20 + a, b, true); v.setUint32(24 + a, 0x004e4942, true); out.set(bin, 28 + a); }
  return out;
}
export function stl(triangles: readonly (readonly (readonly number[])[])[]): Uint8Array {
  const out = new Uint8Array(84 + triangles.length * 50), v = new DataView(out.buffer);
  v.setUint32(80, triangles.length, true);
  triangles.forEach((t, i) => t.forEach((p, k) => p.forEach((x, c) => v.setFloat32(84 + i * 50 + 12 + k * 12 + c * 4, x, true))));
  return out;
}
export const text = (s: string): Uint8Array => new TextEncoder().encode(s);

export const zip: Zip = { inflate: (b, most) => inflateSync(b, { maxOutputLength: most }), deflate: (b) => deflateSync(b, { level: 6 }) };
/** An image from a function that gives red, green, blue and perhaps alpha for each pixel, from 0 to 255. */
export function png(width: number, height: number, at: (x: number, y: number) => readonly number[]): Uint8Array<ArrayBuffer> {
  const channels = at(0, 0).length as 3 | 4, out = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set(at(x, y), (y * width + x) * channels);
  return writePng(out, width, height, channels, zip);
}
/** A cube whose six sides each show the whole image. `images` lie in the file, and `material` names them as textures by their number. */
export function pictured(material: Gltf, images: readonly Uint8Array[], more: Gltf = {}): Uint8Array {
  const corners = CUBE.quads.flatMap((q) => q.map((i) => CUBE.points[i])), places = CUBE.quads.flatMap(() => [[0, 1], [1, 1], [1, 0], [0, 0]]), ix = CUBE.quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  const parts: Uint8Array[] = [new Uint8Array(new Float32Array(corners.flat()).buffer), new Uint8Array(new Float32Array(places.flat()).buffer), new Uint8Array(new Uint32Array(ix).buffer), ...images];
  const starts: number[] = []; let n = 0;
  for (const p of parts) { starts.push(n); n += (p.length + 3) & ~3; }
  const bin = new Uint8Array(n); parts.forEach((p, i) => bin.set(p, starts[i]));
  return glb({
    asset: { version: '2.0' }, nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }], materials: [material],
    accessors: [{ bufferView: 0, componentType: 5126, count: 24, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 24, type: 'VEC2' }, { bufferView: 2, componentType: 5125, count: 36, type: 'SCALAR' }],
    bufferViews: parts.map((p, i) => ({ buffer: 0, byteOffset: starts[i], byteLength: p.length })), buffers: [{ byteLength: n }],
    textures: images.map((_, i) => ({ source: i })), images: images.map((_, i) => ({ bufferView: 3 + i, mimeType: 'image/png' })), ...more,
  }, bin);
}
