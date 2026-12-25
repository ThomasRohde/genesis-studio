import { expect, test } from 'vitest';
import type { SceneDocument } from '@genesis/sdk';
import { keepPoster, keptPoster, markOf, posterSize, posterTime, type PosterStore } from '../src/ui/posters.ts';

const store = (): PosterStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } }; };
const scene = { name: 'a', duration: 10, fps: 24, nodes: [] } as unknown as SceneDocument;

test('a poster keeps the shape of its scene and fits the card', () => {
  expect(posterSize({})).toEqual({ width: 312, height: 176 });
  expect(posterSize({ aspect: [9, 16] })).toEqual({ width: 96, height: 176 });
  const wide = posterSize({ aspect: [239, 100] });
  expect(wide.width).toBe(320); expect(wide.height).toBeLessThan(176);
});
test('a poster shows a frame of the scene, and a simulation its start', () => {
  expect(posterTime(scene, false) * 24).toBeCloseTo(96); expect(posterTime(scene, true)).toBe(0);
});
test('a changed scene needs a new poster', () => {
  const s = store();
  keepPoster(s, 'scene.a', { of: markOf(scene), url: 'data:image/webp;base64,x' });
  expect(keptPoster(s, 'scene.a')?.of).toBe(markOf({ ...scene }));
  expect(keptPoster(s, 'scene.a')?.of).not.toBe(markOf({ ...scene, duration: 11 }));
});
test('a store that is full or holds something else does no harm', () => {
  const full: PosterStore = { getItem: () => '{"url":"javascript:1"}', setItem: () => { throw new Error('full'); } };
  expect(() => keepPoster(full, 'a', { of: '1', url: 'data:image/webp;base64,x' })).not.toThrow();
  expect(keptPoster(full, 'a')).toBeNull(); expect(keptPoster({ ...full, getItem: () => 'x' }, 'a')).toBeNull();
});
