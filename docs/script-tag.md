# script タグ版（metaroom.min.js / metaroom-core.min.js / metaroom.min.css / 任意のデフォルトアバター）

ビルド環境なしで使える版。JS は依存（three など）込みで1ファイルに固めてあり、
見た目（標準HUDの topbar・ダイアログ・設定画面など）は別ファイルの CSS で配信する。

最小の形（歩けるプレイヤー付き）。`createPlayer` は既定で、スマホ用
スティックとタッチボタン（`touchControls`）を作り、毎フレームの更新を
自動で登録して描画ループも始める（`autoUpdate`。`app.start()` は後から
呼んでもよい）。要らなければ `touchControls: false` / `autoUpdate: false`
で切れる。自分で `app.start((dt) => player.update(dt))` と渡す場合は
`autoUpdate: false` にすること（付けたままだと二重更新になる）。

```html
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app);
  app.start();
</script>
```

既定で半球光＋平行光が入るので、何も置かなくても暗くならない
（`createMetaroom({ lighting: false })` で切り、`app.lights` で調整できる）。
照明を自分で置く暗い場所では、`lighting: 0.15` のように明るさの倍率を指定する。`false` では、照明の届かない面が完全な黒になる。
壁や空のない方向には背景色が見える。背景色は `createMetaroom({ background: 0x101418 })` で指定する。既定は明るい灰色、`lighting` が `false` か0.5未満では黒に近い色とする。
描くのはカメラから30 m先までとする。街並みなど遠くまで見せる作品では、`createMetaroom({ viewDistance: 120 })` のように距離（m）を指定する。

JSは2種類ある。公開API・CSS（`metaroom.min.css` 共通）は同じで、
違いは既定プラグインの組（下の「既定プラグイン」）を含むかどうかだけ。

| ファイル | 中身 |
|---|---|
| `metaroom.min.js` | 全部入り。既定プラグイン（debug・chat・multiplayer 等）が入る |
| `metaroom-core.min.js` | 軽い版。既定プラグインなし。必要なものはURL指定や `host.use` で自分で足す |

軽い版では `plugins: { defaults: true }` や `plugins.options` を書くと
理由付きエラーになる（`defaults: false` はそのまま通るので、全部入り版から
差し替えるだけなら書き換えは要らない）。`Metaroom.DEFAULT_PLUGIN_IDS` と
`app.defaultPlugins` は空の一覧になる。

- グローバル `Metaroom` に、通常の入口 `src/index.js` の公開API
  （`createMetaroom`、`createPlayer`、プラグインホストなど）が入る
- 全部入り版は、標準の足音と効果音を含む（`createMetaroom` の `assets` で差し替えられる）
- 加えて `Metaroom.THREE`、`Metaroom.createScreen`、`Metaroom.createHologram` を同梱する
- アバター読み込み（`createAvatarLoader`）も入っている。
  デフォルトアバター一覧は本体に含めず、別タグで任意に読み込む（下の「アバター」）
- CSS を読み込まないと topbar などの標準HUDは素の見た目になる。CSS には
  アイコン（Font Awesome）とフォントの読み込みも含まれる
- 例: [examples/script-tag](../examples/script-tag/README.md)

## 最小のワールド

次の2つのファイルを同じフォルダーに保存し、`index.html` をダブルクリックで開く。サーバーは不要である。

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css">
<div id="canvas-container"></div>
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script src="cafe.js"></script>
<script>
  const app = Metaroom.createMetaroom({ title: 'my room', plugins: [pluginCafe()] });
  const player = Metaroom.createPlayer(app); // player.group.position が今の位置
  app.start();
