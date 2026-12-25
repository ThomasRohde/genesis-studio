import { defineConfig } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = import.meta.dirname;
export default defineConfig({
  root: resolve(root, 'apps/studio'),
  publicDir: false,
  // Scenes live outside the web root, so new files must be watched explicitly.
  plugins: [{ name: 'genesis-scenes', configureServer: (s) => { s.watcher.add(resolve(root, 'scenes')); } }],
  resolve: { alias: { '@scenes': resolve(root, 'scenes') } },
  // Vite answers without a token, so it may only read what the page is made of. The state of the host holds its token.
  server: { fs: { allow: ['apps', 'packages', 'scenes', 'node_modules'].map((f) => resolve(root, f)), deny: ['**/.genesis/**', '**/.git/**', '.env', '.env.*', '.npmrc', '.yarnrc.yml', '*.{crt,pem,key,p12,pfx,cer,der}'] }, host: '127.0.0.1' },
  build: { target: 'esnext', outDir: resolve(root, 'dist'), emptyOutDir: true, rollupOptions: { input: ['index.html', 'headless.html', 'popout.html'].map((f) => resolve(root, 'apps/studio', f)).filter(existsSync) } },
});
