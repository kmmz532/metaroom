# script タグ版（metaroom.min.js）

ビルド環境なしで使える単一ファイル版。依存（three など）込みで1ファイルに固めてある。

```html
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  app.start();
</script>
```

- グローバル `Metaroom` に、通常の入口 `src/index.js` の公開API
  （`createMetaroom`、`createPlayer`、プラグインホストなど）が入る
- 加えて `Metaroom.THREE`、`Metaroom.createScreen`、`Metaroom.createHologram` を同梱する
- 例: [examples/script-tag](../examples/script-tag/README.md)

## ビルド

```sh
npm run bundle:build   # dist-bundle/metaroom.min.js
```

入口は `src/bundle.js`、設定は `vite.bundle.config.js`（IIFE、minify済み）。
`npm run sample:build` でも同じものを `dist-sample/metaroom.min.js` に出し、
サンプルと同じ場所（https://kmmz.jp/metaroom/metaroom.min.js）で配信される。
