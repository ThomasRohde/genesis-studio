import { readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { IDEAS, ideasFrom } from '../src/ui/ideas.ts';
import { sorted } from '../src/scenes.ts';
import { posterTime } from '../src/ui/posters.ts';
import type { SceneDocument } from '@genesis/sdk';

test('every idea fits a task, and turning the pages shows each of them', () => {
  for (const x of IDEAS) { expect(x.words.length).toBeGreaterThan(40); expect(x.words.length).toBeLessThanOrEqual(2000); expect(x.short.length).toBeLessThan(42); }
  expect(new Set(IDEAS.map((x) => x.short)).size).toBe(IDEAS.length);
  const seen = new Set<string>();
  for (let at = 0, i = 0; i < IDEAS.length; i++, at = (at + 4) % IDEAS.length) for (const x of ideasFrom(at, 4)) seen.add(x.short);
  expect(seen.size).toBe(IDEAS.length);
});
test('own scenes come first, then those of the studio, and other cuts lie apart', () => {
  const list = ['calibration', 'emergence', 'emergence-vertical', 'my-flower', 'perpetual-machine'].map((name) => ({ name, title: name })), { main, more } = sorted(list);
  expect(main.map((x) => x.name)).toEqual(['my-flower', 'perpetual-machine', 'emergence']);
  expect(more.map((x) => x.name)).toEqual(['calibration', 'emergence-vertical']);
});
test('every scene that comes with the studio has its moment inside its length', async () => {
  const folder = new URL('../../../scenes/', import.meta.url), names = readdirSync(folder).filter((f) => f.endsWith('.scene.ts'));
  expect(names.length).toBeGreaterThan(8);
  for (const f of names) { const d = ((await import(/* @vite-ignore */ new URL(f, folder).href)) as { default: SceneDocument }).default, t = posterTime(d); expect(t).toBeGreaterThan(0); expect(t).toBeLessThan(d.duration); }
});
