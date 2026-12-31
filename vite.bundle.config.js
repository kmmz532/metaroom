// 単一ファイル版 metaroom.min.js のビルド設定。
// 依存（three など）込みで1ファイルに固め、グローバル Metaroom として公開する。
// 見た目は metaroom.min.css として別ファイルで出す（JS には埋め込まない）。
// デフォルトアバターは含めない（vite.default-avatars.config.js の別タグ）。
//   npm run bundle:build   → dist-bundle/metaroom.min.js + metaroom.min.css
// sample:build からも呼ばれ、dist-sample/ に出て配信される。
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { commitHash } from './scripts/commit-hash.mjs';
import { lazyPeerSupport } from './scripts/lazy-peerjs-support.mjs';
import { metaroomAssets } from './src/vite/assets.js';

export default defineConfig({
  // 標準プラグインの音声だけを、JSに埋め込む（file:// で開いたページでも読めるようにするため）
  plugins: [metaroomAssets({ pluginDirs: [], dir: 'no-app-assets' }), lazyPeerSupport()],
  define: { __METAROOM_COMMIT__: JSON.stringify(commitHash()) },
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
      fileName: () => 'metaroom.min.js',
      cssFileName: 'metaroom.min'
    }
  }
});
