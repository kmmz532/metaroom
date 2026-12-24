# script タグで使う例

ビルドなしで、HTMLファイル1枚から metaroom を使う例。同梱の `plugin.js` を相対URLで読むため、`index.html` は https か localhost で配信して開く（`file://` ではプラグインが読めない）。

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, { touchControls: true, autoUpdate: true });
  app.start();
</script>
```

配信した `index.html` をブラウザで開くと、回る箱・ホログラムと標準HUD（topbarなど）が見える。チャット・マルチプレイ等の既定プラグインも入る（[docs/script-tag.md](../../docs/script-tag.md) の「既定プラグイン」）。
既定の明るさが入るのでライトは足さなくてよい。詳しくは
[docs/script-tag.md](../../docs/script-tag.md)。
見た目は `metaroom.min.css` を `<link>` で読み込む。`Metaroom` には通常の入口
（`createMetaroom` など）に加えて `THREE`、`createScreen`、`createHologram` が入っている。

アバターも使える。VRMのURLを直接指定する:

```html
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, {
    autoUpdate: true,
    avatar: { defaultModels: [
      { id: 'mine', name: 'Mine', height: 1.545,
        url: 'https://example.com/my-avatar.vrm' }
    ] }
  });
  Metaroom.installAvatarBar(app, player);
  app.start();
</script>
```

デフォルトアバターは本体に付属しない。使いたい場合だけ別タグ
`metaroom-default-avatars.min.js` を追加で読み込み、
`MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS` を渡す。

スマホ用スティックとタッチボタンは `createPlayer(app, { touchControls: true, autoUpdate: true })` で自動で作られる（HTMLに同じidの要素を書いておけばそれが使われる）。

プラグインはURLで指定できる。`index.html` は同梱の `plugin.js`（topbarに
helloボタンを足す例）を読み込んでいる:

```js
const app = Metaroom.createMetaroom({ title: 'my room', plugins: ['./plugin.js'] });
await app.pluginsReady; // 読み込み完了（失敗は理由付きでreject）
// 後から足す場合: await app.loadPlugin('https://example.com/my-plugin.js', { /* options */ });
```

プラグイン側はESモジュールで、default export にプラグイン
（`{ id, setup }`）か、それを返す関数を置く。詳しくは
[docs/script-tag.md](../../docs/script-tag.md)。
