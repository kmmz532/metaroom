// 単一ファイル版 metaroom.min.js のビルド設定。
// 依存（three など）込みで1ファイルに固め、グローバル Metaroom として公開する。
//   npm run bundle:build   → dist-bundle/metaroom.min.js
// sample:build からも呼ばれ、dist-sample/metaroom.min.js として配信される。
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist-bundle',
    emptyOutDir: false,
    target: 'es2022',
    minify: 'esbuild',
    chunkSizeWarningLimit: 4096,
    lib: {
      entry: fileURLToPath(new URL('./src/bundle.js', import.meta.url)),
      name: 'Metaroom',
      formats: ['iife'],
      fileName: () => 'metaroom.min.js'
    }
  }
});
