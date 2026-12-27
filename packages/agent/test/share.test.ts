import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { encodeModel, type RawModel } from '@genesis/geometry/model';
import { createLibrary } from '@genesis/library';
import { GenesisError, toDiagnostics, type SceneDocument } from '@genesis/sdk';
import { knownPart } from '../../../apps/studio/src/known.ts';
import { findScene } from '../../../apps/studio/src/scenes.ts';
import { sandbox } from '../../../tools/lab.ts';
import { packFiles, unpackFiles, type NamedBytes } from '../src/model-files.ts';
import { Share, type Offer, type Studio, type Taken, type Window } from '../src/share.ts';
import { readCode } from '../src/code-apart.ts';
import { generatorsIn, outside } from '../src/code-read.ts';

const MADE = 'packages/library/src/made', utf8 = new TextEncoder(), library = createLibrary();
const guide = readFileSync('docs/writing-generators.md', 'utf8'), DROP = /```ts\n(import \{ defineGenerator[\s\S]*?)```/.exec(guide)![1];
const plain = findScene('calibration');
/** The calibration scene with a drop that only the code of the package can make. */
const withDrop: SceneDocument = { ...plain, name: 'gift', title: 'A gift', nodes: [...plain.nodes, { id: 'drop', generator: 'made.rippled-drop', label: 'The drop' }], output: [...plain.output, { node: 'drop', output: 'scene' }], tracks: [...(plain.tracks ?? []), { node: 'drop', param: 'radius', keys: [{ t: 0, value: 30 }] }] };
const bytesOf = (x: unknown): Uint8Array => utf8.encode(typeof x === 'string' ? x : JSON.stringify(x));
const pack = (scene: unknown, ...more: [string, string | Uint8Array][]): Uint8Array<ArrayBuffer> => packFiles([{ name: 'genesis-project-1.json', bytes: bytesOf(scene) }, ...more.map(([name, x]): NamedBytes => ({ name, bytes: typeof x === 'string' ? utf8.encode(x) : x }))]);
const codeOf = async (f: () => unknown): Promise<string> => { try { await f(); return 'accepted'; } catch (e) { return e instanceof GenesisError ? e.diagnostics[0].code : String(e); } };

/** A studio in memory. */
function studio(files: Record<string, string> = {}, models: Record<string, Uint8Array> = {}, scenes: Record<string, SceneDocument> = {}) {
  const s: Studio = {
    made: MADE, text: (p) => files[p] ?? null, generators: () => [...library.list().map((g) => ({ id: g.id, path: 'packages/library/src/index.ts' })), ...Object.entries(files).flatMap(([path, t]) => generatorsIn(t).map(({ id }) => ({ id, path })))], read: async (all) => all.map((f) => ({ generators: generatorsIn(f.text), notes: outside(f.path, f.text) })),
    model: (id) => models[id] ?? null, addModel: (id, b) => { models[id] = b; return () => { delete models[id]; }; }, scene: (n) => scenes[n], save: (wanted, d) => { const name = scenes[wanted] ? `${wanted}-2` : wanted; scenes[name] = d; return name; },
  };
  const known: Window['known'] = async (d, except) => {
    const made = Object.values(files).flatMap((t) => generatorsIn(t).map((g) => g.id)), stands = library.list().find((g) => g.outputs['scene'] && Object.values(g.inputs).every((i) => i.optional || i.many))!;
    // The drop itself cannot run here, so another generator lends it its ports.
    return knownPart(d, { resolve: (id: string, at?: string) => (made.includes(id) ? { ...stands, id, params: { radius: { kind: 'float', default: 30 } } } : library.resolve(id, at)) } as never, except);
  };
  const w: Window = { known, write: async (path, text) => { files[path] = text; return { path, hash: text }; }, takeBack: (path, hash) => { if (files[path] !== hash) throw new Error('changed'); delete files[path]; } };
  return { share: new Share(s), w, files, models, scenes };
}
const raw: RawModel = { title: 'Stone', source: 'stone.obj', size: [1, 1, 1], min: [0, 0, 0], max: [1, 1, 1], notes: [], parts: [{ name: 'a', material: { name: 'a', baseColor: [1, 1, 1], metallic: 0, roughness: 0.5 }, positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]) }] } as unknown as RawModel;
const stone = encodeModel(raw), STONE = `stone-${createHash('sha256').update(stone).digest('hex').slice(0, 12)}`;

