// 単一ファイル版 metaroom.min.js のビルド設定。
// 依存（three など）込みで1ファイルに固め、グローバル Metaroom として公開する。
// 見た目は metaroom.min.css として別ファイルで出す（JS には埋め込まない）。
// デフォルトVRM（sample/avatars/*.vrm）は avatars/<id>.vrm として同じ出力先へ
// コピーし、https://kmmz.jp/metaroom/avatars/pixel.vrm のような安定したURLで
// 配信する（Metaroom.DEFAULT_AVATAR_MODELS の url が指す先）。
//   npm run bundle:build   → dist-bundle/metaroom.min.js + metaroom.min.css + avatars/
// sample:build からも呼ばれ、dist-sample/ に出て配信される。
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const avatarsDir = fileURLToPath(new URL('./sample/avatars/', import.meta.url));

// sample/avatars/ の VRM と一覧・ライセンスを、出力先の avatars/ へそのまま置く
function copyDefaultAvatars() {
  let outDir = 'dist-bundle';
  return {
    name: 'metaroom-copy-default-avatars',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      if (!existsSync(avatarsDir)) return;
      const dest = join(outDir, 'avatars');
      mkdirSync(dest, { recursive: true });
      for (const file of readdirSync(avatarsDir)) {
        if (/\.vrm$/i.test(file) || file === 'avatars.json' || file === 'LICENSE')
          copyFileSync(join(avatarsDir, file), join(dest, file));
      }
    }
  };
}

export default defineConfig({
  plugins: [copyDefaultAvatars()],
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
