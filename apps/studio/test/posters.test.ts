import { expect, test } from 'vitest';
import type { SceneDocument } from '@genesis/sdk';
import { keepPoster, keptPoster, markOf, posterFile, posterSize, posterTime, type PosterStore } from '../src/ui/posters.ts';

const store = (): PosterStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } }; };
const scene = { name: 'a', duration: 10, fps: 24, nodes: [] } as unknown as SceneDocument;

test('a poster keeps the shape of its scene and fits the card', () => {
  expect(posterSize({})).toEqual({ width: 312, height: 176 });
  expect(posterSize({ aspect: [9, 16] })).toEqual({ width: 96, height: 176 });
  const wide = posterSize({ aspect: [239, 100] });
  expect(wide.width).toBe(320); expect(wide.height).toBeLessThan(176);
});
test('a poster shows a frame well inside the scene', () => {
  expect(posterTime(scene) * 24).toBeCloseTo(96);
});
test('a changed scene needs a new poster', () => {
  const s = store();
  keepPoster(s, 'scene.a', { of: markOf(scene), url: 'data:image/webp;base64,x' });
  expect(keptPoster(s, 'scene.a')?.of).toBe(markOf({ ...scene }));
  expect(keptPoster(s, 'scene.a')?.of).not.toBe(markOf({ ...scene, duration: 11 }));
});
test('the file of a poster has the mark of its scene, and a last digit does not matter', () => {
  const at = (x: number): SceneDocument => ({ ...scene, nodes: [{ id: 'n', generator: 'g@1', params: { x } }] }) as unknown as SceneDocument;
  expect(posterFile(at(Math.SQRT2))).toBe(posterFile(at(Math.SQRT2 + 3e-16)));
  expect(posterFile(at(1.5))).not.toBe(posterFile(at(1.6)));
  expect(posterFile(scene, true)).toMatch(/^a\.[a-z0-9]+\.large\.webp$/);
});
test('a store that is full or holds something else does no harm', () => {
  const full: PosterStore = { getItem: () => '{"url":"javascript:1"}', setItem: () => { throw new Error('full'); } };
  expect(() => keepPoster(full, 'a', { of: '1', url: 'data:image/webp;base64,x' })).not.toThrow();
  expect(keptPoster(full, 'a')).toBeNull(); expect(keptPoster({ ...full, getItem: () => 'x' }, 'a')).toBeNull();
});