describe('a project from somebody else', () => {
  it('shows its code and writes nothing before the answer', async () => {
    const { share, w, files, scenes } = studio(), body = pack(withDrop, ['code/rippled-drop.ts', DROP]), o = await share.offer(body, w);
    expect(o).toMatchObject({ id: createHash('sha256').update(body).digest('hex'), title: 'A gift', models: 0, without: ['The drop'], opens: true });
    expect(o.code).toEqual([{ path: `${MADE}/rippled-drop.ts`, text: DROP, generators: [{ id: 'made.rippled-drop', title: 'Rippled drop' }], notes: [] }]);
    expect([files, scenes]).toEqual([{}, {}]);
  });
  it('opens without the code, and says what is missing', async () => {
    const { share, w, files, scenes } = studio(), { id } = await share.offer(pack(withDrop, ['code/rippled-drop.ts', DROP]), w);
    expect(await share.accept(id, false, w)).toEqual({ name: 'gift', title: 'A gift', left: ['The drop'] });
    expect(files).toEqual({});
    expect(scenes['gift'].nodes.map((n) => n.id)).toEqual(plain.nodes.map((n) => n.id));
    expect(await codeOf(() => share.accept(id, true, w))).toBe('share.gone');
  });
  it('takes exactly the bytes that it showed, once', async () => {
    const { share, w, files, scenes } = studio(), body = pack(withDrop, ['code/rippled-drop.ts', DROP]), { id } = await share.offer(body, w);
    body.fill(32);
    expect(await share.accept(id, true, w)).toEqual({ name: 'gift', title: 'A gift', left: [] });
    expect(files).toEqual({ [`${MADE}/rippled-drop.ts`]: DROP }); expect(scenes['gift'].nodes.at(-1)!.id).toBe('drop');
    expect(await codeOf(() => share.accept(id, true, w))).toBe('share.gone');
  });
  it('forgets a refused one, an old one, and the oldest of too many', async () => {
    let now = 0; const s = studio(), share = new Share((s.share as unknown as { studio: Studio }).studio, () => now), offer = (n: number) => share.offer(pack({ ...plain, title: `Number ${n}` }), s.w);
    const a = await offer(1); share.refuse(a.id); share.refuse(a.id); expect(await codeOf(() => share.accept(a.id, false, s.w))).toBe('share.gone');
    const b = await offer(2); now += 31 * 60_000; expect(await codeOf(() => share.accept(b.id, false, s.w))).toBe('share.gone');
    const c = await offer(3); for (let i = 4; i < 8; i++) await offer(i); expect(await codeOf(() => share.accept(c.id, false, s.w))).toBe('share.gone');
    expect(s.scenes).toEqual({});
  });
  it('replaces nothing, and takes back what it wrote when a part fails', async () => {
    const other = studio({ [`${MADE}/rippled-drop.ts`]: '// mine' }), a = await other.share.offer(pack(withDrop, ['code/rippled-drop.ts', DROP]), other.w);
    expect(await codeOf(() => other.share.accept(a.id, true, other.w))).toBe('share.clash'); expect(other.files[`${MADE}/rippled-drop.ts`]).toBe('// mine');
    const twin = studio({ [`${MADE}/mine.ts`]: DROP }), b = await twin.share.offer(pack(withDrop, ['code/rippled-drop.ts', DROP]), twin.w);
    expect(await codeOf(() => twin.share.accept(b.id, true, twin.w))).toBe('share.clash');
    // Its own part of that name would show something else, so it does not take the place.
    expect(b.without).toEqual(['The drop']); expect((await twin.share.accept(b.id, false, twin.w)).left).toEqual(['The drop']);
    const s = studio(), c = await s.share.offer(pack(withDrop, ['code/rippled-drop.ts', `import { half } from './half.ts';\n${DROP}`], ['code/half.ts', 'export const half = 0.5;\n']), s.w), order: string[] = [];
    const breaks: Window = { ...s.w, write: async (path, text) => { order.push(path); if (order.length === 2) throw new GenesisError({ severity: 'error', code: 'source.trial', message: 'no' }); return s.w.write(path, text); } };
    expect(await codeOf(() => s.share.accept(c.id, true, breaks))).toBe('source.trial');
    expect(order).toEqual([`${MADE}/half.ts`, `${MADE}/rippled-drop.ts`]); expect([s.files, s.scenes]).toEqual([{}, {}]);
    // The person may still say no to the code.
    expect((await s.share.accept(c.id, false, s.w)).left).toEqual(['The drop']);
  });
  it('asks nothing about code that the studio has already', async () => {
    const { share, w } = studio({ [`${MADE}/rippled-drop.ts`]: DROP }), o = await share.offer(pack(withDrop, ['code/rippled-drop.ts', DROP]), w);
    expect([o.code, o.without]).toEqual([[], []]); expect((await share.accept(o.id, false, w)).left).toEqual([]);
  });
  it('says so when nothing can be shown without the code', async () => {
    const { share, w } = studio(), only = { ...withDrop, output: [{ node: 'drop', output: 'scene' }] }, o = await share.offer(pack(only, ['code/rippled-drop.ts', DROP]), w);
    expect(o.opens).toBe(false); expect(await codeOf(() => share.accept(o.id, false, w))).toBe('share.empty');
  });
  it('refuses what is no project, or hides something', async () => {
    const { share, w } = studio(), said = (body: Uint8Array) => codeOf(() => share.offer(body, w)), changed = stone.slice(); changed[changed.length - 1] ^= 1;
    for (const body of [new Uint8Array(0), utf8.encode('PK\u0003\u0004 something else'), pack('no json'), pack({ ...plain, nodes: 'x' }), pack({ ...plain, genesis: 2 }), pack(plain).subarray(0, 900), packFiles([{ name: 'code/a.ts', bytes: utf8.encode(DROP) }]),
      ...['../a.ts', 'code/../../host.ts', 'code/A.ts', 'code/index.ts', 'code/a.js', 'code/a.scene.ts', 'code\\a.ts', '/code/a.ts', 'scenes/a.scene.ts', 'package.json', 'code/con/a.ts', 'code/con.ts', 'code/lpt1.ts', 'code/C:a.ts', 'C:/a.ts'].map((name) => pack(plain, [name, DROP])),
      pack(plain, ['code/a.ts', DROP], ['code/a.ts', DROP]), pack(plain, ['code/a.ts', new Uint8Array([0xff, 0xfe, 0x41])]), pack(plain, [`models/${STONE}.model`, changed]), pack(plain, ['models/stone-000000000000.model', stone])]) expect(await said(body)).toBe('share.file');
    for (const sign of ['\u202e', '\u200b', '\u2028', '\ufeff', '\u0000', '\u{e0041}']) expect(await said(pack(plain, ['code/a.ts', `// a${sign}b\n${DROP}`]))).toBe('share.hidden');
    expect(await said(pack(plain, ['code/a.ts', `${DROP}// ${'x'.repeat(520 << 10)}`]))).toBe('share.size');
    expect(await codeOf(() => { Share.roomFor(Share.LIMIT + 1); })).toBe('share.size');
  });
  it('says what in the code leads out of a picture', async () => {
    const { share, w } = studio(), o = await share.offer(pack(plain, ['code/a.ts', `${DROP}\nvoid fetch('/genesis/rpc');\n`]), w);
    expect(o.code[0].notes).toEqual([expect.stringMatching(/^line \d+: "fetch" has no place in the code of a picture$/)]);
    expect(await codeOf(() => share.accept(o.id, true, w))).toBe('share.outside');
    const t = await share.offer(pack({ ...plain, title: 'Good\nPress \u202e"Run"', nodes: plain.nodes.map((n) => ({ ...n, label: 'a\u200bb' })) }), w); expect(t.title).toBe('Good Press "Run"');
  });
  it('packs a project with its models and only the code that it uses', async () => {
    const scene = { ...withDrop, nodes: [...withDrop.nodes, { id: 'stone', generator: 'model.imported', params: { model: STONE } }], output: [...withDrop.output, { node: 'stone', output: 'scene' }] };
    const s = studio({ [`${MADE}/rippled-drop.ts`]: `import { half } from './half.ts';\n${DROP}`, [`${MADE}/half.ts`]: 'export const half = 0.5;\n', [`${MADE}/secret.ts`]: DROP.replaceAll('made.rippled-drop', 'made.secret') }, { [STONE]: stone }, { gift: scene });
    const body = s.share.pack('gift');
    expect(unpackFiles(body)!.map((f) => f.name)).toEqual(['genesis-project-1.json', `models/${STONE}.model`, 'code/rippled-drop.ts', 'code/half.ts']);
    const there = studio(), o = await there.share.offer(body, there.w);
    expect(o.models).toBe(1); await there.share.accept(o.id, true, there.w);
    expect(there.models[STONE]).toEqual(stone); expect(there.scenes['gift']).toEqual(scene);
  });
});

