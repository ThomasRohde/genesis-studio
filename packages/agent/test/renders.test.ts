import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { madeWith, Media, rangeOf } from '../src/media.ts';
import { encodePng } from '../src/png.ts';
import { Renders, scan } from '../src/renders.ts';

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'genesis-renders-')); mkdirSync(join(root, 'out')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const put = (path: string, body: string | Uint8Array = 'x', secondsAgo = 0): void => { const f = join(root, path), at = new Date(Date.now() - secondsAgo * 1000); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, body); utimesSync(f, at, at); };
const film = { kind: 'film' as const, scene: 'emergence', title: 'Emergence', width: 64, height: 36, samples: 8, mode: 'final' as const, codec: 'h264', fps: 24, first: 48, total: 10, frames: 'out/films/a.frames' };
const all = { kind: 'all' as const, text: '', limit: 60 };

describe('the record of renders', () => {

  const sequence = {
    id: 'f-0123456789abcdef', base: 'a'.repeat(64), samples: 8, denoise: 2, bounces: 5, width: 64,
    mode: 'final', codec: 'h264', depth: 8, sound: true,
  } as const;
  const delivery = { ...film, sequence, out: 'out/films/test.mp4', id: '123456789abc', by: 'person' } as const;
  it('finds the film versions from one task in submission order, even after a restart', () => {
    const d = new Renders(root, 'dev');
    const start = (id: string, who: 'person' | 'agent' = 'agent') => {
      const out = `out/films/${id}.mp4`;
      return d.begin({ ...delivery, out, id, by: who });
    };
    const a = start('aaaaaaaaaaaa'), b = start('bbbbbbbbbbbb'), c = start('cccccccccccc');
    b.end('done'); a.end('done'); c.end('paused');
    start('dddddddddddd', 'person').end('done'); start('eeeeeeeeeeee').end('done');
    const paths = ['a', 'd', 'b', 'c'].map((x) => `out/films/${x.repeat(12)}.mp4`);
    expect(new Renders(root, 'return').taskFilms(paths).map((j) => [j.out, j.state, j.sequence?.id])).toEqual([
      [paths[0], 'done', sequence.id], [paths[2], 'done', sequence.id], [paths[3], 'paused', sequence.id],
    ]);
    d.begin({ ...delivery, resumedFrom: 'cccccccccccc', id: 'ffffffffffff', out: 'out/films/new.mp4' }).end('done');
    expect(d.taskFilms(paths).map((j) => j.out)).toEqual([paths[0], paths[2], 'out/films/new.mp4']);
    expect(d.taskFilms([])).toEqual([]);
  });
  it('locates finished local previews from another host without crossing production or copy boundaries', () => {
    const preview = { ...delivery, sequence: { ...sequence, mode: 'preview' }, codec: 'h264', mode: 'preview', width: 480, height: 270 } as const;
    const d = new Renders(root, 'dev');
    d.begin(preview).end('done');
    d.begin({ ...preview, id: '123456789aff', out: 'out/films/later.mp4' }).end('paused');
    d.begin({ ...preview, id: '123456789aaa', out: 'out/films/last.mp4', mode: 'final' }).end('done');
    new Renders(join(root, 'out', 'copy'), 'dev').begin(preview).end('done');
    const after = new Renders(root, 'app');
    expect(after.previews(sequence.id)).toEqual([{ path: preview.out, width: 480, height: 270 }]);
    expect(after.previews('f-ffffffffffffffff')).toEqual([]);
  });
  it('refuses an export when its queue record cannot be made durable', () => {
    const d = new Renders(root, 'dev');
    mkdirSync(join(root, '.genesis', '.renders', delivery.id + '.json'), { recursive: true });
    expect(() => d.begin(delivery)).toThrow('queue');
    expect(existsSync(join(root, '.genesis', '.renders', delivery.id + '.json.part'))).toBe(false);
  });

  it('uses the film title for a production and keeps the file name available', async () => {
    const d = new Renders(root, 'dev'), e = d.begin(delivery);
    put(delivery.out);
    e.end('done');
    expect((await d.list(all)).items[0]).toMatchObject({ title: film.title, name: 'test', delivery: { width: 64, height: 36, codec: 'h264', samples: 8 } });
    expect((await d.list({ ...all, text: 'h264' })).total).toBe(1);
  });


  it('keeps only the substitute job if the old record is busy during dismissal', async () => {
    const d = new Renders(root, 'dev'), last = d.begin(delivery);
    last.end('paused');
    const old = (await d.list(all)).stopped[0];
    const next = d.begin({ ...delivery, id: '654321abcdef', out: 'out/films/new.mp4', resumedFrom: old.id });
    next.end('paused');
    const reload = new Renders(root, 'elsewhere');
    expect(reload.canContinue(old)).toBe(false);
    expect((await reload.list(all)).stopped.map((r) => r.id)).toEqual([next.record.id]);
  });


  it('returns the new id on a busy old file and refuses concurrent resumes across hosts', async () => {
    const d = new Renders(root, 'dev'), second = new Renders(root, 'other');
    d.begin(delivery).end('paused');
    const old = (await d.list(all)).stopped[0];
    const failOnce = vi.spyOn(d, 'dismiss').mockImplementationOnce(() => { throw Error('busy'); });
    const first = d.continueWith(old, (from) => {
      expect(second.continueWith(old, () => 'duplicate')).toBeUndefined();
      const next = d.begin({ ...delivery, id: '123456789ade', out: 'out/films/test2.mp4', resumedFrom: from });
      next.end('paused');
      return next.record.id;
    });
    expect(first).toBe('123456789ade');
    expect(second.continueWith(old, () => 'duplicate')).toBeUndefined();
    await expect.poll(() => failOnce.mock.calls.length).toBe(2);
    expect((await second.job(old.id))?.dismissed).toBe(true);
    failOnce.mockRestore();
  });

  it('can retry a resume that failed before a ticket was issued', async () => {
    const d = new Renders(root, 'dev');
    d.begin(delivery).end('paused');
    const old = (await d.list(all)).stopped[0];
    expect(() => d.continueWith(old, () => { throw Error('no space'); })).toThrow('no space');
    expect(d.canContinue(old)).toBe(true);
    expect(d.continueWith(old, () => 'retried')).toBe('retried');
  });
  it('never resumes an active or dismissed job', async () => {
    const d = new Renders(root, 'dev'), e = d.begin(delivery);
    try {
      const current = (await d.list(all)).running[0];
      expect(d.canContinue(current)).toBe(false);
      e.end('paused');
      const paused = (await d.list(all)).stopped[0];
      expect(d.canContinue(paused)).toBe(true);
      d.dismiss(paused);
      expect(d.canContinue(paused)).toBe(false);
    } finally { e.end('cancelled'); }
  });

  it('shows the queue order and preserves a pause across a long break', async () => {
    const d = new Renders(root, 'dev'), out = (n: number) => `out/films/test${n}.mp4`;
    const a = d.begin({ ...film, out: out(1), by: 'person' }), b = d.begin({ ...film, out: out(2), by: 'person' });
    try {
      a.stage('drawing'); b.stage('queued', 1);
      expect((await d.list(all)).running).toMatchObject([{ phase: 'drawing' }, { phase: 'queued', ahead: 1 }]);
      a.end('paused', { done: 5 }); b.stage('encoding');
      const now = Date.now();
      const p = new Renders(root, 'dev');
      const { stopped, running } = await p.list(all);
      expect(stopped).toMatchObject([{ state: 'paused', done: 5 }]);
      expect(running).toMatchObject([{ phase: 'encoding', ahead: 0 }]);
      b.end('done');
      const later = vi.spyOn(Date, 'now').mockReturnValue(now + 12 * 86_400_000);
      try { expect((await p.list(all)).stopped.map((r) => r.id)).toEqual([a.record.id]); }
      finally { later.mockRestore(); }
      p.dismiss(stopped[0]);
      expect((await p.list(all)).stopped).toHaveLength(0);
    } finally { a.end('cancelled'); b.end('cancelled'); }
  });

  it('follows a film from its start to its file, whoever started it', async () => {
    const mine = new Renders(root, 'dev'), other = new Renders(root, 'cinema-frozen');
    const e = other.begin({ ...film, id: 'abcd1234', by: 'agent', out: 'out/films/a.mp4' });
    put('out/films/a.frames/f000048.png'); put('out/films/a.frames/f000049.png');
    e.record.done = 2;
    expect((await mine.list(all)).running).toMatchObject([{ id: 'abcd1234', by: 'agent', host: 'cinema-frozen', copy: '', newest: 'out/films/a.frames/f000049.png' }]);
    put('out/films/a.mp4'); e.end('done', { done: 10 }); mine.forget();
    const l = await mine.list(all);
    expect(l.running).toEqual([]);
    expect(l.items).toMatchObject([{ id: 'out/films/a', kind: 'film', scene: 'emergence', by: 'agent', time: 2 }]);
  });
  it('tells a film whose host went away from one that runs, and forgets it once the film is there', async () => {
    const r = new Renders(root, 'dev'), e = r.begin({ ...film, id: 'abcd1234', by: 'person', out: 'out/films/a.mp4' });
    const file = join(root, '.genesis/.renders/abcd1234.json'), old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    const l = await r.list(all);
    expect([l.running.length, l.stopped.map((j) => j.state)]).toEqual([0, ['interrupted']]);
    r.dismiss(l.stopped[0]);
    expect(statSync(file).mtimeMs).toBeCloseTo(old.getTime(), -2);
    expect((await r.list(all)).stopped).toEqual([]);
    e.end('failed', { error: 'the GPU was lost' });
    r.begin({ ...film, by: 'person', out: 'out/films/a.mp4' }).end('done');
    expect((await r.list(all)).stopped).toEqual([]);
  });
  it('keeps a running film on the list while its record is being replaced', async () => {
    const r = new Renders(root, 'dev'), film1 = r.begin({ ...film, id: 'abcd1234', by: 'agent', out: 'out/films/a.mp4' });
    expect((await r.list(all)).running).toHaveLength(1);
    put('.genesis/.renders/abcd1234.json', '{"half'); r.forget();
    expect((await r.list(all)).running).toMatchObject([{ id: 'abcd1234' }]);
    film1.end('cancelled');
  });
  it('tells at once that the last frame is there, because making the video takes a while', async () => {
    const r = new Renders(root, 'dev'), e = r.begin({ ...film, by: 'person', out: 'out/films/a.mp4' });
    e.update({ done: 9 }); e.update({ done: 10 });
    expect((await r.list(all)).running).toMatchObject([{ done: 10, total: 10 }]);
    e.end('cancelled');
  });
  it('names the failed pictures of a person, not those that an agent tries again anyway', async () => {
    const r = new Renders(root, 'dev'), still = { ...film, kind: 'still' as const, total: 1 };
    r.begin({ ...still, by: 'agent', out: 'out/a.png' }).end('failed', { error: 'no' });
    r.begin({ ...still, by: 'person', out: 'out/b.png' }).end('failed', { error: 'no' });
    expect((await r.list(all)).stopped.map((j) => j.out)).toEqual(['out/b.png']);
  });
  it('sees a film of a copy of the project, with a record or only with a lock', async () => {
    put('out/copy/package.json', '{}'); put('out/copy/apps/x.png'); put('out/copy/out/look.png');
    const plan = { document: { name: 'order', title: 'Perfect Order', duration: 2, shots: [] }, fps: 24, width: 64, height: 36, samples: 4, mode: 'final' };
    put('out/copy/out/b.frames/film.json', JSON.stringify({ format: 1, plan, runs: [{ startedAt: new Date().toISOString() }] })); put('out/copy/out/b.frames/film.lock', '');
    for (let i = 0; i < 5; i++) put(`out/copy/out/b.frames/f00000${i}.png`, 'x', 50 - i * 10);
    const before = new Renders(root, 'dev');
    const [seen] = (await before.list(all)).running;
    expect(seen).toMatchObject({ by: null, title: 'Perfect Order', done: 5, total: 48, copy: 'out/copy' });
    expect(Math.abs(seen.secondsLeft! - 430)).toBeLessThan(10); // The files are written one after the other, so their ages are not exact.
    new Renders(join(root, 'out/copy'), 'cinema').begin({ ...film, id: 'beef0001', by: 'agent', out: 'out/b.mp4', frames: 'out/b.frames' });
    const l = await before.list(all);
    expect(l.running).toMatchObject([{ id: 'beef0001', copy: 'out/copy', out: 'out/copy/out/b.mp4' }]);
    expect(Renders.stateOf(root, l.running[0])).toBe(join(root, 'out/copy/.genesis/cinema/host.json'));
    expect(l.items.map((x) => x.id)).toEqual(['out/copy/out/look.png']);
  });
});

