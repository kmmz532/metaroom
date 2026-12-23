# script タグ版（metaroom.min.js / metaroom.min.css）

ビルド環境なしで使える版。JS は依存（three など）込みで1ファイルに固めてあり、
見た目（標準HUDの topbar・ダイアログ・設定画面など）は別ファイルの CSS で配信する。

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  app.start();
</script>
```

- グローバル `Metaroom` に、通常の入口 `src/index.js` の公開API
  （`createMetaroom`、`createPlayer`、プラグインホストなど）が入る
- 加えて `Metaroom.THREE`、`Metaroom.createScreen`、`Metaroom.createHologram` を同梱する
- アバター読み込み（`createAvatarLoader`、`DEFAULT_AVATAR_MODELS`、
  `installAvatarBar`）も入っている（下の「アバター」）
- CSS を読み込まないと topbar などの標準HUDは素の見た目になる。CSS には
  アイコン（Font Awesome）とフォントの読み込みも含まれる
- 例: [examples/script-tag](../examples/script-tag/README.md)

## アバター

デフォルトVRMは安定したURLで配信している。

- https://kmmz.jp/metaroom/avatars/pixel.vrm （紬）
- https://kmmz.jp/metaroom/avatars/voxel.vrm （凪）
- https://kmmz.jp/metaroom/avatars/kernel.vrm （カーネル）
- https://kmmz.jp/metaroom/avatars/shell.vrm （シェル）

一覧は `Metaroom.DEFAULT_AVATAR_MODELS`（`[{ id, name, height, url }]`）で、
`createPlayer` の `avatar.defaultModels` にそのまま渡せる。別の場所に置いた
場合は `Metaroom.defaultAvatarModels('https://example.com/avatars/')` で
置き場所だけ差し替えられる。

上部のバー（topbar）のアバター読み込みボタン（モデル読込・フォルダ・
衣装切替・標準に戻す・アバター名）は `installAvatarBar` で足せる。
HTML に要素を書く必要はない。

```html
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, {
    avatar: { defaultModels: Metaroom.DEFAULT_AVATAR_MODELS }
  });
  Metaroom.installAvatarBar(app, player);
  app.start((dt) => player.update(dt));
</script>
```

自分のモデルは topbar の「モデル読込」から選ぶか、
`player.avatar.pickFiles()` / `player.avatar.loadFiles(files)` で読み込む。
アバターだけ単体で使う場合は `Metaroom.createAvatarLoader({ scene, camera,
renderer, parent, t, showToast, defaultModels })` も使える。

## スマホ用スティックとタッチボタン

スティックとタッチボタンは自動では作られない。`createPlayer` を使う場合は、
次の要素を `<body>` の中（初期化の `<script>` より前）に書く。見た目は
`metaroom.min.css` に含まれていて、タッチで操作しているときだけ表示される。
要素が無いと、スティックとボタン無しで動く。

```html
<div id="joystick-base" aria-hidden="true"><div id="joystick-knob"></div></div>
<div id="touch-actions" class="touch-controls">
  <button id="btn-touch-sit" class="btn" type="button">座る／立つ</button>
  <button id="btn-touch-prone" class="btn" type="button" aria-pressed="false">横になる</button>
  <button id="btn-touch-crouch" class="btn" type="button" aria-pressed="false">しゃがむ</button>
  <button id="btn-touch-jump" class="btn" type="button">ジャンプ</button>
</div>
```

ボタンの文字はそのまま書き換えてよい（「横になる」は状態に応じて
`createPlayer` 側が「起きる」に書き換える）。

## ビルド

```sh
npm run bundle:build   # dist-bundle/metaroom.min.js + metaroom.min.css + avatars/*.vrm
```

入口は `src/bundle.js`（見た目は `src/bundle.css`）、設定は
`vite.bundle.config.js`（IIFE、minify済み）。デフォルトVRM
（`sample/avatars/*.vrm`）は同じ出力先の `avatars/` へコピーされる。
`npm run sample:build` でも同じものを `dist-sample/` に出し、サンプルと
同じ場所（https://kmmz.jp/metaroom/metaroom.min.js と
https://kmmz.jp/metaroom/metaroom.min.css、
https://kmmz.jp/metaroom/avatars/pixel.vrm など）で配信される。
