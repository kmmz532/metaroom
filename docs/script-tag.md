# script タグ版（metaroom.min.js / metaroom.min.css / 任意のデフォルトアバター）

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
- アバター読み込み（`createAvatarLoader`、`installAvatarBar`）も入っている。
  デフォルトアバター一覧は本体に含めず、別タグで任意に読み込む（下の「アバター」）
- CSS を読み込まないと topbar などの標準HUDは素の見た目になる。CSS には
  アイコン（Font Awesome）とフォントの読み込みも含まれる
- 例: [examples/script-tag](../examples/script-tag/README.md)

## アバター

VRMのURLを直接指定できる。`createPlayer` の `avatar.defaultModels` に
`[{ id, name, height, url }]` を渡す（先頭が初期のアバター）。

```html
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, {
    avatar: { defaultModels: [
      { id: 'mine', name: 'Mine', height: 1.545,
        url: 'https://example.com/my-avatar.vrm' }
    ] }
  });
  Metaroom.installAvatarBar(app, player);
  app.start((dt) => player.update(dt));
</script>
```

デフォルトアバターは本体に付属しない。使いたい場合だけ別タグを追加で
読み込むと、一覧 `MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS` が使える。

```html
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script src="https://kmmz.jp/metaroom/metaroom-default-avatars.min.js"></script>
<script>
  const player = Metaroom.createPlayer(app, {
    avatar: { defaultModels: MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS }
  });
</script>
```

デフォルトVRM自体は安定したURLでも配信している
（https://kmmz.jp/metaroom/avatars/pixel.vrm など。紬・凪・カーネル・シェル）。
別の場所に置いた場合は
`MetaroomDefaultAvatars.defaultAvatarModels('https://example.com/avatars/')` で
置き場所だけ差し替えられる。npm利用時は `metaroom/default-avatars` 入口から
同じ一覧をimportできる。

上部のバー（topbar）のアバター読み込みボタン（モデル読込・フォルダ・
衣装切替・標準に戻す・アバター名）は `installAvatarBar` で足せる。
HTML に要素を書く必要はない。自分のモデルは topbar の「モデル読込」から
選ぶか、`player.avatar.pickFiles()` / `player.avatar.loadFiles(files)` で
読み込む。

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
npm run bundle:build   # dist-bundle/metaroom.min.js + metaroom.min.css
                       # + metaroom-default-avatars.min.js + avatars/*.vrm
```

入口は `src/bundle.js`（見た目は `src/bundle.css`）、設定は
`vite.bundle.config.js`（IIFE、minify済み）。デフォルトアバターの別タグは
入口 `src/bundle-default-avatars.js`、設定 `vite.default-avatars.config.js` で、
デフォルトVRM（`sample/avatars/*.vrm`）を同じ出力先の `avatars/` へコピーする。
`npm run sample:build` でも同じものを `dist-sample/` に出し、サンプルと
同じ場所（https://kmmz.jp/metaroom/metaroom.min.js と
https://kmmz.jp/metaroom/metaroom.min.css、
https://kmmz.jp/metaroom/metaroom-default-avatars.min.js、
https://kmmz.jp/metaroom/avatars/pixel.vrm など）で配信される。
