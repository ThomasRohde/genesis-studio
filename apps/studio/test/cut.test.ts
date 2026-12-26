import { expect, test, vi } from 'vitest';
import { Cutting } from '../src/ui/cut.ts';
import type { Direction } from '../src/ui/direction.ts';

vi.stubGlobal('requestAnimationFrame', () => 0); vi.stubGlobal('cancelAnimationFrame', () => undefined);
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });

test('a sound edit keeps the pictures of the film preview and plays them with the new mix', async () => {
  const calls: string[] = [], played: string[] = [];
  vi.stubGlobal('Audio', class { url: string; currentTime = 0; constructor(url: string) { this.url = url; } play() { played.push(this.url); return Promise.resolve(); } pause() { /* nothing sounds here */ } });
  const s = {
    onHost: () => undefined, subscribe: () => () => undefined, tell: () => undefined, set: () => undefined, changed: () => undefined,
    views: { layout: 'cut', shown: new Set(['sequence', 'monitor']), show: () => undefined },
    call: async (m: string) => {
      calls.push(m);
      return { 'sequence.render': { id: 'j', state: 'done', out: 'out/films/a.mp4', done: 48, total: 48 }, 'renders.open': { address: '/film' }, 'sequence.plan': { ready: 48, total: 48, clips: [] },
        'mix.render': { address: '/mix' + calls.length, path: 'out/sound/auditions/a.wav', fps: 24, frames: 48, tracks: [], warnings: [] } }[m];
    },
  };
  const clip = { id: 'c-1', scene: 's-1', shot: 'a', from: 0, frames: 48, hold: 0, over: 0, at: 0, until: 48 };
  const film = { id: 'f-1', base: 'b1', content: 'x1', picture: 'p1', fps: 24, title: 'Film', problems: [], timing: { clips: [clip], total: 48, fade: 0 }, lanes: [{ id: 'c-1', at: 0, mute: false }] };
  const d = { s, film, busy: '', pending: false, error: '' }, c = new Cutting(d as unknown as Direction);
  const video = { muted: true, play: vi.fn(async () => undefined), pause: vi.fn() }; c.video = video as unknown as HTMLVideoElement;
  await c.make(true);
  expect([c.preview?.url, c.oldSound, video.muted, video.play.mock.calls.length]).toEqual(['/film', false, false, 1]);
  c.playing = true; c.toggleFilm();

  d.film = { ...film, base: 'b2', content: 'x2' };
  expect([c.preview?.url, c.oldSound]).toEqual(['/film', true]);
  c.toggleFilm(); await vi.waitFor(() => expect(played).toHaveLength(1));
  expect([video.play.mock.calls.length, calls.filter((x) => x === 'sequence.render').length]).toEqual([1, 1]); // not the old sound, and no new film
  c.toggleFilm(); expect(c.ears.active).toBeUndefined();
  c.toggleFilm(); await vi.waitFor(() => expect(played).toHaveLength(2));
  expect(calls.filter((x) => x === 'mix.render')).toHaveLength(1);
  c.pause();

  d.film = { ...d.film, base: 'b3', content: 'x3', lanes: [{ id: 'c-1', at: 0, mute: true }] };
  c.toggleFilm(); expect([video.play.mock.calls.length, video.muted]).toEqual([2, true]); // a film without sound plays without the old one
  d.film = { ...d.film, base: 'b4', content: 'x4', picture: 'p2' };
  expect([c.preview, c.oldSound]).toEqual([undefined, false]);
});
test('a late preview cannot take over an edited cut or play when opening a film', async () => {
  const film = { id: 'f-2', base: 'b1', content: 'mix', picture: 'saved', problems: [], timing: { total: 72 } };
  const path = 'out/films/last.mp4';
  const open = Promise.withResolvers<{ address: string }>();
  const call = vi.fn(async (m: string) => m === 'renders.open' ? open.promise : {
    ready: 0, total: 72, clips: [], preview: { path, width: 480, height: 270 },
  });
  const s = { call, onHost: () => undefined, subscribe: () => () => undefined };
  const c = new Cutting({ film, s } as unknown as Direction);
  const late = c.inspect();
  expect(c.checking).toBe(true);
  c.toggleFilm();
  expect(call.mock.calls.map(([m]) => m)).not.toContain('sequence.render');
  await vi.waitFor(() => expect(call).toHaveBeenCalledWith('renders.open', { path }));
  film.base = 'b2'; film.content = 'new';
  open.resolve({ address: '/local' });
  await late;
  expect(c.checking).toBe(false);
  expect(c.preview).toBeUndefined();
  await c.inspect();
  expect(c.preview?.width).toBe(480);
  expect(c.playWhenReady).toBe(false);
  expect(c.oldSound).toBe(false);
  c.unavailable('/local');
  await c.inspect();
  expect(c.preview).toBeUndefined();
  expect(c.error).toMatch(/Make a new/);
});
