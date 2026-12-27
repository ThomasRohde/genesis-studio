import { existsSync, linkSync, mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { removeFolder } from '../src/remove.ts';
import { encodePng } from '../src/png.ts';
import { claimPictures, idleLock } from '../src/film-lock.ts';
import { frameStorage } from '../src/storage.ts';

let root: string, cache: string;
const signal = new AbortController().signal;
const key = (n: number) => n.toString(16).padStart(64, '0');
const none = () => new Set<string>();
const file = (n: number, name = 'f000001.png') => join(cache, key(n), name);
const png = encodePng(128, 72, Buffer.alloc(128 * 72 * 4, 40));
function add(n: number, mode = 'preview') {
  mkdirSync(join(cache, key(n)), { recursive: true });
  const plan = { document: { name: 'shot' }, shot: 'test', width: 128, height: 72, mode };
  writeFileSync(file(n, 'film.json'), JSON.stringify({ format: 1, plan, runs: [] }));
  writeFileSync(file(n), png);
}
beforeEach(() => {
  mkdirSync('out', { recursive: true });
  root = mkdtempSync('out/test-storage-'); cache = join(root, 'out', '.sequence');
});
afterEach(() => removeFolder(root));
it('preserves locked, unfinished and foreign work, and separates previews from final frames', async () => {
  const film = join(root, 'out', 'saved.mp4'), saved = join(root, 'scene.json');
  add(0); add(1, 'final'); add(2); add(3); add(4); add(5);
  writeFileSync(film, 'film'); writeFileSync(saved, 'scene');
  writeFileSync(file(2, 'film.lock'), 'busy'); writeFileSync(file(3, 'notes.txt'), 'hello');
  linkSync(file(5), join(root, 'keep.png'));
  const protectedKeys = () => new Set([key(4)]);
  const plan = await frameStorage(root, protectedKeys, signal);
  expect([plan.preview, plan.final]).toEqual([png.length, png.length]);
  const first = await frameStorage(root, protectedKeys, signal, { stamp: plan.stamp, final: false });
  expect(first.removed).toBe(png.length);
  expect(existsSync(file(0))).toBe(false);
  expect(existsSync(file(1))).toBe(true);
  await expect(frameStorage(root, protectedKeys, signal, { stamp: plan.stamp, final: true })).rejects.toThrow();
  const next = await frameStorage(root, protectedKeys, signal);
  const last = await frameStorage(root, protectedKeys, signal, { stamp: next.stamp, final: true });
  expect(last.removed).toBe(png.length);
  for (const name of [file(0, 'film.json'), film, saved, file(2), file(3), file(4), file(5)]) expect(existsSync(name)).toBe(true);
});
it('requires a new estimate after a job is paused or a frame changes and stops on request', async () => {
  add(2);
  const { stamp } = await frameStorage(root, none, signal), action = { stamp, final: false };
  await expect(frameStorage(root, () => new Set([key(2)]), signal, action)).rejects.toThrow();
  await expect(frameStorage(root, none, AbortSignal.abort(), action)).rejects.toThrow();
  writeFileSync(file(2), 'new');
  await expect(frameStorage(root, none, signal, action)).rejects.toThrow();
  expect(existsSync(file(2))).toBe(true);
});
it('never steps into a linked folder even when its target also looks like a shot', async () => {
  add(1);
  const link = join(cache, key(2));
  symlinkSync(join(process.cwd(), cache, key(1)), link, 'junction');
  const plan = await frameStorage(root, () => new Set([key(1)]), signal);
  expect(plan.preview).toBe(0);
  expect(existsSync(file(1))).toBe(true);
});
it('reclaims a dismissed shot after a crash, preserving new and unknown locks', async () => {
  const old = new Date(Date.now() - 60000);
  add(1); add(2); add(3); add(4);
  const lock = file(1, 'film.lock'), part = file(1, 'f000002.png.part');
  writeFileSync(lock, ''); writeFileSync(part, png.subarray(0, 7));
  writeFileSync(file(2, 'film.lock'), '');
  writeFileSync(file(3, 'film.lock'), 'not Studio');
  writeFileSync(file(4, 'f000002.png.part'), '');
  for (const name of [lock, part, file(3, 'film.lock')]) utimesSync(name, old, old);
  const plan = await frameStorage(root, none, signal);
  expect(plan.preview).toBe(png.length + 7);
  expect(plan.held).toBe(png.length * 3);
  const { removed } = await frameStorage(root, none, signal, { stamp: plan.stamp, final: false });
  expect(removed).toBe(plan.preview);
  for (const name of [file(1), lock, part]) expect(existsSync(name)).toBe(false);
  for (const n of [2, 3, 4]) expect(existsSync(file(n))).toBe(true);
});

it('stops before deleting another picture when the host slept or another job claimed the lock', async () => {
  for (const replace of [false, true]) {
    const n = replace ? 2 : 1;
    add(n);
    const dir = join(cache, key(n)), path = file(n, 'film.lock'), old = new Date(Date.now() - 60000);
    const protect = () => new Set(replace ? [key(1)] : []);
    const { stamp } = await frameStorage(root, protect, signal);
    const answer = frameStorage(root, protect, signal, { stamp, final: false });
    await Promise.resolve();
    expect(existsSync(path)).toBe(true);
    utimesSync(path, old, old);
    const next = replace ? claimPictures(dir, idleLock(path)) : undefined;
    await expect(answer).rejects.toThrow();
    expect(existsSync(file(n))).toBe(true);
    if (replace) { expect(next?.owns()).toBe(true); next!.release(); }
  }
});
