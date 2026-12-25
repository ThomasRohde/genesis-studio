import { describe, expect, it } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { circle, extrude, inspectMesh } from '../src/index.ts';
import { decodeModel, encodeModel, MODEL_ID, readInfo, readModel, type RawModel } from '../src/model/index.ts';
import { CUBE, cube, cubeTriangles, glb, stl, text, type Gltf } from './files.ts';

const ID = 'cube-0123456789ab';
const read = (name: string, bytes: Uint8Array, ...beside: [string, Uint8Array][]): RawModel => readModel([[name, bytes] as const, ...beside].map(([n, b]) => ({ name: n, bytes: b })));
const refused = (f: () => unknown): string => { try { f(); } catch (e) { if (e instanceof GenesisError) return e.diagnostics[0].code; throw e; } return 'nothing'; };
const volume = (m: RawModel): number => m.parts.reduce((sum, { positions: p, indices }) => { for (let i = 0; i < indices.length; i += 3) { const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3]; sum += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6; } return sum; }, 0);
const count = (m: RawModel): number => m.parts.reduce((n, p) => n + p.indices.length / 3, 0);
/** Every normal has to look the same way as its triangle. */
const outwards = (m: RawModel): boolean => m.parts.every(({ positions: p, normals: n, indices: ix }) => { for (let i = 0; i < ix.length; i += 3) { const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]); if ((u[1] * v[2] - u[2] * v[1]) * n[a] + (u[2] * v[0] - u[0] * v[2]) * n[a + 1] + (u[0] * v[1] - u[1] * v[0]) * n[a + 2] <= 0) return false; } return true; });
const withMaterial = (material: Gltf, more: Gltf = {}): RawModel => { const c = cube({ materials: [material], ...more }); (c.json['meshes'] as { primitives: Gltf[] }[])[0].primitives[0]['material'] = 0; return read('cube.glb', glb(c.json, c.bin)); };

