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

アバターも使える。デフォルトVRMは
https://kmmz.jp/metaroom/avatars/pixel.vrm のような安定したURLで配信していて、
一覧は `Metaroom.DEFAULT_AVATAR_MODELS`。上部のバーのモデル読込ボタンは
`Metaroom.installAvatarBar(app, player)` で足せる。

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

スマホ用スティックとタッチボタンは自動では作られないので、`index.html` のように
要素を書いておく（`createPlayer` が拾い、タッチ操作のときだけ表示される）。

```html
<div id="joystick-base" aria-hidden="true"><div id="joystick-knob"></div></div>
<div id="touch-actions" class="touch-controls">
  <button id="btn-touch-sit" class="btn" type="button">座る／立つ</button>
  <button id="btn-touch-prone" class="btn" type="button" aria-pressed="false">横になる</button>
  <button id="btn-touch-crouch" class="btn" type="button" aria-pressed="false">しゃがむ</button>
  <button id="btn-touch-jump" class="btn" type="button">ジャンプ</button>
</div>
```
