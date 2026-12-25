import type { MapImage } from '@genesis/sdk';
import { count, MODEL_LIMITS } from './limits.ts';
import { cleanPng, smallerPng, type Zip } from './png.ts';

/**
 * Images inside a model. Here they are only taken apart as far as it needs to know their kind and size. What comes out holds the
 * picture and nothing else: a photo may say where and when it was taken, and models go to Git with the project.
 */
export interface RawImage {
  readonly type: MapImage['type'];
  readonly bytes: Uint8Array;
  /** Size of the picture in the bytes. */
  readonly width: number; readonly height: number;
  /** Some of its pixels may be see-through. */
  readonly alpha: boolean;
}
/** An image of a model, with the size at which the renderers show it. */
export interface StoredImage { readonly type: MapImage['type']; readonly bytes: Uint8Array; readonly width: number; readonly height: number }
/** Says in words why an image is no use. */
export class NoImage extends Error {}

const u16 = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const name4 = (b: Uint8Array, at: number): string => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
export const joined = (parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const cut = (): NoImage => new NoImage('damaged');

/** Tables, sizes and picture data stay. Notes of the camera, small pictures inside the picture and whatever follows its end do not. */
function cleanJpeg(b: Uint8Array): RawImage {
  const kept: Uint8Array[] = [b.subarray(0, 2)];
  let width = 0, height = 0, scans = 0;
  for (let at = 2; ;) {
    if (at + 2 > b.length || b[at] !== 0xff) throw cut();
    const kind = b[at + 1];
    if (kind === 0xff) { at++; continue; }
    if (kind === 0xd9) { if (!width || !scans) throw cut(); kept.push(b.subarray(at, at + 2)); return { type: 'image/jpeg', bytes: joined(kept), width, height, alpha: false }; }
    if (at + 4 > b.length) throw cut();
    const size = u16(b, at + 2), end = at + 2 + size;
    if (size < 2 || end > b.length) throw cut();
    if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4) {
      if (kind > 0xc2) throw new NoImage('kind');
      if (size < 8 || width) throw cut();
      height = u16(b, at + 5); width = u16(b, at + 7);
    }
    let next = end;
    if (kind === 0xda) {
      // The picture data end at the next mark that is neither a filler nor a point to start again.
      scans++;
      while (next + 1 < b.length && !(b[next] === 0xff && b[next + 1] !== 0 && !(b[next + 1] >= 0xd0 && b[next + 1] <= 0xd7))) next++;
      if (next + 1 >= b.length) throw cut();
    }
    if ([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(kind) || (kind === 0xee && size === 14 && name4(b, at + 4) === 'Adob')) kept.push(b.subarray(at, next));
    at = next;
  }
}

function cleanWebp(b: Uint8Array): RawImage {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), kept: Uint8Array[] = [], end = 8 + v.getUint32(4, true);
  let width = 0, height = 0, alpha = false, picture = false;
  const sized = (w: number, h: number): void => { if (width && (w !== width || h !== height)) throw cut(); width = w; height = h; };
  if (end > b.length) throw cut();
  for (let at = 12; at + 8 <= end;) {
    const kind = name4(b, at), size = v.getUint32(at + 4, true), next = at + 8 + size + (size % 2);
    if (at + 8 + size > end) throw cut();
    let part = b.slice(at, Math.min(next, end));
    if (kind === 'VP8X') {
      if (size < 10) throw cut();
      if (part[8] & 0x02) throw new NoImage('kind');
      part[8] &= 0x10; alpha ||= part[8] !== 0;
      sized(1 + part[12] + (part[13] << 8) + (part[14] << 16), 1 + part[15] + (part[16] << 8) + (part[17] << 16));
    } else if (kind === 'VP8 ' && !picture) {
      if (size < 10 || part[11] !== 0x9d || part[12] !== 0x01 || part[13] !== 0x2a) throw cut();
      sized((part[14] | (part[15] << 8)) & 0x3fff, (part[16] | (part[17] << 8)) & 0x3fff); picture = true;
    } else if (kind === 'VP8L' && !picture) {
      if (size < 5 || part[8] !== 0x2f) throw cut();
      const bits = part[9] | (part[10] << 8) | (part[11] << 16) | (part[12] << 24);
      sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1); alpha ||= ((bits >>> 28) & 1) === 1; picture = true;
    } else if (kind !== 'ALPH') part = part.subarray(0, 0);
    kept.push(part); at = next;
  }
  if (!picture || !width || !height) throw cut();
  const body = joined(kept), head = new Uint8Array(12);
  head.set(b.subarray(0, 12)); new DataView(head.buffer).setUint32(4, body.length + 4, true);
  return { type: 'image/webp', bytes: joined([head, body]), width, height, alpha };
}

