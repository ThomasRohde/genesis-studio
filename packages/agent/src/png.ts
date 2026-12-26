import { promisify } from 'node:util';
import { crc32, deflate, deflateSync, inflate } from 'node:zlib';

const chunk = (type: string, data: Uint8Array): Buffer => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** How the bytes of a picture are laid out. They always arrive as RGBA in rows, and 16 bits have the low byte first. */
export interface Layout { readonly depth: 8 | 16; readonly alpha: boolean }
export const PLAIN: Layout = { depth: 8, alpha: false };
export const bytesPerPixel = (l: Layout): number => ((l.alpha ? 4 : 3) * l.depth) / 8;

/** Rows with Up filtering, as PNG compresses them. PNG has the high byte first, and an opaque picture leaves out its alpha. */
function scanlines(width: number, height: number, rgba: Uint8Array, layout: Layout): Buffer {
  const bytes = layout.depth / 8, px = 4 * bytes, n = bytesPerPixel(layout), stride = width * n, raw = Buffer.alloc((stride + 1) * height);
  const from = Array.from({ length: n }, (_, k) => (bytes === 1 ? k : k ^ 1)), above = width * px;
  for (let y = 0; y < height; y++) {
    let o = y * (stride + 1), i = y * above;
    raw[o++] = y ? 2 : 0;
    for (let x = 0; x < width; x++, i += px) for (let k = 0; k < n; k++) {
      const at = i + from[k];
      raw[o++] = y ? rgba[at] - rgba[at - above] : rgba[at];
    }
  }
  return raw;
}
function assemble(width: number, height: number, packed: Uint8Array, text: Readonly<Record<string, string>>, layout: Layout): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([layout.depth, layout.alpha ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('sRGB', new Uint8Array([0])),
    ...Object.entries(text).map(([k, v]) => chunk('tEXt', Buffer.from(`${k}\0${v}`, 'latin1'))),
    chunk('IDAT', packed), chunk('IEND', new Uint8Array(0)),
  ]);
}
/** sRGB PNG with Up filtering. Metadata travels as text chunks, so a picture knows how it was made. */
export const encodePng = (width: number, height: number, rgba: Uint8Array, text: Readonly<Record<string, string>> = {}, layout = PLAIN): Buffer => assemble(width, height, deflateSync(scanlines(width, height, rgba, layout), { level: 6 }), text, layout);
/** The same picture, compressed faster and beside the caller. For the frames of a film. */
export const packPng = async (width: number, height: number, rgba: Uint8Array, layout = PLAIN): Promise<Buffer> => assemble(width, height, await promisify(deflate)(scanlines(width, height, rgba, layout), { level: 2 }), {}, layout);


const pngStart = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
const srgb = chunk('sRGB', new Uint8Array([0])), pngEnd = chunk('IEND', new Uint8Array(0));

/** Check our own opaque cache layout and every checksum without inflating the pixels. */
export function intactFrame(png: Buffer, width: number, height: number, depth: 8 | 16): boolean {
  const end = png.length - 16;
  return png.length >= 72 && pngStart.equals(png.subarray(0, 16)) && png.readUInt32BE(16) === width &&
    png.readUInt32BE(20) === height && png[24] === depth && png[25] === 2 &&
    png.readUInt32BE(29) === crc32(png.subarray(12, 29)) && srgb.equals(png.subarray(33, 46)) &&
    png.readUInt32BE(46) === end - 54 && png.readUInt32BE(50) === 0x49444154 &&
    png.readUInt32BE(end) === crc32(png.subarray(50, end)) && pngEnd.equals(png.subarray(end + 4));
}

/** Inverse of packPng for the opaque frame cache only. Never used on incoming assets. */
export async function readFrame(png: Buffer, width: number, height: number, depth: 8 | 16): Promise<Buffer> {
  const end = png.length - 16;
  if (!intactFrame(png, width, height, depth)) {
    throw new Error('A cached frame is incomplete. Render this shot again.');
  }
  const bytes = depth / 8, stride = width * 3 * bytes + 1, size = stride * height;
  const raw = await promisify(inflate)(png.subarray(54, end), { maxOutputLength: size });
  if (raw.length !== size) throw new Error('This cached frame has a different size.');
  const rgba = Buffer.alloc(width * height * 4 * bytes, 255);
  let i = 0, out = 0;
  for (let y = 0; y < height; y++) {
    if (raw[i++] !== (y ? 2 : 0)) throw new Error('This frame came from another film writer.');
    for (let x = 0; x < width; x++, out += bytes) for (let k = 0; k < 3 * bytes; k++, i++, out++) {
      if (y) raw[i] += raw[i - stride];
      rgba[out ^ (bytes - 1)] = raw[i];
    }
  }
  return rgba;
}

/** Lays a transparent picture of 8 bits over a chequered board, so that a reader sees what is there. */
export function overBoard(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, a = rgba[i + 3] / 255, board = ((x >> 4) + (y >> 4)) & 1 ? 150 : 105;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(rgba[i + c] * a + board * (1 - a));
    out[i + 3] = 255;
  }
  return out;
}

/** The picture as a screen shows it: 8 bits. */
export function toScreen(rgba: Uint8Array, depth: 8 | 16): Uint8Array {
  if (depth === 8) return rgba;
  const out = new Uint8Array(rgba.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Math.round((rgba[i * 2] + rgba[i * 2 + 1] * 256) / 257);
  return out;
}

/** Longest side that agents see at full detail. */
export const LOOK = 1568;
/** Averages blocks of pixels until the longest side fits. */
export function shrink(width: number, height: number, rgba: Uint8Array, longest = LOOK): { width: number; height: number; rgba: Uint8Array } {
  const k = Math.max(width, height) / longest;
  if (k <= 1) return { width, height, rgba };
  const w = Math.floor(width / k), h = Math.floor(height / k), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)), y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k)), n = (x1 - x0) * (y1 - y0);
    for (let c = 0; c < 4; c++) { let s = 0; for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) s += rgba[(v * width + u) * 4 + c]; out[(y * w + x) * 4 + c] = s / n; }
  }
  return { width: w, height: h, rgba: out };
}

/** Copies tiles into one picture, in reading order, with a dark gutter. */
export function composeSheet(tiles: readonly Uint8Array[], width: number, height: number, columns: number, gutter = 6): { width: number; height: number; rgba: Uint8Array } {
  const rows = Math.ceil(tiles.length / columns), W = columns * (width + gutter) + gutter, H = rows * (height + gutter) + gutter;
  const rgba = new Uint8Array(W * H * 4).fill(12);
  tiles.forEach((tile, i) => {
    const x0 = gutter + (i % columns) * (width + gutter), y0 = gutter + Math.floor(i / columns) * (height + gutter);
    for (let y = 0; y < height; y++) rgba.set(tile.subarray(y * width * 4, (y + 1) * width * 4), ((y0 + y) * W + x0) * 4);
  });
  return { width: W, height: H, rgba };
}
