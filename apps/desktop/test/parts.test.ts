import { join } from 'node:path';
import { expect, it } from 'vitest';
import { partsOf } from '../build/parts.ts';

it('can check a generator in an incoming film as soon as the first window opens', () => {
  const parts = partsOf(join(import.meta.dirname, '../../studio'));
  const needed = [
    'typescript/bin/tsc', 'typescript/lib/tsc.js', 'typescript/lib/getExePath.js',
    '@typescript/typescript-win32-x64/lib/tsc.exe', '@typescript/typescript-win32-x64/lib/lib.es2024.d.ts',
    '@types/node/index.d.ts', '@types/three/index.d.ts', 'three/examples/jsm/math/ConvexHull.js',
  ];
  expect(needed.filter((p) => parts.waste(p) || parts.later(`node_modules/${p}`))).toEqual([]);
  expect(parts.later('node_modules/monaco-editor/esm/vs/editor/editor.worker.js')).toBe(false);
  expect(parts.later('node_modules/monaco-editor/esm/vs/features/register.all.js')).toBe(true);
});
