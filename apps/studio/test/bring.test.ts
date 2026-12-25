import { afterEach, expect, it, vi } from 'vitest';
import { GenesisError } from '@genesis/sdk';
import { packFiles } from '@genesis/agent/model-files';
import { encodeModel } from '@genesis/geometry/model';
import { BringDesk, contentsOf, type Offer } from '../src/ui/bring-desk.ts';
import { inSight, isProjectFile, listed, shortName, sizeOf } from '../src/ui/bring-text.ts';
import type { Session } from '../src/ui/session.ts';

afterEach(() => vi.useRealTimers());
const FILE = { name: 'drops.genesis', size: 2000 } as File;
const offer = (code: boolean): Offer => ({ id: 'p1', title: 'Glass drops', models: 0, code: code ? [{ path: 'packages/library/src/made/drops.ts', text: 'export {}', generators: [{ id: 'made.drops', title: 'Ring of drops' }], notes: [] }] : [], without: code ? ['Ring of drops'] : [], opens: true });
/** A window with a host that answers as agreed, and a list of all that the host was asked. */
function studio(o: Offer, answer: () => unknown = () => ({ name: 'glass-drops', title: 'Glass drops', left: [] }), loads = true): { d: BringDesk; asked: unknown[]; told: string[]; opened: string[]; known: Set<string> } {
  const asked: unknown[] = [], told: string[] = [], opened: string[] = [], known = new Set<string>();
  const s = {
    bytes: async () => new Response(JSON.stringify({ ok: true, result: o })), tell: (n: { text: string }) => { told.push(n.text); }, open: async (name: string) => { opened.push(name); return true; }, problems: [], views: { show: () => undefined },
    call: async (method: string, params: object) => { asked.push([method, params]); if (method === 'project.refuse') return {}; if (loads) for (const c of o.code) for (const g of c.generators) known.add(g.id); return answer(); },
    engine: { registry: { resolve: (id: string) => { if (!known.has(id)) throw new Error(id); return {}; } } },
  };
  return { d: new BringDesk(s as unknown as Session), asked, told, opened, known };
}

it('opens a project without code at once, and never asks for code', async () => {
  const { d, asked, opened, told } = studio(offer(false)); await d.bringIn([FILE]);
  expect(asked).toEqual([['project.accept', { id: 'p1', code: false }]]); await vi.waitFor(() => expect(told).toEqual(['Glass drops is in your projects.'])); expect(opened).toEqual(['glass-drops']); expect(d.offer).toBeNull();
});
it('does nothing with foreign code before an answer, and closing the question is a no', async () => {
  const { d, asked, opened } = studio(offer(true)); await d.bringIn([FILE]);
  expect([d.offer?.id, asked, opened]).toEqual(['p1', [], []]);
  d.refuse(); expect([d.offer, asked, opened]).toEqual([null, [['project.refuse', { id: 'p1' }]], []]);
  await d.accept(true); expect(asked).toHaveLength(1);
});
it('names the parts that are missing without the code', async () => {
  const { d, told } = studio(offer(true), () => ({ name: 'glass-drops', title: 'Glass drops', left: ['Ring of drops', 'Stand'] })); await d.bringIn([FILE]); await d.accept(false);
  await vi.waitFor(() => expect(told).toEqual(['Glass drops is open without its code. These parts are missing: Ring of drops and Stand.']));
});
it('waits for the code to load, and says so when it does not', async () => {
  vi.useFakeTimers();
  const { d, opened, told, known } = studio(offer(true)); await d.bringIn([FILE]);
  const done = d.accept(true); await vi.advanceTimersByTimeAsync(500); await done; expect(opened).toEqual(['glass-drops']);
  const bad = studio(offer(true), undefined, false); await bad.d.bringIn([FILE]); const wait = bad.d.accept(true); await vi.advanceTimersByTimeAsync(30_000); await wait;
  expect(bad.opened).toEqual([]); expect(bad.told[0]).toContain('its code did not load: made.drops'); expect([told.length, known.size]).toEqual([1, 1]);
});
it('keeps the question open after an error, and asks about unsaved changes first', async () => {
  let fail = true;
  const { d, opened } = studio(offer(true), () => { if (fail) throw new GenesisError({ severity: 'error', code: 'x', message: 'the disk is full' }); return { name: 'glass-drops', title: 'Glass drops', left: [] }; });
  await d.bringIn([FILE]); await d.accept(false); expect([d.error, d.offer?.id, d.busy]).toEqual(['The disk is full.', 'p1', null]);
  fail = false; let then: (() => void) | null = null; d.leave = (go) => { then = go; }; await d.accept(false); expect(opened).toEqual([]); then!(); expect(opened).toEqual(['glass-drops']);
});
it('ends the question when the host has forgotten the file', async () => {
  const { d, told } = studio(offer(true), () => { throw new GenesisError({ severity: 'error', code: 'share.gone', message: 'the file waited too long', hint: 'bring it in again' }); }); await d.bringIn([FILE]); await d.accept(true);
  expect([d.offer, d.busy, told]).toEqual([null, null, ['Glass drops did not come in. The file waited too long. Bring it in again.']]);
});
it('takes one project file at a time', async () => {
  const { d, told, asked } = studio(offer(true)); await d.bringIn([{ name: 'a.zip', size: 1 } as File]); await d.bringIn([FILE, FILE]); await d.bringIn([{ name: 'b.genesis', size: 1e12 } as File]);
  expect(told).toHaveLength(3); expect([d.offer, asked]).toEqual([null, []]);
});
it('shows what a foreign text hides', () => {
  expect(inSight('a\u202Eb\u200Bc\r\nd\u{E0041}')).toEqual({ text: 'a[U+202E]b[U+200B]c\nd[U+E0041]', hidden: 3 }); expect(inSight('ä 漢字\t{}\n')).toEqual({ text: 'ä 漢字\t{}\n', hidden: 0 });
  expect(shortName('Good\nPress\u202E "Run"')).toBe('Good Press[U+202E] "Run"'); expect(shortName('x'.repeat(200))).toHaveLength(80); expect(shortName('  ')).toBe('Without a name');
  expect([listed(['a']), listed(['a', 'b', 'c']), listed(['a', 'b', 'c', 'd', 'e', 'f'])]).toEqual(['a', 'a, b and c', 'a, b, c, d and 2 more']); expect([sizeOf(10), sizeOf(2048), sizeOf(3 * 2 ** 20)]).toEqual(['10 bytes', '2.0 KB', '3.0 MB']);
  expect([isProjectFile('A.GENESIS'), isProjectFile('a.genesis.ts')]).toEqual([true, false]);
});
it('says what goes into a file, from the file itself', () => {
  const u = new TextEncoder(), part = { name: 'a', material: { name: 'a', baseColor: [1, 1, 1] as const, metallic: 0, roughness: 0.5 }, positions: new Float32Array(9), normals: new Float32Array(9), indices: new Uint32Array([0, 1, 2]) };
  const stone = encodeModel({ title: 'Stone', source: 'my garden.obj', size: [1, 1, 1], min: [0, 0, 0], max: [1, 1, 1], notes: [], parts: [part] });
  expect(contentsOf(packFiles([{ name: 'genesis-project-1.json', bytes: u.encode('{}') }, { name: 'models/stone-000000000000.model', bytes: stone }, { name: 'code/drops.ts', bytes: u.encode('x') }]))).toEqual({ models: [{ title: 'Stone', source: 'my garden.obj' }], code: ['drops.ts'] });
  expect(() => contentsOf(new Uint8Array(9))).toThrow('not complete');
});
