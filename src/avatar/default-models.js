// 標準アバター（デフォルトVRM）の一覧。createPlayer の avatar.defaultModels に
// そのまま渡せる形（[{ id, name, height, url }]）で、先頭が初期のアバターになる。
// ファイル本体は sample/avatars/ にあり、ビルドで avatars/<id>.vrm として
// 配信される（vite.bundle.config.js）。表示名と身長は sample/avatars/avatars.json と
// 同じ値に保つ（test/bundle.test.mjs が食い違いを検出する）。
//
//   const player = Metaroom.createPlayer(app, {
//     avatar: { defaultModels: MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS }
//   });
//
// 別の場所に置いた場合は defaultAvatarModels('https://example.com/avatars/') の
// ように置き場所を渡すと、url だけ差し替えた一覧が返る。

export const DEFAULT_AVATAR_BASE_URL = 'https://kmmz.jp/metaroom/avatars/';

const MODELS = [
  { id: 'pixel', name: 'ピクセル', height: 1.545 },
  { id: 'voxel', name: 'ボクセル', height: 1.545 },
  { id: 'kernel', name: 'カーネル (Clubroom)', height: 1.545 },
  { id: 'shell', name: 'シェル (Clubroom)', height: 1.545 }
];

export function defaultAvatarModels(baseUrl = DEFAULT_AVATAR_BASE_URL) {
  const base = String(baseUrl).replace(/\/?$/, '/');
  return MODELS.map((model) => ({ ...model, url: `${base}${model.id}.vrm` }));
}

export const DEFAULT_AVATAR_MODELS = defaultAvatarModels();
