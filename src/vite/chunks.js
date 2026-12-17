// Vite の設定（vite.config.js）で使用する。ブラウザーでは読み込まない。
// 変更の少ない three.js と three-vrm を別のファイルに分け、アプリの更新時に読み込み直す量を減らす。
// three/addons は、後から読み込む物（FBXLoader など）を含むため分けない
const LIBRARIES = /\/node_modules\/(three\/build|@pixiv\/three-vrm[^/]*)\//;

// build.rollupOptions.output.manualChunks に渡す関数
export function libraryChunks(id) {
  return LIBRARIES.test(id.replaceAll('\\', '/')) ? 'three' : undefined;
}
