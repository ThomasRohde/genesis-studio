import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { decodeModel, encodeModel, MODEL_LIMITS, readInfo, readModel, texelBytes, type RawModel } from '../src/model/index.ts';
import { cleanImage, ImageShelf, NoImage, showable } from '../src/model/images.ts';
import { smallerPng } from '../src/model/png.ts';
import { cube, CUBE, glb, pictured, png, text, zip } from './files.ts';

const ID = 'cube-0123456789ab';
const read = (name: string, bytes: Uint8Array, ...beside: [string, Uint8Array][]): RawModel => readModel([[name, bytes] as const, ...beside].map(([n, b]) => ({ name: n, bytes: b })), zip);
const why = (b: Uint8Array): string => { try { cleanImage(b); } catch (e) { if (e instanceof NoImage) return e.message; throw e; } return 'fine'; };
const bytes = (...x: (number | string | Uint8Array)[]): Uint8Array => new Uint8Array(x.flatMap((q) => (typeof q === 'number' ? [q] : typeof q === 'string' ? [...q].map((c) => c.charCodeAt(0)) : [...q])));
const u32 = (n: number): Uint8Array => bytes(n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255), little = (n: number): Uint8Array => u32(n).reverse();
/** The sum at the end is never read here, so it may be anything. */
const chunk = (kind: string, data: Uint8Array): Uint8Array => bytes(u32(data.length), kind, data, 0, 0, 0, 0);
const SIGN = bytes(0x89, 'PNG', 13, 10, 26, 10), has = (b: Uint8Array, s: string): boolean => Buffer.from(b).includes(s);
const pngOf = (w: number, h: number, depth: number, kind: number, rows: Uint8Array, ...more: Uint8Array[]): Uint8Array => bytes(SIGN, chunk('IHDR', bytes(u32(w), u32(h), depth, kind, 0, 0, 0)), ...more, chunk('IDAT', new Uint8Array(deflateSync(rows))), chunk('IEND', bytes()));
const red = png(4, 4, () => [255, 0, 0]), base = { pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } };
const segment = (kind: number, data: Uint8Array): Uint8Array => bytes(0xff, kind, (data.length + 2) >> 8, (data.length + 2) & 255, data);
const jpeg = (w: number, h: number, kind = 0xc0): Uint8Array => bytes(0xff, 0xd8, segment(0xe0, bytes('JFIF', 0)), segment(0xe1, bytes('Exif GPS 55.7')), segment(0xfe, bytes('taken at home')), segment(0xdb, bytes(1, 2)), segment(kind, bytes(8, h >> 8, h & 255, w >> 8, w & 255, 3)), segment(0xda, bytes(1)), 5, 0xff, 0, 6, 0xff, 0xd0, 7, 0xff, 0xd9, 'a second picture with GPS');
const webp = (...chunks: [string, Uint8Array][]): Uint8Array => { const body = bytes(...chunks.map(([k, d]) => bytes(k, little(d.length), d, ...(d.length % 2 ? [0] : [])))); return bytes('RIFF', little(body.length + 4), 'WEBP', body); };
const still = bytes(0, 0, 0, 0x9d, 1, 0x2a, 20, 0, 10, 0);

