import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/**
 * Which files of the packages come with the program, and which of them the studio needs before its window is there. Windows looks
 * into each file that is unpacked, so the first start gets faster with every file less.
 */
const EDITOR = 'node_modules/monaco-editor';
/** Parts of the code editor that the studio imports, see apps/studio/src/code/monaco.ts. If one is missing here, build/ready.ts fails. */
const ENTRIES = ['editor/editor.api.js', 'editor/editor.api.d.ts', 'features/register.all.js', 'editor/editor.worker.js', 'languages/definitions/typescript/typescript.js'];
/** All files that these ones import, as paths with / under `root`. */
function reach(root: string, entries: readonly string[]): Set<string> {
  const seen = new Set<string>(), next = entries.map((e) => join(root, e));
  for (let f = next.pop(); f !== undefined; f = next.pop()) {
    const name = relative(root, f).replaceAll('\\', '/');
    if (seen.has(name)) continue;
    seen.add(name);
    if (!/\.(js|ts|css)$/.test(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:from\s*|import\s*\(?\s*|new URL\(\s*|url\(\s*|path=|@import\s+)(['"]?)(\.{1,2}\/[^'")\s]+|[\w./-]+\.ttf)\1/g)) {
      const at = join(dirname(f), m[2]);
      next.push(...[at, `${at}.js`, `${at}.d.ts`, at.replace(/\.js$/, '.d.ts'), join(at, 'index.js'), join(at, 'index.d.ts')].filter((x) => statSync(x, { throwIfNoEntry: false })?.isFile()));
    }
  }
  return seen;
}
/** Parts of packages that nobody loads. */
const WASTE = /^monaco-editor\/(dev|min|min-maps)\/|\.map$|^three\/(examples\/(fonts|jsm\/libs)|src)\/|^zod\/(src\/|.*\.cjs$)|^@opentelemetry\/api\/build\/(esm|esnext)\/|^dockview-core\/dist\/cjs\/.*\.js$|^typescript\/(dist|vendor|schemas|enums)\/|^@dimforge\/rapier3d-compat\/dist\/rapier\.cjs$|\/(readme|changelog|history)\.md$|\.flow$/i;
export interface Parts { /** Whether a file of a package stays out. `path` begins after node_modules/. */ readonly waste: (path: string) => boolean; /** Whether a file of the project can come after the window is there. */ readonly later: (path: string) => boolean }
export function partsOf(tree: string): Parts {
  const root = join(tree, EDITOR);
  if (!existsSync(root)) throw new Error('the code editor is not installed');
  const code = 'esm/vs/', editor = reach(root, ENTRIES.map((e) => code + e)), worker = reach(root, [`${code}editor/editor.worker.js`]);
  return {
    waste: (path) => WASTE.test(path) || (path.startsWith('monaco-editor/esm/') && !editor.has(path.slice('monaco-editor/'.length))),
    // A project can bring its own code as soon as the first window opens.
    // Install the compiler and types before then. Only defer files that
    // Vite has already bundled and needs again to rebuild those packages.
    later: (path) => {
      if (path.startsWith(`${EDITOR}/esm/`)) return path.endsWith('.js') && !worker.has(path.slice(EDITOR.length + 1));
      return path.startsWith('node_modules/three/examples/');
    },
  };
}