</script>
```

```js
// cafe.js
function pluginCafe() {
  return {
    id: 'cafe',
    setup(context) {
      context.addFloor({ size: [8, 8], color: 0x9a7350 });
      context.objects.addBox({ position: [0, 0.5, -3], color: 0x39d5ff }); // 当たり判定付き
    }
  };
}
```

[プラグインAPI](plugin-api.md) の例にある `import` は、script版では `Metaroom` からの取り出しに置き換える（`const { THREE, EntityObject, ObjectView, Holdable } = Metaroom;`）。`setup(context)` の中は同じである。`host` は `app.host` とする。

参加者全員で共有する物を置いた例は [examples/script-tag](../examples/script-tag/README.md) にある。

描画先は、既定で `id` が `canvas-container` の要素とする。なければ自動で作成する。別の要素に描く場合は、`id` か要素を指定する。`createMetaroom` は `<head>` の中の `<script>` からも呼び出せる。ただし、`<script>` より後に書いた要素は参照できないため、自分で書いた要素やボタンを使用する場合は `<body>` の末尾で呼び出す。

```js
Metaroom.createMetaroom({ container: 'my-room' }); // <div id="my-room"></div>
```

描画は画面全体に広がる。ページの一部だけに表示する場合は `iframe` を使用する。

### プラグインの書き方（推奨）

- 関数名は `pluginCafe` のように `plugin` で始める。普通の `<script>` では、すべてのファイルが名前を共有するためである。
- `class` と定数は関数の中に書く。
- ファイル名は自由とする。
- 後から登録する場合は `app.host.use(pluginCafe())` とする。

### ファイルから直接開く場合の制限

- URLで指定したプラグイン（`plugins: ['./cafe.js']`）は読み込めない。普通の `<script src>` で読み込む。
- 自分のフォルダーにある画像・モデル・音声は、ブラウザーが読み込みを拒否する場合がある。`https:` の素材は、配信側が許可していれば使用できる。

制限を避けるには、ページを https か localhost で配信する。

配信ファイルは最大4時間キャッシュされる。直したはずなのに古い動きのときは、
ページのURLではなく JS と CSS の両方のURLに同じ `?v=2` のような値を付けて
読み直す（例: `metaroom.min.js?v=2` と `metaroom.min.css?v=2`）。

## 共通の部品の参照（`Metaroom.modules`）

プラグインから本体の部品を利用する場合は、`Metaroom.modules` から取り出す。キーはnpm版のimportと同じ名前とする。

```js
const { wrapAngle } = Metaroom.modules['metaroom/util.js'];
const { default: emoteCustomize } = Metaroom.modules['metaroom/plugins/emote-customize'];
```

- 部品の一覧は `src/bundle-modules.js` にある。全部入り版には、`player` を渡して登録する標準プラグイン（`avatar-picker`、`avatar-customize`、`emote-customize`、`expression-customize`）も含まれる。
- `metaroom` のソースを別途読み込んではならない。表情などの状態が本体と分離する。
- ES Modulesで書いたプラグインは、`three` と `metaroom/…` のimportを `Metaroom.modules` の参照に置き換えて1つのファイルにまとめると、npm版と同じソースをscript版でも利用できる。例: [nighthotelの `scripts/build.mjs`](https://github.com/kmmz532/nighthotel/blob/main/scripts/build.mjs)

## 既定プラグイン

全部入り版（`metaroom.min.js`）では、部屋としてすぐ使えるよう次のプラグインが既定で入る
（`Metaroom.DEFAULT_PLUGIN_IDS`、入った一覧は `app.defaultPlugins`）。
Core自体はプラグイン0個でも動く土台のままで、npm版・sampleには入らない。

| id | 内容 | 入る時 |
|---|---|---|
| `debug` | デバッグパネル（`?debug=1`）と設定の「デバッグ」 | `createMetaroom` |
| `emotes` | 標準エモートの登録 | `createMetaroom` |
| `gamepad` | ゲームコントローラーの移動・視点・操作 | `createMetaroom` |
| `command` | チャットの `/` コマンド | `createMetaroom` |
| `chat-markdown` | チャットのMarkdown表示 | `createMetaroom` |
| `chat` | チャット画面・吹き出し（topbarにボタン） | `createMetaroom` |
| `settings` | 設定画面への入口（topbar右端の歯車ボタン） | `createMetaroom` |
| `help` | 操作ガイド（中身＋topbarの「操作」ボタン） | `createMetaroom` |
| `menu` | アクションメニューへの入口（右下の「メニュー」ボタン・キー・標準項目） | `createMetaroom` |
| `audio` | 音（`playSfx`・音量設定・字幕。足音は素材がある部屋のみ） | `createMetaroom` |
| `stairs` | 階段の生成API（`addStairs`）と階段アニメーション（勾配で足の振り上げ・前傾） | `createMetaroom` |
| `photo` | 写真モードへの入口（右下の「写真」ボタン） | `createPlayer` の直後 |
| `avatar-loader` | アバター読み込み（モデル読込・フォルダ・衣装切替・標準に戻す・名前・ドロップ読み込み） | `createPlayer` の直後 |
| `vr` | VR（WebXR）の表示と入力。VRの中でも、メニュー・ダイアログ・持ち物欄をレーザーで操作できる。対応した環境でだけ、設定画面に「VR」を出す | `createPlayer` の直後 |
| `multiplayer` | ルーム作成・参加、参加者表示、共有する物の配信（topbarにボタン） | `createPlayer` の直後 |

`photo`・`avatar-loader`・`vr`・`multiplayer` はプレイヤーが要るので `createPlayer`（または
`playerControlPlugin`）の直後に入る。入るまでは
`app.pendingDefaultPlugins` に出る。共有する物（`context.entities`）は
この既定の `multiplayer` が参加者へ同期するので、URLプラグイン側で
マルチプレイを別に用意しなくてよい。同じページを開いた人同士が同じ部屋に
入れるよう、接続先（`idPrefix`）と表示名・共有設定の保存先はページの
パスから決める。ページを移しても招待コードを保ちたい場合は下の
`options` で `idPrefix` を明示する。

素材や配置に依存するもの（`shaders` の見た目、`avatar-customize` 等）は
既定に入れない。必要な部屋が自分で足す。`audio` は素材が無くても
URLの音・音量設定・参加者への共有再生が動くので既定に入れる
（足音は素材が渡された部屋でのみ鳴る）。

外し方・設定の仕方:

```js
const app = Metaroom.createMetaroom({
  title: 'my room',
  plugins: {
    exclude: ['chat'], // 既定から外す。同じidは後からも登録できない
    options: { multiplayer: { idPrefix: 'my-room-' } } // 既定プラグインへの設定
  }
});
// 全部切る場合: plugins: { defaults: false }
```

- `exclude` に既定でない id を書くと警告が出る（後から同じ id を登録
  しようとすると理由付きエラーになる点は同じ）。書き間違いの確認に使う。
- `options` に既定でない id を書く、`defaults: false` と `options` を
  併用する、`exclude` と `options` の両方に同じ id を書く、はいずれも
  理由付きエラーになる。
- `exclude` した id は後からも登録できないので、同じ id の自前プラグイン
  への差し替えはできない。自前のものを足す場合は別の id で読み込む。

## プラグインをURLで読み込む

公開されているプラグインは、URLで指定する。`plugins` には、URLとプラグインそのものを混ぜて書ける。
ページは https か localhost で配信する。

```html
<script>
  const app = Metaroom.createMetaroom({
    title: 'my room',
    plugins: [
      pluginCafe(),
      './my-plugin.js', // 相対URLはこのページ基準
      { url: 'https://example.com/other-plugin.js', options: { /* 設定 */ } }
    ]
  });
  app.pluginsReady.then((ids) => console.log('loaded', ids)); // 失敗は理由付きでreject
  app.start();

  // 後から足す場合（戻り値は { id, url, api }）
  // const { id, api } = await app.loadPlugin('https://example.com/late-plugin.js');