describe('images from outside', () => {
  it('keep the picture and nothing else', () => {
    const noisy = bytes(red.subarray(0, 33), chunk('tEXt', bytes('Author somebody')), chunk('eXIf', bytes('GPS')), red.subarray(33), 'more GPS'), clean = cleanImage(noisy);
    expect([clean.type, clean.width, clean.height, clean.alpha]).toEqual(['image/png', 4, 4, false]); expect(clean.bytes).toEqual(red);
    const photo = cleanImage(jpeg(300, 200)); expect([photo.type, photo.width, photo.height]).toEqual(['image/jpeg', 300, 200]);
    expect(has(photo.bytes, 'GPS') || has(photo.bytes, 'home')).toBe(false); expect(has(photo.bytes, '\u0005')).toBe(true); expect(cleanImage(photo.bytes).bytes).toEqual(photo.bytes);
    const web = cleanImage(webp(['VP8X', bytes(0x2c, 0, 0, 0, 19, 0, 0, 9, 0, 0)], ['ICCP', bytes('colour')], ['VP8 ', still], ['EXIF', bytes('GPS')], ['XMP ', bytes('home')]));
    expect([web.type, web.width, web.height, web.alpha]).toEqual(['image/webp', 20, 10, false]); expect(has(web.bytes, 'GPS') || has(web.bytes, 'ICCP') || has(web.bytes, 'home')).toBe(false); expect(cleanImage(web.bytes).bytes).toEqual(web.bytes);
  });
  it('are refused when they are something else, too large or broken', () => {
    expect([why(text('GIF89a and so on, long enough')), why(text('<svg onload="x()"/>')), why(new Uint8Array(0)), why(jpeg(20, 20, 0xc9)), why(webp(['VP8X', bytes(2, 0, 0, 0, 19, 0, 0, 9, 0, 0)], ['VP8 ', still]))]).toEqual(['kind', 'kind', 'kind', 'kind', 'kind']);
    expect([why(jpeg(9000, 20)), why(pngOf(1, 60000, 8, 0, bytes(0)))]).toEqual(['large', 'large']);
    expect([why(jpeg(0, 0)), why(pngOf(4, 4, 3, 2, bytes(0))), why(webp(['VP8X', bytes(0, 0, 0, 0, 90, 0, 0, 9, 0, 0)], ['VP8 ', still]))]).toEqual(['damaged', 'damaged', 'damaged']);
    for (const good of [red, jpeg(30, 20), webp(['VP8 ', still])]) for (let n = 0; n < good.length - 25; n++) expect(['kind', 'damaged']).toContain(why(good.slice(0, n)));
  });
  it('become smaller by the mean of their light, whatever way they are written', () => {
    const half = Math.round(255 * (1.055 * 0.5 ** (1 / 2.4) - 0.055)), one = (b: Uint8Array, colour = true): number[] => {
      // The first pixel of the first row is written as it is, so what goes into the packing shows it.
      let pixel: number[] = [];
      const c = cleanImage(b), small = smallerPng(c, 1, 1, colour, { ...zip, deflate: (d) => { pixel = [...d.subarray(1)]; return zip.deflate(d); } })!;
      expect([small.width, small.height, small.alpha]).toEqual([1, 1, c.alpha]);
      return pixel;
    };
    expect(one(png(2, 2, (x) => (x ? [255, 255, 255] : [0, 0, 0])))).toEqual([half, half, half]);
    expect(one(png(2, 2, (x) => (x ? [255, 255, 255] : [0, 0, 0])), false)).toEqual([128, 128, 128]);
    expect(one(png(2, 1, (x) => (x ? [200, 0, 0, 255] : [0, 255, 0, 0])))).toEqual([200, expect.closeTo(0, -1), 0, 128]);
    expect(one(pngOf(3, 1, 1, 0, bytes(0, 0b01000000)), false)).toEqual([85, 85, 85]);
    expect(one(pngOf(2, 1, 4, 3, bytes(0, 0x01), chunk('PLTE', bytes(10, 20, 30, 10, 20, 30)), chunk('tRNS', bytes(0))))).toEqual([10, 20, 30, 128]);
    expect(one(pngOf(1, 2, 16, 2, bytes(0, 50, 1, 60, 2, 70, 3, 2, 0, 0, 0, 0, 0, 0)))).toEqual([50, 60, 70]);
    // The filters: left, above, mean and Paeth, each writing the same grey.
    for (const [kind, row] of [[1, [90, 0, 0]], [2, [0, 0, 0]], [3, [45, 0, 0]], [4, [0, 0, 0]]] as const) expect(one(pngOf(3, 2, 8, 0, bytes(0, 90, 90, 90, kind, ...row))), String(kind)).toEqual([90, 90, 90]);
    const ramp = smallerPng(cleanImage(png(300, 90, (x) => [x % 256, 7, 9])), 100, 33, false, zip)!;
    expect(ramp.width).toBe(100); expect(why(ramp.bytes)).toBe('fine');
  });
  it('cannot unfold into more than they say', () => {
    const bomb = cleanImage(pngOf(16, 16, 8, 2, new Uint8Array(50_000_000)));
    expect(() => smallerPng(bomb, 4, 4, true, zip)).toThrow(NoImage);
    expect(() => smallerPng(cleanImage(pngOf(16, 16, 8, 2, bytes(0, 1, 2))), 4, 4, true, zip)).toThrow(NoImage);
  });
});

