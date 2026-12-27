import { join } from 'node:path';
import { expect, it } from 'vitest';
import { partsOf } from '../build/parts.ts';

it('includes the compiler and editor for the first window, even when Vite has to rebuild its cache', () => {
  const parts = partsOf(join(import.meta.dirname, '../../studio'));
  const needed = [
    'typescript/bin/tsc', 'typescript/lib/tsc.js', 'typescript/lib/getExePath.js',
    '@typescript/typescript-win32-x64/lib/tsc.exe', '@typescript/typescript-win32-x64/lib/lib.es2024.d.ts',
    '@types/node/index.d.ts', '@types/three/index.d.ts', 'three/examples/jsm/math/ConvexHull.js',
    'monaco-editor/esm/vs/editor/editor.api.js', 'monaco-editor/esm/vs/editor/editor.api.d.ts',
    'monaco-editor/esm/vs/editor/editor.worker.js', 'monaco-editor/esm/vs/features/register.all.js',
    'monaco-editor/esm/vs/languages/definitions/typescript/typescript.js',
    'monaco-editor/esm/vs/editor/standalone/browser/standaloneEditor.js',
  ];
  expect(needed.filter(parts.waste)).toEqual([]);
});
