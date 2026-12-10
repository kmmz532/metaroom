import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// サンプルは、このリポジトリの src/ を metaroom として直接読み込む
const src = fileURLToPath(new URL('../src/', import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  resolve: {
    alias: [
      { find: /^metaroom$/, replacement: src + 'index.js' },
      { find: /^metaroom\/plugins\/([^/]+)$/, replacement: src + 'plugins/$1/index.js' },
      { find: /^metaroom\/(.*)$/, replacement: src + '$1' }
    ]
  },
  build: { outDir: '../dist-sample', emptyOutDir: true, target: 'es2022' }
});