describe('models with images', () => {
  const normal = png(4, 4, () => [128, 128, 255]), rough = png(4, 4, () => [0, 200, 100]);
  it('keep them in the file of the studio', () => {
    const raw = read('box.glb', pictured({ ...base, normalTexture: { index: 1, scale: 0.5 }, emissiveFactor: [1, 1, 1], emissiveTexture: { index: 0 }, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 }, roughnessFactor: 0.9 } }, [red, normal, rough], { samplers: [{ wrapS: 33071, wrapT: 33648, magFilter: 9728 }], textures: [{ source: 0, sampler: 0 }, { source: 1 }, { source: 2 }] }));
    expect(raw.notes).toEqual([]);
    const file = encodeModel(raw), m = decodeModel(ID, file), { material, mesh } = m.parts[0];
    expect(material).toMatchObject({ baseColor: [1, 1, 1], metallic: 1, roughness: 0.9, emission: [1, 1, 1] });
    expect(material.maps!.base).toMatchObject({ wrap: ['clamp', 'mirror'], nearest: true, image: { type: 'image/png', width: 4, height: 4 } });
    expect(material.maps!.base!.image.bytes).toEqual(red); expect(material.maps!.normal!.image.bytes).toEqual(normal); expect(material.maps!.normal!.scale).toBe(0.5); expect(material.maps!.surface!.image.bytes).toEqual(rough);
    expect(material.maps!.emission!.image).toBe(material.maps!.base!.image); expect(readInfo(file).info.images).toHaveLength(3);
    expect(mesh.uvs).toHaveLength((mesh.positions.length / 3) * 2); expect([...new Set(mesh.uvs)].sort()).toEqual([0, 1]);
  });
  it('are checked again when they are opened', () => {
    const file = encodeModel(read('box.glb', pictured(base, [red])));
    for (let n = 0; n < file.length; n += 11) expect(() => decodeModel(ID, file.slice(0, n))).toThrow(GenesisError);
    for (let i = 0; i < file.length; i++) { const bad = file.slice(); bad[i] ^= 0x55; try { decodeModel(ID, bad); } catch (e) { expect(e).toBeInstanceOf(GenesisError); } }
    const other = encodeModel({ ...read('box.glb', pictured(base, [red])), images: [{ type: 'image/png', bytes: text('<html>'), width: 4, height: 4 }] }); expect(() => decodeModel(ID, other)).toThrow('an image in it is not');
    for (const [width, height] of [[4, 1], [1, 4], [4, 2]]) expect(() => decodeModel(ID, encodeModel({ ...read('box.glb', pictured(base, [red])), images: [{ type: 'image/png', bytes: red, width, height }] }))).toThrow('an image in it is not');
    expect(decodeModel(ID, encodeModel({ ...read('box.glb', pictured(base, [red])), images: [{ type: 'image/png', bytes: red, width: 2, height: 2 }] })).parts[0].material.maps!.base!.image.width).toBe(2);
    const huge = encodeModel({ ...read('box.glb', pictured(base, [red])), images: [{ type: 'image/png', bytes: red, width: 4000, height: 4 }] }); expect(() => decodeModel(ID, huge)).toThrow(GenesisError);
  });
  it('leave a file without images as it always was', () => {
    const c = cube(), file = encodeModel(read('cube.glb', glb(c.json, c.bin))); expect(new DataView(file.buffer).getUint32(4, true)).toBe(1); expect(readInfo(file).info.images).toBeUndefined();
  });
  it('move, turn and scale them as the file says, and leave out what lies in another way', () => {
    const turned = { index: 0, extensions: { KHR_texture_transform: { offset: [0.5, 0], scale: [2, 3], rotation: Math.PI / 2 } } }, m = read('box.glb', pictured({ pbrMetallicRoughness: { baseColorTexture: turned }, normalTexture: { index: 1 } }, [red, normal]));
    const uvs = m.parts[0].uvs!; expect([Math.min(...uvs.filter((_, i) => i % 2 === 0)), Math.max(...uvs.filter((_, i) => i % 2 === 0))].map((x) => +x.toFixed(4))).toEqual([0.5, 3.5]); expect(+Math.min(...uvs.filter((_, i) => i % 2 === 1)).toFixed(4)).toBe(-2);
    expect(m.parts[0].material.maps!.normal).toBeUndefined(); expect(m.notes.join()).toContain('1 image was left out, because it lies on the surface in another way');
  });
  it('make holes only where the material asks for them', () => {
    const leaf = png(4, 4, (x) => [0, 255, 0, x < 2 ? 0 : 255]), one = (m: object, image = leaf): RawModel => read('leaf.glb', pictured({ ...base, ...m }, [image]));
    expect(one({}).parts[0].material.maps!.cutoff).toBeUndefined(); expect(one({ alphaMode: 'MASK' }).parts[0].material.maps!.cutoff).toBe(0.5); expect(one({ alphaMode: 'MASK' }, red).parts[0].material.maps!.cutoff).toBeUndefined();
    const soft = one({ alphaMode: 'BLEND' }); expect(soft.parts[0].material.maps!.cutoff).toBe(0.5); expect(soft.notes.join()).toContain('cut off at half');
  });
  it('are made smaller or left out, and that is said', () => {
    const big = png(3000, 1000, (x, y) => [x & 255, y & 255, 90]), m = read('box.glb', pictured(base, [big]));
    expect(m.images![0]).toMatchObject({ width: 2048, height: 683 }); expect(cleanImage(m.images![0].bytes)).toMatchObject({ width: 2048, height: 683 });
    expect(m.notes.join()).toContain('1 image was made smaller, to at most 2,048 pixels');
    const lost = read('box.glb', pictured({ ...base, normalTexture: { index: 1 }, occlusionTexture: { index: 0 } }, [text('GIF89a'), red.slice(0, 60)]));
    expect(lost.parts[0].material.maps).toBeUndefined(); expect(lost.parts[0].uvs).toBeUndefined(); expect(lost.parts[0].material.baseColor[0]).toBe(0.6);
    expect(lost.notes.join(' ')).toContain('something else'); expect(lost.notes.join(' ')).toContain('damaged'); expect(lost.notes.join(' ')).toContain('Shadows painted');
  }, 30_000);
  it('are shown in their own proportions, and never in one huge step', () => {
    // Every size that the reader itself gives to an image.
    for (const [w, h] of [[8192, 8192], [3000, 1000], [8191, 3], [1, 700], [5000, 4999], [777, 8000]]) for (let side = 2048; side >= Math.max(1, Math.max(w, h) / 64); side /= 2) { const k = Math.min(1, side / Math.max(w, h)); expect(showable(w, h, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), `${w} ${h} ${side}`).toBe(true); }
    expect([showable(8192, 8192, 1, 1), showable(8192, 8192, 128, 128), showable(8192, 8192, 2048, 1), showable(8192, 4096, 1024, 1024), showable(64, 64, 128, 128)]).toEqual([false, true, false, false, false]);
  });
  it('get a minute for becoming smaller, and what is left then is named', () => {
    let clock = 0; const shelf = new ImageShelf({ ...zip, inflate: (b, most) => { clock += 40_000; return zip.inflate(b, most); } }, () => clock), notes: string[] = [];
    const wide = png(2100, 1, () => [1, 2, 3]);
    expect([0, 1, 2, 3].map((k) => shelf.take(`${k}`, true, () => wide))).toEqual([0, 1, null, null]); expect(shelf.take('small', true, () => red)).toBe(2);
    shelf.finish(notes); expect(notes.join()).toContain('2 large images were left out, because making all of them smaller would take more than 60 seconds');
    const woven = pngOf(2100, 1, 8, 2, bytes(0)); woven[28] = 1; expect(shelf.take('woven', true, () => woven)).toBeNull();
  });
  it('fit on the graphics card together', () => {
    // Photos keep their bytes, so twenty large ones cost no time here.
    const photos = Array.from({ length: 20 }, (_, i) => bytes(jpeg(4096, 4096).subarray(0, -30), i, 0xff, 0xd9)), c = JSON.parse(new TextDecoder().decode(pictured(base, []).subarray(20, 20 + new DataView(pictured(base, []).buffer).getUint32(12, true)))) as { meshes: { primitives: object[] }[] };
    const file = pictured(base, photos, { materials: photos.map((_, index) => ({ pbrMetallicRoughness: { baseColorTexture: { index } } })), meshes: [{ primitives: photos.map((_, material) => ({ ...c.meshes[0].primitives[0], material })) }] }), m = read('many.glb', file);
    expect(m.images).toHaveLength(20); expect(m.images!.reduce((n, i) => n + texelBytes(i.width, i.height), 0)).toBeLessThanOrEqual(MODEL_LIMITS.texels);
    expect(new Set(m.images!.map((i) => i.width))).toEqual(new Set([1024, 2048])); expect(m.notes.join()).toContain('256 MB on the graphics card');
  });
  it('come from files that were picked together, and from nowhere else', () => {
    const file = (uri: string): Uint8Array => { const c = pictured(base, [red]), n = new DataView(c.buffer).getUint32(12, true), json = JSON.parse(new TextDecoder().decode(c.subarray(20, 20 + n))) as { images: object[] }; json.images = [{ uri }]; return glb(json as never, c.subarray(28 + n)); };
    expect(read('box.glb', file('tex/Red%20wood.PNG'), ['red wood.png', red]).images).toHaveLength(1);
    for (const uri of ['red.png', 'https://example.com/red.png', 'file:///C:/red.png']) { const m = read('box.glb', file(uri)); expect(m.images).toBeUndefined(); expect(m.notes.join()).toContain('not picked with the model: red.png'); }
    expect(read('box.glb', file(`data:image/png;base64,${Buffer.from(red).toString('base64')}`)).images).toHaveLength(1);
  });
  it('work in OBJ, where v counts upwards', () => {
    const points = CUBE.points.map((p) => `v ${p.join(' ')}`).join('\n'), obj = text(`${points}\nvt 0 0\nvt 1 0\nvt 1 0.25\nusemtl wood\n${CUBE.quads.map((q) => `f ${q.slice(0, 3).map((i, k) => `${i + 1}/${k + 1}`).join(' ')}`).join('\n')}`);
    const m = read('crate.obj', obj, ['crate.mtl', text('newmtl wood\nKd 0 0 0\nmap_Kd -s 2 2 1 -clamp on C:\\my things\\Old wood.png\nmap_Bump -bm 0.4 bump.png\nnewmtl other\nmap_Kd nobody.png')], ['old wood.png', red]);
    expect(m.parts[0].material.maps).toEqual({ base: { image: 0, wrap: ['clamp', 'clamp'] } }); expect(m.parts[0].material.baseColor).toEqual([1, 1, 1]);
    expect([...new Set(m.parts[0].uvs)].sort()).toEqual([0, 0.5, 1, 2]); expect(m.notes).toEqual(['1 image for bumps or special effects was left out.']);
    expect(read('crate.obj', text(`${points}\nusemtl wood\nf 1/9 2/9 3/9`), ['crate.mtl', text('newmtl wood\nmap_Kd a.png')], ['a.png', red]).notes.join()).toContain('does not say where it belongs');
  });
});