/** Takes the kind from the bytes, because the name of a file or its label may be wrong. */
export function cleanImage(b: Uint8Array): RawImage {
  let image: RawImage;
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) image = cleanJpeg(b);
  else if (b.length >= 33 && u16(b, 0) === 0x8950 && name4(b, 1) === 'PNG\r') image = cleanPng(b);
  else if (b.length >= 20 && name4(b, 0) === 'RIFF' && name4(b, 8) === 'WEBP') image = cleanWebp(b);
  else throw new NoImage('kind');
  if (image.width < 1 || image.height < 1) throw cut();
  if (Math.max(image.width, image.height) > MODEL_LIMITS.imageSide) throw new NoImage('large');
  return image;
}

/** Bytes on the graphics card, with all smaller copies of the picture. */
export const texelBytes = (width: number, height: number): number => { let n = 0; for (let w = width, h = height; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) { n += w * h * 4; if (w === 1 && h === 1) return n; } };
const fitted = (w: number, h: number, side: number): [number, number] => { const k = Math.min(1, side / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };

/** Whether a picture may be shown at this size: in its own proportions, as far as whole pixels allow, and not far too small. */
export function showable(width: number, height: number, w: number, h: number): boolean {
  const k = Math.max(w, h) / Math.max(width, height), near = (whole: number, shown: number): boolean => Math.abs(shown - Math.max(1, whole * k)) <= 1;
  return w <= width && h <= height && k * MODEL_LIMITS.imageShrink >= 1 && near(width, w) && near(height, h);
}

/** Collects the images of one model and keeps them within the limits. */
export class ImageShelf {
  readonly images: (RawImage & { readonly colour: boolean; shown: [number, number] })[] = [];
  private encoded = 0;
  private readonly known = new Map<string, number | null>();
  private readonly lost = new Map<string, Set<string>>();
  private readonly missing = new Set<string>();
  private readonly zip: Zip | null;
  private readonly now: () => number;
  private spent = 0;
  constructor(zip: Zip | null, now: () => number = () => performance.now()) { this.zip = zip; this.now = now; }

  /** Number of the image, or null when it is left out. `key` stands for the place in the file that it comes from. `colour` says that its numbers are made for the eye. */
  take(key: string, colour: boolean, read: () => Uint8Array | string): number | null {
    const id = `${key} ${colour}`, old = this.known.get(id);
    if (old !== undefined) return old;
    let at: number | null = null;
    try {
      const found = read();
      if (typeof found === 'string') { this.missing.add(found); throw new NoImage('missing'); }
      let image = cleanImage(found);
      const shown = fitted(image.width, image.height, MODEL_LIMITS.imageShown), larger = shown[0] !== image.width || shown[1] !== image.height;
      if (this.images.length >= MODEL_LIMITS.images) throw new NoImage('many');
      if (larger && this.zip && image.type === 'image/png') {
        if (this.spent > MODEL_LIMITS.shrinkMs) throw new NoImage('slow');
        const began = this.now();
        try { image = smallerPng(image, shown[0], shown[1], colour, this.zip); } finally { this.spent += this.now() - began; }
      }
      if (this.encoded + image.bytes.length > MODEL_LIMITS.imageBytes) throw new NoImage('many');
      this.encoded += image.bytes.length;
      at = this.images.push({ ...image, colour, shown }) - 1;
      if (larger) this.shrunk.add(at);
    } catch (e) {
      if (!(e instanceof NoImage)) throw e;
      this.leave(e.message, id);
    }
    this.known.set(id, at);
    return at;
  }
  private readonly shrunk = new Set<number>();
  /** An image that the studio has no use for. `which` keeps it from being counted twice. */
  leave(why: string, which: string): void { const old = this.lost.get(why); if (old) old.add(which); else this.lost.set(why, new Set([which])); }

  /** Halves the largest until all of them fit on the card, and says what happened. */
  finish(notes: string[]): StoredImage[] {
    const { images } = this, sum = (): number => images.reduce((n, i) => n + texelBytes(...i.shown), 0);
    let tight = false;
    while (sum() > MODEL_LIMITS.texels) {
      const side = Math.max(...images.map((i) => Math.max(...i.shown)));
      images.forEach((i, k) => { if (Math.max(...i.shown) === side && sum() > MODEL_LIMITS.texels) { i.shown = fitted(i.width, i.height, side / 2); this.shrunk.add(k); tight = true; } });
    }
    const n = this.shrunk.size, are = (k: number): string => (k === 1 ? 'was' : 'were'), px = (k: number): string => k.toLocaleString('en-US');
    if (n) notes.push(`${count(n, 'image')} ${are(n)} made smaller, to at most ${px(Math.max(...[...this.shrunk].map((k) => Math.max(...images[k].shown))))} pixels on the longest side${tight ? `, because all images of a model together may take ${MODEL_LIMITS.texels >> 20} MB on the graphics card` : ''}.`);
    const say: Record<string, (k: number) => string> = {
      missing: (k) => `${count(k, 'image')} ${are(k)} left out, because ${k === 1 ? 'its file was' : 'their files were'} not picked with the model: ${[...this.missing].slice(0, 6).join(', ')}${this.missing.size > 6 ? ' and more' : ''}. Pick all files together.`,
      kind: (k) => `${count(k, 'image')} ${are(k)} left out, because the studio reads PNG, JPEG and WebP and ${k === 1 ? 'it is' : 'they are'} something else.`,
      large: (k) => `${count(k, 'image')} ${are(k)} left out, because ${k === 1 ? 'it has' : 'they have'} more than ${px(MODEL_LIMITS.imageSide)} pixels on a side.`,
      damaged: (k) => `${count(k, 'image')} ${are(k)} left out, because ${k === 1 ? 'it is' : 'they are'} damaged.`,
      many: (k) => `${count(k, 'image')} ${are(k)} left out, because the images of a model may take ${MODEL_LIMITS.imageBytes >> 20} MB in its file and be ${MODEL_LIMITS.images} at most.`,
      slow: (k) => `${count(k, 'large image')} ${are(k)} left out, because making all of them smaller would take more than ${MODEL_LIMITS.shrinkMs / 1000} seconds. Save the images with at most ${px(MODEL_LIMITS.imageShown)} pixels on a side.`,
      woven: (k) => `${count(k, 'large image')} ${are(k)} left out, because the studio cannot make interlaced PNG images smaller. Save ${k === 1 ? 'it' : 'them'} again without interlacing.`,
      place: (k) => `${count(k, 'image')} ${are(k)} left out, because ${k === 1 ? 'it lies' : 'they lie'} on the surface in another way than the first image of the same material.`,
      flat: (k) => `${count(k, 'image')} ${are(k)} left out, because the shape does not say where ${k === 1 ? 'it belongs' : 'they belong'}.`,
      shadow: () => 'Shadows painted into images were left out, because the studio works out shadows itself.',
      special: (k) => `${count(k, 'image')} for bumps or special effects ${are(k)} left out.`,
    };
    for (const [why, k] of this.lost) notes.push(say[why](k.size));
    return images.map((i) => ({ type: i.type, bytes: i.bytes, width: i.shown[0], height: i.shown[1] }));
  }
}
