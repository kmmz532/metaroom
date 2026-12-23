// デフォルトアバター一覧だけの任意の別タグ。本体 metaroom.min.js には
// 含めない。使う場合だけ追加で読み込む:
//   <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
//   <script src="https://kmmz.jp/metaroom/metaroom-default-avatars.min.js"></script>
//   <script>
//     const player = Metaroom.createPlayer(app, {
//       avatar: { defaultModels: MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS }
//     });
//   </script>
export * from './avatar/default-models.js';