</script>
```

- `plugins` は書いた順に登録するので、`requires` のあるプラグインは
  依存先を先に書く。読み込みは非同期で `app.start()` を待たせない。
  完了を待つ場合は `await app.pluginsReady`（プラグインidの配列）。
  待たない場合も、失敗はコンソールに理由付きで出る。
- 同じURLは1回だけ読み込む。失敗したURLは覚えないので、直して再試行できる。
- 外す場合は `app.host.unload(id)`。
- 既定プラグインを外す・設定する場合は上の「既定プラグイン」を参照。
  URL読み込みと併用する場合は
  `plugins: { load: [...], exclude: ['chat'] }` の形で書く。

プラグイン側はESモジュールで、default export にプラグインそのもの
（`{ id, setup }`）か、それを返す関数を置く（名前付き export の
`plugin` / `createPlugin` でもよい）。`options` は関数と `setup` の
第2引数の両方に渡る。`setup` の中身は通常のプラグインと同じで、
context（`context.ui`・`context.render`・`context.hooks` など）だけを使う。

URLプラグインの中では `import 'three'` のような名前だけの import は
解決できない。THREE や同梱の生成関数は `globalThis.Metaroom` から取る:

```js
const { THREE, colliderFromObject, createScreen, createHologram } = globalThis.Metaroom;
```

```js
// my-plugin.js
export default function myPlugin(options = {}) {
  return {
    id: 'my-plugin',
    setup(context) {
      context.ui.frame.addButton({
        area: 'toolbar', label: options.label ?? 'hello',
        onClick: () => context.ui.showToast('hello')
      });
      return { hello: () => 'hi' }; // ほかのプラグイン・読み込み側へのAPI
    }
  };
}
```

`manifest` はURLプラグインには要らない（書いてもよい）。
`manifest.metaroomApi` の版（`^2.0.0` 等）はプラグインAPIの版で、
script版の配布物の版（`Metaroom.VERSION`、現在 `0.0.6`）とは別の番号。

安全面の注意:

- 読み込んだコードはページと同じ権限で動く。サンドボックスではないので、
  **信頼できるURLだけ**を指定すること。利用者が入力したURLをそのまま
  渡す形にしない。
- 読み込めるのは `https:` のURL（開発時の `localhost` の `http:` も可）と、
  それに解決される相対URLだけ。`javascript:`・`data:`・認証情報を含むURLは
  理由付きエラーになる。相対URLを使う場合はページ自体を https か
  localhost で配信すること（`file://` では読み込めない）。
- 別オリジンのプラグインには、配信側のCORS許可
  （`Access-Control-Allow-Origin`）が要る。取得に失敗した場合は
  URL・CORS・ネットワークの確認を促す理由付きエラーになる。

## 部屋・出入口・持てる物

npm版で `metaroom/plugins/…` から読み込む部品のうち、次のものは `Metaroom` に入っている。使い方はnpm版と同じである。

