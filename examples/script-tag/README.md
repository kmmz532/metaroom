# script タグで使う例

ビルドも localhost もなしで、HTMLファイル1枚から metaroom を使う例。

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, { touchControls: true });
  app.start((dt) => player.update(dt)); // createPlayer の更新は start に渡す
</script>
```

`index.html` をブラウザで開くと、回る箱・ホログラムと標準HUD（topbarなど）が見える。
既定の明るさが入るのでライトは足さなくてよい。詳しくは
[docs/script-tag.md](../../docs/script-tag.md)。
見た目は `metaroom.min.css` を `<link>` で読み込む。`Metaroom` には通常の入口
（`createMetaroom` など）に加えて `THREE`、`createScreen`、`createHologram` が入っている。

アバターも使える。VRMのURLを直接指定する:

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

デフォルトアバターは本体に付属しない。使いたい場合だけ別タグ
`metaroom-default-avatars.min.js` を追加で読み込み、
`MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS` を渡す。

スマホ用スティックとタッチボタンは `createPlayer(app, { touchControls: true })` で自動で作られる（HTMLに同じidの要素を書いておけばそれが使われる）。