describe('glTF', () => {
  it('stands on the ground with a longest side of 1', () => {
    const c = cube({ nodes: [{ mesh: 0, translation: [500, -30, 7], scale: [10, 20, 5] }] }), m = read('My_big-cube.glb', glb(c.json, c.bin));
    expect(m.title).toBe('My big cube');
    expect(m.size).toEqual([20, 40, 10]);
    expect(m.min).toEqual([-0.25, 0, -0.125]); expect(m.max).toEqual([0.25, 1, 0.125]);
    expect(count(m)).toBe(12); expect(volume(m)).toBeCloseTo(0.5 * 0.25, 6); expect(outwards(m)).toBe(true);
  });
  it('keeps the outside outside when an object is mirrored', () => {
    const c = cube({ nodes: [{ mesh: 0, scale: [-1, 1, 1] }] }), m = read('c.glb', glb(c.json, c.bin));
    expect(volume(m)).toBeCloseTo(1, 6); expect(outwards(m)).toBe(true);
  });
  it('turns normals of the file along with an uneven, mirrored object', () => {
    const p = [[0, 0, 0], [1, 0, 0], [0, 1, 0]].flat(), n = [[0, 0, 1], [0, 0, 1], [0, 0, 1]].flat(), bin = new Uint8Array(new Float32Array([...p, ...n]).buffer);
    const file = (node: Gltf): RawModel => read('t.glb', glb({ asset: { version: '2.0' }, nodes: [{ mesh: 0, ...node }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 } }] }], accessors: [0, 36].map((_, i) => ({ bufferView: i, componentType: 5126, count: 3, type: 'VEC3' })), bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 36 }], buffers: [{ byteLength: 72 }] }, bin));
    for (const node of [{}, { scale: [3, 1, -2] }, { rotation: [0.5, 0.5, 0.5, 0.5], scale: [-1, 4, 1] }]) expect(outwards(file(node)), JSON.stringify(node)).toBe(true);
  });
  it('follows the tree of objects and repeats a shape', () => {
    const c = cube({ scenes: [{ nodes: [0] }], nodes: [{ children: [1, 2], scale: [2, 2, 2] }, { mesh: 0 }, { mesh: 0, translation: [4, 0, 0] }] }), m = read('two.glb', glb(c.json, c.bin));
    expect(count(m)).toBe(24); expect(m.size).toEqual([12, 4, 4]);
  });
  it('reads files that lie beside it, and data inside the text, and nothing else', () => {
    const c = cube(), json = (uri: string): Uint8Array => text(JSON.stringify({ ...c.json, buffers: [{ byteLength: c.bin.length, uri }] }));
    expect(count(read('cube.gltf', json('some%20folder/Cube.BIN'), ['cube.bin', c.bin]))).toBe(12);
    expect(count(read('cube.gltf', json(`data:application/octet-stream;base64,${Buffer.from(c.bin).toString('base64')}`)))).toBe(12);
    for (const uri of ['cube.bin', 'https://example.com/cube.bin', 'file:///C:/Windows/win.ini', '../../secret.bin']) expect(refused(() => read('cube.gltf', json(uri)))).toBe('model.files');
  });
  it('takes plain material values', () => {
    const one = (m: Gltf): RawModel['parts'][number]['material'] => withMaterial(m).parts[0].material;
    expect(one({ name: 'Gold\u0000\u202e', pbrMetallicRoughness: { baseColorFactor: [1, 0.7, 0.3, 1], metallicFactor: 1, roughnessFactor: 0.2 } })).toEqual({ name: 'Gold', baseColor: [1, 0.7, 0.3], metallic: 1, roughness: 0.2 });
    expect(one({ emissiveFactor: [1, 0.5, 0], extensions: { KHR_materials_emissive_strength: { emissiveStrength: 8 } } }).emission).toEqual([8, 4, 0]);
    const glass = one({ extensions: { KHR_materials_transmission: { transmissionFactor: 1 }, KHR_materials_ior: { ior: 1.6 }, KHR_materials_volume: { thicknessFactor: 1, attenuationDistance: 2, attenuationColor: [1, 0.5, 0.25] }, KHR_materials_dispersion: { dispersion: 0.4 } } });
    expect(glass).toMatchObject({ transmission: 1, ior: 1.6, dispersion: 50, metallic: 0 }); expect(glass.thin).toBeUndefined();
    expect(glass.absorption![1]).toBeCloseTo(Math.LN2, 6); // the cube is 2 units long, and half of the green is left after 2
    expect(one({ extensions: { KHR_materials_transmission: { transmissionFactor: 1 } } }).thin).toBe(true);
  });
  it('leaves images out when the shape does not say where they belong, and says so', () => {
    const m = withMaterial({ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } }, normalTexture: { index: 2 } }, { textures: [{}, {}, {}] });
    expect(m.notes.join(' ')).toContain('3 images were left out, because the shape');
    expect(m.parts[0].material).toMatchObject({ metallic: 0, roughness: 0.6 });
  });
  it('puts equal materials into one part', () => {
    const c = cube({ materials: [{ name: 'a' }, { name: 'b' }, { name: 'c', pbrMetallicRoughness: { roughnessFactor: 0.1 } }], nodes: [{ children: [1, 2, 3] }, ...[0, 1, 2].map((i) => ({ mesh: i, translation: [i * 3, 0, 0] }))], meshes: [0, 1, 2].map((material) => ({ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material }] })) });
    expect(read('c.glb', glb(c.json, c.bin)).parts.map((p) => [p.name, p.indices.length / 3])).toEqual([['a', 24], ['c', 12]]);
  });
  it('reads strips, fans, numbers in 8 bits and points given one by one', () => {
    const bin = new Uint8Array([0, 0, 0, 0, 127, 0, 0, 0, 0, 127, 0, 0, 127, 127, 0, 0]), base = { asset: { version: '2.0' }, nodes: [{ mesh: 0 }], accessors: [{ bufferView: 0, componentType: 5120, normalized: true, count: 4, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 16, byteStride: 4 }], buffers: [{ byteLength: 16 }] };
    const strip = read('s.glb', glb({ ...base, extensionsRequired: ['KHR_mesh_quantization'], meshes: [{ primitives: [{ mode: 5, attributes: { POSITION: 0 } }] }] }, bin));
    expect(count(strip)).toBe(2); expect(strip.parts[0].normals.every((x, i) => x === (i % 3 === 2 ? 1 : 0))).toBe(true);
    const c = cube(), more = new Uint8Array(c.bin.length + 16); more.set(c.bin); more[c.bin.length] = 6; new Float32Array(more.buffer, c.bin.length + 4, 3).set([5, 1, 1]);
    const sparse = read('s.glb', glb({ ...c.json, buffers: [{ byteLength: more.length }], bufferViews: [...(c.json['bufferViews'] as object[]), { buffer: 0, byteOffset: c.bin.length, byteLength: 1 }, { buffer: 0, byteOffset: c.bin.length + 4, byteLength: 12 }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', sparse: { count: 1, indices: { bufferView: 2, componentType: 5121 }, values: { bufferView: 3 } } }, (c.json['accessors'] as object[])[1]] }, more));
    expect(sparse.size).toEqual([6, 2, 2]);
  });
  it('puts a figure into its resting pose', () => {
    const c = cube(), n = 8, bin = new Uint8Array(168 + n * 4 + n * 16); bin.set(c.bin); new Float32Array(bin.buffer, 168 + n * 4, n * 4).set(Array.from({ length: n }, () => [1, 0, 0, 0]).flat());
    const m = read('f.glb', glb({ ...c.json, nodes: [{ mesh: 0, skin: 0, translation: [99, 99, 99] }, { scale: [1, 3, 1] }], scenes: [{ nodes: [0, 1] }], skins: [{ joints: [1] }], buffers: [{ byteLength: bin.length }], bufferViews: [...(c.json['bufferViews'] as object[]), { buffer: 0, byteOffset: 168, byteLength: n * 4 }, { buffer: 0, byteOffset: 168 + n * 4, byteLength: n * 16 }], accessors: [...(c.json['accessors'] as object[]), { bufferView: 2, componentType: 5121, count: n, type: 'VEC4' }, { bufferView: 3, componentType: 5126, count: n, type: 'VEC4' }], meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 2, WEIGHTS_0: 3 }, indices: 1 }] }] }, bin));
    expect(m.size).toEqual([2, 6, 2]); expect(m.notes.join()).toContain('skeleton');
  });
});

