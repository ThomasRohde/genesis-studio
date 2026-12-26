import type { SceneDocument } from '@genesis/sdk';
import { expect, it } from 'vitest';
import { Slower } from '../src/slower.ts';

const scene = (...nodes: [id: string, generator: string, params?: object][]): SceneDocument => ({ name: 'untitled', nodes: nodes.map(([id, generator, params]) => ({ id, generator, ...(params ? { params } : {}) })) }) as unknown as SceneDocument;

it('names what came or changed since the scene was fast, own code first, and only when it matters', () => {
  let clock = 0; const slower = new Slower(() => clock), code: Record<string, object> = {}, codeOf = (g: string): object => (code[g] ??= {});
  const see = (doc: SceneDocument, ms: number, paths = 20e6): string | null => slower.see({ doc, codeOf, ms, paths });
  const rough = scene(['sea', 'surroundings.sea@1'], ['tower', 'shape.cone@1']), full = scene(['sea', 'surroundings.sea@1', { foam: 1 }], ['spray', 'made.spray@1'], ['tower', 'shape.cone@1']);
  expect(see(rough, 6000)).toBeNull();
  expect(see(rough, 40000)).toBeNull(); // nothing changed, so it is the card and not the scene
  expect(see(full, 12000)).toBeNull(); // twice as slow is no reason to stop
  expect(see(full, 3000, 1e6)).toBeNull(); // ten times slower, but nobody waited
  const ready = scene(['sea', 'surroundings.sea@1'], ['splash', 'surroundings.splash@1'], ['tower', 'shape.cone@1']);
  expect(see(ready, 20000)).toBeNull(); // three times slower, and that is what a splash costs
  const said = see(full, 36000)!;
  expect(said).toContain('6.0 times slower'); expect(said).toContain('New or changed since then: spray (made.spray@1), sea (surroundings.sea@1).');
  expect(see(full, 36000)).toBeNull(); // four pictures of one sheet say it once
  clock = 31000; expect(see(full, 36000)).toContain('times slower');
  expect(see(full, 5000)).toBeNull(); // repaired, and this is the new measure
  clock = 62000; code['made.spray@1'] = {}; // new code under the same name
  expect(see(full, 36000)).toContain('since then: spray (made.spray@1).');
  expect(see(scene(['other', 'made.flower@1']), 90000)).toBeNull(); // the next new scene
});
