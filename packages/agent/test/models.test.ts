import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { decodeModel } from '@genesis/geometry/model';
import { cube, glb, text } from '../../geometry/test/files.ts';
import { packFiles, unpackFiles } from '../src/model-files.ts';
import { Models } from '../src/models.ts';

const dir = mkdtempSync(join(tmpdir(), 'genesis-models-')), models = new Models(join(dir, 'models'), join(dir, 'scenes'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const c = cube(), file = { name: 'My Teapot.glb', bytes: glb(c.json, c.bin) };
const code = async (f: () => unknown): Promise<string> => { try { await f(); return 'nothing'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };

// Each import starts a process of its own, which takes seconds on a busy computer.
describe('models of the project', { timeout: 60_000 }, () => {
  it('keeps a model under a name that says what is in it', async () => {
    const a = await models.add(packFiles([file])), b = await models.add(packFiles([file]));
    expect(a.id).toMatch(/^my-teapot-[0-9a-f]{12}$/); expect([a.known, b.known, b.id]).toEqual([false, true, a.id]);
    expect(a).toMatchObject({ title: 'My Teapot', source: 'My Teapot.glb', triangles: 12, size: [2, 2, 2], scenes: [] });
    expect(readdirSync(join(dir, 'models'))).toEqual([`${a.id}.model`]);
    expect(decodeModel(a.id, new Uint8Array(models.read(a.id)!)).parts).toHaveLength(1);
    expect(models.list().models.map((m) => m.id)).toEqual([a.id]);
  });
  it('takes two files of one model, and says in words what is wrong with others', async () => {
    const parts = { name: 'cube.gltf', bytes: text(JSON.stringify({ ...c.json, buffers: [{ byteLength: c.bin.length, uri: 'cube.bin' }] })) };
    expect((await models.add(packFiles([parts, { name: 'cube.bin', bytes: c.bin }]))).triangles).toBe(12);
    expect(await code(() => models.add(packFiles([parts])))).toBe('model.files');
    expect(await code(() => models.add(packFiles([{ name: 'photo.png', bytes: text('x') }])))).toBe('model.kind');
    expect(await code(() => models.add(text('nonsense')))).toBe('model.upload');
    expect(await code(() => Models.roomFor(2 ** 30))).toBe('model.size');
  });
  it('gives nothing outside of its folder, and nothing that was changed', async () => {
    const { id } = models.list().models.find((m) => m.title === 'Cube')!, path = join(dir, 'models', `${id}.model`), good = readFileSync(path);
    writeFileSync(join(dir, 'secret-0123456789ab.model'), 'x');
    for (const bad of ['../secret-0123456789ab', '..\\secret-0123456789ab', '%2e%2e/secret-0123456789ab', '', '.', 'secret-0123456789ab']) expect(models.read(bad), bad).toBeNull();
    const bad = Buffer.from(good); bad[bad.length - 1] ^= 1; writeFileSync(path, bad);
    expect(await code(() => models.read(id))).toBe('model.damaged');
    expect(await code(() => models.remove('../secret-0123456789ab', true))).toBe('model.name');
    writeFileSync(path, 'x'); expect(models.list().broken.map((b) => b.id)).toEqual([id]);
    await models.add(packFiles([{ name: 'cube.glb', bytes: file.bytes }])); expect(models.list().models.some((m) => m.source === 'cube.glb')).toBe(true);
  });
  it('keeps a model used only by an earlier take', async () => {
    const { id } = models.list().models.find((m) => m.title === 'My Teapot')!;
    const folder = join(dir, 'scenes/saved/productions/f-0123456789abcdef');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 't-0123456789ab.json'), JSON.stringify({ nodes: [{ params: { model: id } }] }));
    const result = await code(() => models.remove(id, false));
    rmSync(join(folder, 't-0123456789ab.json'));
    if (!models.read(id)) await models.add(packFiles([file]));
    expect(result).toBe('model.in-use');
  });
  it('is moved aside and not deleted, and only when no scene shows it', async () => {
    const { id } = models.list().models.find((m) => m.title === 'My Teapot')!;
    mkdirSync(join(dir, 'scenes/saved'), { recursive: true }); writeFileSync(join(dir, 'scenes/saved/tea.scene.json'), JSON.stringify({ nodes: [{ params: { model: id } }] }));
    expect(models.list().models.find((m) => m.id === id)!.scenes).toEqual(['tea']);
    expect(await code(() => models.remove(id, false))).toBe('model.in-use');
    const { movedTo } = models.remove(id, true);
    expect(existsSync(join(dir, movedTo))).toBe(true); expect(models.read(id)).toBeNull();
    expect((await models.add(packFiles([file]))).id).toBe(id);
  });
  it('reads a body only when all of it fits', () => {
    const good = packFiles([file, { name: 'b', bytes: text('') }]);
    expect(unpackFiles(good)!.map((f) => [f.name, f.bytes.length])).toEqual([['My Teapot.glb', file.bytes.length], ['b', 0]]);
    for (const n of [0, 3, 10, good.length - 1]) expect(unpackFiles(good.slice(0, n))).toBeNull();
    const longer = new Uint8Array(good.length + 1); longer.set(good); expect(unpackFiles(longer)).toBeNull();
  });
});
