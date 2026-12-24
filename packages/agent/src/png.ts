import { promisify } from 'node:util';
import { crc32, deflate, deflateSync } from 'node:zlib';

const chunk = (type: string, data: Uint8Array): Buffer => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** Rows of RGB with Up filtering, as PNG compresses them. */
function scanlines(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = y ? 2 : 0;
    for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      const v = rgba[(y * width + x) * 4 + c];
      raw[o + 1 + x * 3 + c] = y ? v - rgba[((y - 1) * width + x) * 4 + c] : v;
    }
  }
  return raw;
}
function assemble(width: number, height: number, packed: Uint8Array, text: Readonly<Record<string, string>>): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('sRGB', new Uint8Array([0])),
    ...Object.entries(text).map(([k, v]) => chunk('tEXt', Buffer.from(`${k}\0${v}`, 'latin1'))),
    chunk('IDAT', packed), chunk('IEND', new Uint8Array(0)),
  ]);
}
/** 8-bit sRGB PNG with Up filtering. Metadata travels as text chunks, so a picture knows how it was made. */
export const encodePng = (width: number, height: number, rgba: Uint8Array, text: Readonly<Record<string, string>> = {}): Buffer => assemble(width, height, deflateSync(scanlines(width, height, rgba), { level: 6 }), text);
/** The same picture, compressed faster and beside the caller. For the frames of a film. */
export const packPng = async (width: number, height: number, rgba: Uint8Array): Promise<Buffer> => assemble(width, height, await promisify(deflate)(scanlines(width, height, rgba), { level: 2 }), {});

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