| 名前 | 内容 |
|---|---|
| `Metaroom.shadersPlugin` | [影と画面の効果](plugin-api.md#shaders-プラグイン) |
| `Metaroom.portalPlugin` | [部屋間の出入口](plugin-api.md#部屋間の移動portal) |
| `Metaroom.Holdable` / `Metaroom.Rolling` / `Metaroom.Carrier` | [持てる物・転がる物の部品](plugin-api.md#部品を付ける) |
| `Metaroom.EntityObject` / `Metaroom.ObjectView` | [共有する物](plugin-api.md#共有する物) |

出入口は `createPlayer` の後に登録する。`plugins` に書いた場合は、自動でその順番になる。

```js
const app = Metaroom.createMetaroom({
  plugins: [pluginCafe(), Metaroom.portalPlugin({ portals: [/* 出入口 */] })]
});
```

椅子とベンチは、置くときに `seat: true` を指定すると座れる。`X` キーか「座る」の案内で座る（[物を置く](#物を置く音を鳴らすthreejs-を直接触らない入口)）。

## 既定の操作

| 操作 | PC | タッチ |
|---|---|---|
| 移動・視点 | `W` `A` `S` `D`・ドラッグ | スティック・ドラッグ |
| 案内されている操作を実行する | `E`、右クリック、または案内を押す | 案内を押す |
| 複数の操作から選ぶ | `Q` | 一覧の行を押す |
| 座る・立つ／ジャンプ | `X`／`Space` | 右下のボタン |
| メニュー／チャット | `R`／`T` | 右下の「メニュー」／上部バーの「チャット」 |

キーは設定画面で変更できる。すべての一覧は、上部バーの「操作」で表示する。

## スクリーン／ホログラム

どちらも第1引数はオプションオブジェクト1つだけ（`app` は渡さない）。
置き場所は `group`（入れる先の `THREE.Group`。普通は `app.scene`）と
`position`（`[x, y, z]`・`{ x, y, z }`・`THREE.Vector3` のどれでもよい）。
クリックと浮遊アニメーションには `hooks: app.hooks` を渡す。

```js
const hologram = Metaroom.createHologram({
  group: app.scene, hooks: app.hooks, position: [0, 1.6, -3], width: 2.4, height: 1.5
});
hologram.setContent({ elements: [
  { type: 'text', text: '問題', size: 'title', align: 'center' },
  { type: 'button', label: 'A. …', onClick: () => choose(0) }
]});
// 素の面が要るときは createScreen（引数は同じ。opacity / sides / floating 等で見た目を決める）
const screen = Metaroom.createScreen({ group: app.scene, hooks: app.hooks, position: { x: 2, y: 1.6, z: -3 } });
```

主なオプション: `group`（必須）・`position`・`rotationY`・`width`・`height`・
`hooks`・`reach`（クリックが届く距離）・`opacity`・`sides`
（`'both'` 両面で読める／`'front'` 表だけ／`'double'` 裏は鏡像）・
`floating`（上下動。ホログラム既定オン、スクリーン既定オフ）。
未知のキーは理由付きエラーになる。

既定の色は水色の光る画面とする。設備や看板に使用する場合は、次の指定で場所に合わせる。

| 指定 | 内容 |
|---|---|
| `background` | 面の色。`'transparent'` で背景を透過し、後ろの物をそのまま見せる |
| `accent` | 枠とボタンの縁の色 |
| 要素の `style: { fill, stroke, color, fontScale, radius }` | 要素の塗り・縁・文字の色、文字の大きさの倍率、角の丸み |

```js
const panel = Metaroom.createScreen({
  group: app.scene, hooks: app.hooks, position: [0, 1.4, -2.9], width: 0.4, height: 0.3,
  background: '#2b2f33', accent: '#6d7378', sides: 'front'
});
const key = { fill: '#d8d8d0', color: '#222222', stroke: '#777777', radius: 6 };
panel.setContent({ elements: [{ type: 'row', children: [1, 2, 3].map((n) => (
  { type: 'button', label: String(n), style: key, onClick: () => press(n) }
)) }] });
```

ボタン自体を立体にする場合は、[見た目の部品を押す](plugin-api.md#見た目の部品を押す)を使用する。

## 物を置く・音を鳴らす（Three.js を直接触らない入口）

よくある物は `app.objects` にまとめた入口から置くのが推奨である。
当たり判定も既定で付くので、フックを書かなくてよい。置いた物は
`dispose()` で消せる（当たり判定も一緒に外れる）。プラグインの中では
`context.objects` が同じ入口になる。

```js
app.objects.addBox({ position: [0, 0.5, -3], color: 0x39d5ff }); // 箱（上に乗れる）
app.objects.addBox({ size: [2, 1, 1], position: [3, 0.5, -3], color: '#ff8800' });
app.objects.addSphere({ radius: 0.5, position: [-2, 0.5, -3] }); // 球
app.objects.addCylinder({ radius: 0.4, height: 1.2, position: [0, 0.6, -6] }); // 柱
// 箱・球・円柱の position は中心の位置。床に置く場合は、高さの半分を y とする
app.objects.addFloor({ size: [10, 10], position: [0, 0, 0], color: 0x334155 }); // 床の板。[幅, 奥行き]（判定なし）
const block = app.objects.addBox({ collider: false });           // 判定なしもできる
block.dispose();                                                  // 消す
// 近づくと案内が出る操作も付けられる（操作キーで run が呼ばれ、物そのものが渡る）
app.objects.addBox({ position: [2, 0.5, -3], interact: { verb: '開ける', run: (box) => {} } });
// 座れるベンチ（上面が座面になる）
app.objects.addBox({ size: [1.8, 0.45, 0.6], position: [-2, 0.225, -3], seat: true });
const sign = app.objects.addText('ようこそ', { position: [0, 2, -3], background: 'rgba(0,0,0,0.55)' });
sign.setText('またね');                                            // 看板の書き換え
app.objects.addLight({ position: [0, 3, -3], color: 0xffd9a0 });  // 明かり（点光源）
```

クラス形も同じ仕組みで使える。「作る」と「部屋に入れる」を分ける形で、
コンストラクタに `app` は渡さない。作っただけでは表示も当たり判定も
座席も操作も無く、`app.objects.add(...)` で有効になる（プラグインの中では
`context.objects.add(...)`）。`app.objects.remove(...)` で外すとまた
追加でき、`dispose()` で外して素材も破棄する。

```js
const { BoxObject, TextObject, LightObject } = Metaroom;
const bench = new BoxObject({ size: [1.8, 0.45, 0.6], position: [-2, 0.225, -3], seat: true });
const sign2 = new TextObject('ようこそ', { position: [0, 2, -3] });
sign2.setText('またね');
const lamp = new LightObject({ position: [0, 3, -3], color: 0xffd9a0 });
app.objects.add(bench);
app.objects.add(sign2);
app.objects.add(lamp);
app.objects.remove(bench); // 外すだけなら remove（また add できる）
bench.dispose();
```

自分で設計した物は、クラスを継承して作れる。座席・操作・`dispose()` は
継承したまま使えるので、部屋固有の物を自分のクラスとしてまとめられる。

```js
class MyBench extends Metaroom.BoxObject {
  constructor() {
    super({
      size: [1.8, 0.45, 0.6],
      position: [-2, 0.225, -3],
      color: 0x8a5a2b,
      seat: true,
      interact: { verb: '調べる', run: (bench) => {} } // bench は MyBench そのもの
    });
  }
}
const myBench = new MyBench();
app.objects.add(myBench);
myBench.dispose(); // 座席・操作・当たり判定も一緒に外れる
```

オブジェクト階層は確定である。例外の土台を作らない。

```text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
```

形のクラスは `BoxObject`・`SphereObject`・`CylinderObject`・`FloorObject`、
看板は `TextObject`、明かりは `LightObject` で、すべて `StaticObject`
（原則固定配置の物。形は `ShapeObject` 経由）の子である。
分類軸は原則固定かどうかであり、共有するかどうかではない。
StaticObject は「絶対に動かない」という意味でもなく、例外的に表示内容
などを共有しても分類は変わらない。座標が動く・共有される部分は
Entity 的であり、家具移動プラグインなどでそうなった時点で
`EntityObject`（[共有する物](plugin-api.md#共有する物)）へ昇格しうる。
スクリーン／ホログラムは表示面であり StaticObject で、内容の共有では
再分類しない。座標が動く・共有されるようになれば昇格の対象になる。
共通の土台 `StaticObject` は `object`（THREE 側の実体）・
`position`・`name`・`visible`・`added`・`disposed`・`remove()`・`dispose()` を持つ。形は
`mesh`・`collider`・`interactable`・`seat`・`setColor()`、看板は
`text`・`setText()`、明かりは `light`・`intensity`・`setIntensity()`・
`setColor()` も持つ。

NPC（参加者のいない身体）は `AvatarEntity`（`EntityObject` の子）で置く。
プレイヤーも同じ AvatarEntity で、違いは制御入力だけである。

```js
const npc = new Metaroom.AvatarEntity({ name: '案内人', position: [2, 0, -3] });
app.objects.add(npc);
npc.say('ようこそ');
app.objects.remove(npc);
```

`app.addBox(...)`・`context.objects.addBox(...)` の直下の関数形もそのまま使える。
名前空間形・クラス形・直下の関数形はどれも同じ仕組みで、戻り値と
オプションも同じである。既存のコードを移行する必要はなく、書きやすい形を
選んでよい。新しく書く場合は、API群の入口として `app.objects` /
`context.objects` にまとめる形を推奨する。

- `position` は `[x, y, z]`（省略すると目の前・床の上に置く）。`color` は
  `0x39d5ff` でも `'#39d5ff'` でもよい。`rotationY`（向き）・`opacity`（透明度）・
  `name` も指定できる。知らないオプションは理由付きエラーになる
- どの形も障害物になり、上に乗れる。乗れないようにする場合は `collider: { top: false }`、
  判定を付けない場合は `collider: false` とする
- 自分で作ったメッシュに判定だけ付ける場合は `app.objects.addCollider(mesh)`
  （クラス形は `const c = new Metaroom.Collider(mesh); app.objects.add(c);`、直下形 `app.addCollider(mesh)` も同じ）。
  `remove()` で外せる。`{ top: false }` で乗れない壁、`{ margin: 0.05 }`
  で少し広く、`{ follow: true }` で動く物（足場・扉）に追従する
- 判定は真上から見た外形に合う。円柱と球は円、回転した箱や三角柱はその形のままになる。
  高さ方向はまっすぐな柱として扱い、凹んだ形はへこみを埋めた外形になる
- `interact` で近くの操作を宣言できる。`{ verb, name?, run, reach? }` か関数の略記、
  複数の操作は配列で並べる。自分で作った物には
  `app.objects.addInteractable(mesh, { verb, run })`（`remove()` で外せる。
  クラス形 `new Metaroom.Interactable(mesh, { verb, run })` を作って `app.objects.add(...)`、直下形
  `app.addInteractable(mesh, { verb, run })` も同じ）。
  `dispose()` すると操作も一緒に外れる
- `seat: true` で座れる。座面の高さと向きは形から求める。幅が広い物には、0.55 mごとに1人が並んで座れる。変更する場合は、人数を `seat: { count: 2 }`、向きを `seat: { yaw: Math.PI }`
  （`faceYaw` も同じ意味）、座面の高さを `height`、位置のずれを `offset: [x, z]` で指定する。自分で作った物には
  `app.objects.addSeat(mesh)`（`remove()` で外せる。クラス形
  `new Metaroom.Seat(mesh)` を作って `app.objects.add(...)`、直下形 `app.addSeat(mesh)` も同じ）。
  `dispose()` すると座席も一緒に外れる
- `app.objects.addText('文字', { position, width, height, color, background, wall })`
  （クラス形 `new TextObject('文字', ...)` を作って `app.objects.add(...)`）で看板が出る。
  `wall: true` で近くの壁を探し、向きを合わせて表面に付ける（`rotationY` を指定した場合は奥行きだけを合わせる）。
  改行も可。`setText()` で書き換え、`dispose()` で消せる。`interact` も付けられる
- `app.objects.addLight({ position, color, intensity, distance })`
  （クラス形 `new LightObject(...)` を作って `app.objects.add(...)`）で点光源が出る。
  `type: 'directional'`（平行光）・`'ambient'`（全体光）も可。`dispose()` で消せる。
  戻り値はTHREEの光源で、`light.intensity = 0` のように後から変更できる
- 細かい見た目が要る場合は今までどおり `Metaroom.THREE` を直接使ってよい

### 部屋と壁

```js
const hall = app.objects.addRoom({
  size: [6, 8], height: 2.8, floor: 'tile',      // 内側の [幅, 奥行き]
  openings: {
    north: [{ at: 1, width: 1.2 }],              // 出入口
    east: [{ width: 2, height: 1, bottom: 1 }]   // 窓
  }
});
app.objects.addRoom({ size: [3, 4], beside: { room: hall, side: 'north', at: 1 }, floor: 'concrete' }); // hall の北隣
app.objects.addWall({ from: [-3, 1], to: [3, 1], openings: [{ width: 1 }] });                      // 仕切り
```

- 向きは、`north` が -Z（最初の正面）、`south` が +Z、`east` が +X、`west` が -X とする
- 開口部の `at` は壁の中央からの距離（m。東か南が正。`addWall` では `from` から `to` の向きが正）、`bottom` は床からの高さとする。`height` の既定は2.1 m。`bottom` が0の開口部は通れる。`bottom` を指定した開口部のうち、幅0.6 m・高さ1.8 m以上のものは階段の上などの出入口として通れ、それより小さいものは窓として通れない
- 壁は内側の広さの外に厚み（`thickness`、既定0.2 m）を持つ。`beside` を指定すると、`room` の `side` 側に、壁を1枚共有して並べる。`position` は指定しない。`at` は横のずれで、出入口の `at` と同じ値にすると出入口が中央になる。共有する壁の出入口は、先に作る広いほうの部屋の `openings` に指定する
- 壁に物を付けるときは、戻り値の `onWall(向き, { at, y, out })` を使用する。部屋の内側の壁の表面の `position` と、内側を向く `yaw` を返す。`at` は開口部と同じ横のずれ、`y` は床からの高さ（既定1.4 m）、`out` は表面から離す距離とする。出入口や窓の中を指定するとエラーになる。例: `app.objects.addText('出口', { ...hall.onWall('north', { at: 2, y: 2 }), width: 0.6 })`
- 出入口に扉を置くときは、戻り値の `doorways` を使用する。出入口の位置・向き・幅・高さが向きごとの配列で入っており、扉と開口部の寸法が一致する。`const [entry] = hall.doorways.north; const door = new Door(entry); app.entities.place('door', door, { position: entry.position, yaw: entry.yaw, view: new DoorView(door) })`
- `wall`・`floor`・`ceiling` は質感の名前か `{ surface, color }` とする。`floor` と `ceiling` は `false` で省く。屋外に続く場所は `ceiling: false` とし、`daylight` プラグインで空を出す
- 戻り値は `{ floor, ceiling, walls: { north, south, east, west }, position, size, height, dispose() }` とする。`position` を基準にすると、部屋の中の物の位置を計算しやすい。`floor` などは個々のメッシュである。`addWall` は壁のメッシュを返す。どちらも `dispose()` で消せる

### 手に取って見る・文章を読ませる

`interact` に `examine: true` を指定すると、操作した物が目の前へ持ち上がる。もう一度操作するか、離れると元の場所へ戻る。紙・鍵・写真・モデルなど、物の種類を問わない。

```js
app.objects.addBox({ size: [0.12, 0.02, 0.05], position: [1, 0.76, -1.5], interact: { name: '鍵', examine: true } });
app.objects.addInteractable(model, { verb: '調べる', name: '古い時計', examine: true }); // 自分で作った物・モデル

// 紙。題名と本文を書き、机の上面に水平に置く
app.objects.addText('照明 → 改札 → 放送 の順に入れること。', {
  title: '係員のメモ', paper: true, flat: true, position: [0, 0.75, -1.5],
  interact: { verb: '読む', name: '係員のメモ', examine: true }
});
```

- 平たい物は広い面を、それ以外は正面（+Z）を斜めに向けて見せる。持ち上がった物は、操作した本人の画面にだけ表示する
- `run` は省略できる。指定した場合は、手に取ったときに呼ぶ
- `addText` の `paper` は紙の見た目とする。`true` か紙の色を指定する。既定の大きさはA4。改行は自動で行い、長い文章は紙に収まるまで文字を小さくする。壁に貼る場合は `flat` の代わりに `wall: true` を指定する
- ダイアログは、名前の入力や設定など、空間の中の物で表しにくいものに使用する

### モデルと画像を置く

`addModel` には、モデルのURLか、`createMetaroom({ assets })` に渡した素材の名前を指定する。

```js
app.objects.addModel('./train.glb', { height: 3.2, position: [6, -1.1, 0], rotationY: Math.PI / 2 });
```

- モデルの形式は `.glb` または `.gltf` とする。`.gltf` は、参照する `.bin` と画像を元の配置のまま同じフォルダーに入れる。`.fbx`・`.obj`・`.blend` は、Blenderなどで `.glb` に書き出す
- `position` は底面の中央。`width`・`height`・`depth`（m）のうち1つを指定すると、比率を保って大きさを合わせる
- `collider` の既定は `true` で、全体を囲む箱の当たり判定になる。中へ入れる車両や建物は `false` とし、壁と床を `addBox` で作る
- `seat`・`interact`・`collider` は、`addBox` などと同じ指定で使える。椅子とベンチのモデルは `seat: true` で座れる
- 同じモデルは、何個置いても1度だけ読み込む。`dispose()` で消せる。アニメーションは `animations` に入る
- 戻り値は `THREE.Group` で、`position`・`rotation`・`visible` を直接変更できる。`ready` で読み込みの完了を待てる（省略可）。読み込めない場合は、理由をConsoleに表示する
- 1つにまとまったモデルの扉や蓋は、`Metaroom.detachParts(model, pick)` で切り離して動かせる。`pick` は、形がつながった部品ごとに中心と大きさ（モデルから見たm）を受け取り、切り離す部品の名前か `null` を返す

  ```js
  const train = app.objects.addModel('train', { height: 4.9, collider: false });
  await train.ready;
  const { door } = Metaroom.detachParts(train, (center, size) => (size.y > 2 && center.z > 8 ? 'door' : null));
  door.position.z += 0.7; // モデルから見た向きに動く
  ```

- 金属の材質（`metalness` が高い物）は、環境光（`ambient`・`hemisphere`）を反射する。環境光のない部屋では黒く見える

#### 直接開くページで素材を使用する

`index.html` を直接開いたページ（`file://`）では、ブラウザーの制限により、手元のファイルをURLで読み込めない。素材をデータURLに変換し、JavaScriptファイルとして読み込む。変換の方法は問わない。Webサイトとして公開するだけの場合は、変換は不要である。

変換には、次の道具を利用できる。フォルダーの中身を、1つの `assets.js` にまとめる。

- [素材をまとめるページ](https://kmmz.jp/metaroom/embed.html)：フォルダーを置いて保存する
- Node.jsのコマンド

  ```sh
  curl -O https://kmmz.jp/metaroom/embed-assets.mjs
  node embed-assets.mjs assets assets.js
  ```

モデルに入っている画像は、ファイルが小さくても、GPUでは縦横の画素数の分だけメモリを使う（1024×1024で1枚 5.3 MB）。metaroomのリポジトリの `node scripts/shrink-model-textures.mjs <model.glb>` は、長い辺を512画素までに縮め、1色だけの画像を 4×4 にする。

素材の名前は、フォルダーからのパスから拡張子を除いたものになる。

```html
<script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
<script src="assets.js"></script>
<script>
  const app = Metaroom.createMetaroom({ assets: MetaroomAssets });
  // assets/train.glb
  app.objects.addModel('train', { height: 3.2, position: [6, -1.1, 0] });
  // assets/images/poster.jpg
  const poster = new Metaroom.THREE.TextureLoader().load(app.assets.url('images/poster'));
  // assets/sounds/bell.mp3
  app.host.plugins.get('audio').playSfx('sounds/bell');
</script>
```

#### 素材のライセンス

外部のモデル・画像・音声は、CC0など再配布できるライセンスを確認し、出典とライセンスを記録する。

### 位置を合わせる・置き間違いを調べる

壁に付ける物や台に置く物は、おおよその位置に置いてから、面に合わせる。壁・床・台を先に置く。

```js
scene.add(poster, vase);                 // 自分で作った THREE.Mesh や Group
app.objects.attachToWall(poster);        // 近くの壁を探し、向きを合わせて表面に付ける
app.objects.attachToFloor(vase);         // 真下の床や台の上面に置く
app.objects.inspect();                   // 部屋を作り終えた後に呼ぶ
```

- 面が見つからない場合は位置を変えず、理由をConsoleに表示して `false` を返す
- `attachToWall` の2つ目の引数に `{ keepYaw: true }` を渡すと、向きを変えない
- `inspect()` は、次の間違いをConsoleに示し、`[{ kind, at, size, what }]` を返す。`what` は「置いた物の名前かID/部品」とする

  | `kind` | 内容 |
  |---|---|
  | `face` | 同じ面で重なり、ちらつく物 |
  | `sign` | 物に遮られた看板 |
  | `float` | 何にも触れず宙に浮いた物。部品だけが浮いている場合は、本体の位置を先に確かめる |
  | `sunk` | 半分が床に埋まった物 |
  | `buried` | 壁や箱の中に全体が入り、見えない物（操作する物・押す部品・絵や文字の面・直接置いた物） |
  | `door` | 前後を物にふさがれ、歩いて通れない扉 |

- 意図して浮かせる物は `userData.floating = true` とする。報告を消すためには使用しない。中の部品も検査の対象から外れる
- 自作の扉は、見た目の `userData.passage = { width }` で検査の対象になる。原点は開口部の床の中央とする

### 最後まで進めるかを確かめる

[scripts/play-world.mjs](../scripts/play-world.mjs) は、インストール済みのChromeで部屋を開き、参加者と同じ入力で歩いて操作する。Node.js 22以降で動く。リポジトリの外で使用する場合は、`play-world.mjs`・`chrome.mjs`・`local-broker.js` を同じフォルダーに置く。

```text
# play.txt: 1行に1つの手順を書く
go:3.5,-6.6
press:ticket-pad/1 7 4 8
use:切符
expect:app.entities.get('ticket').state.taken
shot:shots/gate.png
```

```sh
node play-world.mjs index.html @play.txt
node play-world.mjs index.html --people 2 @play-two.txt   # 2人をつないで確かめる。who:2 で操作する人を替える
```

- 壁や段差で進めない、操作が案内に出ない、部品が見えないなどの理由で進めなければ、その手順で止まり、理由と画像を示す
- 手順の一覧は、ファイルの先頭に記載している
- `save:a.json` で物の状態と位置を保存し、次回は `load:a.json` でそこから始められる。作る途中の確認に使用し、完成の確認は最初から行う
- 確かめられるのは、書いた手順で進めることである。手掛かりから答えが分かるか、面白いかは確かめられない

### 高さの違う床

アバターは、上面のある当たり判定に立つ。`addBox` の箱は上に立てるため、高さの違う床は箱で作る。
`addFloor` は見た目だけの板である。何もない場所の床の高さは0とする。

1段で上れる高さは0.12 mまでとする。それより高い段差には、`stairs` プラグインの階段などを置く。
ホームと線路のように、床の一部を低くする場合は、低い床と、縁になる高い床の両方を箱で作る。

```js
app.objects.addBox({ size: [8, 1.3, 20], position: [0, -0.65, 0], surface: 'tile' });      // ホーム。上面の高さ0
app.objects.addBox({ size: [4, 0.2, 20], position: [6, -1.2, 0], surface: 'gravel' });     // 線路。上面の高さ -1.1
```

落ちてほしくない縁には、見えない柵（`opacity: 0` の箱）を置く。

音は `audio` プラグインの `playSfx` で鳴らす（全部入り版では既定で入る。
軽い版 `metaroom-core.min.js` には入らない）。素材の名前か音声ファイルのURLを渡す。
ブラウザの決まりで、最初の操作（タップ・クリック・キー）の後から鳴る。

```js
const audio = app.host.plugins.get('audio');
audio.playSfx('./bell.mp3', { volume: 0.8, rate: 1.2, pan: -0.5, delay: 0.2 });
const rain = audio.playSfx('./rain.mp3', { loop: true, volume: 0.3 });
rain.stop();
// マルチプレイの参加者にも鳴らす。at は音の位置（遠い人には小さく聞こえる）
audio.playSfx('./bell.mp3', { shared: true, at: [0, 1, -3], volume: 0.8 });
```

- `volume`（音量、既定 1。`gain` は同じ意味の旧名）・`rate`（再生速度）・
  `pan`（左右 -1〜1）・`delay`（遅らせる秒数）・`loop`（繰り返し。自分の画面だけ）・
  `shared`（参加者にも鳴らすか。`at` を渡した場合は既定で送り、`shared: false` で止める。
  `share` は同じ意味の旧名）・`at`（音の位置。`[x, y, z]` か `{ x, y, z }`）
- 戻り値の `stop()` で止められる。全体の音量は設定の「サウンド」で変えられる
- 外したい場合は `plugins: { exclude: ['audio'] }`

プラグインの中では `context.objects.addBox(...)` が同じ入口になる。
クラス形はコンストラクタに `app` を渡さず、設定だけを渡して作り、`context.objects.add(...)` で入れる
（例: `context.objects.add(new Metaroom.BoxObject({ position: [0, 0.5, -3] }))`。
継承した自分のクラスでも同じ）。`context.addBox` の直下形も使える。
音は `context.plugin('audio', { optional: true })?.playSfx(...)` と取る。

## topbar（標準HUD）の見た目

topbar 本体は `#top-bar`（包む `#top-area`、表示ボタン `#top-bar-handle`）。
表示中は `body` に `top-bar-visible`、固定中は `top-bar-pinned` が付く。
z-index は 20（スティック 30、ダイアログ 50）。自前のCSS（Tailwind等）と
重なる場合はこの値を基準に調整する。表示の仕方は
`app.frame.setTopBarMode('always' | 'auto' | 'hidden')`、
ボタン追加は `app.frame.addButton({ area: 'toolbar', label, icon, onClick })`。既存のボタンを消す・書き換える・足すのはフック `top-bar:buttons`（ボタンの宣言の配列の書き換え。`app.hooks.filter('top-bar:buttons', ...)`。詳しくは plugin-api.md の「上部バーのボタンの書き換え」）。

右下のボタン列（`#view-bar`）には、`createPlayer` が視点切替ボタン
（1人称・2人称・3人称を順に切り替え、今の視点を表示）を自動で足す。
HTMLに `btn-view` 要素を書く必要はない（既にあればそれを使う）。
出したくない場合は `createPlayer(app, { input: { viewButton: null } })`。

## 版の指定とキャッシュ

配信URLは3通りある（CSS・デフォルトアバター別タグも同じ並び）。

- `https://kmmz.jp/metaroom/metaroom.min.js` … ルート。常に最新
- `https://kmmz.jp/metaroom/latest/metaroom.min.js` … 最新であることを明示
- `https://kmmz.jp/metaroom/0.0.6/metaroom.min.js` … 版番号で固定。公開後に内容は変わらない
- 軽い版も同じ並び（`metaroom-core.min.js` / `latest/metaroom-core.min.js` /
  `0.0.6/metaroom-core.min.js`）
  （番号は `package.json` の `version`。現在の版は `Metaroom.VERSION` で確認できる）

公開中のページでは版を固定する。ルートと `latest/` は `main` への変更のたびに更新され、
ページが動作しなくなる可能性がある。版を固定する場合は、JS・CSS・別タグすべてを同じ版番号フォルダから読む。
デフォルトアバターのVRM（`avatars/`）は全版で共通であり、固定の対象に含まない。
配信ファイルは更新されるので、ルート／latest ではブラウザキャッシュで
古い版を掴むことがある。最新を確実に読ませたい場合は URL に版や日付を
付ける（例: `latest/metaroom.min.js?v=20261223`。CSSも同じ値を付ける）。

### 版上げと git tag の運用

版番号は `0.0.1` から数える。配布物を固定できる版として出すときは、
次の順で上げる。

1. `package.json` と `package-lock.json` の `version`、`src/index.js` の
   `VERSION`、この文書の版URLを同じ番号に揃える
   （テストが `package.json` と `VERSION` の食い違いを検出する）。
2. その変更を `main` に入れる。
3. そのコミットに `v<版番号>` の git tag を付けて push する
   （例: `git tag v0.0.6 && git push origin v0.0.6`）。
   tag は後から動かさない。直しが要る場合は次の版番号を上げる。
4. tag を push すると GitHub Actions（`.github/workflows/release.yml`）が
   tag と `package.json` / `src/version.js` の版番号が揃っているか確かめ、
   配布物（JS 2種・CSS・デフォルトアバター別タグ）を GitHub Release に公開する。
   続いてPagesを更新し、公開した配布物をそのまま版番号フォルダに配信する。

版情報は実行時にも見える。`Metaroom.VERSION`（版番号）、
`Metaroom.COMMIT`（ビルドしたコミットハッシュ。開発時は `dev`）、
`Metaroom.VERSION_INFO` と `app.config`（どちらも `{ version, commit, label }`）。
表示用ラベルは `Metaroom.VERSION_LABEL` / `app.config.label` で、
`v0.0.6 (36b46a61)` の形（コミットハッシュは先頭8文字）。

版番号フォルダには、GitHub Releaseで公開した版だけを置く。公開後に `main` を変更しても内容は変わらない。
ルートと `latest/` は常時最新で、tag の有無によらず更新される。

## アバター

VRMのURLを直接指定できる。`createPlayer` の `avatar.defaultModels` に
`[{ id, name, height, url }]` を渡す（先頭が初期のアバター）。
読み込みは `createPlayer` が自動で始める（`avatar: { restore: false }` で止め、
`player.avatar.restore()` を自分で呼ぶ形にもできる）。読み込み中は
`player.avatar.isLoading()` が true、表示できたら `player.avatar.modelId` に
モデルの id が入る（読み込み前は null）。

```html
<script>
  const app = Metaroom.createMetaroom({ title: 'my room' });
  const player = Metaroom.createPlayer(app, {
    avatar: { defaultModels: [
      { id: 'mine', name: 'Mine', height: 1.545,
        url: 'https://example.com/my-avatar.vrm' }
    ] }
  });
  app.start();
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
（https://kmmz.jp/metaroom/avatars/pixel.vrm など。ピクセル・ボクセル・カーネル・シェル）。
別の場所に置いた場合は
`MetaroomDefaultAvatars.defaultAvatarModels('https://example.com/avatars/')` で
置き場所だけ差し替えられる。npm利用時は `metaroom/default-avatars` 入口から
同じ一覧をimportできる。

上部のバー（topbar）のアバター読み込み（モデル読込・フォルダ・衣装切替・
標準に戻す・アバター名・画面へのドロップ読み込み）は、全部入り版では
既定プラグイン `avatar-loader` が `createPlayer` の直後に出す。HTML に要素を
書く必要はない。外す場合は `plugins: { exclude: ['avatar-loader'] }`。
軽い版やnpm版では `metaroom/plugins/avatar-loader` を自分で登録する。
自分のモデルは topbar の「モデル読込」から
選ぶか、`player.avatar.pickFiles()` / `player.avatar.loadFiles(files)` で
読み込む。

## スマホ用スティックとタッチボタン

スティックとタッチボタン（座る／立つ・横になる・しゃがむ・ジャンプ）は
`createPlayer` が既定で、要素が無ければ自動で作る（`touchControls: false`
で作らない）。
見た目は `metaroom.min.css` に含まれていて、タッチで操作しているときだけ
表示される。自分でHTMLに書きたい場合は、次の要素を `<body>` の中
（初期化の `<script>` より前）に書く（既にある要素はそのまま使われる）。

```html
<div id="joystick-base" aria-hidden="true"><div id="joystick-knob"></div></div>
<div id="touch-actions" class="touch-controls">
  <button id="btn-touch-sit" class="btn" type="button">座る／立つ</button>
  <button id="btn-touch-prone" class="btn" type="button" aria-pressed="false">横になる</button>
  <button id="btn-touch-crouch" class="btn" type="button" aria-pressed="false">しゃがむ</button>
  <button id="btn-touch-jump" class="btn" type="button">ジャンプ</button>
</div>
```

ボタンは絵で表示し、文字は読み上げに使用する（「横になる」は状態に応じて
`createPlayer` 側が「起きる」に書き換える）。絵は CSS 変数 `--touch-icon` で変更できる。
`#touch-actions` に追加したボタンは、標準のボタンの上に文字で並ぶ。絵で表示する場合は
`touch-icon` クラスを付け、`--touch-icon` に画像を指定する。使わない間は `hidden` で隠す。

視点回転の感度は `createPlayer(app, { lookSensitivity: 1.5 })` で倍率
（0.2〜3、既定 1）を指定できる。ユーザーが設定画面で変えた保存値が
あればそちらが優先される。

## ビルド

```sh
npm run bundle:build   # dist-bundle/metaroom.min.js + metaroom-core.min.js
                       # + metaroom.min.css + metaroom-default-avatars.min.js
                       # + avatars/*.vrm
```

入口は `src/bundle.js`（全部入り）と `src/bundle-core.js`（軽い版。
見た目はどちらも `src/bundle.css`）、設定は `vite.bundle.config.js` と
`vite.bundle-core.config.js`（IIFE、minify済み）。デフォルトアバターの別タグは
入口 `src/bundle-default-avatars.js`、設定 `vite.default-avatars.config.js` で、
デフォルトVRM（`sample/avatars/*.vrm`）を同じ出力先の `avatars/` へコピーする。
`npm run sample:build` でも同じものを `dist-sample/` に出し、サンプルと
同じ場所（https://kmmz.jp/metaroom/metaroom.min.js 、
https://kmmz.jp/metaroom/metaroom-core.min.js と
https://kmmz.jp/metaroom/metaroom.min.css、
https://kmmz.jp/metaroom/metaroom-default-avatars.min.js、
https://kmmz.jp/metaroom/avatars/pixel.vrm など）で配信される。