describe('the look through out/', () => {
  it('puts the formats of a film together, playable first, and leaves out rows of frames', async () => {
    put('out/films/a.mkv', 'x', 10); put('out/films/a.mp4', 'x', 5); put('out/films/a.part.mp4'); put('out/sheets/s.png', 'x', 20); put('out/look.png', 'x', 30); put('out/node_modules/x/y.png');
    for (let i = 0; i < 30; i++) put(`out/work/f${String(i).padStart(4, '0')}.png`);
    const l = await new Renders(root, 'dev').list(all);
    expect(l.items.map((x) => [x.kind, x.id, x.files.length])).toEqual([['film', 'out/films/a', 2], ['sheet', 'out/sheets/s.png', 1], ['still', 'out/look.png', 1]]);
    expect(l.items[0].files[0].path).toBe('out/films/a.mp4');
  });
  it('searches by every word, by kind, and says how many there are', async () => {
    for (const n of ['red-gem', 'blue-gem', 'red-gear']) put(`out/${n}.png`);
    const r = new Renders(root, 'dev');
    expect((await r.list({ ...all, text: 'GEM red' })).items.map((x) => x.name)).toEqual(['red-gem']);
    expect(await r.list({ ...all, limit: 1 })).toMatchObject({ total: 3, items: [{}] });
    expect((await r.list({ ...all, kind: 'film' })).total).toBe(0);
  });
  it('works before anything was rendered', async () => { rmSync(join(root, 'out'), { recursive: true }); expect(await scan(root)).toEqual({ files: [], frames: [], roots: [] }); });
});

