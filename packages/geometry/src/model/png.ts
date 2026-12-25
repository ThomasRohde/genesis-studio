import { joined, NoImage, type RawImage } from './images.ts';

/** Packing and unpacking, given by whoever reads the file, because Node and a page have different ones. `most` is the largest answer that makes sense. */
export interface Zip { inflate(bytes: Uint8Array, most: number): Uint8Array; deflate(bytes: Uint8Array): Uint8Array }
interface Head { readonly width: number; readonly height: number; readonly depth: number; readonly kind: number; readonly interlaced: boolean }
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const cut = (): NoImage => new NoImage('damaged');
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function* chunks(b: Uint8Array): Generator<{ kind: string; data: Uint8Array; all: Uint8Array }> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; ;) {
    if (at + 12 > b.length) throw cut();
    const size = v.getUint32(at), kind = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (at + 12 + size > b.length) throw cut();
    yield { kind, data: b.subarray(at + 8, at + 8 + size), all: b.subarray(at, at + 12 + size) };
    if (kind === 'IEND') return;
    at += 12 + size;
  }
}
function headOf(d: Uint8Array): Head {
  if (d.length !== 13) throw cut();
  const v = new DataView(d.buffer, d.byteOffset, 13), head = { width: v.getUint32(0), height: v.getUint32(4), depth: d[8], kind: d[9], interlaced: d[12] === 1 };
  const depths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[head.kind]?.includes(head.depth) || d[10] !== 0 || d[11] !== 0 || d[12] > 1) throw cut();
  return head;
}
/** The picture and its colours stay. Texts, times, places and colour profiles do not, and of a moving picture the still one does. */
export function cleanPng(b: Uint8Array): RawImage {
  const kept: Uint8Array[] = [b.subarray(0, 8)];
  if (SIGNATURE.some((x, i) => b[i] !== x)) throw cut();
  let head: Head | null = null, clear = false, data = false;
  for (const { kind, data: d, all } of chunks(b)) {
    if (!head) { if (kind !== 'IHDR') throw cut(); head = headOf(d); }
    if (kind === 'tRNS') clear = true;
    if (kind === 'IDAT') data = true;
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(kind)) kept.push(all);
  }
  if (!head || !data) throw cut();
  return { type: 'image/png', bytes: joined(kept), width: head.width, height: head.height, alpha: clear || head.kind === 4 || head.kind === 6 };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(kind: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i); out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}
const paeth = (a: number, b: number, c: number): number => { const p = a + b - c, x = Math.abs(p - a), y = Math.abs(p - b), z = Math.abs(p - c); return x <= y && x <= z ? a : y <= z ? b : c; };

/** A PNG with 8 bits from rows of 3 or 4 numbers for each pixel. */
export function writePng(pixels: Uint8Array, width: number, height: number, channels: 3 | 4, zip: Pick<Zip, 'deflate'>): Uint8Array<ArrayBuffer> {
  const row = width * channels, raw = new Uint8Array((row + 1) * height), head = new Uint8Array(13), v = new DataView(head.buffer);
  for (let y = 0, o = 0; y < height; y++) {
    raw[o++] = 4;
    for (let x = 0, i = y * row; x < row; x++, i++) { const a = x >= channels ? pixels[i - channels] : 0, b = y ? pixels[i - row] : 0, c = x >= channels && y ? pixels[i - row - channels] : 0; raw[o++] = pixels[i] - paeth(a, b, c); }
  }
  v.setUint32(0, width); v.setUint32(4, height); head[8] = 8; head[9] = channels === 4 ? 6 : 2;
  return joined([Uint8Array.from(SIGNATURE), chunk('IHDR', head), chunk('IDAT', zip.deflate(raw)), chunk('IEND', new Uint8Array(0))]);
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const x = i / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
const EIGHTH = Float32Array.from({ length: 256 }, (_, i) => i / 255);
const ENCODED = Uint8Array.from({ length: 65537 }, (_, i) => { const x = i / 65536; return Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)); });

/**
 * The same picture with fewer pixels, each the mean of the area that it covers. Colours are averaged as light, and what is
 * see-through counts for little. The rare kind that is stored in seven passes is refused.
 */
