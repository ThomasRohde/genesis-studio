import { crc32, deflateSync } from 'node:zlib';

const chunk = (type: string, data: Uint8Array): Buffer => {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** 8-bit sRGB PNG with Up filtering. Metadata travels as text chunks, so a picture knows how it was made. */
export function encodePng(width: number, height: number, rgba: Uint8Array, text: Readonly<Record<string, string>> = {}): Buffer {
  const stride = width * 3, raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = y ? 2 : 0;
    for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      const v = rgba[(y * width + x) * 4 + c];
      raw[o + 1 + x * 3 + c] = y ? v - rgba[((y - 1) * width + x) * 4 + c] : v;
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('sRGB', new Uint8Array([0])),
    ...Object.entries(text).map(([k, v]) => chunk('tEXt', Buffer.from(`${k}\0${v}`, 'latin1'))),
    chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0)),
  ]);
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
