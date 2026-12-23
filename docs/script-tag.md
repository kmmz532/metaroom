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
- CSS を読み込まないと topbar などの標準HUDは素の見た目になる。CSS には
  アイコン（Font Awesome）とフォントの読み込みも含まれる
- 例: [examples/script-tag](../examples/script-tag/README.md)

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
```

入口は `src/bundle.js`（見た目は `src/bundle.css`）、設定は
`vite.bundle.config.js`（IIFE、minify済み）。
`npm run sample:build` でも同じものを `dist-sample/` に出し、サンプルと
同じ場所（https://kmmz.jp/metaroom/metaroom.min.js と
https://kmmz.jp/metaroom/metaroom.min.css）で配信される。