export function smallerPng(image: RawImage, width: number, height: number, colour: boolean, zip: Zip): RawImage {
  let head: Head | null = null, palette = new Uint8Array(0), clear = new Uint8Array(0);
  const data: Uint8Array[] = [];
  for (const { kind, data: d } of chunks(image.bytes)) { if (kind === 'IHDR') head = headOf(d); else if (kind === 'PLTE') palette = d.slice(); else if (kind === 'tRNS') clear = d.slice(); else if (kind === 'IDAT') data.push(d); }
  if (!head) throw cut();
  if (head.interlaced) throw new NoImage('woven');
  const { width: W, height: H, depth, kind } = head, channels = CHANNELS[kind], row = Math.ceil((W * channels * depth) / 8), step = Math.max(1, (channels * depth) >> 3), size = (row + 1) * H;
  let raw: Uint8Array;
  try { raw = zip.inflate(joined(data), size); } catch { throw cut(); }
  if (raw.length < size) throw cut();
  const out = image.alpha ? 4 : 3, pixels = new Uint8Array(width * height * out), light = colour ? LINEAR : EIGHTH, line = new Uint8Array(W * 4), narrow = new Float64Array(width * 5), sum = new Float64Array(width * 5);
  const key = clear.length >= 2 && (kind === 0 || kind === 2) ? Array.from({ length: channels }, (_, k) => (clear[k * 2] << 8) | clear[k * 2 + 1]) : null;
  // A column of the source lies in one column of the target, or at a border in two. Both shares are known before the first row.
  const column = new Int32Array(W), here = new Float64Array(W), beyond = new Float64Array(W);
  for (let x = 0; x < W; x++) { const left = (x * width) / W, right = ((x + 1) * width) / W, c = Math.min(width - 1, Math.floor(left + 1e-9)); column[x] = c * 5; here[x] = Math.min(right, c + 1) - left; beyond[x] = c + 1 < width && right - c - 1 > 1e-9 ? right - c - 1 : 0; }
  const wideness = W / width;
  let before: Uint8Array = new Uint8Array(row), target = 0;
  const flush = (): void => {
    for (let x = 0; x < width; x++) {
      const s = x * 5, o = (target * width + x) * out, w = sum[s + 4] || 1;
      for (let k = 0; k < 3; k++) { const mean = sum[s + k] / w; pixels[o + k] = colour ? ENCODED[Math.round(65536 * Math.min(1, mean))] : Math.round(255 * Math.min(1, mean)); }
      if (out === 4) pixels[o + 3] = Math.round((255 * sum[s + 3] * width * height) / (W * H));
    }
    sum.fill(0); target++;
  };
  for (let y = 0; y < H; y++) {
    const at = y * (row + 1), filter = raw[at], now = raw.subarray(at + 1, at + 1 + row);
    if (filter === 1) for (let i = step; i < row; i++) now[i] += now[i - step];
    else if (filter === 2) for (let i = 0; i < row; i++) now[i] += before[i];
    else if (filter === 3) for (let i = 0; i < row; i++) now[i] += ((i >= step ? now[i - step] : 0) + before[i]) >> 1;
    else if (filter === 4) for (let i = 0; i < row; i++) now[i] += i >= step ? paeth(now[i - step], before[i], before[i - step]) : before[i];
    else if (filter !== 0) throw cut();
    before = now;
    // Every kind becomes red, green, blue and alpha with 8 bits.
    if (depth === 8 && kind === 6) line.set(now);
    else if (depth === 8 && kind === 2 && !key) for (let x = 0, i = 0, o = 0; x < W; x++, i += 3, o += 4) { line[o] = now[i]; line[o + 1] = now[i + 1]; line[o + 2] = now[i + 2]; line[o + 3] = 255; }
    else for (let x = 0; x < W; x++) {
      const o = x * 4;
      let a = 255;
      if (kind === 3 || depth < 8) {
        const q = (now[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        if (kind === 3) { if (q * 3 + 2 >= palette.length) throw cut(); line[o] = palette[q * 3]; line[o + 1] = palette[q * 3 + 1]; line[o + 2] = palette[q * 3 + 2]; a = clear[q] ?? 255; }
        else { line[o] = line[o + 1] = line[o + 2] = (q * 255) / ((1 << depth) - 1); if (key && q === key[0]) a = 0; }
      } else {
        const wide = depth >> 3, i = x * channels * wide, grey = kind === 0 || kind === 4;
        line[o] = now[i]; line[o + 1] = now[grey ? i : i + wide]; line[o + 2] = now[grey ? i : i + 2 * wide];
        if (kind === 4 || kind === 6) a = now[i + (channels - 1) * wide];
        else if (key && key.every((q, k) => (wide === 2 ? (now[i + k * 2] << 8) | now[i + k * 2 + 1] : now[i + k]) === q)) a = 0;
      }
      line[o + 3] = a;
    }
    narrow.fill(0);
    for (let x = 0; x < W; x++) {
      const o = x * 4, a = line[o + 3] / 255, r = light[line[o]], g = light[line[o + 1]], b = light[line[o + 2]], heavy = colour ? a + 1e-4 : 1;
      for (let s = column[x], share = here[x], more = beyond[x]; ; s += 5, share = more, more = 0) {
        const w = share * heavy;
        narrow[s] += r * w; narrow[s + 1] += g * w; narrow[s + 2] += b * w; narrow[s + 3] += a * share * wideness; narrow[s + 4] += w;
        if (more === 0) break;
      }
    }
    const top = (y * height) / H, bottom = ((y + 1) * height) / H;
    for (let r = target; r < bottom && r < height;) {
      const share = Math.min(bottom, r + 1) - Math.max(top, r);
      // The alpha counts whole pixels of the source, so its weight is measured in them too.
      if (share > 0) for (let i = 0; i < narrow.length; i++) sum[i] += narrow[i] * share * (i % 5 === 3 ? H / height : 1);
      if (bottom >= r + 1 - 1e-9) { flush(); r = target; } else break;
    }
  }
  while (target < height) flush();
  return { ...image, bytes: writePng(pixels, width, height, out, zip), width, height };
}
