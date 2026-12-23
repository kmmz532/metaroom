# script タグで使う例

ビルドも localhost もなしで、HTMLファイル1枚から metaroom を使う例。

```html
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  app.start();
</script>
```

`index.html` をブラウザで開くと、回る箱が見える。`Metaroom` には通常の入口
（`createMetaroom` など）に加えて `THREE`、`createScreen`、`createHologram` が入っている。
