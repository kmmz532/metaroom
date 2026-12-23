// script タグ1行で読み込む単一ファイル版（metaroom.min.js）の入口。
// 中身は通常の入口 src/index.js と同じで、加えて THREE と
// スクリーン／ホログラムの生成関数を同梱する。
//   <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
//   <script>
//     const app = Metaroom.createMetaroom({ title: 'my room' });
//     app.start();
//   </script>
export * from './index.js';
export * as THREE from 'three';
export { createScreen } from './plugins/screen/surface.js';
export { createHologram } from './plugins/hologram/index.js';
