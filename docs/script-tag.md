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

## ビルド

```sh
npm run bundle:build   # dist-bundle/metaroom.min.js + metaroom.min.css
```

入口は `src/bundle.js`（見た目は `src/bundle.css`）、設定は
`vite.bundle.config.js`（IIFE、minify済み）。
`npm run sample:build` でも同じものを `dist-sample/` に出し、サンプルと
同じ場所（https://kmmz.jp/metaroom/metaroom.min.js と
https://kmmz.jp/metaroom/metaroom.min.css）で配信される。