/** What a hostile file can do before the person has answered. Each of these once stopped the host or the window. */
describe('a file that wants to do harm by its size or shape', () => {
  const K = 1024, quick = async (ms: number, f: () => unknown): Promise<unknown> => { const t = performance.now(), r = await f(); expect(performance.now() - t).toBeLessThan(ms); return r; };
  const needy = library.list().map((g) => library.resolve(g.id)).find((g) => { const all = Object.values(g.inputs); return all.length === 1 && !all[0].optional && !all[0].many; })!, port = Object.keys(needy.inputs)[0], out = Object.keys(needy.outputs)[0];
  const chain = (n: number): SceneDocument => ({ ...plain, nodes: [...plain.nodes, { id: 'n0', generator: 'nobody.has-this' }, ...Array.from({ length: n }, (_, i) => ({ id: `n${i + 1}`, generator: needy.id, inputs: { [port]: { node: `n${i}`, output: out } } }))] });

  it.each([['brackets', '['.repeat(200 * K) + ']'.repeat(200 * K)], ['signs', `const a = ${'!'.repeat(400 * K)}1;`], ['functions', `const a = ${'a=>'.repeat(130 * K)}1;`]])('nested %s end only the process that reads them', async (_, text) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await codeOf(() => readCode([{ path: `${MADE}/a.ts`, text }]))).toBe('source.unreadable'); log.mockRestore();
    expect(await readCode([{ path: `${MADE}/a.ts`, text: `${DROP}\nvoid fetch('x');` }])).toEqual([{ generators: [{ id: 'made.rippled-drop', title: 'Rippled drop' }], notes: [expect.objectContaining({ code: 'source.outside-name', path: `${MADE}/a.ts:33:6` })] }]);
  });
  it('a reader that takes too long is stopped', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await codeOf(() => readCode([{ path: 'a.ts', text: DROP }], 1))).toBe('source.unreadable'); log.mockRestore();
  });
  it('searches a large text in a short time', async () => {
    await quick(1000, () => { expect(generatorsIn('\n'.repeat(512 * K - 1))).toEqual([]); expect(generatorsIn(`${' '.repeat(80)}\n`.repeat(6 * K))).toEqual([]); });
    await quick(1000, () => { expect(generatorsIn(Array.from({ length: 24_000 }, (_, i) => `id: 'a.b${i.toString(36)}'`).join('\n'))).toHaveLength(200); });
    const found = (await quick(8000, () => outside('p.ts', 'open;\n'.repeat(80_000)))) as { path: string }[];
    expect(found).toHaveLength(20); expect(found[19].path).toBe('p.ts:20:1');
  });
  it('takes a long chain of parts off in one walk', async () => {
    const r = (await quick(3000, () => knownPart(chain(4900), library))) as ReturnType<typeof knownPart>;
    expect(r.left).toHaveLength(4901); expect(r.document!.nodes.map((n) => n.id)).toEqual(plain.nodes.map((n) => n.id));
  });
  it('never turns in a circle over a part without its input or with an odd name', () => {
    for (const id of ['a.b', '', 'a']) expect(() => knownPart({ ...plain, nodes: [...plain.nodes, { id, generator: needy.id }] }, library)).toThrow(GenesisError);
    const round = { ...plain, nodes: [...plain.nodes, ...['a', 'b'].map((id) => ({ id, generator: needy.id, inputs: { [port]: { node: id === 'a' ? 'b' : 'a', output: out } } }))] };
    try { knownPart(round, library); } catch (e) { expect(e).toBeInstanceOf(GenesisError); }
  });
  it('refuses odd or double names, open connections and deep values before the window sees them', async () => {
    const { share, w } = studio(), said = (scene: unknown) => codeOf(() => share.offer(pack(scene), w)), more = (...nodes: unknown[]): unknown => ({ ...plain, nodes: [...plain.nodes, ...nodes] }), first = plain.nodes[0];
    for (const scene of [more({ id: 'a.b', generator: 'x.y' }), more({ id: '', generator: 'x.y' }), more(first), { ...plain, output: [{ node: 'nobody', output: 'scene' }] }, more({ id: 'a', generator: 'x.y', inputs: { in: { node: 'nobody', output: 'scene' } } }), more({ id: 'a', generator: 'x.y', params: { p: { a: 1 } } })]) expect(await said(scene)).toBe('share.file');
    const deep = `${'['.repeat(100_000)}${']'.repeat(100_000)}`, text = JSON.stringify({ ...plain, odd: 'HERE' }).replace('"HERE"', deep);
    expect(await said(text)).toBe('share.file');
  });
  it('names a file that could not be taken back, and takes models back', async () => {
    const s = studio(), scene = { ...withDrop, nodes: [...withDrop.nodes, { id: 'stone', generator: 'model.imported', params: { model: STONE } }] }, o = await s.share.offer(pack(scene, [`models/${STONE}.model`, stone], ['code/rippled-drop.ts', DROP]), s.w);
    (s.share as unknown as { studio: { save: () => string } }).studio.save = () => { throw new Error('the disk is full'); };
    const e = (await s.share.accept(o.id, true, { ...s.w, takeBack: () => { throw new Error('changed'); } }).catch((x: unknown) => x)) as GenesisError;
    expect(e.diagnostics.at(-1)).toMatchObject({ code: 'share.stays', message: expect.stringContaining('rippled-drop.ts') }); expect(s.models).toEqual({});
  });
});