describe('a file that is broken or means harm', () => {
  const c = cube(), acc = c.json['accessors'] as Gltf[], views = c.json['bufferViews'] as Gltf[], mesh = (n: number): Gltf[] => [{ primitives: Array.from({ length: n }, () => ({ attributes: { POSITION: 0 }, indices: 1 })) }];
  it.each<[string, string, Gltf]>([
    ['a circle of objects', 'model.damaged', { nodes: [{ children: [1] }, { children: [0], mesh: 0 }] }],
    ['an object that is not there', 'model.damaged', { scenes: [{ nodes: [7] }] }],
    ['a list beyond the data', 'model.damaged', { accessors: [{ ...acc[0], count: 9 }, acc[1]] }],
    ['an offset beyond the data', 'model.damaged', { bufferViews: [{ ...views[0], byteOffset: 4e9 }, views[1]] }],
    ['a negative offset', 'model.damaged', { bufferViews: [{ ...views[0], byteOffset: -4 }, views[1]] }],
    ['corners beyond the points', 'model.damaged', { accessors: [{ ...acc[0], count: 4 }, acc[1]] }],
    ['a huge empty list', 'model.damaged', { accessors: [{ componentType: 5126, count: 4e9, type: 'VEC3' }, acc[1]] }],
    ['numbers that are none', 'model.damaged', { nodes: [{ mesh: 0, scale: [1, 'x', 1] }] }],
    ['a size beyond numbers', 'model.damaged', { nodes: [{ mesh: 0, scale: [1e308, 1e308, 1e308] }] }],
    ['a shape repeated a million times', 'model.size', { nodes: Array.from({ length: 1001 }, (_, i) => (i ? { mesh: 0 } : { children: Array.from({ length: 1000 }, (_x, k) => k + 1) })), meshes: mesh(1000) }],
    ['flat shapes', 'model.empty', { nodes: [{ mesh: 0, scale: [0, 0, 0] }] }],
    ['nothing at all', 'model.empty', { nodes: [], scenes: [{}] }],
    ['compressed shapes', 'model.compressed', { extensionsRequired: ['KHR_draco_mesh_compression'] }],
    ['an unknown extension', 'model.extension', { extensionsRequired: ['ACME_run_this'] }],
    ['another version', 'model.version', { asset: { version: '1.0' } }],
  ])('%s', (_name, code, more) => { expect(refused(() => read('x.glb', glb({ ...c.json, ...more }, c.bin)))).toBe(code); });
  it('is refused at every length and with any byte changed, or still gives a sound model', () => {
    const good = glb(c.json, c.bin);
    for (let n = 0; n < good.length; n += 7) expect(refused(() => read('x.glb', good.slice(0, n)))).toMatch(/^model\./);
    for (let i = 0; i < good.length; i += 3) {
      const bad = good.slice(); bad[i] ^= 0x55;
      const code = refused(() => { const m = read('x.glb', bad); decodeModel(ID, encodeModel(m)); });
      expect(code === 'nothing' || code.startsWith('model.'), `byte ${i}: ${code}`).toBe(true);
    }
  });
  it('is refused in the other formats too', () => {
    expect(refused(() => read('x.stl', new Uint8Array(300)))).toMatch(/^model\./);
    expect(refused(() => read('x.stl', stl(Array.from({ length: 3 }, () => [[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]))))).toBe('model.damaged');
    const lies = stl([[[0, 0, 0], [1, 0, 0], [0, 1, 0]]]); new DataView(lies.buffer).setUint32(80, 4e9, true);
    expect(refused(() => read('x.stl', lies))).toBe('model.damaged');
    expect(refused(() => read('x.obj', text('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9')))).toBe('model.damaged');
    expect(refused(() => read('x.obj', text('v 0 0 0\nv 1 x 0\nf 1 1 1')))).toBe('model.damaged');
    expect(refused(() => read('x.obj', text('hello')))).toBe('model.empty');
    expect(refused(() => read('x.fbx', text('hello')))).toBe('model.kind');
    expect(refused(() => readModel([{ name: 'a.stl', bytes: text('') }, { name: 'b.stl', bytes: text('') }]))).toBe('model.kind');
  });
});

describe('STL and OBJ', () => {
  const corners = cubeTriangles.map((t) => t.map((i) => CUBE.points[i]));
  it('turns STL upright, and keeps edges sharp and round sides round', () => {
    const tall = corners.map((t) => t.map(([x, y, z]) => [x, y, z * 3])), m = read('part.stl', stl(tall));
    expect(m.size).toEqual([2, 6, 2]); expect(volume(m)).toBeCloseTo(1 / 9, 6); expect(m.parts[0].positions.length / 3).toBe(24);
    const words = `solid x\n${tall.map((t) => `facet normal 0 0 0\nouter loop\n${t.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid x`;
    expect(read('part.stl', text(words)).size).toEqual([2, 6, 2]);
    const round = extrude({ outer: circle(10, 48), holes: [] }, { y0: 0, y1: 10, bevel: 0, bevelSegments: 0 }), p = (i: number): number[] => Array.from(round.positions.subarray(i * 3, i * 3 + 3));
    const cylinder = read('c.stl', stl(Array.from({ length: round.indices.length / 3 }, (_, t) => [0, 1, 2].map((k) => p(round.indices[t * 3 + k])))));
    // A round side shares its normals, so it needs two corners for each point of the rim beside the two flat ends.
    expect(cylinder.parts[0].positions.length / 3).toBe(48 * 4); expect(outwards(cylinder)).toBe(true);
  });
  const points = CUBE.points.map((p) => `v ${p.join(' ')}`).join('\n'), faces = CUBE.quads.map((q) => q.map((i) => i + 1));
  it('reads OBJ with surfaces of many corners and numbers from the end', () => {
    const m = read('cube.obj', text(`# a cube\r\n${points}\r\n${faces.slice(0, 3).map((f) => `f ${f.join(' ')}`).join('\r\n')}\r\n${faces.slice(3).map((f) => `f ${f.map((i) => i - 9).join(' ')}`).join('\r\n')}`));
    expect(count(m)).toBe(12); expect(volume(m)).toBeCloseTo(1, 6); expect(outwards(m)).toBe(true);
    const hollow = read('l.obj', text('v 0 0 0\nv 2 0 0\nv 2 0 -1\nv 1 0 -1\nv 1 0 -2\nv 0 0 -2\nf 1 2 3 4 5 6')), area = hollow.parts[0].normals;
    expect(count(hollow)).toBe(4); expect(area.every((x, i) => Math.abs(x - (i % 3 === 1 ? 1 : 0)) < 1e-6)).toBe(true);
  });
  it('takes colours from the .mtl file, and says when it is missing', () => {
    const obj = text(`mtllib cube.mtl\n${points}\nusemtl red\n${faces.slice(0, 3).map((f) => `f ${f.join(' ')}`).join('\n')}\nusemtl clear\n${faces.slice(3).map((f) => `f ${f.join(' ')}`).join('\n')}`), mtl = text('newmtl red\nKd 0.5 0 0\nNs 250\nmap_Ke C:\\Users\\x\\photo.png\nnewmtl clear\nKd 1 1 1\nd 0.2');
    const m = read('cube.obj', obj, ['cube.mtl', mtl]);
    expect(m.parts.map((p) => p.name)).toEqual(['red', 'clear']);
    expect(m.parts[0].material.baseColor[0]).toBeCloseTo(0.214, 3); expect(m.parts[0].material.roughness).toBeCloseTo(0.5, 6); expect(m.parts[1].material.thin).toBe(true);
    expect(m.notes.join(' ')).toContain('1 image was left out, because its file was not picked with the model: photo.png');
    const alone = read('cube.obj', obj); expect(alone.parts).toHaveLength(1); expect(alone.notes.join(' ')).toContain('.mtl');
  });
});

describe('the file of the studio', () => {
  const c = cube(), raw = read('cube.glb', glb(c.json, c.bin)), bytes = encodeModel(raw);
  it('gives back what went in', () => {
    const m = decodeModel(ID, bytes);
    expect(m.parts[0].mesh.positions).toEqual(raw.parts[0].positions); expect(m.parts[0].mesh.indices).toEqual(raw.parts[0].indices); expect(m.parts[0].material).toEqual(raw.parts[0].material);
    expect(inspectMesh(m.parts[0].mesh).badNormals).toBe(0); expect(readInfo(bytes).info).toMatchObject({ title: 'Cube', triangles: 12, vertices: 24 });
    expect(encodeModel(read('cube.glb', glb(c.json, c.bin)))).toEqual(bytes);
  });
  it('is checked again, because it can come with a copy of the project', () => {
    for (let n = 0; n < bytes.length; n += 5) expect(refused(() => decodeModel(ID, bytes.slice(0, n)))).toMatch(/^model\./);
    const longer = new Uint8Array(bytes.length + 4); longer.set(bytes); expect(refused(() => decodeModel(ID, longer))).toBe('model.damaged');
    const wrong = bytes.slice(); new DataView(wrong.buffer).setUint32(bytes.length - 4, 24, true); expect(refused(() => decodeModel(ID, wrong))).toBe('model.damaged');
    const far = bytes.slice(); new DataView(far.buffer).setFloat32(readInfo(bytes).start, NaN, true); expect(refused(() => decodeModel(ID, far))).toBe('model.damaged');
    const shader = encodeModel({ ...raw, parts: [{ ...raw.parts[0], material: { ...raw.parts[0].material, finish: { program: { id: 'x', wgsl: 'evil' } } } }] });
    expect(JSON.stringify(decodeModel(ID, shader).parts[0].material)).not.toContain('evil');
  });
  it('has names that are safe as a file name', () => {
    for (const bad of ['', '../x-0123456789ab', 'x-0123456789AB', 'x-0123456789ab.model', 'x\\y-0123456789ab', '-0123456789ab', 'x-0123456789ab\n', '0123456789ab']) expect(MODEL_ID.test(bad), bad).toBe(false);
    expect(MODEL_ID.test(ID)).toBe(true);
  });
});
