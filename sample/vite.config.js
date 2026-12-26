import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { samplePwaWorker } from './pwa-build.js';
import { metaroomAssets } from '../src/vite/assets.js';
import { metaroomAvatars } from '../src/vite/avatars.js';
import { libraryChunks } from '../src/vite/chunks.js';
import { commitHash } from '../scripts/commit-hash.mjs';

// サンプルは、このリポジトリの src/ を metaroom として直接読み込む
const src = fileURLToPath(new URL('../src/', import.meta.url));
// 隣に metaroom-p2p のリポジトリがあれば、開発中はそちらを直接読み込む
const p2p = fileURLToPath(new URL('../../metaroom-p2p/src/', import.meta.url));
// nighthotelのホテル・旅館・AIの仲間も同様に読み込む
const nighthotel = fileURLToPath(new URL('../../nighthotel/src/', import.meta.url));
const avatar = fileURLToPath(new URL('../../metaroom-avatar/src/', import.meta.url));

export default defineConfig({
  define: { __METAROOM_COMMIT__: JSON.stringify(commitHash()) },
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  resolve: {
    // 隣のリポジトリから読み込むときも、three などは1つにまとめる
    dedupe: ['three', '@pixiv/three-vrm', 'fflate', '@huggingface/transformers'],
    alias: [
      { find: /^metaroom$/, replacement: src + 'index.js' },
      { find: /^metaroom\/plugins\/([^/]+)$/, replacement: src + 'plugins/$1/index.js' },
      { find: /^metaroom\/(.*)$/, replacement: src + '$1' },
      // AIの仲間のWorkerが配信元から読み込むライブラリは、配信ファイルに含める
      { find: /^https:\/\/esm\.sh\/(@huggingface\/transformers)@[\d.]+$/, replacement: '$1' },
      ...(existsSync(nighthotel) ? [{ find: /^nighthotel\/(.*)$/, replacement: nighthotel + '$1' }] : []),
      ...(existsSync(avatar) ? [{ find: /^@metaroom\/avatar\/(.*)$/, replacement: avatar + '$1' }] : []),
      ...(existsSync(p2p) ? [{ find: /^@metaroom\/p2p\/(.*)$/, replacement: p2p + '$1' }] : [])
    ]
  },
  // オフラインでも開けるよう、metaroom の Service Worker を sw.js として置く
  // 素材（metaroom の assets/ と sample/assets/）を virtual:metaroom-assets として、
  // sample/avatars/ の VRM を virtual:metaroom-avatars として読み込めるようにする
  plugins: [samplePwaWorker(fileURLToPath(new URL('./sw.js', import.meta.url)), fileURLToPath(new URL('./public/', import.meta.url))), metaroomAssets(), metaroomAvatars({ compact: true })],
  server: { fs: { allow: ['..', '../../metaroom-p2p', '../../metaroom-avatar', '../../nighthotel'] } },
  // metaroom/… をこのリポジトリの src/ に解決するため、事前にまとめない
  optimizeDeps: { exclude: ['nighthotel'] },
  build: {
    outDir: '../dist-sample',
    emptyOutDir: true,
    target: 'es2022',
    // three.js だけで 500 kB を超える
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: libraryChunks } }
  }
});