/** A real host in a disposable copy of the project, with a page that this test plays. */
describe('the host and a project from somebody else', () => {
  let box: ReturnType<typeof sandbox>, host: ChildProcess, at: { port: number; token: string }, ticket = '', log = '', ws: WebSocket;
  const send = (body: Uint8Array<ArrayBuffer>, more: Record<string, string> = { 'x-genesis-window': ticket }): Promise<any> => fetch(`http://127.0.0.1:${at.port}/genesis/projects`, { method: 'POST', headers: { authorization: `Bearer ${at.token}`, ...more }, body }).then((r) => r.json());
  const call = (method: string, params: object, more: Record<string, string> = { 'x-genesis-window': ticket }): Promise<any> => fetch(`http://127.0.0.1:${at.port}/genesis/rpc`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${at.token}`, ...more }, body: JSON.stringify({ method, params }) }).then((r) => r.json());
  beforeAll(async () => {
    box = sandbox();
    const file = join(box.dir, '.genesis/share-test/host.json');
    host = spawn(process.execPath, ['packages/agent/src/host.ts'], { cwd: box.dir, windowsHide: true, env: { ...process.env, GENESIS_HOST: 'share-test', GENESIS_CHROME: process.execPath, GENESIS_FROZEN: '', GENESIS_PORT: '' } });
    for (const s of [host.stdout!, host.stderr!]) s.on('data', (d: Buffer) => { log += String(d); });
    for (let i = 0; i < 240 && !existsSync(file); i++) await new Promise((r) => setTimeout(r, 250));
    if (!existsSync(file)) throw new Error(`the host did not start: ${log.slice(-600)}`);
    at = JSON.parse(readFileSync(file, 'utf8')) as typeof at;
    ws = new WebSocket(`ws://127.0.0.1:${at.port}/genesis/bridge?role=studio&token=${at.token}`, { origin: `http://127.0.0.1:${at.port}` });
    await new Promise<void>((done, no) => {
      ws.on('error', no); ws.on('open', () => { ws.send(JSON.stringify({ ready: {} })); });
      ws.on('message', (m) => {
        const x = JSON.parse(String(m)) as { event?: string; data: string; id: string; method: string; params: { document: SceneDocument; except: string[] } };
        if (x.event === 'ticket') { ticket = x.data; done(); }
        if (x.event) return;
        try { ws.send(JSON.stringify({ id: x.id, reply: { ok: true, result: x.method === 'page.known' ? knownPart(x.params.document, library, x.params.except) : {} } })); } catch (e) { ws.send(JSON.stringify({ id: x.id, reply: { ok: false, diagnostics: toDiagnostics(e) } })); }
      });
    });
  });
  afterAll(async () => { ws?.close(); host?.kill(); await new Promise((r) => setTimeout(r, 500)); box?.remove(); });

  it('listens only to the person at the window', async () => {
    const body = pack(withDrop, ['code/rippled-drop.ts', DROP]);
    expect((await send(body, {})).diagnostics[0].code).toBe('command.person');
    expect((await send(body, { 'x-genesis-agent': 'codex-1' })).diagnostics[0].code).toBe('command.person');
    const o = (await send(body)).result as Offer;
    for (const who of [{}, { 'x-genesis-agent': 'codex-1' }] as Record<string, string>[]) for (const [method, params] of [['project.accept', { id: o.id, code: true }], ['project.refuse', { id: o.id }]] as const) expect((await call(method, params, who)).diagnostics[0].code).toBe('command.person');
    expect(await fetch(`http://127.0.0.1:${at.port}/genesis/projects`, { method: 'POST', body }).then((r) => r.status)).toBe(401);
    expect(await fetch(`http://127.0.0.1:${at.port}/genesis/projects/gift`, { headers: { authorization: `Bearer ${at.token}`, 'x-genesis-agent': 'codex-1' } }).then(async (r) => ((await r.json()) as any).diagnostics[0].code)).toBe('command.person');
    const page = (more: Record<string, string>, body: object): Promise<any> => fetch(`http://127.0.0.1:${at.port}/genesis/web`, { method: 'POST', headers: { authorization: `Bearer ${at.token}`, ...more }, body: JSON.stringify(body) }).then((r) => r.json());
    const wanted = { scene: plain, start: 1, still: 'data:image/png;base64,iVBORw0KGgo=' };
    expect((await page({ 'x-genesis-agent': 'codex-1' }, wanted)).diagnostics[0].code).toBe('command.person');
    expect((await page({ 'x-genesis-window': ticket }, { ...wanted, still: 'https://example.com' })).ok).toBe(false);
    expect(await page({ 'x-genesis-window': ticket }, wanted)).toMatchObject({ ok: true, result: { sound: false, code: [], models: [] } });
    expect((await call('project.refuse', { id: o.id })).ok).toBe(true);
  });
  it('writes no code before the yes, and saves the rest under a free name', async () => {
    const made = (): string[] => readdirSync(join(box.dir, MADE)), before = made(), saved = join(box.dir, 'scenes/saved');
    mkdirSync(saved, { recursive: true }); writeFileSync(join(saved, 'gift.scene.json'), JSON.stringify(plain));
    const o = (await send(pack(withDrop, ['code/rippled-drop.ts', DROP]))).result as Offer;
    expect(o.code.map((c) => c.path)).toEqual([`${MADE}/rippled-drop.ts`]); expect(made()).toEqual(before);
    expect((await call('project.accept', { id: o.id, code: false })).result as Taken).toEqual({ name: 'gift-2', title: 'A gift', left: ['The drop'] });
    expect(made()).toEqual(before); expect(JSON.parse(readFileSync(join(saved, 'gift.scene.json'), 'utf8')).title).toBe(plain.title);
    const file = new Uint8Array((await fetch(`http://127.0.0.1:${at.port}/genesis/projects/gift-2`, { headers: { authorization: `Bearer ${at.token}`, 'x-genesis-window': ticket } }).then((r) => r.arrayBuffer())) as ArrayBuffer);
    expect(unpackFiles(file)!.map((f) => f.name)).toEqual(['genesis-project-1.json']);
  });
});
it('recognizes the same generator in compact code and with double quotes', () => {
  const id = 'made.brass', title = 'Polished brass';
  for (const text of ['const g = { id: "made.brass", title: "Polished brass" };', "  id : 'made.brass', title: 'Polished brass'", "defineGenerator({id:'made.brass',title:'Polished brass'})"])
    expect(generatorsIn(text)).toEqual([{ id, title }]);
});
