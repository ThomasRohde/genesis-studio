import { applyEdit, Cooker, validateDocument } from '@genesis/runtime';
import type { SceneEdit } from '@genesis/sdk';
import { createLibrary } from '@genesis/library';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { editSchema } from '../../../packages/agent/src/edit-schema.ts';
import { blankScene } from '../src/ui/blank.ts';

/** An agent copies this in its first minute, so it must work as it stands. */
it('the rough version in the guide for agents goes into the empty stage', async () => {
  const text = readFileSync('docs/making-good-scenes.md', 'utf8').replaceAll('\r\n', '\n'), edits = JSON.parse(/```json\n([\s\S]+?)```/.exec(text)![1]) as SceneEdit[];
  for (const e of edits) editSchema.parse(e);
  const library = createLibrary(), doc = edits.reduce(applyEdit, blankScene());
  expect(validateDocument(doc, library)).toEqual([]);
  const got = await new Cooker(library).cook(doc);
  expect(doc.nodes.map((n) => n.id)).toEqual(['light', 'ground', 'hull', 'nose', 'window', 'fins', 'view']);
  expect([got.scene.instances.length, got.scene.lights.length > 0, Boolean(got.scene.environment)]).toEqual([5, true, true]);
});

it('names only generators and materials that exist', () => {
  const text = readFileSync('docs/making-good-scenes.md', 'utf8'), library = createLibrary(), ids = [...new Set([...text.matchAll(/([a-z]+\.[a-z-]+)@1/g)].map((m) => m[1]))];
  expect(ids.filter((id) => !library.list().some((g) => g.id === id))).toEqual([]);
  const list = /every plain shape: ([^|]+) \|/.exec(text)![1].split(', '), kinds = library.list().find((g) => g.id === 'shape.box')!.params['material'] as { options: readonly string[] };
  expect(list.filter((m) => !kinds.options.includes(m))).toEqual([]);
});
