// script タグで読み込む単一ファイル版（metaroom.min.js）の入口。
// 中身は通常の入口 src/index.js と同じで、加えて THREE と
// スクリーン／ホログラムの生成関数を同梱する。アバター読み込み
// （createAvatarLoader・DEFAULT_AVATAR_MODELS・installAvatarBar）も
// 通常の入口から入る。デフォルトVRMは avatars/<id>.vrm で配信される。
// 見た目（標準HUDなど）は別ファイル metaroom.min.css として出るので、
// 使う側は <link> で読み込む（JS には埋め込まない）。
//   <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
//   <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
//   <script>
//     const app = Metaroom.createMetaroom({ title: 'my room' });
//     app.start();
//   </script>
import './bundle.css';

export * from './index.js';
export * as THREE from 'three';
export { createScreen } from './plugins/screen/surface.js';
export { createHologram } from './plugins/hologram/index.js';
