# script タグで使う例

ビルドも localhost もなしで、HTMLファイル1枚から metaroom を使う例。

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  app.start();
</script>
```

`index.html` をブラウザで開くと、回る箱と標準HUD（topbarなど）が見える。
見た目は `metaroom.min.css` を `<link>` で読み込む。`Metaroom` には通常の入口
（`createMetaroom` など）に加えて `THREE`、`createScreen`、`createHologram` が入っている。
