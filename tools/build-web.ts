import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { licences } from '../packages/agent/src/web.ts';

// The public site has one entry and no desktop host, public folder, environment files or user projects.
const root = resolve(import.meta.dirname, '..'), outDir = join(root, 'out/pages');
const result = await build({
  configFile: false, root: join(root, 'apps/studio/src/web/site'), mode: 'pages', base: '/genesis-studio/',
  envDir: false, publicDir: false, resolve: { alias: { '@scenes': join(root, 'scenes') } },
  build: { target: 'esnext', outDir, emptyOutDir: true, sourcemap: false, copyPublicDir: false },
});
const files = [result].flat().flatMap((b) => 'output' in b ? b.output : []);
const modules = files.flatMap((f) => f.type === 'chunk' ? Object.keys(f.modules) : []);
if (!files.some((f) => f.fileName === 'index.html') || modules.some((id) => id.replaceAll('\\', '/').includes('/scenes/saved/'))) {
  throw new Error('Expected the Studio web entry without any saved projects');
}
writeFileSync(join(outDir, 'licences.txt'), licences(modules));