describe('addresses of pictures and films', () => {
  let media: Media, server: Server, base: string;
  const picture = encodePng(4, 2, new Uint8Array(32).fill(200), { Genesis: '{"scene":"x","time":3}' });
  beforeEach(async () => { media = new Media(root); server = createServer((q, r) => void media.serve(q, r)); await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  afterEach(() => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections(); }));

  it('are good for one file in one form', async () => {
    put('out/a b.png', picture); put('out/c.png', picture);
    const a = media.address('file', 'out/a b.png'), r = await fetch(base + a);
    expect([r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]).toEqual([200, 'image/png', picture.length]);
    for (const wrong of [a.replace('a%20b', 'c'), a.replace('/file/', '/thumb/'), a.replace(/media\/../, 'media/zz'), '/genesis/media/', '/genesis/media/x/file/%']) expect((await fetch(base + wrong)).status).toBeGreaterThanOrEqual(403);
    expect((await fetch(base + a, { method: 'POST' })).status).toBe(405);
  });
  it('reach nothing outside out/ and no other kinds of file', async () => {
    put('secret.png', picture); put('out/notes.txt'); put('.genesis/dev/host.json', '{}');
    for (const p of ['secret.png', 'out/../secret.png', 'out/notes.txt', '.genesis/dev/host.json', 'out/missing.png']) { expect(() => media.locate(p)).toThrow(); expect((await fetch(base + media.address('file', p))).status).toBeGreaterThanOrEqual(403); }
  });
  it('send the part of a film that a player asks for', async () => {
    put('out/f.mp4', '0123456789');
    const r = await fetch(base + media.address('file', 'out/f.mp4'), { headers: { range: 'bytes=2-5' } });
    expect([r.status, r.headers.get('content-range'), await r.text()]).toEqual([206, 'bytes 2-5/10', '2345']);
    expect((await fetch(base + media.address('file', 'out/f.mp4'), { headers: { range: 'bytes=10-' } })).status).toBe(416);
    expect([rangeOf(undefined, 10), rangeOf('bytes=0-', 10), rangeOf('bytes=-3', 10), rangeOf('bytes=0-99', 10), rangeOf('bytes=5-2', 10), rangeOf('bytes=0-1,3-4', 10)]).toEqual([null, [0, 9], [7, 9], [0, 9], 'bad', null]);
  });
  it('make a small picture once, and read how a picture was made', async () => {
    put('out/a.png', picture);
    for (let i = 0; i < 2; i++) { const r = await fetch(base + media.address('thumb', 'out/a.png')); expect([r.status, r.headers.get('content-type')]).toEqual([200, 'image/webp']); }
    expect(readdirSync(join(root, '.genesis/.thumbs'))).toHaveLength(1);
    expect(existsSync(join(root, '.genesis/.copies'))).toBe(false);
    expect(madeWith(join(root, 'out/a.png'))).toEqual({ scene: 'x', time: 3 });
    expect(await media.info('out/a.png')).toMatchObject({ width: 4, height: 2, seconds: null });
  }); // ffmpeg runs below normal priority here, so a busy computer makes it wait.
});
