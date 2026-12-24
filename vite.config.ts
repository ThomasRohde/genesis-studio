import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const root = import.meta.dirname;
export default defineConfig({
  root: resolve(root, 'apps/studio'),
  publicDir: false,
  resolve: { alias: { '@scenes': resolve(root, 'scenes') } },
  server: { fs: { allow: [root] }, host: '127.0.0.1' },
  build: { target: 'esnext', outDir: resolve(root, 'dist'), emptyOutDir: true, rollupOptions: { input: { studio: resolve(root, 'apps/studio/index.html'), headless: resolve(root, 'apps/studio/headless.html') } } },
});
