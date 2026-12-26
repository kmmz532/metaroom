// デフォルトアバター一覧だけの任意の別タグのビルド設定。
// 本体 metaroom.min.js には含めず、使う場合だけ追加で読み込む。
// デフォルトVRM（sample/avatars/*.vrm）も avatars/<id>.vrm として同じ
// 出力先へコピーし、安定したURLで配信する。
//   npm run bundle:build   → dist-bundle/metaroom-default-avatars.min.js + avatars/
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { compactVrm } from './src/vite/compact-vrm.js';

const avatarsDir = fileURLToPath(new URL('./sample/avatars/', import.meta.url));

// sample/avatars/ の VRM（頂点の値を丸めたもの）と一覧・ライセンスを、出力先の avatars/ へ置く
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
        if (/\.vrm$/i.test(file)) writeFileSync(join(dest, file), compactVrm(readFileSync(join(avatarsDir, file))));
        else if (file === 'avatars.json' || file === 'LICENSE')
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
    lib: {
      entry: fileURLToPath(new URL('./src/bundle-default-avatars.js', import.meta.url)),
      name: 'MetaroomDefaultAvatars',
      formats: ['iife'],
      fileName: () => 'metaroom-default-avatars.min.js'
    }
  }
});
