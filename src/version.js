// 版情報。VERSION は package.json の version と同じ値に保つ
// （test/script-tag-feedback.test.mjs が食い違いを検出する）。
// COMMIT はビルド時に vite の define で埋め込まれるコミットハッシュ。
// ビルドを通さない読み込み（開発時など）では 'dev' になる。
export const VERSION = '0.0.3';
export const COMMIT =
  typeof __METAROOM_COMMIT__ === 'string' && __METAROOM_COMMIT__ ? __METAROOM_COMMIT__ : 'dev';
// 表示用ラベル。例: v0.0.1 (36b46a61)
export const VERSION_LABEL = `v${VERSION} (${COMMIT.slice(0, 8)})`;
// app.config / Metaroom.VERSION_INFO として見える版情報
export const VERSION_INFO = Object.freeze({
  version: VERSION,
  commit: COMMIT,
  label: VERSION_LABEL
});
