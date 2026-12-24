// 軽い版 metaroom-core.min.js のビルド設定。
// 全部入り版（vite.bundle.config.js）との違いは入口だけで、既定プラグインの
// 組を含まない。見た目は共通の metaroom.min.css として別ファイルで出す。
//   npm run bundle:build   → dist-bundle/metaroom-core.min.js（+ metaroom.min.css）
// sample:build からも呼ばれ、dist-sample/ に出て配信される。
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { commitHash } from './scripts/commit-hash.mjs';

export default defineConfig({
  define: { __METAROOM_COMMIT__: JSON.stringify(commitHash()) },
  build: {
    outDir: 'dist-bundle',
    emptyOutDir: false,
    target: 'es2022',
    minify: 'esbuild',
    chunkSizeWarningLimit: 4096,
    lib: {
      entry: fileURLToPath(new URL('./src/bundle-core.js', import.meta.url)),
      name: 'Metaroom',
      formats: ['iife'],
      fileName: () => 'metaroom-core.min.js',
      cssFileName: 'metaroom.min'
    }
  }
});
