# プラグインの API

metaroom の機能は、プラグインから登録（register）とフック（hook）を通して拡張する。プラグインはコアの内部を直接 import せず、`setup` に渡される context だけを使用する。

公開APIの安定性は名前ごとに決まっている。`Metaroom.apiStability('createPlayer')` のように引ける（`stable` / `experimental`、入口に無い名前は `internal` で互換性は保証しない）。分類の正本は `src/api-stability.js` で、入口から出る名前が未分類だとテストが落ちる。`metaroom/…` のファイル単位の入口は `package.json` の `exports` に記載したものだけを公開し、すべて `experimental` とする。記載のないファイルは内部であり、importできない。`experimental` を使う場合は版を固定すること（[版の指定](script-tag.md)）。

## プラグインの形式

```js
export default function myPlugin(options = {}) {
  return {
    id: 'my-plugin',
    requires: ['chat'], // 先に登録されている必要があるプラグイン（省略可）
    optional: ['multiplayer'], // あれば使うプラグイン（省略可）。loadPlugins はこれらを先に読み込む
    hooks: ['my-plugin:change'], // このプラグインが定義するフック名（省略可）
    lang: { ja_jp, en_us }, // 言語ファイル（省略可）。host.use で登録するときに追加する
    setup(context, options) {
      // 登録とフックはここで行う。戻り値はほかのプラグインに公開する API とする
      return { hello: () => 'hi' };
    }
  };
}
```

- `id` は一意とする。同じ `id` のプラグインは登録できない。
- `setup` は Promise を返してもよい。その場合、`host.ready()` で完了を待つ。
- 物の多い部屋は、`*setup(context)` と書き、区域ごとに `yield;` で区切る。区切りごとに画面へ戻るため、組み立ての間も画面が固まらない。最初の `yield` までは、登録と同時に実行する。部屋の登録など、ほかの処理がすぐ参照するものは、最初の `yield` より前に置く。組み立てが終わるまで、更新と描画を行わずに「読み込み中」を表示し、その間は `app.isPreparing()` が `true` を返す。招待リンクからの参加も、組み立ての後に行う。

  ```js
  *setup(context) {
    buildRooms(context);
    yield;
    buildPlatform(context);
    yield;
    yield* buildTown(context); // 別の function* に分ける場合
  }
  ```
- `setup` の中で登録したもの（register、フック、`onDispose`）は、`host.unload(id)` でまとめて取り消される。

## ホスト

```js
import { createPluginHost, checkManifest } from 'metaroom/plugin-host'; // Nodeでも使える入口（Manifest/PluginGroup検査もここから）

const host = createPluginHost({ scene, camera, t });
host.use(chat()).use(emotes(), { enabled: ['wave'] });
await host.ready();
host.hooks.emit('frame', dt, camera);
```

| 名前 | 内容 |
|---|---|
| `use(plugin, options)` | プラグインを登録する。`requires` が揃っていなければ例外とする |
| `ready()` | 非同期の `setup` がすべて終わるまで待つ |
| `building` | `*setup` で組み立てている途中なら `true` |
| `built()` | `*setup` の組み立てが、すべて終わる（または失敗する）まで待つ |
| `unload(id)` | プラグインを外す。ほかのプラグインに `requires` されていれば例外とする |
| `dispose()` | Host全体を終了し、依存元からPluginをUnloadした後、残るHook購読を破棄する。以後のPlugin登録はできない |
| `plugins` | `id` → `setup` の戻り値 |
| `hooks` | フック（後述） |
| `registries` | 登録先（後述）。`of(type)` で一覧を引く |

`createPluginHost` に渡した値（`scene`・`camera`・`t` など）は、そのまま context に含まれる。

### PluginGroup（まとめて導入・取り外し）

PluginGroupは配布・管理の単位で、実行時の依存ではない。依存は各プラグインの
`requires` / `manifest.requires.plugins` に書く。同じプラグインを複数の
PluginGroupで共有でき、取り外し時はほかのGroupや個別導入から参照されている
プラグインを残す。

```js
import { createPluginGroupManager } from 'metaroom';

const groups = createPluginGroupManager(host);
await groups.install(
  { id: 'avatar-pack', version: '1.0.0',
    plugins: ['avatar-ui', { id: 'avatar-extras', role: 'optional' }] },
  availablePlugins,               // 候補プラグインの配列（または id→plugin の Map）
  { includeOptional: ['avatar-extras'] }
);
groups.list();                    // [{ id, version, plugins }]
groups.uninstall('avatar-pack');  // 参照が無くなった管理下プラグインだけ外す
```

- `role` は `required`（既定）/ `optional` / `recommended`。optional・recommendedは
  `includeOptional` / `includeRecommended` で選んだものだけ入る。
- メンバーは、`role` にかかわらず個別に無効にできる。
  - コードで指定する: `exclude: ['which-shoji']`。
  - 設定で指定する: `config: { 'which-shoji': { enabled: false } }`。`loadPlugins` の `config` と同じ形のため、`config/<名前>.json` の内容をそのまま渡せる。
  - 無効にしたプラグインを、ほかのメンバーが `requires` で必要とする場合は、`excluded-dependency:<必要とする側> -> <無効にした側>` で失敗する。メンバーにない id は `unknown-exclude:<id>` で失敗する。
  - 実行中の切り替えは、各プラグインが設定画面などで提供する（例: AIの仲間のオンとオフ）。
- 宣言の検査は `checkPluginGroup(group)`、依存順の解決だけなら
  `resolvePluginGroup(group, availablePlugins, options)`。どちらも失敗理由を
  `problems`（例: `missing-plugin:<id>`、`dependency-cycle:a -> b -> a`、
  `unknown-key:<key>`）で返す。未知のキーは打ち間違いとして理由付きで弾く。
- 導入に失敗したら、そのGroupで入れたプラグインは巻き戻す。導入前からあった
  プラグインは取り外し時にも残す。

### プラグインの自動読み込み

```js
// vite.config.js
import { metaroomPlugins } from 'metaroom/vite/plugins.js';
export default { plugins: [metaroomPlugins()] };

// アプリ
import { loadPlugins } from 'metaroom';
import plugins from 'virtual:metaroom-plugins';
loadPlugins(host, plugins, { config: { lights: { reach: 0.7 } } });
```

Vite のプラグイン `metaroomPlugins({ dir, configDir, exclude })` は、`plugins/<名前>/index.js` の一覧を、ビルド時に読み込む順に並べて仮想モジュール `virtual:metaroom-plugins`（`[{ name, module }]`）として返す。実行時にファイルを探したり依存を調べたりはしない。順番は各 `index.js` の `id`・`requires`・`optional`（文字列の配列で書く）から決める。`config/<名前>.json` に `"enabled": false` と書いたプラグインと、`exclude` に指定したプラグインは一覧に含めない。

`loadPlugins(host, modules, { config, addLang })` は、プラグインをまとめて読み込む。`modules` に配列を渡すとその順のまま読み込み、`import.meta.glob` の結果（`{ パス: モジュール }`）を渡すと実行時に順を決める。

### URLから読み込む（script版）

公開されているプラグインは、URLで指定できる。`plugins` には、`pluginCafe()` のようなプラグインそのものも混ぜて書ける。

```js
const app = Metaroom.createMetaroom({ plugins: ['./my-plugin.js'] });
await app.pluginsReady; // 完了（プラグインidの配列）。失敗は理由付きでreject
// 全部入り版 metaroom.min.js には既定プラグインの組（debug・emotes・
// gamepad・command・chat-markdown・chat・settings・photo・multiplayer。
// photoとmultiplayerは
// createPlayer直後）が入る。軽い版 metaroom-core.min.js には入らない。
// 除外は plugins: { load: [...], exclude: ['chat'] }、設定は
// plugins: { options: { multiplayer: { idPrefix: 'my-room-' } } }、
// 全部切るのは plugins: { defaults: false }。詳しくは script-tag.md
const { id, api } = await app.loadPlugin('https://example.com/other.js', { /* options */ });
```

プラグイン側はESモジュールで、default export にプラグインか、それを返す関数を置く。
読み込んだコードはページと同じ権限で動く（サンドボックスではない）ため、
信頼できるURLだけを指定する。読み込めるのは https（開発時は localhost の http も可）
だけで、別オリジンにはCORS許可が要る。ファイルから直接開いたページ（`file://`）では、普通の `<script src>` で読み込む。詳しくは [script-tag.md](script-tag.md)。
ホストを直接使う場合は `createPluginUrlLoader(host)` で同じ読み込み道具を作れる。

- 設定の名前は、パスのフォルダー名（`plugins/<名前>/index.js`）とする。各モジュールの `default` を `config[名前]` のオプションで呼び、プラグインを作る。
- `config[名前].enabled` が `false` のプラグインは読み込まない。
- `requires` と `optional` に書いたプラグインを先に読み込む。依存が循環していれば例外とする。
- モジュールが `lang` を export していれば、`addLang` に渡す。
- 読み込んだプラグインの `id` の配列を返す。

## context

| 名前 | 内容 |
|---|---|
| `id` | プラグインの `id` |
| `register(type, id, value)` | 登録先 `type` に登録する。取り消す関数を返す |
| `registry(type)` | 登録先を読む（`get`・`has`・`entries`・`values`） |
| `defineRegistry(type, { validate })` | 登録先の種類を追加する。ほかのプラグインが登録できるようになる |
| `plugin(id, { optional })` | ほかのプラグインの API を取得する。読み込まれていなければ例外とする。`optional: true` なら `undefined` を返す |
| `hooks` | フック（後述） |
| `onDispose(fn)` | プラグインを外すときに呼ぶ処理を追加する |
| `invalidate()` | 画面に変更があったことを知らせ、停止中のAnimation Loopを起こして次の描画を要求する。重複要求はまとめられる |
| `keepRendering(reason)` | アニメーションなどが続く間、Animation Loopを継続するLeaseを取得する。解放関数を返し、Plugin unload時には自動で解放する |
| `scheduleAt(time, reason)` | `performance.now()` 基準の時刻に1回だけ描画を要求する。取消関数を返し、Plugin unload時には自動で取り消す |
| `scheduleIn(delay, reason)` | 指定したミリ秒後に1回だけ描画を要求する。単調時計を使い、取消関数を返す |
| `use(plugin, options)` | ほかのプラグインを登録する。metaroom のプラグインに、このプラグインの設定を渡して使うときなどに使用する。登録したプラグインは、このプラグインを外すときに一緒に外す |
| `menu.add(group, item)`・`menu.toggle()`・`menu.open()`・`menu.close()`・`menu.state` | アクションメニューに項目を追加する。最上位は `root`。項目の `menu` に別のグループ名を指定すると、そのグループの項目を子の階層に並べる。`order`（既定 50）の順に並ぶ。関数を登録すると、開くたびに呼んで項目を得る。`range: { min, max, step?, value(), onChange(value), format?(value) }` を指定すると、選択後に円周のドラッグで数値を調整できる。`value()` は現在値を返し、`onChange` は範囲内に丸めて刻みに揃えた値を受け取る。矢印キー・Home・Endでも操作できる |
| `entities` | 参加者全員で共有する物を置く。「[共有する物](#共有する物)」を参照 |
| `settings.addSection(section)` | 設定画面に節を追加する。`order`（既定 50）の順に並ぶ。既存の節を消す・書き換えるのはフック `settings:sections`（節の配列の書き換え）で行う |
| `objects` | 物を置くAPI群をまとめた名前空間（推奨の入口）。`objects.add`・`remove`・`addBox`・`addSphere`・`addCylinder`・`addFloor`・`addText`・`addLight`・`addModel`・`addWall`・`addRoom`・`addCollider`・`addInteractable`・`addSeat` を持つ。既定で当たり判定付き、戻り値はメッシュ（明かりは光源）で `dispose()` で消せる。`interact: { verb, run }` で近くの操作、`seat: true` で座席も宣言できる。クラス形はコンストラクタに `app` / `context` を渡さず作り、`objects.add(...)` で部屋に入れる（例: `context.objects.add(new BoxObject({ position: [0, 0.5, -3] }))`。作っただけでは表示・当たり判定・座席・操作は無く、`objects.remove(...)` で外してまた追加でき、`dispose()` で破棄する。npm版は `import { BoxObject } from 'metaroom'`、script版は `Metaroom.BoxObject`）。継承して自分で設計した物も作れる（例: `class MyBench extends BoxObject { constructor() { super({ seat: true }); } }` を作って `context.objects.add(new MyBench())`。座席・操作・`dispose()` は継承したまま使える）。形は `BoxObject`・`SphereObject`・`CylinderObject`・`FloorObject`、看板は `TextObject`、明かりは `LightObject`、モデルは `ModelObject`、付属は `Collider`・`Interactable`・`Seat`。直下の関数形（下の行）もそのまま使え、移行の強制はない。書き方は [script-tag.md](script-tag.md) の「物を置く・音を鳴らす」 |
| `addBox`・`addSphere`・`addCylinder`・`addFloor`・`addText`・`addLight` | 物を置く直下の関数形。`objects.addBox` 等と同じ関数で、どちらで書いても同じ |
| `addInteractable` | 自分で作った物に近くの操作を付ける直下の関数形（`objects.addInteractable` と同じ。戻り値の `remove()` で外せる）。クラス形は `new Interactable(mesh, { verb, run })` を作って `objects.add(...)` |
| `addSeat(mesh, { yaw, height, offset })` | 自分で作った物に座席を付ける直下の関数形（`objects.addSeat` と同じ。上面・中心から座面を決める。戻り値の `remove()` で外せる）。クラス形は `new Seat(mesh)` を作って `objects.add(...)` |
| `addCollider(mesh, { top, margin, follow })` | 自分で作った物に当たり判定を付ける直下の関数形（`objects.addCollider` と同じ）。戻り値の `remove()` で外せる。クラス形は `new Collider(mesh)` を作って `objects.add(...)` |
| `player` | playerプラグイン（または createPlayer）が提供する担当API。提供前は `undefined` のため、setup の中ではなく、毎フレームの処理などで参照する。視点・移動はアバター由来なのでPlugin側に置き、Coreはプラグイン0個でもカメラだけで動く |
| `ui` | UI担当API（`ui.dialog`・`ui.modal`・`ui.showToast`・`ui.frame`）。使用方法は「[画面の部品](#画面の部品)」を参照 |
| `render` | 描画担当API（`render.scene`・`render.camera`・`render.renderer`・`render.lights`・`render.performance`・`render.rendering`・`render.prepareShaders`）。`rendering` はLoop稼働状態、描画要求、Lease / 予約描画の理由を読む診断用API |
| `input` | 入力担当API（`input.controls`） |
| そのほか | `t`・`addLang`・`assets`・`shaders`・`version`・`debug.setActive`。アプリは createMetaroom の戻り値の `provide(name, value)` で項目を追加できる。既存項目の上書きは例外とし、`null` で取り下げる |

### 画面の部品

部屋の中の操作や手がかりは、画面に重ねず、部屋の中の物で作る（[見た目の部品を押す](#見た目の部品を押す)）。次の部品は、知らせ・設定・文字の入力など、部屋の中の物では表せない場合に使用する。見た目は本体と揃うため、独自のCSSは不要である。

```js
context.ui.showToast('鍵が掛かっています', 3500); // 短い知らせ。2つ目は表示時間（ミリ秒、省略可）

context.ui.frame.addButton({ area: 'view', id: 'btn-map', label: '地図', onClick: openMap }); // 右下のボタン

const name = document.createElement('input');
const decide = Object.assign(document.createElement('button'), { className: 'btn', textContent: '決定' });
decide.onclick = () => { save(name.value); context.ui.dialog.closeDialog(); };
context.ui.dialog.openDialog('my-name', '名前の入力', name, decide); // 種類の名前、見出し、中身、確定ボタン（省略可）
```

メモや手紙など、空間の中にある文章は、手に取って読む物にする（[手に取って見る・文章を読ませる](script-tag.md#手に取って見る文章を読ませる)）。

ダイアログは同時に1つだけ開く。ほかのダイアログが開いている場合、`openDialog` は何もせず `false` を返すため、先に `closeDialog()` を呼ぶ。ダイアログを開いている間は、移動と部屋の操作が止まる。`ui.modal.open(id)`・`ui.modal.close(id)` は、独自の画面を表示する間だけ同じ状態にする。

### 質感

`objects.addBox` などの `surface` に名前を指定すると、模様・凹凸・粗さの付いた表面になる。模様は実寸のため、大きさの違う物を並べても縮尺がそろう。`color` を併せて指定すると、その色になる。

```js
context.objects.addBox({ size: [4, 3, 0.2], position: [0, 1.5, -4], surface: 'tile' });

// 自分で形を作る場合。geometry の UV は書き換えられる
const { THREE, surfaceMesh, surfaceMaterial } = Metaroom; // npm版は 'metaroom' から読み込む
const pillar = surfaceMesh(new THREE.CylinderGeometry(0.3, 0.3, 3, 24), 'concrete', { color: 0xb0aea6 });

// 多くの物で共有する場合
const steel = surfaceMaterial('metal');
const rails = [-0.5, 0.5].map((x) => surfaceMesh(new THREE.BoxGeometry(0.07, 0.15, 10), steel));
```

| 用途 | 名前 |
|---|---|
| 壁・天井 | `wall`（塗装した壁）・`tile`（15 cm角のタイル）・`brick`・`plaster`・`earth`（土壁）・`panel`（ねじ止めの板）・`ceiling`（天井の板）・`ceilingOrnate`（花模様の飾り天井） |
| 床・地面 | `floorTile`（30 cm角）・`concrete`・`asphalt`・`gravel`（砕石）・`soil`・`tactileDots`・`tactileBars`（点字ブロック） |
| 金属 | `metal`（ステンレス）・`steel`（塗装した鋼）・`rust`・`brass` |
| 家具・布・紙 | `wood`・`velvet`・`cloth`・`braid`・`washi`・`paper` |
| そのほか | `water` |

作った後に色を変える場合は `surfaceColor(material, color)` を使用する。一覧は `SURFACE_KINDS` で取得できる。独自の模様は `proceduralTexture` で作る。

### フレーム更新Hookとオンデマンド描画

`frame`・`player:before-update`・`player:update`・`player:render` などのフレーム単位Hookは、必要に応じて同期的な `active()` 判定を登録できる。

```js
context.hooks.on('frame', update, {
  active: () => animationIsRunning
});
```

- `active()` が真の間はAnimation Loopを継続する。
- この判定はHook callbackの呼び出しをスキップしない。ほかの理由でフレームが描画される場合は、従来どおり登録したcallbackを呼ぶ。
- 偽になると、ほかに描画要求や継続描画LeaseがなければAnimation Loopを停止できる。
- `active` を省略した既存Hookは、互換性のため常に活動中とみなす。既存Pluginの更新処理を突然止めないための保護である。
- 判定関数は副作用のない同期関数にする。例外が起きた場合も安全側に倒し、描画を継続する。
- 長いアニメーションや補間は `keepRendering(reason)` のLeaseを使い、単発の状態変更は `invalidate()` を使う。

## 登録先

コアは次の登録先を用意する。登録時と取り消し時には、フック `registry:<type>` に `{ action: 'add' | 'remove', id, value }` を通知する。

| type | 登録するもの |
|---|---|
| `emote` | エモート（`{ label, icon, duration, period, aim(t), joints(t), ... }`。`period` は1周期の秒数で、VRChat向けの書き出しで使用する） |
| `asset` | 素材の URL。名前は「プラグインの ID/ファイル名」（`audio/click` など）。`assets/` に置いた素材より優先する |
| `shader` | シェーダーの GLSL（`{ vertex?, fragment? }`）。名前は素材と同じ「プラグインの ID/ファイル名」。`.vsh`・`.fsh` のファイルより優先する |
| `avatar-action` | エモートの一覧に出さない動作（`(params) => 定義`）。マルチプレイで共有し、相手の画面では登録した関数から定義を求める |
| `command` | 名前付きの処理（関数か `{ run }`）。キー操作・ゲームコントローラー・メニューから ID で呼ぶ |
| `keybind` | キー操作（`{ key, label, group? }`）。同じ ID の `command` をそのキーで実行する。割り当ては `createControls` が保存し、`buildControlsEditor` で設定画面に出す |
| `setting` | 設定の項目 |
| `interactable` | 調べる・座るなど、操作できる物 |
| `seat` | 座れる椅子（`createPlayer` の `seats` の要素と同じ形式か `{ seat }`）。椅子の `room` を指定すると、その部屋にいる間だけ座れる |
| `lang` | 言語ファイルの内容 |
| `movement` | 通常の移動に代わる動き（`{ active(), update(dt) }`）。`active()` が真の間、`update` が移動を引き受ける（ドアをくぐるなど） |
| `room` | 部屋（部屋・廊下など、歩ける1つの空間。後述） |

### 部屋

通常は、`context.register('room', ...)` で範囲を登録し、`context.objects` で物を置き、[portal](#部屋間の移動portal)でつなぐ。`defineRoom` と `loadRoom`（[物と部屋](#物と部屋)）は、物の配置をデータの一覧で管理する場合に使用する。

部屋ごとに表示を分けるには、`group` を渡し、その部屋の物の `parent` に同じグループを指定する。指定しない物は、どの部屋からも見える。

```js
const storage = new THREE.Group();
context.render.scene.add(storage);
context.register('room', 'storage', { bounds: { minX: 4, maxX: 9, minZ: -3, maxZ: 3 }, group: storage });
context.objects.addBox({ parent: storage, position: [7, 0.5, -2] });
context.entities.place('crate', crate, { position: [6, 0, 1], view: new CrateView(crate), room: 'storage' });
```

部屋は、歩ける1つの空間を表す。`room` に次の値を登録する。空間としての概念はRoomだけとし、旧Areaは廃止した。

| 項目 | 内容 |
|---|---|
| `bounds` | 歩ける範囲 `{ minX, maxX, minZ, maxZ }` |
| `camera` | 省略可。`{ margin, bounds }`。`margin` はカメラが範囲の外へ出られる距離（既定 0）、`bounds` はカメラだけの範囲（既定は歩ける範囲） |
| `colliders()` | 省略可。この部屋にいる間の当たり判定の箱の配列 |
| `avatarCollision` | 省略可。身体（AvatarEntity）の当たり判定の部屋ごとの既定。`'soft'`（柔らかい、既定）・`'hard'`・`'none'`・`false`。個体の `collider` 指定が勝つ |
| `supports()` | 省略可。この部屋にいる間の乗れる箱の配列 |
| `cameraCutaway` | 省略可。三人称のカメラとアバターの間にある壁と天井は、指定がなくても隠す（箱と平面で作った、厚さ0.6 m以下の物と、標準の扉）。部品を組み合わせた扉や壁は、`Group` の `userData.panel` に `{ width, height, depth }`（m、中心が原点）を書くと、1枚の面として隠す。`false` で隠さない。壁と飾りをまとめて隠す場合や低い壁を残す場合は `{ parts: [{ object, lower?, bounds: { min, max } }], roof?: { object, cameraHeight } }` を指定する |
| `viewDistance` | 省略可。描画距離の設定が `standard` のときに描く距離（m）。省略すると `createMetaroom` の `viewDistance`（既定30）を使う。遠くの建物まで見せる屋外などで指定する |
| `group` | 省略可。この部屋の three.js のグループ。今いる部屋と、出入口を通って移る先の部屋だけを表示する。ほかの部屋も見せるときは、フック `room:visible`（書き換え。表示するかと部屋の ID）で `true` を返す |
| `build()` | 省略可。中身を組み立てるジェネレーターを返す。createPlayer が起動後のフレームに分けて進め、終わる前にその部屋へ入った場合は残りを一度に済ませる。当たり判定などの配列は、組み立てに合わせて要素を追加する |
| `prepare()` | 省略可。表示する前に読み込む素材があれば、読み込んで Promise を返す。下記の先行準備の最初に呼ぶ。失敗した場合はコンソールに理由を出し、素材のないまま部屋を表示する。応答がない場合も、2秒で表示を始める |
| `preview()` | 省略可。入るまで中身を作成しない部屋が、`group` の代わりに先行準備用の見本を返す（Promise も可）。値は `{ group, show(draw), dispose() }`。`group` はシーンに追加した見本、`show(draw)` はその部屋のライトと霧を設定して `draw` を呼び、元に戻す関数、`dispose()` は準備の終了時に呼ぶ後始末とする |

createPlayer は、`group` か `preview` を持つ未表示の部屋について、起動の3秒後からシェーダーの作成とテクスチャの転送を1フレームずつ進める。部屋を登録するだけで有効になり、初めて入ったときの停止を防ぐ。

createPlayer は、今いる部屋の範囲にプレイヤーとカメラを収め、写真モードのカメラの範囲（`bounds` の既定）にも使う。今いる部屋は portal プラグインの部屋とし、portal がなければ最初に登録した部屋とする。出入口を通る間は、カメラの範囲を行き先の部屋へ滑らかに移す。部屋を1つも登録しなければ、範囲には収めない。`createRooms(host, { current, next })` で、createPlayer を使わずに作ることもできる。

部屋どうしは portal プラグインの出入口でつなぐ。出入口は、ドアのように歩いて通り抜けるもののほか、`teleport: true` で離れた場所へすぐ移るもの（`facing(from)` で移った後の向き）にもできる。`auto: true` の出入口は、操作を選ばなくても `reach` の中に入っただけで使う。サンプルは、部屋と庭を楕円のポータルでつないでいる。

### 物と部屋

`createObjects(host, { parent })` を呼ぶと、次の登録先が加わる。物は `parent`（three.js のグループ）に置く。

| type | 登録するもの |
|---|---|
| `object-type` | 物の種類（`{ create(params, def), traits? }`）。`create` は three.js のオブジェクトを返す。`traits` はその種類に既定で付ける性質。コアは見た目のない目印 `marker` を用意する（位置と性質だけを持つ物に使う） |
| `object-trait` | 性質の処理（`{ apply({ id, instance, def, value, object, objects, label }) }`）。取り消す関数を返してもよい |
| `object` | 置いた物（`{ type, position, rotation, params?, label?, <性質>: 値 }`）。`position` は `[x, z]` か `[x, y, z]`、`rotation` は度 |
| `room` | 部屋（`defineRoom({ id, requires, objects, bounds, group, ... })`）。空間性質は部屋自身が持ち、`loadRoom(room, { parent })` で部屋を `room` に登録して物を置く。旧 `areas` フィールドは理由付きで弾く。`parent` を指定すると、その部屋の物をそのグループに入れる |

性質は、種類の `traits` に置いた物の指定を重ねて決める。`false` を指定すると、その性質を外す。metaroom は次の性質を用意する。「調べる」「画面を映す」など、そのほかの性質はプラグインが `object-trait` に登録する。

| 性質 | 値 | 内容 |
|---|---|---|
| `wall` | `true` | 近くの壁（1 m以内）を探し、表面に付ける。物の正面はローカルの `+Z`。`rotation` を指定した場合は向きを変えず、奥行きだけを合わせる。壁の帯や枠より手前に置く。壁が見つからなければ、指定した位置に置いて警告する |
| `seat` | `true` か `{ height?, face?, approach?, ... }` | 座れる。`true` では、座面の高さと向き（背もたれや肘掛けのない側。背もたれがなければ物の正面）を形から求める。結果が意図と異なる項目だけを指定する。`face` は座った人が向く方向、`approach` は近づく方向（物の向きからの差・度）。座席は `seats` に入る |
| `movable` | `{ radius, gripHeight, gripWidth, lift, top?, size? }` | 持ち運べる。`top`（上面の高さ）を指定すると上に乗れる。`size` は当たり判定の `[幅, 奥行き]`。`movable`（Map）に入り、object-move プラグインの `objects` に渡す |
| `collider` | `true` か `{ top, box }` | 通れない。物の外形（箱・円・凸多角形）を `colliders` に入れる。`top: true` で上に乗れる。`box: [minX, maxX, minZ, maxZ]` を指定すると、見た目の大きさではなく物のローカル座標のその範囲を使う |

座れる物を置く例を示す。座席と当たり判定は、自動でプレイヤーに接続する。`loadRoom` で置いた物はその部屋にいる間だけ、ほかの物は常に対象とする。`movable` の物は、動かした位置と部屋に従い、持ち運ぶ間は対象としない。

```js
import * as THREE from 'three';
import { createMetaroom, createObjects, createPlayer } from 'metaroom';

const app = createMetaroom();
app.addFloor();
createObjects(app.host, { parent: app.scene });
createPlayer(app);

app.host.registries.register('object-type', 'bench', {
  create() {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.45, 0.45), new THREE.MeshLambertMaterial({ color: 0x8b5a2b }));
    bench.position.y = 0.225;
    return new THREE.Group().add(bench);
  }
});
app.host.registries.register('object', 'bench', {
  type: 'bench', position: [2, -2], rotation: 90, label: 'ベンチ', seat: true, collider: true
});
app.start();
```

登録を使用せずに物を配置する場合は、`metaroom/world/shape-probe.js` の関数を直接呼び出す。

| 関数 | 内容 |
|---|---|
| `measureSeat(object, { x?, z?, heightOnly? })` | 座面を調べ、座席 `{ x, wz, seatY, faceYaw }` を返す。座面がなければ `undefined`。`heightOnly: true` では向きを調べず、短い時間で高さだけを返す |
| `attachToWall(objects, { root?, keepYaw?, reach?, gap? })` | 物（配列も可）を壁の表面に付け、壁が見つからなかった物の配列を返す。壁を置いた後に呼び出す。`root` は壁を探す範囲で、物が多い部屋では指定すると速い |
| `attachToFloor(objects, { root? })` | 物（配列も可）を真下の床や台の上面に置き、面が見つからなかった物の配列を返す |

`context.objects` からは、`objects.attachToWall(物, options)`・`objects.attachToFloor(物, options)` として呼び出せる。

手に持つ物は `metaroom/avatar/hand-item.js` の `createHandItem` で作る。物の形を渡すと、手のひらと口の位置をアバターごとに調べ、持つ・拾う・戻す・食べる動作を返す。

```js
import { createHandItem } from 'metaroom/avatar/hand-item.js';

const bread = createHandItem({ create: () => ({ root: createBread() }) });
context.register('avatar-action', 'eat-bread', () => bread.eat());   // 相手の画面でも同じ動作になる
player.playEmote('eat-bread', bread.eat(player), {});
// bread.hold(player)、bread.pickUp(player, 位置)、bread.putBack(player, 位置)、bread.setVisible(player, false)
```

`root` の原点を物の中心とし、`+Z` を口に付ける側とする。大きさは手に合わせて調整する。食べる間の見た目は `eating: (held, time) => {}` で変更する。

物を置いたときと片付けたときに、フック `object:place`（`{ id, instance, def, object }`）と `object:remove`（`{ id, instance }`）を通知する。`objects.instance(id)` は配置個体の `WorldObject` を返す。`instance.active` は配置済み・未破棄を表し、`instance.bind(resource)` でCollider・操作対象などを同じ個体に関連付けられる。`WorldObject.of(resource)` で参照を取得できる。これはローカル実行時の識別であり保存/通信データではない。

`interactable` には `{ action(), stage? }` を登録する。`action()` は、そのときに行える操作（`{ target, group?, key?, interactionBounds?, margin?, reach?, verb, name?, run, available?, opensUi?, approach?, approachRange?, approachTarget?, approachStopDistance?, occlusion?, front?, worldObject? }`）を返し、なければ `null` を返す。複数の操作を出す場合は配列を返す。`group` が同じ操作は1つの物の操作として一覧で案内する（`key` は `group` の中での名前）。`target` は位置、または `position`・`getWorldPosition()` を持つオブジェクト、`interactionBounds` は任意のワールド座標の Collider 形式（1個・配列・それらを返す関数）で、指定時は最も近い操作面を距離・向き・接近に使う。上下範囲がない形状には target の高さを使う。操作候補と実行時に、プレイヤーの身体から操作点まで論理Colliderによる遮蔽を確認する。`interactionBounds` のない点がCollider内部にある場合は終端の内部区間を許容する。管理済みObjectでは対象とColliderの `WorldObject` が一致する場合に限り、未管理同士では従来の許容を残す。座標・関数アンカーでは `worldObject` で対象個体を明示できる。破棄済み個体と解除済みの登録への自動接近は取り消す。意図的な非物理操作では `occlusion: false` を指定できる。これは距離・利用条件・Authorityの認可を無効にしない。`front` は操作できる側の水平な向きで、角度（ラジアン）・`{ x, z }`・`true`（対象の +Z）、またはそれらを返す関数とする。指定した場合は反対側から操作できない。省略すると、どちらの側からも操作できる。`margin` は従来の補正値（通常は形状と重複させない）、`reach` は届く距離（省略すると既定の距離）とする。`approach` を `false` にすると自動接近しない。`approachRange` は自動接近を始める最大距離（既定 2.5 m）、`approachTarget` は実際に近づく立ち位置（位置または `(playerPosition, action) => position`）、`approachStopDistance` はその位置から止まる距離（既定 0.2 m）とする。指定がなければ `target` の届く距離まで近づく。自動接近はプレイヤーの通常移動と当たり判定を使い、手動入力・操作不能・一定時間進めない場合は中止する。直線方向の接近なので、壁や家具で経路が塞がれた場合は経路探索で迂回せず中止する。`stage` は判定の順番を表す。

| stage | 判定 |
|---|---|
| 省略 | 届く距離の中で最も近いものを選ぶ。同じ距離なら先に登録したもの |
| `override` | `reach` の距離にいれば、近くのほかの物より優先する |
| `first` | ほかの操作より先に判定する |
| `fallback` | 届く距離（または自動接近の範囲）に、ほかの操作がなければ選ぶ |
| `last` | 自動接近を含めて、ほかに選べる操作がなければ選ぶ |

操作の選択は `createActions` が行う（後述）。

登録先はプラグインからも追加できる。次の例では、あるプラグインが `pc-part` を定義し、別のプラグインが部品を追加する。

```js
setup(context) {
  context.defineRegistry('pc-part', { validate: (part) => { if (!part.slot) throw new Error('slot が必要です'); } });
}
// 別のプラグイン
setup(context) {
  context.register('pc-part', 'gpu-large', { slot: 'pcie', model: '...' });
}
```

## フック

フックは次の種類がある。いずれも登録時に `{ priority }` を指定でき、値が小さいものから呼ぶ。同じ優先度は登録順とする。

| 種類 | 登録 | 呼び出し | 用途 |
|---|---|---|---|
| 通知 | `on(name, fn, { once })` | `emit(name, ...args)` | 起きたことを知らせる。戻り値は使用しない |
| 書き換え | `filter(name, fn)` | `applyFilters(name, value, ...args)` | 値を順に渡して書き換える |
| 一覧への追加 | `append(name, items)` | `applyFilters(name, 配列, ...args)` | 一覧に物を足す。`items` は配列か、`(...args)` を受け取って配列を返す関数（足す物がなければ何も返さない） |
| 判定 | `guard(name, fn)` | `check(name, ...args)` | 1つでも `false` を返せば、処理を取りやめる |

当たり判定（`player:colliders`）・乗れる面（`player:supports`）・座席（`player:seats`）のように、多くの物を足す一覧には `append` を使用する。`filter` で `[...list, item]` を返すと、登録の数だけ配列全体を写すため、物の数の2乗に比例して重くなる。

### フック名の宣言

プラグインが新しいフックを定義する場合は、`<プラグインのid>:<名前>` の形とし、プラグインの `hooks` に記載する。コアの変更は不要である。

宣言はタイプミスの検出に使用する。次の名前を `on`・`filter`・`guard` で登録すると、コンソールに警告を出す。警告が出ても登録は有効である。

- コアの名前空間（`player:` など）の名前と `:` を含まない名前のうち、[`src/hook-names.js`](../src/hook-names.js) にも宣言にもないもの
- 宣言済みの名前空間の名前のうち、宣言にないもの。宣言より先に登録した名前は、宣言した時点で照合する

宣言のない名前空間の名前には警告を出さない。

### 関数フック `hooks.wrap`（最後の手段）

公式フックが用意されていない処理へ割り込むため、既存メソッドを差し替える `context.hooks.wrap(target, method, handler, { priority })` がある。`console.log` の乗っ取りと同じ仕組みで、内部実装に依存するため壊れやすい。公式フックで済む場合はそちらを使うこと。

```js
// before: 引数を書き換える（配列を返す）/ false で取りやめる
// after: 戻り値を書き換える（undefined 以外を返す）
// replace・関数: 次の処理 next を受け取り、呼ぶかどうかも含めて置き換える
const off = context.hooks.wrap(console, 'log', {
  before: (...args) => args,
  after: (result) => result
});
off(); // 元に戻す。プラグインを外すときも自動で戻る
```

複数登録した場合は `priority` が小さいものが外側（before が先、after が後）。外部で差し替えられた場合は競合として理由付きで失敗し、元に戻すときも外部の差し替えを上書きしない。差し替えできない対象（凍結・関数でない）も理由付きで失敗する。

コアとプラグインが使用するフックの名前は次のとおりとする。

| 名前 | 種類 | 引数 |
|---|---|---|
| `frame` | 通知 | `dt`・`camera` |
| `simulation:tick` | 通知 | `dt`（秒）と `{ elapsed, interrupted, woke }`。描画とは独立したタイマー。`woke` はページの表示状態の変更や履歴キャッシュからの復帰で即時更新した場合に `true`。表示中約30 Hz、非表示時約10 Hzを目安とする。ブラウザの制限で遅延することがあり、2秒を超える中断は追いつき処理をせず `dt=0` とする |
| `plugin:ready` | 通知 | プラグインの `id` |
| `plugin:unload` | 通知 | プラグインの `id` |
| `registry:<type>` | 通知 | `{ action, id, value }` |
| `avatar:change` | 通知 | `{ name, isDefault, hasClothVariants }`。表示するアバターが変わったとき |
| `avatar:appearance` | 書き換え | ローダーが使う外見処理（既定 `null`）。プラグインは `supports(parser)`、`create(parser, model, options)`、`readValue(value)` を登録できる。 |
| `avatar:custom` | 書き換え | カスタマイズの設定（`null`）と標準アバターの `id`。標準アバターを表示するときに反映する設定を返す |
| `avatar:customize` | 通知 | 標準アバターの `id` とカスタマイズの設定。設定が変わったとき |
| `chat:render` | 書き換え | 描画済みフラグ（初期値 `false`）、描画先 DOM 要素、発言文字列。描画した場合は `true` を返す |
| `chat:send` | 通知 | 送信する文字列 |
| `chat:receive` | 書き換え | `{ name, text }`。`null` を返すと表示しない |
| `player:speed` | 書き換え | 通常の移動速度 |
| `player:crouch-speed` | 書き換え | しゃがみ中の移動速度（深いしゃがみを含む） |
| `player:low-clearance` | 書き換え | 低い空間内では `true` を返し、起立とジャンプを抑制する |
| `player:crouch-depth` | 書き換え | しゃがみ操作中に深いしゃがみを要求する（`true`）。操作なしでは自動しゃがみにならない |
| `player:footstep` | 通知 | `run`・`side`・床の種類。自分のアバターが足を着いたとき（着地を含む） |
| `player:seated` | 通知 | 椅子（床に座ったときは `floor: true`）と位置。腰が座面に着いたとき。椅子の `surface` は座面の素材とする |
| `floor:surface` | 書き換え | 床の種類（`null`）と位置 `{ x, y, z }`。足音を変えるため、部屋がその位置の種類（`grass`・`sand`・`wood`・`carpet` など）を返す。石など、専用の足音がない種類では既定の足音を鳴らす |
| `input:move` | 書き換え | `{ forward, right }`。アプリが毎フレーム求める移動の入力。gamepad・vr プラグインがスティックの量を足す |
| `look:rotate` | 通知 | `{ dx, dy }`（ラジアン）。視点を回す量。正の値で右・下を向く。アプリが受けてカメラを回す |
| `gamepad:connect` | 通知 | `{ connected, pad }`。コントローラーをつないだとき・外したとき |
| `vr:change` | 通知 | `{ active }`。VR に入ったとき・出たとき |
| `keys:change` | 通知 | キーの割り当て。createMetaroom のキー操作の割り当てが変わったとき |
| `player:respawn` | 書き換え | 「初期位置に移動」の行き先 `{ position, yaw, room }` |
| `menu:items` | 書き換え | アクションメニューの項目の配列 |
| `top-bar:buttons` | 書き換え | 上部バー（topbar）のボタンの宣言の配列。宣言は `frame.addButton` と同じ形（`area`・`id`・`label`・`icon`・`className`・`shortcut`・`shortcutLabel`・`onClick`）。除けば消え、差し替えれば書き換わり、新しい宣言を足せば増える。配列の順が並び順。フックの登録・解除と `addButton` のときに即座に反映する。足す・書き換えるボタンには `id` が必要で、重複した `id`・不明な項目・`toolbar`/`toolbarEnd` 以外の `area`・配列でない戻り値は理由付きエラー（表示は変わらず、フックも登録されない）。右下のボタン列は対象外 |
| `settings:sections` | 書き換え | 設定画面の節の配列。開くたびに呼ばれる。節を除けば消え、`label`・`order`・`items`・`build` を差し替えれば書き換わる（`order` の変更は並び直しに効く）。配列でない戻り値・`id` の無い節・重複した `id` は理由付きエラー |
| `input:keydown` | 判定 | キーの `KeyboardEvent`。`false` を返すと createPlayer はそのキーを扱わない（選択画面のキー操作など） |
| `input:command` | 書き換え | 実行してよいか（`true`）と操作の ID。メニューを開いている間は使える操作を絞る |
| `player:reach` | 判定 | `{ object, action }`。`false` を返すと、物を操作しても手を伸ばさない |
| `player:swing` | 判定 | なし。`false` を返すと、クリックしても腕を振らない |
| `input:interact-click` | 判定 | 右クリックの `PointerEvent`。`false` を返すと操作 `interact` を実行しない |
| `input:hover` | 書き換え | 狙いの状態（`false`）、狙いの位置（-1〜1の `{ x, y }`。狙えない間は `null`）、アバターの足元の位置。押せる物の上なら `'press'`、押せる物がある面の上なら `'aim'`、クリックがほかの操作に使われるなら `'busy'` を返す。`'press'` の間は照準が輪、マウスカーソルが指の形になる。`null` のときは強調の表示を消す。タッチとVRでは呼ばれない |
| `input:wheel` | 書き換え | 使用済みか（`false`）、ホイールの量（画素。下へ回すと正）。物の部品の操作などに使用したら `true` を返す。`false` のままなら視点を拡大・縮小する |
| `input:alt-click` | 書き換え | 扱ったか（`false`）とクリックのイベント。Alt を押しながらクリックしたとき、扱ったプラグインは `true` を返す（返さなければ、ふつうのクリックになる） |
| `view:override` | 書き換え | カメラを置いたか（`false`）と `dt`。プラグインがカメラを置いたときは `true` を返し、createPlayer はカメラを置かない |
| `escape` | 書き換え | すでに閉じたか（`false`）。Esc で手前に開いているものを1つ閉じ、閉じたら `true` を返す |
| `modal:change` | 通知 | 開いたか（`true`・`false`）と画面の `id` |
| `menu:open` | 判定 | なし。`false` を返すとアクションメニューを開かない |
| `menu:relock` | 通知 | アクションメニューを閉じ、視点のポインターロックを戻すとき |
| `menu:movement-key` | 書き換え | 移動のキーかどうか（`false`）とキーのコード。移動のキーはメニューの数字キーの処理から除く |
| `player:sit` | 判定 | 座る椅子（床に座るときは `null`）。`false` を返すと座らない |
| `player:stand` | 判定 | なし。`false` を返すと立ち上がらない |
| `player:seat-occupied` | 書き換え | ほかの参加者が座っているか（`false`）と椅子 |
| `player:posture` | 判定 | なし。`false` を返すと、しゃがむ・ジャンプなど姿勢を変えない |
| `player:lie-down` | 判定 | なし。`false` を返すとうつ伏せにならない |
| `player:stand-from-prone` | 判定 | なし。`false` を返すと、ジャンプのキーでうつ伏せから起きない |
| `player:colliders` | 書き換え | 当たり判定の配列 `{ minX, maxX, minZ, maxZ, topY?, round?, inner?, polygon?, height?, minY?, blocksInteraction? }`。`round: true` は範囲に内接する円柱、`inner` はその中央に開いた穴の半径、`polygon: [[x, z], …]` は底面が凸多角形の柱（範囲は多角形を囲む値を指定する）、`topY` は乗れる高さ（0.12 m以下の段差は歩いたまま上り下りする）、`height` と `minY` は投げた物に対する上端と下端とする（`height` を省略すると `topY`、それもなければ上に限りがない壁）。`blocksInteraction: false` は移動衝突を維持したまま操作の遮蔽から外す。`mode: 'soft'` は柔らかい判定で、押し戻しの一部だけを受け持ち（`softness` 0〜1、既定 0.5）、相手が `push(dx, dz)` を持てば残りの分だけ反対へ押す。柔らかい判定の上には乗れず、操作も遮らない。省略時は硬い（`hard`）判定とする。メッシュからは `colliderFromObject(mesh)` で作成でき、外形に合わせて箱・円・凸多角形を選択する（`{ follow: true }` で動くメッシュに追従） |
| `player:seats` | 書き換え | 座れる椅子の配列（`createPlayer` の `seats` と同じ形式）と `{ room }`（今いる部屋の ID） |
| `player:supports` | 書き換え | 乗れる箱の配列。`player:colliders` のうち `topY` を持つ箱は自動で含まれるので、台座などはコライダー登録だけで乗れる |
| `player:pose-context` | 書き換え | 自分のアバターの姿勢に渡す状態（`heldRight`・`penGrip`・`tremor` など）。`heldAim` は物を持つ腕の向き `[左右, 上下, 傾き]`（ラジアン）で、利用者がキーで変えた値が入る。ほかの参加者へは自動で送信する |
| `player:remote-pose-context` | 書き換え | 参加者のアバターの姿勢に渡す状態と、受け取った動作 `action`。`player:pose-context` で加えた項目は、ここでも `action` から加える |
| `player:head-look` | 判定 | なし。`false` を返すと、頭がカメラに追従しない（アバターのペイント中など） |
| `label:place` | 書き換え | 画面に置いたか（`false`）、名札・吹き出しの要素、世界座標、カメラからの距離。`true` を返すと画面には置かない。vr プラグインが 3D の板に写すために使用する |
| `look:enabled` | 判定 | なし。`false` を返すと、マウスやタッチで視点を回さない |
| `view:avatar` | 判定 | なし。`false` を返すと自分のアバターを隠す |
| `view:arms` | 判定 | なし。`false` を返すと1人称の腕を重ねない |
| `photo:start` | 判定 | なし。`false` を返すと写真モードを始めない |
| `player:before-update` | 通知 | 経過時間（秒）。createPlayer の `update` で、移動の前に呼ぶ |
| `player:update` | 通知 | 経過時間（秒）と歩いているか。createPlayer の `update` で、移動の後に呼ぶ |
| `player:walking` | 書き換え | 歩行のポーズにするか（`true`・`false`）と経過時間。自前で歩かせる動作（PC の前へ歩くなど）が加える |
| `player:height` | 判定 | なし。`false` を返す間は、しゃがみ・ジャンプで高さを変えない（ドアをくぐる間など） |
| `camera:clamp` | 書き換え | カメラの位置と頭の位置（どちらも世界座標の `THREE.Vector3`）。部屋より狭い範囲に収めるときに、カメラの位置を変更して返す。乗り物の中では `ObjectView` の `interior()` を使用する |
| `camera:update` | 判定 | なし。`false` を返す間は、createPlayer がカメラを置かない（VR など） |
| `render:camera` | 書き換え | 描画に使うカメラ。作業台を映すときなどに差し替える |
| `render:frame` | 書き換え | 1フレームを描画する関数と、描画に使うカメラ。包んだ関数を返す（画面全体の効果など）。撮影の描画にも適用する。シェーダーの完成を待つ間、元の関数は描画せずに `false` を返す。レンダーターゲットを経由する効果は、`false` の場合に画面へ描画せず、`false` を返す |
| `render:prepare` | 書き換え | 部屋を初めて描く前と、表示内容が変わって待つ間に進める処理（ジェネレーター）の配列。処理を加えた配列を返す。区切りごとに `yield` する。シェーダーの準備より前に行うため、描く物の数を減らすなど、最初に描く形を整える処理に使用する |
| `render:key` | 書き換え | 表示内容を表す文字列。値が変わると、シェーダーが揃うまで前の画面を維持する。シェーダーが変わる設定を持つプラグインは、その値を加える |
| `render:rate` | 書き換え | 1秒間に処理するフレーム数の目安。操作中は60、操作とカメラの動きがない間は30（1分で15）。映像の表示中とほかの参加者がいる間は30以上。画質「高」とVRでは呼ばない |
| `player:render` | 通知 | 描画に使うカメラ。描画の直前に呼ぶ |
| `frame:hitch` | 通知 | 処理が50 ms以上、または間隔が100 ms以上になったフレームの記録 `{ at, gap, work, programs, textures, error? }`。`programs`・`textures` は、その間に増えたシェーダーとテクスチャの数。例外時は `error: { name, message }` を加えてから元の例外を再送出する |
| `photo:render` | 書き換え | 撮影の描画をする関数。包んだ関数を返す（画面のテクスチャを差し替えてから描画するなど） |
| `photo:change` | 通知 | 写真モードの状態 `{ active, movesAvatar, ... }`。開始・終了と、移動の対象を切り替えたとき |
| `object:material` | 書き換え | 置く物の素材と `{ id, def, mesh, object }`。物を置くときに素材ごとに呼ぶ。置いた後に登録しても、置いてある物には適用しない |
| `object:move` | 判定 | 動かす物の `id` |
| `portal:use` | 判定 | 出入口の `id` |
| `screen:url` | 通知 | `{ id, url }`。ほかの参加者が画面に URL を映したとき。映すのをやめたときは `url` が null |
| `multiplayer:action` | 書き換え | 送る自分の動作。プラグインが項目を足す |
| `multiplayer:send-action` | 書き換え | 自分とホストが動かす人物の、送る直前の動作・元の値・人物の ID。検証で落ちる値を項目として加える |
| `multiplayer:receive-action` | 書き換え | 届いた動作の検証済みの値・届いた値・送り主の ID |
| `multiplayer:locate` | 書き換え | 参加者を表示する位置と向き `{ position, heading }`・届いた動作。動く物に乗る参加者を、その物の現在の位置に合わせる |
| `multiplayer:remotes` | 通知 | 参加者の一覧（`{ id, entity, position, heading, action, actionAt, overrides }`。`entity` は遠隔の身体 `AvatarEntity`）と `dt` |
| `multiplayer:remote-visible` | 判定 | 参加者（`multiplayer:remotes` の一覧の 1 件）を表示するか。`false` で隠す |
| `multiplayer:leave` | 通知 | 部屋を離れたとき |
| `multiplayer:session-open` | 通知 | ホストとしてルーム作成が完了したとき。`{ roomCode, inviteUrl, startedAt }` |
| `multiplayer:session-close` | 通知 | ホストがルームを閉じたとき。`{ roomCode, inviteUrl, startedAt, closedAt, durationMs }`。ページ終了時は best-effort |
| `multiplayer:member-join` | 通知 | 新しい参加者が加わったとき。`{ id, name }`。表示名の到着を待って通知する |
| `multiplayer:member-leave` | 通知 | 参加者が退出したとき。`{ id, name }`。セッション終了は個別の退出として通知しない |
| `multiplayer:names` | 通知 | 表示名が変わったとき |
| `multiplayer:screen` | 通知 | `{ stream, id }`。画面共有が届いたとき |
| `multiplayer:send` | 通知 | `name`・`data`。出来事を参加者に送る。`data` は JSON にした長さが、参加者は512文字、ホストは16384文字以下の値。超えると送らず、コンソールに警告を出す |
| `multiplayer:event` | 通知 | `name`・`data`・`{ id, spatial(position) }`。参加者から出来事が届いたとき。`spatial` は位置から、聞く人に対する `{ gain, pan }` を求める |
| `multiplayer:footstep` | 通知 | `run`・`side`・`{ gain, pan }`・床の種類。参加者が足を着いたとき。音量と左右は聞く人からの位置で求めた値 |
| `portal:enter` | 通知 | `{ id, from, to }`。出入口を通り、部屋が変わったとき |
| `portal:failed` | 通知 | `{ id, from, to, code }`。移動先が解決できない場合や、`prepare`・移動先の指定が例外を出した場合に、その場に留まったとき |
| `world-link:leave` | 判定 | 出入口。`false` を返すとほかのサーバーへ移らない |
| `world-link:url` | 書き換え | 移る先の `URL` オブジェクトと出入口。送る値をクエリに追加できる |
| `world-link:leave` | 通知 | `{ link, url, newTab }`。ほかのサーバーへ移る直前 |
| `world-link:arrive` | 通知 | `{ spawn, from }`。ほかのサーバーから着いたとき |
| `action:enabled` | 判定 | なし。`false` を返すと、createPlayer は近くの操作を選ばない |
| `action:direction` | 書き換え | 操作する物を選ぶときの向き（世界座標の `Vector3`）。既定はカメラの向き。vr プラグインが右手の向きに変える |
| `action:accept` | 書き換え | 候補にするか（`true`）と操作。`false` を返すとその操作を候補から除く |
| `action:find` | 判定 | なし。`false` を返すと操作を選ばない（出入口を通っている間は portal プラグインが止める） |
| `action:select` | 書き換え | 選んだ操作と、届く操作（`[登録, 操作, 距離]`）の一覧。`null` を返すと操作を出さない |
| `action:approach-failed` | 通知 | `{ action, reason, blockerId? }`。自動接近が失敗したとき。`reason` は `approach-blocked`（宣言した立ち位置が塞がっている）／`stalled`／`timeout`／`out-of-reach-on-arrival`／`target-moved`（対象が近づける距離の外へ動いた） |
| `dialog:open` | 判定 | ダイアログの種類。`false` を返すと開かない |
| `dialog:open` | 通知 | ダイアログの種類 |
| `dialog:close` | 通知 | ダイアログの種類 |
| `input:cancel` | 通知 | `{ reason }`（`blur`／`hidden`）。入力が途切れたとき。押しっぱなしの後始末に使う |
| `escape` | 書き換え | 閉じたか。優先度（小さい順）で呼ばれ、手前のものが `true` を返す |
| `room:enter`・`room:leave` | 通知 | `{ id, from }`・`{ id, to }`。今いる部屋が変わったとき（対で知らせる） |

## 素材（assets）

音・画像などの素材は、それを使うプラグインや部屋のフォルダーの `assets/` に置く。名前は「プラグインの ID/ファイル名（拡張子を除く）」とする（`audio/click`・`pc-build/screw` など）。metaroom の audio プラグインは既定の足音と、UI 用のクリック音（`audio/click`）を持つ。アプリの `assets/` に同じ名前（`assets/audio/footstep-1.mp3` など）で置くと、そちらを使用する。プラグインは登録先 `asset` に URL を登録して上書きできる。

アプリは `vite.config.js` に `metaroomAssets()`（`metaroom/vite/assets.js`）を加え、`import assets from 'virtual:metaroom-assets'` で得た一覧を `createMetaroom({ assets })` に渡す。`app.assets.url(name)` とプラグインの `context.assets.url(name)` で URL を引く。`assets.names(prefix)` は名前の一覧を返す。

## ビルドの分割

`metaroom/vite/chunks.js` の `libraryChunks` を `vite.config.js` の `build.rollupOptions.output.manualChunks` に指定すると、three.jsとthree-vrmを別のファイルに分割する。アプリの更新時に、閲覧者が再取得する量が減る。

## 視点の感度

`createPlayer(app, { lookSensitivity: 1.5 })` で視点回転の感度の倍率
（0.2〜3、既定 1）を指定できる（`look: { sensitivity: 1.5 }` でも同じ）。
これはユーザーがまだ設定していないときの既定値で、設定画面で変えた
保存値があればそちらが優先される。タッチのスワイプは指の移動範囲が
画面幅までしかないため、マウスドラッグより高い感度が既定になっている。

## 標準アバター

`createPlayer` の `avatar.defaultModels` には、VRMのURLを直接指定した
`[{ id, name, height, url }]` を渡せる（先頭が初期のアバター）。
デフォルトアバター一覧は本体入口に含まれず、npmでは
`metaroom/default-avatars` 入口、scriptタグ版では任意の別タグ
`metaroom-default-avatars.min.js`（`MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS`）
から取得する。

アプリの `avatars/` に置いた VRM は、Vite のプラグイン `metaroomAvatars({ dir })`（`metaroom/vite/avatars.js`。`dir` の既定は `avatars`）が検出し、仮想モジュール `virtual:metaroom-avatars`（`[{ id, name, height, url }]`）として返す。`createPlayer` の `avatar.defaultModels` に渡すと、アクションメニューの「アバター」で選択できる。`compact: true` を指定すると、ビルド時に頂点の値の端数を丸め、圧縮配信時の転送量を減らす（元のファイルは変更しない）。

```js
// vite.config.js
import { metaroomAvatars } from 'metaroom/vite/avatars.js';
export default { plugins: [metaroomAvatars()] };

// アプリ
import avatars from 'virtual:metaroom-avatars';
createPlayer(app, { avatar: { defaultModels: avatars } });
```

`id` はファイル名（拡張子を除く）とする。`legacy` と `custom` は使用できない。表示名・身長・並び順は `avatars/avatars.json` で指定する。

```json
{
  "pixel": { "name": "ピクセル", "height": 1.545 }
}
```

| 項目 | 内容 | 省略時 |
|---|---|---|
| `name` | 表示名 | ファイル名 |
| `height` | 身長（m） | metaroom の標準の身長 |

記載した順に並び、先頭が初期のアバターとなる。記載のない VRM は、ファイル名の順で末尾に並ぶ。`avatars.json` がない場合は、すべてをファイル名の順に並べる。VRM がない場合は、箱型のアバターを表示する。

## シェーダー

シェーダーの GLSL は、プラグインの `assets/` に `.vsh`（または `.vert`）と `.fsh`（または `.frag`）で置く。名前は素材と同じく「プラグインの ID/ファイル名（拡張子を除く）」とし、頂点と断片は同じ名前で対にする。`virtual:metaroom-assets` は中身を名前付きの `shaders` として返すため、`createMetaroom({ assets, shaders })` に渡す。

プラグインは `context.shaders.material(名前, { uniforms, ... })` で `THREE.ShaderMaterial` を作る。`context.shaders.source(名前, 既定)` は `{ vertex, fragment }` を返す。引く順番は次のとおりで、頂点と断片は別々に上書きできる。

1. 登録先 `shader` に登録した GLSL
2. アプリの `assets/` に置いたファイル（同じ名前のプラグインのファイルを上書きする）
3. プラグインの `assets/` に置いたファイル
4. `material`・`source` に渡した既定

最後にフック `shader:source`（書き換え）で、`{ vertex, fragment }` と名前を受け取って手を加えられる。

### 物のシェーダー

`context.shaders.extend(素材, 名前, { uniforms })` は、three.js の標準の素材（`MeshLambertMaterial` など）を複製し、GLSL を加えて返す。照明やテクスチャはそのまま機能する。頂点には `void extendVertex(inout vec3 position)`、断片には `void extendFragment(inout vec4 color)` を定義する。片方のみでもよい。`createObjects` で置く物には、フック `object:material` で適用する。

```js
context.hooks.filter('object:material', (material, { def }) =>
  def.type === 'crystal' ? context.shaders.extend(material, 'crystal/glow', { uniforms }) : material
);
```

### 画面全体のシェーダー

フック `render:frame` で描画の関数を包み、レンダーターゲットに描画した画像を、シェーダーを通して画面に描画する。

## shaders プラグイン

`shaders` は、設定画面に「シェーダー」を加え、部屋の見た目を切り替える（script版では `Metaroom.shadersPlugin`。既定では入らないため、`plugins` に加える）。オプションは次のとおりとする。

| オプション | 内容 | 既定 |
|---|---|---|
| `style` | 選択していないときの見た目 | `simple` |
| `prefPrefix` | 設定を保存する名前の先頭に付ける文字列 | なし |

| 見た目 | 内容 |
|---|---|
| `none`（なし） | 効果を通さずに描画する |
| `simple`（シンプル） | 薄い影を付ける |
| `rich`（リッチ） | 影、物の隅の陰、明るい部分のにじみ、物の艶を加える |
| `custom`（カスタム） | 設定画面で入力した GLSL の断片シェーダーを画面全体に適用する。`image`・`depth`・`resolution`・`time`・`vUv` を宣言なしで利用できる |

見た目は、登録先 `shader-style` に `{ label, order, objects, create(context, { shadowRange }) }` を登録して追加できる。`create` は `{ render(draw, camera), dispose() }` を返す。`shadowRange()` は、設定画面で選択した影の描画距離（m）を返す。`objects`（0〜1）は、`createObjects` で置いた物の艶の強さとする。

影の描画距離は、プレイヤーから 6 m（既定）・12 m・24 m・48 m のいずれかとし、`shadow-distance` に保存する。距離に応じて影の画像を最大 4096 px まで拡大する。遠いほど描画の負荷が増え、上限に達した後は影が粗くなる。影は、シーンの直下に追加した `DirectionalLight` を使用して付ける。通常の描画で消灯するライトには、`light.userData.shadowIntensity` に影を付ける間の強さを指定する。素材の `userData.castShadow` を `false` にすると、その素材の面は影を作らない。足元から 1.8 m より上にある平らな物と横に長い物（天井・屋根・上の階の床・梁・配管・照明）も影を作らない。戻り値の API は `current()`・`set(id)` とする。

## audio プラグイン

`audio` は効果音と足音を鳴らす。`player:footstep` と `multiplayer:footstep` を受けて足音を鳴らす。オプションは `createAudio` と同じ（`effects`・`footsteps`・`volumeKey`）。効果音の名前は素材の名前とし、音声の素材は最初にまとめて読み込む。`effects`（`{ 名前: { gain, url } }`）で既定の音量や、素材にない音の URL を指定できる。`footsteps` を省略すると素材 `audio/footstep-<番号>` と、床の種類ごとの `audio/footstep-<種類>-<番号>` を使用する。その種類の素材がなければ前者を鳴らす。着席の音は `audio/sit-<座面の素材>`（既定は `cushion`、床は `floor`）とする。音の入口はこのプラグインに一本化し、Core には別入口を置かない。戻り値の API は `playSfx(name, { volume, shared, at, rate, pan, delay, loop, spatial })`・`caption(name, { gain, pan })`・`playLoop(name, { volume, pan, rate, fade })`・`playFootstep(run, side, { gain, pan })`・`volume()`・`setVolume(value)` とする。`playLoop` は環境音や音楽を繰り返し再生し、`{ set({ gain, pan, rate }), stop(fade) }` を返す（`fade` は秒。参加者には送らない）。`settings: false` を指定しない限り、設定画面に「サウンド」（音量）を加える。音量を変えたときは `testSound`（既定 `audio/click`）を鳴らす。`playSfx` の `name` は素材の名前か音声ファイルのURLとする。`volume` は音量（既定 1。`gain` は同じ意味の旧名で、食い違う指定は理由付きエラー）。`shared: true` でマルチプレイの参加者にも鳴らす。`at`（`[x, y, z]` か `{ x, y, z }`）を渡すとその位置の音として聞こえ、既定で参加者にも送る（`shared: false` で送らない。`share` は `shared` の旧名）。`rate` は再生速度、`pan` は左右（-1〜1）、`delay` は遅らせる秒数、`loop: true` は繰り返し再生で自分の画面だけ（`shared` とは併用できない）。戻り値の `stop()` で止められる。`spatial`（`{ gain, pan }`）は自分の画面で鳴らす音量と左右とする。script版の全部入り版では `audio` は既定プラグインとして入り（`exclude: ['audio']` で外せる）、`app.host.plugins.get('audio').playSfx(...)` と呼ぶ。プラグインの中では `context.plugin('audio', { optional: true })?.playSfx(...)` と取る。

内蔵の効果音は次のとおりとする。素材を用意せずに、名前だけで使用できる。

| 名前 | 用途 |
|---|---|
| `audio/click` | ボタン |
| `audio/switch` | スイッチ・レバー |
| `audio/success`・`audio/error` | 正解・間違い |
| `audio/unlock`・`audio/door` | 解錠・重い扉やシャッター |
| `audio/chime` | 呼び鈴・放送の合図 |
| `audio/clack`・`audio/hiss` | レールの継ぎ目・空気の抜ける音 |
| `audio/rumble` | 走行・風・機械の低い響き。つなぎ目なく繰り返せる |
| `audio/motor:9` | インバーター（VVVF）で回すモーター。つなぎ目なく繰り返せる。数は1周期のパルスの数（3〜45の奇数）。`rate` 1で50 Hzの電気に当たる |
| `audio/notes:C4 E4 - G4` | 旋律。音名と高さ（`C2`〜`B7`。`C#4` も可）を空白で区切り、0.45秒ごとに鳴らす。`-` は1つ休む。32個まで。`audio/notes@0.2:G5 E5` のように、間隔（0.05〜2秒）も指定できる |

物の状態に合わせて鳴らす場合は、`ObjectView` の `update()` か `onChange` で、前の状態と比べて変わったときに `playSfx(名前, { at, shared: false })` を呼ぶ。全員の画面で動くため、送る必要はない。

取得できない音と、登録も素材もない名前の音は鳴らさず、コンソールに理由を1度だけ出す。参加者から届いた音のうち、手元にないものの取得は64種類までとする。

字幕は設定画面の「サウンド」で表示する（既定はオフ）。`playSfx`・`playLoop`・参加者の効果音と足音で、言語ファイルに `subtitle.<音の名前>` の文がある音だけを表示する。足音は `subtitle.footstep` とする。`playFootstep` など、`playSfx` を通さずに鳴らす音には `caption(name, { gain, pan })` を呼ぶ。

## player-control プラグイン

`player-control` は自分のアバター・移動・視点・座るを操作する標準プラグイン（`metaroom/plugins/player-control`、script版では `Metaroom.playerControlPlugin`）。名前が `player` だけだと再生機と誤解されるため `player-control` とする。optionsは `createPlayer` と同じ（タッチ操作要素 `touchControls` と毎フレーム更新 `autoUpdate` は既定オン。要らなければ `false`。自分で `app.start((dt) => player.update(dt))` と渡す場合は `autoUpdate: false` にしないと二重更新になる）で、登録すると `context.player` として提供され、`host.plugins.get('player-control')` がそのAPIになる。外すと `context.player` は取り下げられ、移動・視点も止まる。すでに提供されている状態で登録すると理由付きエラーになる（`createPlayer` 直接呼び出しとの併用不可）。script版などプラグインとして登録しない場合は、従来どおり `createPlayer(app, options)` を直接呼んでも同じ実体になる（`createPlayer` は script版の既存APIとして残す）。

```js
import playerControl from 'metaroom/plugins/player-control';
host.use(playerControl(app));
const me = host.plugins.get('player-control');
```

## stairs プラグイン

`stairs` は階段を生成する標準プラグイン（`metaroom/plugins/stairs`）。段高は歩いて上れる上限12cm以下に自動で刻まれ、手すりとコライダー（段ごとの `topY`）も一緒に返る。階段アニメーションもこのプラグインが持ち、移動側が測る地面の勾配（pose context の `slope`）から足の振り上げと前傾を段の急さに合わせて変える `gaitModifier` を `player:pose-context` / `player:remote-pose-context` へ足す。Core の姿勢計算は地形を知らず、`gaitModifier`（`leg(u)` の股関節・膝の追加角度・腕振り・前傾）を受け取るだけとする。script版の全部入り版では既定プラグインとして入り（`exclude: ['stairs']` で外せる）、外すと階段の動きは付かず平地の歩行になる。全部入り版では下の `host.use(stairsPlugin())` は不要で、書いても既定分が使われて再登録は無視される（起動エラーにはならない）。`position` は最下段の手前端の中心、`yaw=0` で -Z 方向へ上る。

```js
import stairsPlugin, { createStairs } from 'metaroom/plugins/stairs';
host.use(stairsPlugin());
const s = host.plugins.get('stairs').addStairs(roomGroup, {
  height: 2.8,          // 上る高さ（必須）
  width: 1, tread: 0.28, // 幅・踏み面（省略可）
  steps: 24,             // 省略すると段高12cm以下になる最小段数
  position: [3.4, 0, 3.4], yaw: 0,
  railing: 'both',       // 'both' / 'left' / 'right' / false
  runner: true,          // 中央のカーペットランナー（省略時なし）。materials.runner で素材指定可
  materials: { railTop: woodMat, rail: brassMat } // 手すりの上桟／中桟・縦棒（省略時は本体色／railColor）
});
colliders.push(...s.colliders); // 部屋のコライダーへ登録する
```

手すりは木の矩形上桟＋中桟＋約0.42m間隔の縦棒で、長さは勾配長ちょうど（階段の手前端と上端から突き出さない）。上桟中心は段鼻を結ぶ線から垂直に0.95mを全区間で保ち、上端は上階床+0.95mで終わるため、踊り場側の手すりへそのまま繋げられる。プラグインとして登録せず `createStairs(options)` を直接呼んでも同じ物が返る（`group` を自分で追加する。ただし階段アニメーションはプラグイン登録時のみ付く）。段数が少なすぎて段高が上限を超える指定は、必要な段数を示す理由付きエラーになる。

L字階段は `addLStairs` / `createLStairs`。`position` は下段の手前端の中心で、`yaw=0` では下段が+X方向へ上り、`turn:'left'`（既定）で-Z方向、`turn:'right'` で+Z方向へ曲がる。踊り場は幅×幅で下段の先に付く。

```js
const l = host.plugins.get('stairs').addLStairs(roomGroup, {
  height: 2.8, steps: 26, lowerSteps: 6, // 下段6段＋踊り場＋上段20段
  width: 1.2, tread: 0.26,
  position: [1.14, 0, 2.96], turn: 'left',
  railing: 'both',        // 'both' / 'inner'（曲がる側）/ 'outer' / false
  upperOuterRail: false,  // 上段の外側が壁に付く場合。手すりと側面仕上げを省く
  runner: true,
  materials: { body: woodMat, tread: darkMat, railTop: woodMat, rail: brassMat, trim: darkMat }
});
colliders.push(...l.colliders);
```

手すりは内側・外側とも一続きの折れ線として作られ、角は親柱と笠木で受ける。側面は笠木・巾木・縦框・横框の枠付きパネルで仕上がる（`materials.trim`）。`lowerSteps` が全段数以上などの指定は理由付きエラーになる。

素材のUVは実寸で渡る。本体・踏み面・側面の枠はメートル単位のUV（ワールド座標で位相を取るため、隣り合う段や床と木目の尺度が揃い、段ごとに同じ模様が繰り返されない）で、`materials` にテクスチャ付き素材を渡す場合は `map.repeat` に1/タイル寸法（メートル）を入れる。ランナーは u が幅方向（0〜1）、v が入口からの経路距離（メートル）で、段・踊り場の曲がりをまたいでも模様が途切れない。`map.repeat.y` に1/模様の周期（メートル）を入れると周期が決まる。

手すりだけを任意の経路で張る場合は `createRailing(paths, options)`。各経路は歩行面の高さで指定した点 `{x, y, z, post?}` の配列で、上桟中心は各点+0.95m、中桟は+0.5m、縦棒の下端は歩行面に座る。中間の点には既定で親柱が立つ。`curb:true` で縦棒の下に笠木を敷ける（床縁の手すり用）。踊り場・吹き抜け・バルコニーの手すりを階段と同じ意匠・接合規則でつなげるための部品で、コライダーも一緒に返る。

## code-lab プラグイン

`code-lab` はワールド内でJavaScriptを書いて実行できるsampleプラグイン（`sample/plugins/code-lab`、標準プラグインではない）。エディタ（補完・署名ヘルプ・シンタックスハイライト）、worker実行系、簡易物理、アニメーション、実行中UIホスト、コード共有、課題判定の仕組みはプラグイン側にあり、例題・課題の中身は利用側が `examples` / `challenges` / `evaluateChallenge` で渡す。`storageKey` で下書き・クリア保存先、`shareChannel` で共有チャンネルを分けられる。部品だけ使う場合は `createCodeLabRuntime` / `createCodeLabPhysics` / `createCodeLabAnimations` / `createCodeLabUIHost` やエディタ関数を個別に import できる。

```js
import codeLab from '../plugins/code-lab/index.js'; // sample内での相対import例
host.use(codeLab({ x, z, group, examples, challenges, evaluateChallenge }));
```


## multiplayer プラグイン

`multiplayer` は、ルームの作成と参加、参加者の表示、アバターの共有を扱い、`context.entities` に置いた物を参加者間で共有する。`createPlayer` の後に登録する。アバター・送信する姿勢と動作・座席・部屋・毎フレームの更新は `context.player` と、チャットの表示は `chat` プラグイン（登録済みの場合）と接続する。表示していない部屋にいる参加者は隠す。パネルの参加者の一覧では、参加者ごとに非表示（アバター・名前・吹き出し・足音）とミュート（チャット・効果音・足音）を切り替えられる。部屋にいる間だけ保持する。参加者に近づくと、登録先 `interactable` の操作でパネルのその参加者の行を開く。`hostCharacter(id, read)` は、ホストが動かす、参加者ではない人物（AIの仲間など）を登録する。`read()` はホストで今の `{ position, heading, pose, action }` を返し、いない間は `null` を返す。状態は参加者と同じ形式と検査で送り、ほかの参加者は戻り値の `received()` で最後に届いた状態を得る。人数・一覧・アバターの共有には含めない。全員が同じ `id` で登録する。1つのルームの上限は自分を含めて8人とし、オプション `maxRemotes`（自分を除く人数、既定は7）で変更する。Hostの指定が有効になるため、全員に同じ値を指定する。満員のルームには参加できず、その旨を表示する。パネルの「ページを開いたときにルームを作成」（既定は無効）を有効にすると、次にページを開いたときからルームを自動で作成する。URL に `join` の指定がある場合は作成しない。オプションは `createMultiplayer`（`src/plugins/multiplayer/multiplayer.js` の先頭に一覧がある）と同じとし、指定した項目は既定の動作を置き換える。

```js
host.use(multiplayer({ idPrefix: 'my-room-' }));
```

上部バーに「マルチ」のボタンが付く。置き先を変える場合は `toolbar` に要素を、付けない場合は `null` を指定する。

パネルの「ルーム作成」でルームを作成し、表示された招待コードかリンクを参加者に渡す。参加者はリンクを開くか、コードを入力して「参加」を選択する。接続相手の検出にはPeerJSのサーバーを使用するため、インターネット接続を必要とする。共有するアバターがない参加者は、青いカプセルで表示する。

ほかのプラグインからは `context.plugin('multiplayer')`、アプリからは `app.host.plugins.get('multiplayer')` で次の関数を使用できる。

| 名前 | 内容 |
|---|---|
| `isConnected()` / `isHost()` | ルームに接続しているか / 自分がホストか |
| `selfName()` / `inviteUrl()` | 自分の表示名 / ホストとして作成したルームの招待URL。未開始・ホストでない場合は `null` |
| `selfId()` / `hostId()` | 自分 / ホストの参加者ID |
| `members()` / `memberLabel(id)` | 参加者IDの一覧 / 参加者の表示名 |
| `openPanel()` / `leave()` | パネルを開く / ルームから退出する |

通信プロトコル12は ±32 m の短いフレームと ±2048 m の拡張フレーム（1 mm 精度、6 byte増）を使い分ける。形式は位置に応じて自動で選ぶ。受け付ける範囲の既定は ±2048 m とし、狭める場合は `bounds: { x: 32, yMin: -32, yMax: 32, z: 32 }` のように指定する。旧プロトコル11の参加者とは互換性がないため、同一セッション内では全員を更新する。

## world-link プラグイン

`world-link` は、ほかのサーバー（別の URL の metaroom）へ移る出入口を扱う。`links` の各要素は `{ id, url, spawn, room, anchor, reach, name, verb, auto, confirm, carry, newTab }` とする。出入口に近づいて操作するか、`auto: true` なら入っただけで移る。移る前に確認のダイアログを出し、このタブで移るか新しいタブで開くかを利用者が選択する（`confirm: false` で出さない。その場合は `newTab: true` で新しいタブを開く）。移る先の URL には、着く場所 `metaroom-spawn` と出発したページ `metaroom-from` を追加する。着いた側では `arrive({ spawn, from })` を最初の更新の前に呼び、URL からこれらの値を削除する。`room` を指定した出入口は、その部屋にいる間だけ使用できる（今いる部屋は `currentRoom()`、省略時は portal プラグインの部屋）。戻り値の API は `add(link)`（取り消す関数を返す）・`list()`・`use(id)`・`arrival()` とする。

### 設定とアバターの引き継ぎ

`carry: true` の出入口は、次の値を移る先へ引き継ぐ。両方のワールドに共通する機能とプラグインの値だけが反映される。

- 画質、視点、表示、音量、初期設定から変更したキーとコントローラーの割り当て
- 見た目の選択（入力した GLSL は除く）、鏡の画質、表示名
- 標準アバターの選択とカスタマイズ、表情とエモートのプリセット

標準アバターは、移る先に同じ `id` のモデルがあればそれを選択する。なければ出発したワールドの VRM を取得するため、そのサーバーが CORS を許可している必要がある。ファイルから読み込んだアバターとパーツの表示設定は、新しいタブで開いた場合のみ引き継ぐ。

値は URL の `#metaroom-carry=` に付けて渡し、着いた側は読み込み後に URL から削除する。受け取る側の設定は不要とし、どのワールドからの値も受け取る。ただし標準アバターの VRM は、出発したワールドと同じオリジンの URL だけを取得する。

新しいタブで開いた場合は、元のタブが残るため、URL に入らない値を `postMessage` で渡す。開かれた側は、`opener` と出発したページのオリジンが一致する値だけを受け取り、受信後に `opener` を外す。10秒以内に届かなければ受け取らずに起動する。値は `carryLater(id, read)` で登録する（`src/carry.js`）。`read()` は Promise を返してもよく、`carryLater` は受け取った値を解決する Promise を返す。

プラグインの設定を引き継ぎの対象にするには、`loadPref(name, fallback, valid, { share: 'id', merge })` を使用する。`merge(今の値, 引き継いだ値)` は省略でき、省略すると引き継いだ値で置き換える。

## mirror プラグイン

`mirror` は、周りの物とアバターを映す鏡を作る。`create({ width, height, frame })` は、下端の中央を原点として +z を向いた `THREE.Group` を返す。1人称でも自分のアバターの全身を映す。見えている鏡ごとにシーンをもう一度描画するため、画面外、裏側、`distance`（既定 12 m）より遠い鏡は描画しない。

```js
host.use(mirror());
const glass = host.plugins.get('mirror').create({ width: 1.2, height: 2 });
room.add(glass);
```

画質は `off`・`low`・`standard`・`high` とし、設定画面の「画質」で変更する。既定はタッチ端末では `low`、ほかは `standard` とする。設定画面の「画質」には、フック `settings:quality`（書き換え、項目の配列）で項目を追加できる。

## daylight プラグイン

`daylight` は、端末の時刻から夜の度合い `night`（0 は昼、1 は夜）と夕焼けの度合い `dusk` を求める。値が変わると、フック `daylight:change`（`{ night, dusk, hour }`）で通知する。`state()` は今の値を返す。`createSky({ radius, stars })` は空と星の `THREE.Group` を返し、昼夜に合わせて色を変える。script版では `Metaroom.daylightPlugin` とする。`now` で時刻の取得方法を、`dawn`・`dusk`（`[開始, 終了]` の時）で明暗が切り替わる時間帯を変更できる。

屋外は、空・地面・遠景の3つで作る。空は歩ける範囲より十分に大きくし、天井を置かない。夜明け前に固定する例を示す。

```js
// createMetaroom の plugins に加える
Metaroom.daylightPlugin({ now: () => new Date(2026, 0, 1, 5, 30) })

// 部屋のプラグイン（requires: ['daylight']）の setup
render.scene.add(context.plugin('daylight').createSky({ radius: 110 }));
objects.addFloor({ size: [80, 80], surface: 'asphalt' });
```

建物の中から外へ出る場合は、出口の先に階段と地面を続け、外から見える建物を周りに置く。

## lightweight プラグイン

`lightweight` は、部屋の作り方を変えずに描画の負荷を減らす（script版では `Metaroom.lightweightPlugin`）。部品や照明の多い部屋で、`plugins` に `Metaroom.lightweightPlugin()` を加える。

| オプション | 内容 |
|---|---|
| `lights` | 同時に計算する点光源の数（既定8）。光の届く範囲が画面に入る物から、近い順に選ぶ。同じ所から見える点光源がこの数を超えると、遠い物の光が消える |
| `batch` | 動いていない部品をまとめて描くか（既定 `true`）。動いた部品・色の変わった部品は自動で外れる |
| `rooms` | `addRoom` の部屋のうち、カメラのいる部屋から出入口越しにも見えない部屋の中身を描かないか（既定 `true`）。壁・床・天井と、部屋をまたぐ物は常に描く。扉が閉じていても出入口の先は描く |
| `delay` | 起動からまとめ始めるまでの秒数（既定3） |

`stats()` は、点光源の数と、まとめた数（`batches`）・まとめられた部品の数（`sources`）、記録した部屋の数と外している物の数（`rooms`）を返す。まとめた後も、`THREE.Raycaster` で部屋全体を調べると元の部品に当たる。部屋の一部だけを調べる場合は、`metaroom/mesh-ray.js` の `createMeshRay(origin, direction, near, far)` で光線を作る。

## water プラグイン

`water` は池や噴水の水面を作る（script版では `Metaroom.waterPlugin`）。`create({ radius, color })` は、中心を原点として上を向いた円い水面の `THREE.Group` を返す。画質（`auto`・`low`・`high`）は設定画面で選び、すぐに反映する。`high`（`auto` ではマウスの端末）は周りを映して揺らぎ、`low` は法線マップを流すだけの軽い面にする。映り込みと屈折はそれぞれ場面をもう一度描くため、別のフレームに分け、水面が画面に占める範囲だけを描く。近くでは `interval`（既定2）フレーム、`distance`（既定 18 m）より離れた水面は12フレームで両方を一巡する。遅い端末では、映し直しにかかる時間に応じて間隔を最長0.25秒まで延ばす。波は毎フレーム流れる。

## video-player プラグイン

`video-player` は `screen` の画面に YouTube・ニコニコ動画・HTTPS 動画ファイルを映す。`open(screenId, { title, settings })` は操作または表示設定を開く。`play(screenId, url)` は再生要求を開始し、使用できない URL なら `false` を返す。`stop(screenId)` は停止要求を開始する。操作結果（他の参加者との競合を含む）を待つには `await requestPlay(screenId, url)` / `await requestStop(screenId)` を使う。URL 判定は `mediaSource(url)` で行う。

`enableSharedVideo(screenId)` で動画を共有する。URL・基準再生位置（秒）・一時停止・基準時刻（ミリ秒）を1つの共有する物としてホストから配信し、後から参加した端末や部屋へ戻った端末も現在位置へ追従する。一時停止とシークは、別の動画に切り替わった後には適用しない。共有先への URL に認証情報・動画ファイルのクエリ/フラグメントは許可しない。非表示時はローカルのプレーヤーだけ破棄する。自動再生の失敗やローカルプレーヤー操作は共有状態を書き換えない。

Garden Display のブラウザーへ YouTube・ニコニコのURLを入力して移動した場合も共有動画の再生要求へ統合する。YouTube は公式 IFrame Player API、ニコニコは非公式の埋め込み postMessage プロトコルを使用する。ブラウザーの自動再生制限・埋め込み禁止・広告・バッファリング・端末時計の差によって再生位置や開始時刻がずれる場合がある。自動再生が拒否されたYouTube・直接動画はミュートでの再生を試みる。「この端末で再生を再試行」またはローカルプレーヤー操作で復帰できる場合がある。ニコニコの仕様変更により制御できなくなる可能性がある。共有操作は上記の専用ダイアログが対象であり、プレーヤー固有の音量・コメント・画質などは端末ごとの設定である。

## 描画の負荷を抑える作り方

描画が止まる・遅くなる主な原因と、対応する仕組みを次に示す。

| 症状 | 原因 | 対応 |
|---|---|---|
| 物の数に応じて、常に遅い | 一覧フックの `filter` が配列全体を写す | 当たり判定・足場・座席などの追加に `hooks.append` を使用する |
| 振り向く・部屋を見渡すと遅い | 部品と材質が多く、描画回数が多い | `lightweight` プラグインを加え、材質を共有する |
| 物が初めて見えた瞬間に止まる | シェーダーの完成を待つ | 表示中の部屋で隠れている物は、本体が裏で用意する。後から作る物と、材質を差し替える物は `render.prepareShaders` で用意する |

`render.prepareShaders(object)`（`app.prepareShaders`）は、描画を続けながらシェーダーを用意し、`{ ready, done }` を返す。`object` は three.js のオブジェクトかその配列とし、シーンに入れる前でもよい。`done` は用意を終えると完了する Promise とする。

```js
const ticket = context.render.prepareShaders(model);
await ticket.done;
scene.add(model);
```

負荷は、`scripts/play-world.mjs` の `perf:秒:名前` で場所ごとに計測する。スマートフォンでの重さは、`--phone 4` を加えて確認する（画面・タッチ・遅いCPUを再現する。GPUとメモリは再現しない）。CPU・GPU・描画回数・長い停止を出力する。CPUとGPUのどちらが時間を占めるかを確かめてから、対応を選ぶ。

## avatar-picker プラグイン

`avatar-picker` は、初めて訪れたときに標準アバターを選ぶ画面を開く。選んだアバターはその場で読み込み、自分の姿を正面から見て確認できる。画面を閉じると選択を保存し、次回からは開かない。後から変更する場合は、アクションメニューの「アバター」の「見ながら選ぶ」から開く。`createPlayer` の後に登録する。

```js
app.host.use(avatarPicker());
```

| オプション | 内容 |
|---|---|
| `auto` | 初めて訪れたときに自動で開くか（既定 `true`） |
| `ids` | 選択肢にする標準アバターの `id` の配列（既定は `defaultModels` のすべて） |

- ほかのワールドからアバターの指定を引き継いだ場合（読み込みに失敗した場合を含む）、保管したアバターファイルを復元した場合、メニューなどで標準アバターを選んだことがある場合は、自動で開かない。
- 選択肢が1つ以下の場合は、自動で開かず、メニューの項目も表示しない。
- 戻り値の API は `open()` と `skip()` とする。`skip()` は、今のアバターを選んだものとして保存し、画面を閉じる。

アバターを替えるプラグインは、`player.avatar` の次のAPIを利用できる。

| API | 内容 |
|---|---|
| `choose(id)` | 次のモデルが揃うまで今のアバターを表示し、入れ替える。読み込み中に呼び出した場合は、最後に選んだものへ替える。表示を終えると、選んだアバターになったかを返す |
| `needsChoice` | 使うアバターをまだ選んでいない場合に `true` となる Promise |

## avatar-customize プラグイン

`avatar-customize` は、アクションメニューの「アバター」に「カスタマイズ」を加え、標準アバターの色・着せ替え・部位の表示を変更する画面を開く。`player` に `createPlayer` の戻り値を渡す。設定は標準アバターの `id` ごとに `storageKey`（既定 `avatar-custom`）へ保存し、マルチプレイの参加者の画面にも反映する。名前を付けて保存したプリセットは、同じサイトのワールドで共用し、JSONファイルへの保存と読み込みもできる。戻り値の API は `open()` とする。

標準アバターの元ファイルが単体の VRM の場合は「VRMを保存」から現在の見た目を書き出せる。色はテクスチャに、標準モデルの目の形は頂点に焼き込む。未選択の衣装のメッシュと、それらにしか使われない材質・テクスチャを削除する。選択中の衣装と共有するテクスチャアトラス、VRM のボーン・表情・揺れ物・ライセンス情報は保持する。

`extras.customize` の定義、カスタマイズの適用、VRM の書き出しはこのプラグインが担当する。モデルの既定の服装もこの定義で切り替えるため、対応モデルを使うワールドではアバターを復元する前にプラグインを登録する。

対応するモデルは、GLB の `extras.customize` に次の定義を持つ。定義のないモデルでは項目を表示しない。`label` は省略でき、省略すると `id` に応じた文言を表示する。

| 項目 | 内容 |
|---|---|
| `zones` | 色を変えられる部分 `{ id, color, label, nodes }` の配列。`color` は標準の色（`#rrggbb`）、`nodes` はその色を使うノードの名前。画面には、`nodes` のいずれかを表示している部分だけを出す。`nodes` を省略した部分は常に出す |
| `masks` | 材質の名前ごとの塗り分け `{ view, zones }`。`view` は PNG 画像の bufferView の番号、`zones` は含まれる部分の `id`。画素の R は部分の番号（1 から。0 は対象外）、G は混ざる部分の番号、B は混ざる割合 |
| `choices` | 1つを選ぶ項目 `{ id, value, label, options }` の配列。`value` は標準の選択肢、`options` の要素は `{ id, label, nodes, covers, morphs }` とし、選ばれた選択肢の `nodes` だけを表示して `morphs`（名前と重み）を適用する。`covers` は、`nodes` を表示している間だけ隠すメッシュとする（省略可） |
| `toggles` | 外せる部位 `{ id, nodes, covers, label }` の配列。`covers` は、着けている間だけ隠すメッシュとする（省略可）。メニューの「パーツ表示」にも表示する |

## avatar-export-for-vrc プラグイン

`avatar-export-for-vrc` は `avatar-customize` を使い、Voxel と Shell の VRChat 向け生成データを保存する。Unity Editor ツールは、切り替え可能な衣装・目・部位、ラジアルで色相を回せる色の部分、spring bone から変換した PhysBone を持つ Prefab、シーン、Expressions Menu、FX Animator を `.unitypackage` にまとめる。[導入手順](../src/plugins/avatar-export-for-vrc/README.md)。 Quest 向けは見た目を焼き込み、VRChat/Mobile シェーダー・512/ASTC テクスチャ・統合した PhysBone（コライダー無し、角度制限あり）で、性能ランク Medium に収めて書き出す。

## カスタマイズの画面の操作

`avatar-customize`・`expression-customize`・`emote-customize` の画面では、見る部分（全身・上半身・顔・足元・左手・右手）をボタンで選べる。背景では次の操作ができる。

| 操作 | 内容 |
|---|---|
| ドラッグ | 視点を回す |
| Altを押しながらのドラッグ、右ボタンのドラッグ、2本指のドラッグ、WASD | 見る位置を動かす |
| ホイール、ピンチ | 拡大・縮小する |

## expression-customize プラグイン

`expression-customize` は、アクションメニューの「表情」に「カスタマイズ」と登録済みのプリセットを加える。「カスタマイズ」では、目・眉・口などの強さをスライダーで調節する画面を開き、調節した表情をプリセットとして登録できる。`player` に `createPlayer` の戻り値を渡す。最後の調節は `storageKey`（既定 `expression-custom`）へ、プリセットは末尾に `-presets` を付けた名前へ20件まで保存する。戻り値の API は `open()` とする。調節できる部分は、アバターが持つ表情（`@metaroom/avatar` の `EXPRESSION_PARTS`）から決まる。調節した表情は `multiplayer` プラグインが参加者へ送る。

## emote-customize プラグイン

`emote-customize` は、アクションメニューの「エモート」に「カスタマイズ」と登録済みのプリセットを加える。`player` に `createPlayer` の戻り値を渡す。プリセットは `storageKey`（既定 `emote-custom`）へ20件まで保存する。戻り値の API は `open()` とする。

- 画面では、アバターの関節に重ねた点をドラッグするか、関節と両手の指ごとのスライダーでポーズを作る。指の点は、手を拡大すると表示する。
- 腰の点を動かすと、足を床に着けたまま脚を曲げる。「しゃがむ」「座り込む」のボタンもある。
- 関節は可動域の中だけで動かし、体は床に埋めない。鍵のボタンで両方の制限を外せる。

- ポーズは6コマまで並べられる。1コマの時間と繰り返しの回数から全体の長さが決まり、最長は10秒とする。
- 歩いている間と座っている間は、脚の動きを反映しない。伏せている間は、全体を反映しない。
- 再生すると、動きを `params.motion`（文字列）として参加者へ送る。

エモートの定義に `joints(t)` を持たせると、ほかのプラグインのエモートも関節ごとの回転で指定できる。`{ 関節の名前: THREE.Quaternion }` を返す。`fingers(t)` では指の曲げ方を `{ leftIndex: [付け根の曲げ, 先の曲げ, 開き] }`（度）の形で指定できる。`offset(t)` では体のずれを `[左, 上, 前]`（股関節の高さに対する割合）で指定できる。関節の名前と回転の軸は `src/avatar/joint-pose.js` に記載する。

## settings プラグイン

`settings` は設定画面への入口（topbar右端の歯車ボタン `btn-settings`）を出す。設定画面そのものと節の登録（`context.settings.addSection`）はCoreの土台で、このプラグインを外すとボタンだけが消える（メニュー等ほかの入口からは開ける）。オプションは `buttonId`（既定 `btn-settings`。`null` でボタンを作らない）と `label`。既に同じidのボタンがあればそれを使う。戻り値の API は `open()` と `button`。全部入り版では既定で入り、`plugins: { exclude: ['settings'] }` で外せる。

## photo プラグイン

`photo` は写真モードへの入口（右下のボタン列の「写真」ボタン `btn-photo`）を出す。写真モードそのものはplayer-control側にあり、このプラグインを外すとボタンだけが消える（キーやメニューからは切り替えられる）。`createPlayer` の後に登録する。オプションは `buttonId`（既定 `btn-photo`。`null` でボタンを作らない）と `label`。既に同じidのボタンがあればそれを使う。戻り値の API は `toggle()`・`button`・`state`。全部入り版では `createPlayer` の直後に既定で入り、`plugins: { exclude: ['photo'] }` で外せる。

## help プラグイン

`help` は操作ガイドの中身（キーボード・マウス／タッチの一覧）と topbar の「操作」ボタン（`btn-help`）を出す。カードの土台と開閉キー（`KeyH`）はCore側にあり、このプラグインを外すと中身とボタンが消える。オプションは `buttonId`（既定 `btn-help`。`null` でボタンを作らない）と `label`。戻り値の API は `toggle()` と `button`。全部入り版では既定で入り、`plugins: { exclude: ['help'] }` で外せる。

## menu プラグイン

`menu` はアクションメニューへの入口（右下の「メニュー」ボタン `btn-action-menu`・開く操作 `menu` とキー・標準項目「設定」と「ツール → 操作ガイド」）を出す。放射メニューそのものと項目の登録先（`context.menu.add`）はCoreの土台で、このプラグインを外すとボタン・キー・標準項目が消える（ほかのプラグインが登録した項目と `context.menu.toggle()` は残る）。オプションは `buttonId`（既定 `btn-action-menu`。`null` でボタンを作らない）・`label`・`key`（既定 `KeyR`。`null` でキーを登録しない）・`items`（既定 `true`。`false` で標準項目を加えない）。既に同じidのボタンがあればそれを使う。戻り値の API は `toggle()`・`open()`・`close()`・`state`・`button`。スティックでの選択には、`context.menu.steer(x, y)`（倒した向き、-1〜1）と `context.menu.confirm()`（決定）を使用する。全部入り版では既定で入り、`plugins: { exclude: ['menu'] }` で外せる。script版では従来の `createMetaroom({ menuKey, menu: { button, items } })` もこのプラグインの設定として受け付ける（`plugins.options.menu` が優先）。

## avatar-loader プラグイン

`avatar-loader` は topbar のアバター読み込み一式を出す。ボタン1個だけではなく、モデル読込・フォルダ・衣装切替・標準に戻す・現在のアバター名表示・画面へのドロップ読み込み（案内表示付き）までを持つ。アバター読み込みの本体（`createAvatarLoader`）もこのプラグインが持ち、player-controlが生成に使う。外すと入口一式が消える（`player.avatar.pickFiles()` 等のAPIは残る）。`createPlayer` の後に登録する。オプションは `drop`（既定 `true`。`false` でドロップ読み込みを付けない）。戻り値の API は `elements`（各ボタンと名前表示）と `dispose()`。全部入り版では `createPlayer` の直後に既定で入り、`plugins: { exclude: ['avatar-loader'] }` で外せる。

## debug プラグイン

`debug` は、URL に `?debug=1`（または `#debug`）を付けたときに、詳細な重さの計測と記録のパネルを有効にする。付けないときは詳細計測・表示を行わないが、フレーム停止を見つける軽量なヒッチ検出は継続する。`?debug=0` は無効とする。`debug({ log })` の `log` を省略すると、記録先を新たに作成する。

| 表示 | 内容 |
|---|---|
| 上部の行 | 直近1秒のfps（描画を間引いている間は `idle`）、最長のフレーム間隔、CPU・描画・GPUの時間、描画呼び出し、三角形、JavaScriptのメモリー |
| `[perf]` | 部屋ごとの平均・95パーセンタイル・最大。`interval` は間引いていないフレームの間隔、`cpu` は1フレームの処理全体、`render` はそのうちの描画の命令、`gpu` はGPUの処理時間、`calls`・`ktris` は鏡・水面・影を含む1フレームの合計、`scopes` は `render:frame` の計測ラッパーを通った回数 |
| `[plugins]` | プラグインごとの1フレームあたりの平均・p95・最大。ほかのプラグインを呼び出した分は除く。`callMax` は単発Hook計測の最大値 |
| `[longtasks]` | PerformanceObserver対応環境で検出した50 ms以上のLong Taskの開始時刻と継続時間。詳細計測中のみ記録する |
| `[hitches]` | 停止したフレームの記録（`frame:hitch` と同じ） |
| `[seconds]` | 1秒ごとの値（CSV） |
| `[scene]` | 見えている物の数と、三角形の多い順の内訳。コピー・保存のときだけ調べる |

「コピー」は貼り付け用の文、「詳細」はJSON、「保存」はJSONファイルを出力する。「計測をやり直す」は、起動時の値を除いて計測する場合に使用する。コンソールからは `metaroomDebug.report()`・`metaroomDebug.data()`・`metaroomDebug.reset()` を使用できる。GPUの時間は、`EXT_disjoint_timer_query_webgl2` に対応しない端末では表示しない。

設定の「デバッグ」→「配置と操作の診断」は、今いる部屋を調べ、一覧と3Dの線で示す。`?debug=1` がなくても使用できる。

| 線 | 内容 |
|---|---|
| 水色・灰色の枠 | 当たり判定（灰色は身体などの柔らかい判定） |
| 緑の円と線 | 座席と座る向き |
| 十字 | 操作の位置。緑は届く、黄は近づいて使用する、赤は遮蔽などにより使用できない、灰色は範囲外または利用条件を満たさない |
| 赤い縦線 | 一覧に表示した問題（立つ位置がない座席、塞がった到着地点、操作できない物、面の重なり、遮られた看板、宙に浮いた物）。一覧で選ぶと白くなる |

`debug({ placement: { spawns, ignoreOverlaps } })` で、到着地点（部屋のIDごとの配列を返す関数）と、意図した面の重なり（`{ room, at, radius?, reason }` の配列）を指定できる。

パネルの行は登録先 `debug-bar`（`(log) => 要素の配列`）、Altキーを押しながらのクリックで材質を調べる物は `debug-pick`（`() => three.js のオブジェクト`）に登録する。

## gamepad・vr プラグイン

`gamepad` はゲームコントローラー、`vr` は WebXR の VR に対応する。どちらもボタンを押すと、`command` レジストリに登録した同じ名前の操作を呼ぶ（`jump`・`menu`・`crouch` などは createMetaroom と createPlayer が登録する）。

- `gamepad` は、`action`（操作 `interact` を実行）・`back`（ダイアログを閉じるか Esc と同じ）・`settings`（設定画面を開く）を登録し、左スティックの押し込みで走る（フック `input:sprint`）。接続と切断は通知で知らせる。`defaults: false` でこれらを行わない。画面を開いている間は `back`・`settings` だけを受け付け、画面やメニューを開いている間はスティックで動かない。
- 移動量はフック `input:move` に加え、視点は `look:rotate` で回す。createPlayer はどちらも扱う。
- `vr` の間は、フック `camera:update` でカメラの制御を止める。描画ループは `renderer.setAnimationLoop` で回す（createMetaroom の `start` が行う）。
- `vr` は、options を省略すると、アプリのレンダラーとカメラを使い、プレイヤーの位置と視線の向きに置く。VR の間は1人称にして自分のアバターは腕だけを表示し、終えると元の視点に戻す。体と移動の向きは、頭の向きに合わせる。
- `vr` の間は、ページの HTML（メニュー・ダイアログ・持ち物欄・操作の案内・通知）を目の前のパネルに写す。プラグインが VR 用の画面を別に用意する必要はない。画面を開いている間は正面に固定し、歩行と回転を止める。
- `vr` のアバターの腕と持ち物は、コントローラーの位置に合わせる。右手が指す向きは `player.handDirection`（世界座標の `Vector3`。コントローラーがなければ `null`）で得られ、フック `action:direction` で操作する物の選択にも用いる。

| VR の入力 | 通常 | メニュー・ダイアログを開いている間 |
|---|---|---|
| 左スティック | 移動 | なし |
| 右スティック | 30°ずつ回転 | 円形のメニューの選択・ダイアログのスクロール |
| 右トリガー | パネルのボタンや 3D の表示面を指しているときは押す。ペンやボールを持っているときは使用する。それ以外は `action` | レーザーで指した部品を押す・引く、選択中の項目を決定する |
| 右グリップ | `action` | なし |
| 右 A / 右 B | `jump` / `back` | 右 B で1つ戻る・閉じる |
| 左 X / 左 Y | `menu` / `interactNext` | 左 X でメニューを閉じる |

パネルに写せないものは、別サイトの iframe、ブラウザーが画面の外に出す選択肢の一覧（押すたびに次の選択肢へ進む）、`file:` で開いたときの外部ファイルの画像である。頭上の吹き出しと名札は、パネルではなく 3D の位置に出す。

3D の物を画面のクリックで操作する仕掛け（フック `input:primary-start`・`input:hover`・`player:swing-click`）は、VR では右手のレーザーで動く。このとき位置とイベントに `ray`（世界座標の `{ origin, direction }`）が加わり、画面の座標は意味を持たない。プラグインで光線を作るときは `metaroom/input/pointer-aim.js` の `pointerAt(event)` と `aimRay(raycaster, at, camera)` を使用すると、マウスと VR の両方に対応する。
- `vr` は、VR に対応した環境でだけ、設定画面に VR を開始・終了する節を加える。`settings: false` で加えない。
- `input:sprint`（書き換え）: 走るキーのほかに走るか。既定は `false`

## midi プラグイン

`midi` は MIDI キーボードなどの入力を受ける標準プラグイン（`metaroom/plugins/midi`、script版では `Metaroom.midiPlugin`）。`gamepad` と同じ汎用入力で、楽器や部屋に依存しないため `src/plugins/` に置く。既定プラグインセットには入れない（使う側が任意登録する）。許可要求（`navigator.requestMIDIAccess`）は登録時には行わず、`ensureConnected()` を呼んだとき（利用者が楽器を操作したとき）に遅延する。未対応ブラウザ・許可拒否・機器なしでも例外を投げず、状態を返すだけにする。機器の抜き差しにも追従し、後から挿した機器も使える。

```js
import midiPlugin from 'metaroom/plugins/midi';
host.use(midiPlugin());
const midi = host.plugins.get('midi');
midi.onEvent((event, inputName) => { /* noteOn / noteOff / pedal */ });
await midi.ensureConnected(); // 'connected' | 'unavailable' | 'denied'
midi.state(); // { state: 'idle'|'connecting'|'connected'|'unavailable'|'denied', inputs: [名前] }
```

イベントは `{ type: 'noteOn', channel, note, velocity }`・`{ type: 'noteOff', channel, note, velocity }`（ベロシティ0の note on も note off）・`{ type: 'pedal', channel, down, value }`（CC64）の3種とする。フック `midi:event`（イベントと入力名）と `midi:state`（状態）でも受けられる。部品だけ使う場合は `parseMidiMessage(data)` と `connectMidiInput({ navigatorLike, onEvent, onState })` を個別に import できる。

## piano プラグイン

`piano` はグランドピアノを置いて弾けるようにする標準プラグイン（`metaroom/plugins/piano`、script版では `Metaroom.pianoPlugin` / `Metaroom.createGrandPiano`）。sample プラグインに置くと `package.json` の `files: ["src"]` と `exports`（`./plugins/*` → `src/plugins/*/index.js`）の外になり、ほかのリポジトリ（部屋だけを持つ利用側）から import できないため、標準プラグインとして `src/plugins/` に置く。既定プラグインセットには入れない（置く場所が部屋ごとに違うため任意登録）。

造形だけなら `createGrandPiano({ position, yaw })` で、輪郭から押出成形した本体・開いた大屋根・響板と弦・白鍵36鍵と2-3の組の黒鍵・脚とペダル・椅子を持つ `group` と、`colliders`（本体と椅子）・`seat`（座席）・鍵の更新（`update(dt)`・`pressKey(midi, velocity)`・`releaseKey(midi)`・`setPedal(down)`・`playMelody()`・`stopMelody()`・`liveMidis()`・`isAnimating()`）を返す。ローカル座標は鍵盤が -z 側、尾が +z 側で、奏者は -z 側に座って +z を向き、低音は左手側（+x）、高音は右手側（-x）に置く（逆だと両手が交差する）。

`pianoPlugin(options)` は造形に加えて操作と入力を配線する。触ると旋律が鳴って鍵が沈み、椅子に座って弾いている間は両手が鍵盤の上を動く（立ったまま鳴らしても弾く手にはならず、立ったら手も止まる）（`avatar-action` として登録するので相手の画面でも同じ動きになる。左手は低音側、右手は高音側を受け持ち、最低間隔を保証して交差しない）。椅子に座ったまま操作できるよう `seatedOk` を付け、座っている間は MIDI キーボード（`midi` プラグインがある場合。許可要求はピアノを操作したときに遅延する）と PC キーボード（A〜K が白鍵、W・E・T・Y・U が黒鍵、Z/X でオクターブ、Space がペダル）でも直接弾ける。音は外部アセットなしで、弦の倍音列（非調和性・複数弦のうなり・二段の減衰）と打鍵音から合成し（打鍵の強さで音色も3段階に変わる）、`audio` プラグインの `playSfx` で位置つきに鳴らす。直接演奏と旋律は音そのものではなくイベント（既定 `piano:note`、データに `piano: id` を含める。旋律は開始 `melody`・停止 `melodyStop`）を `multiplayer:send` で送り、相手側で合成して鍵も沈める。自分が始めた演奏はピアノから離れる（部屋が変わる）と止まり、旋律の音・鍵・両手・残した音とペダルを片付けて相手の画面でも止める。相手が始めた旋律は自分の移動では止まらない。`midi` プラグインが無くても旋律演奏と PC キーボードで成立し、`audio` プラグインが無くても鍵と手だけは動く。

```js
import midiPlugin from 'metaroom/plugins/midi';
import pianoPlugin from 'metaroom/plugins/piano';
host.use(midiPlugin()); // 任意。無ければ MIDI 入力だけ無効
host.use(pianoPlugin({
  position: [2, 0, -3], yaw: Math.PI / 2, parent: roomGroup,
  // 部屋判定は利用側が渡す（portal の部屋が合う間だけ操作できる）
  activeWhen: (context) => context.plugin('portal').room() === 'room'
}));
const { piano } = host.plugins.get('piano');
colliders.push(...piano.colliders);
seats.push(piano.seat);
```

options は `id`（複数置くときの接頭辞）・`piano`（`createGrandPiano` の戻り値）・`position` / `yaw` / `melody` / `bench` / `color`・`parent`・`activeWhen(context)`・`audio`（省略時は `audio` プラグインを任意依存で取る。`null` で無音、関数やオブジェクトで差し替え）・`name` / `verb`・`reach`・`midi` / `keyboard` / `share`（各 `false` で無効）・`eventName`・`seatRoom`（指定すると椅子を `seat` 登録先へ登録する）とする。知らないオプションは理由付きエラーになる。


## 設定画面

設定画面は次の節で構成する。プラグインは同じ並び順（`order`）の考え方で節を追加する。既存の節を消す・書き換える場合は、フック `settings:sections` で開くたびに節の配列を受け取り、除いたり差し替えたりして返す。

```js
// 映像の節を消し、キー設定の名前を変える
context.hooks.filter('settings:sections', (sections) =>
  sections
    .filter((section) => section.id !== 'quality')
    .map((section) => section.id === 'keys' ? { ...section, label: '操作キー' } : section));
```

| 節 | `order` | 主な項目 |
| --- | --- | --- |
| 映像 | 10 | 画質・描画距離・最大フレームレート・明るさ（フック `settings:quality` で追加） |
| シェーダー | 15 | 表示方式・影の描画距離 |
| 表示 | 20 | 視野角・腕・タッチ操作・上部バー・UIの大きさ・動きを減らす・設定を初期値に戻す |
| アバター | 21 | まばたき・顔の向き連動・眉・カメラでの表情追跡 |
| チャット | 25 | 表示名・吹き出し |
| サウンド | 30 | 音量・字幕 |
| 操作 | 35 | 感度・上下反転・しゃがみと走りのキー（押している間・押すたびに切り替え） |
| キー設定 | 40 | キーの割り当て |

描画距離は、今いる部屋の `viewDistance`（既定 30 m）に対する倍率とし、`near`（0.5倍）・`standard`（1倍）・`far`（2倍）・`max`（4倍）から選択する。既定は `standard` とする。最大フレームレートは `auto`（従来の間引き）・`30`・`60`・`unlimited` とする。UIの大きさは CSS の `zoom` で、`#canvas-container` と吹き出しを除く `body` の子要素に掛ける。拡大する要素の中で画面の大きさを基準にする長さ（`vw`・`vh`・`dvh`）は `var(--ui-scale)` で割る。

動きを減らす設定は `metaroom/reduced-motion.js` の `reducedMotion.matches` で読む。`auto` は OS の設定に従う。CSS では `html[data-motion="reduce"]` を使用し、`@media (prefers-reduced-motion)` は使用しない。

「設定を初期値に戻す」は、`loadPref` で読み込んだ設定を消してページを読み込み直す（`resetPrefs(keep)`）。アバター・表示名・キーの割り当てなど、名前に `avatar`・`name`・`bindings` などを含む設定は残す。

近くの操作が複数あるときは、距離に加えてカメラの向きを考慮し、真後ろの操作は 1.5 m 遠いものとして比べる（`createActionFinder` の `facing`）。

## createMetaroom

アプリの土台をまとめて作る。描画先は `container` に要素の `id` か要素で指定する（既定は `canvas-container`。既定の要素がなければ作成する）。操作ガイドの `help` に文字列を渡す場合はプレーンテキストとして表示し、書式付きの内容はDOM Nodeまたは `(card) => void` の関数で渡す。言語、プラグインのホスト、描画（`scene`・`camera`・`renderer`）、画面の枠、通知、ダイアログ、キー操作（`createControls`）、設定画面、アクションメニューを返す。`start(update)` で描画ループを始め、毎フレーム `update(dt)` の後に `frame` フックを呼んで描画する。`update` が自分で描画した場合は `true` を返す。既定と別のカメラを使う場合は `{ camera, rendered }` を返す。`frame` フックと描画にはそのカメラを使用し、`rendered` が `true` であれば描画を省略する。部屋・物・プラグインはアプリが登録する。`start` は `simulation:tick` の時計も開始する。`stop()` は描画と時計を一時停止し、`start()` で再開できる。`dispose()` はアプリを終了し、Player・Plugin・予約描画・入力・UI・Rendererを解放する。終了後の `start()` はできない。起動時と、表示する部屋の組み合わせが変わったときは、表示する物の素材・シェーダー・テクスチャが揃うまで描画を待ち、前の画面を維持する（素材の読み込みは最長2秒、その後は準備が進む間は待ち、30秒進まないか、合計90秒を過ぎると描画する。待っている間は `isPreparing()` が `true` を返し、移動の入力を受け付けない。0.25秒を超えて待つ場合は「読み込み中」を表示する。その間も入力と更新は続く。VRとレンダーターゲットへの描画は待たない）。`hitches()` は `frame:hitch` の記録を最大100件返す。`?debug` を付けた場合はコンソールにも出力する。描画・姿勢の補間・物理は `player:update` に残し、ネットワーク送信やゲームの進行には `simulation:tick` を使う。マルチプレイの `remoteStates()` は補間前の最新受信位置・姿勢を返す。ブラウザやOSがページを完全に停止した場合の動作は保証しない。

`modal` は画面（モニター・選択画面・パネルなど）を開いている間を表す。`open(id)`・`close(id)` で開閉し、`isOpen(id)` で確かめる。`id` を省略した `isOpen()` は、どれか1つでも開いているか、ダイアログを開いているときに `true` を返す。開閉はフック `modal:change` で知らせる。アクションメニューと createPlayer の部屋の操作は、開いている間は止まる。

アクションメニューは `host.menu` の `root` に登録した項目を並べる。入口のボタン・開く操作 `menu`・キー・標準項目「設定」「ツール → 操作ガイド」は menu プラグインが持ち、全部入り版では既定で入る（`plugins: { exclude: ['menu'] }` で外せる）。操作ガイドの操作 `help` はCoreが登録し、`helpKey`（既定 `KeyH`）を `keybind` に登録する。開くときはポインターロックを外し、閉じるときにフック `menu:relock` で知らせる。開けるかどうかはフック `menu:open`（判定）で決める。設定画面には「画質」と「キー設定」の節を加える。`settings: { quality: false, keys: false }` で加えないようにできる。

## 追従（attachment）

座席に限らず、動く親に対する相対位置を持つものは共通の追従仕組みで表す。乗り物の座席、運ばれる物、親に付いて動く表示・操作対象・当たり判定の位置などが対象で、プラグインごとに座標を書き換え続けない。親と相対位置（`local` / `localYaw`）を一度宣言すれば、ワールド位置・向きは親の現在の姿勢から毎回計算される。

```js
import { attach, createAttachment } from 'metaroom';

// 姿勢だけ欲しいとき・素のレコードのフィールドを生きた値にしたいとき
const a = createAttachment({ parent: cart, local: { x: -0.35, y: 0.66, z: 0 }, localYaw: Math.PI / 2 });
a.pose();      // { x, y, z, wz, yaw, faceYaw }
const seat = a.bind({ room: 'garden', floorY: 0 },
  { x: 'x', wz: 'z', seatY: 'y', faceYaw: 'yaw', approachYaw: 'yaw' });

// 対象そのものを毎フレーム追従させたいとき
const handle = attach(child, { parent: cart, local: { x: 0, y: 1, z: 0 }, hooks: context.hooks });
handle.detach();   // 追従を止める（最後の姿勢のまま）
```

- 親（`parent` / `anchor`）は `THREE.Object3D`（入れ子の親・回転・拡縮込み）、`{ position: {x, y, z}, yaw }` のような素の姿勢オブジェクト（`yaw` の代わりに `heading` / `rotation.y`、`{x, y, z, yaw}` でも可）、姿勢を返す関数のどれでもよい。
- `attach` の対象は Object3D、`{position, rotation}`、`{x, y, z, yaw?}` の素のオブジェクト、姿勢を受け取る関数のどれでもよい。`followYaw: false` で向きは追従しない。`hooks` を渡さなければ `handle.update()` を自分で呼ぶ。
- `bind(record, fields)` の `fields` は `{ キー: 'x'|'y'|'z'|'wz'|'yaw'|'faceYaw' }`、`{ キー: { from: 'yaw', offset } }`、`{ キー: (pose) => 値 }`。結び付けたレコードには `record.attachment` が入り、進行方向などで `record.attachment.localYaw` を変えられる。
- `attachSeat({ anchor, local, localYaw })` は座席フィールドへの結び付けの省略形として残る。
- 不正な宣言（親なし、有限でない `local`、未知のオプション・フィールド名）は理由付きエラー。黙って動かない形は作らない。

## createPlayer

`createPlayer(app, options)` は、自分のアバターと、移動・座る・視点・視点入力・タッチ操作・写真モード・Webカメラ追跡をまとめて作る。`app` には `createMetaroom` の戻り値を渡す。戻り値の `group.position` は自分の位置、`group.rotation.y` は向きとする。

| オプション | 内容 |
|---|---|
| `spawn` | 初期位置 `[x, y, z]` |
| `ceiling` | 天井の高さ（m） |
| `world` | `createMovement` の `world`（`clampToRoom`・`colliders`・`supports`） |
| `seats` | 省略可。座れる椅子の一覧 `[{ id, x, wz, seatY, faceYaw, approachYaw? }]` を返す関数。`x`・`wz` は座面の中心、`seatY` は座面の高さ、`faceYaw` は座った人が向く方向、`approachYaw` は座る前に立つ側の方向（既定は `faceYaw` と同じ）とする。`createObjects` で置いた物の座席と、登録先 `seat` に登録した座席（`room` を指定した場合はその部屋にいる間だけ）は、渡さなくても座れる。動く物の座席は下記の追従仕組みで親に取り付けると、`x` / `wz` / `seatY` / `faceYaw` が親の現在位置から計算され、座ったアバターが追従して移動先で降りられる（例: sample/plugins/trolley） |
| `bounds` | 写真のカメラとカメラを収める範囲 `{ minX, maxX, minZ, maxZ }` を返す関数 |
| `clampCamera` | カメラの位置を収める処理。省略すると `bounds` と天井から求める |
| `blocked` | 部屋の操作を止める間（メニューなど）に `true` を返す関数。`app.modal` で画面を開いている間（ダイアログを含む）は常に止める |
| `prefPrefix` | 設定の保存名の前に付ける文字列 |
| `keys` | 既定のキーの変更。値はキー（`{ sprint: 'Control' }` など）か `{ key, label, group }` とする。`null` を渡すと、そのキーを登録しない。既定にない ID（`crouch` など）も `{ key, label, group }` で登録できる |
| `commands` | `false` のとき、操作（`command`・`keybind`）を登録しない。`{ sit: fn }` のようにオブジェクトを渡すと、同じ ID の操作を差し替える（`null` で登録しない） |
| `settings` | `false` のとき、設定画面に「表示」「アバター」を加えない |
| `input` | `false` のとき、キー・Esc・右クリック・タッチのボタン（`btn-touch-jump`・`btn-touch-sit`・`btn-touch-prone`・`btn-touch-crouch`）・照準を扱わない。`{ crosshair: false, touchButtons: { id: 要素の ID } }` で変えられる（要素の ID に `null` を渡すとそのボタンを扱わない）。`viewButton`（既定 `btn-view`）は、押すと視点を切り替え、今の視点を表示するボタン。要素が無ければ右下のボタン列（frame の `view` 領域）へ自動で足され、既にあればそれを使う。`null` で出さない。`photoButton`（既定 `btn-photo`）の要素は、押すと写真モードを切り替える。2本指のピンチでズームし、クリックで腕を振る |
| `interaction` | `false` のとき、近くの操作を扱わない。既定では、登録先 `interactable` から届く距離（`reach`。既定 1.5 m。座っている間は `seatedReach`）の操作を選んで `button`（要素の `id`。既定 `btn-action`）に案内する。要素がなければ作成し、`null` を指定すると案内を出さない。案内のボタン・右クリック・操作 `interact` で実行する。`interact` のキーは既定でEとし、`createPlayer` の `keys: { interact: 'KeyF' }` で変更する。`approachRange`（既定 2.5 m）以内なら、届かない操作も案内し、実行するとアバターが対象へ自動接近してから操作する。移動入力を行うと接近を中止する。案内する対象の高さは、足元から上下 1.75 m までとする（別の階の物を案内しないため）。座っている間は `seatedOk` の操作だけを選び、`standButton`（既定 `btn-sit-sub`）に「立つ」を出す。`seats` の椅子に座る操作も登録する（`seats: false` で登録しない） |
| `menu` | `false` のとき、アクションメニューに標準の項目を加えない。標準の項目は「表情」「エモート」「速度」「視点」「アバター」「ツール」（グループ `tools`。「座る」と、`spawn` へ戻る「初期位置に移動」を含む。後者は `player.respawn()` でも実行でき、行き先 `{ position, yaw, room }` はフック `player:respawn` で変えられる）とする。「アバター」では、標準アバター（`avatar.defaultModels` に指定したモデル `{ id, name, url, height }` の配列。`name` は省略できる）、レガシーアバター（箱を組み合わせたもの）、ファイルの読み込みと、パーツの表示を選ぶ。プラグインはグループ `avatar`・`tools` に項目を加えられる |
| `avatar`・`movement`・`sitting`・`view`・`look`・`keyboard`・`photo`・`faceTracking` | 各部品のオプションの上書き |
| `view` | 上記に加え、`hideAvatar()`（アバターを隠す間は `true`）・`override(dt)`（`true` を返すとカメラを置かない）・`showArms()`（`false` の間は1人称の腕を重ねない） |
| `pose` | `footstep(run, side)`（足音）・`context()`（姿勢の計算に加える状態）・`apply(...)`（姿勢を当てる処理の置き換え）・`lookAt()`（首を向ける位置。`null` ならカメラの方） |
| `showArms` | 1人称の腕の表示の既定（既定は `true`） |
| `photo.maxHeight` | 写真モードでカメラを上げられる高さ（m）。省略すると天井の 0.2 m 下 |

登録する操作は `forward`・`backward`・`left`・`right`・`sprint`・`sneak`・`jump`・`sit`・`prone`・`cycleView`・`firstView`・`secondView`・`thirdView`・`photo`・`photoAvatar`・`brow`・`interact`・`interactNext`・`crouch`・`fullscreen` である。右クリックでは操作 `interact` を実行するため、アプリが登録する。同じ ID がすでに登録されていれば、そちらを優先する。

戻り値は各部品（`group`・`character`・`avatar`・`movement`・`sitting`・`sitState`・`view`・`look`・`touchUi`・`keyboard`・`joystick`・`photo`・`faceTracking`・`emote`・`gait`）と、次の関数を持つ。

| 関数 | 内容 |
|---|---|
| `update(dt)` | 移動・ポーズ・カメラ・描画を行い、`true` を返す。既定では自動で呼ばれるため、呼び出しは不要。自分で呼ぶ場合は `autoUpdate: false` を指定する |
| `dispose()` | 入力・写真モード・顔追跡・近接操作・メニュー/設定登録・予約・Presentation Lease・Avatar資源を解放し、進行中のAvatar準備を終了させてPlayerのScene Groupを外す。アプリ終了時は `app.dispose()` から呼ばれる |
| `updateFirstPersonPose(dt)` | 1人称で腕を振るときの腕の向きを、カメラを置いた後に決める |
| `updateBrows()` | 透け眉の表示を更新する |
| `playEmote(id, def, params)`・`startSwing()` | エモートや動作（腕を振る `swing`・拾う `pickup`・調べる `inspect`）を始める |
| `resolveEmote(id, params)`・`isSharedEmote(id)`・`applyPose(...)` | 相手のアバターの `AvatarController` に渡す |
| `sharedLook()` | マルチプレイで送る顔の向き `{ yaw, pitch }` |
| `step(dt, move)` | 移動と座る動作だけを進め、歩いているかどうかを返す |
| `updatePose(dt, moving)` | アバターのポーズ・首の向き・表情を更新する（`AvatarController`） |
| `updateCamera(dt, { focus })` | 目の高さからカメラを置く |
| `render(camera)` | 描画する。1人称で腕を表示する設定のときは腕を重ねる |
| `readMove()` | 移動の入力 `{ forward, right }` を返す。フィルター `input:move` を通す |

`update` は移動の後にフック `player:update`（引数 `dt`・`moving`）を呼ぶ。

## コアの部品

| 名前 | 内容 |
|---|---|
| `createCharacter({ actor, hipY, resolveEmote, onStep, movement, sitting })` | 1人分の移動・姿勢・着席・歩行・エモート（`metaroom/player/character.js`）。自分のプレイヤー・ほかの参加者・AIに共通とする。入力は `step(dt, move)`・`act(id, params)`、または受信した状態を渡す `receive(state)` と `follow(dt)`、出力は `pose()`・`action()`・`render(ref, dt, action)` とする。視点を持たない人物の移動は `worldMove(dx, dz, { speed, turnRate })` で作る |
| `createMovement(context)` | プレイヤーの移動・姿勢・当たり判定。部屋の範囲や当たり判定、入力は引数で渡す（`src/player/movement.js` の先頭に一覧がある） |
| `renderToCanvas(renderer, scene, camera, { width, height })` | 場面を画面外で描き、背景が透明な canvas を Promise で返す（`metaroom/offscreen-image.js`）。持ち物の画像などに使用する。レンダラーを追加で作成せず、シェーダーの完成を待つ間も画面の描画を止めない。`renderToImageUrl` は同じ引数で、PNG画像のURLを返す |
| `createRedrawBudget({ share, longest })` | 映り込みなど、1フレームの中で場面を再度描く処理の頻度を調整する（`metaroom/redraw-budget.js`）。`run(draw, minimum)` は、描画にかかった時間（CPU）の割合が `share`（既定0.12）に収まるよう間隔を空けて `draw` を呼び、呼んだ場合に `true` を返す。間隔の上限は `longest`（既定 250 ms） |
| `createLiveBatches({ root, cell, near, exclude, deferred })` | `root` の中の動いていないメッシュをまとめて描き、描画呼び出しを減らす（`metaroom/live-batch.js`）。描画の直前（フック `render:frame`）に `update(camera)` を呼ぶ。元のメッシュ・親・材質が変化すると、まとめから外して元のとおりに描く。`near`（既定 16 m）より遠い物の変化は、最大8フレーム遅れて反映する。`cell`（既定 12 m）ごとに分けてまとめるが、頂点の少ない組は縦横4倍の範囲で1つにする。まとめられたメッシュを光線で個別に調べる場合は、`createMeshRay()`（`metaroom/mesh-ray.js`）で光線を作る。数千個をまとめる場合は `deferred: true` を渡し、部屋の `build()` で `yield* batches.steps()` としてフレームに分ける |
| `createActions({ registries, distanceTo, reach, approachRange, accept, hooks, canAct, onChange })` | 登録先 `interactable` から操作を選ぶ。`approachRange` を指定すると、届く距離より遠い操作もその範囲内なら候補にする（既定 0。プレイヤー操作では 2.5 m）。`update()` を毎フレーム呼び、選んだ操作が変わると `onChange` を呼ぶ。`run()` で実行する。`accept(action)` で候補を絞る |
| `createSurfaceView({ camera, modal, hooks, id, label, closeLabel, className })` | 3Dの面（モニター・看板など）の正面へカメラを寄せ、面に重ねたHTMLを操作する画面（`metaroom/ui/surface-view.js`）。`open({ object, center, size }, element)` で開く。面は `object` のローカル座標で+Zを向くものとする。`close({ instant })` で元の視点へ戻る。動きを減らす設定では移動を省く。開いている間は `body` に `surface-view-open` を付ける |
| `createSurfaceCamera({ camera, hooks, barHeight, onSettle, onClosed })` | `createSurfaceView` のカメラの部分（`metaroom/ui/surface-camera.js`）。面に重ねる要素を自前で用意する場合に使用する（clubroomのモニターなど）。`rect()` は面が画面に占める長方形（px）を返す |
| `createDialog({ t, hooks })` | 共通のダイアログ。一度に1つだけ開く |
| `lang` | コアの言語ファイル（`metaroom.*`）。翻訳の関数に追加して使う |
| `createRadialMenu({ root, canOpen, onOpen, onClose })` | 円形のアクションメニュー。項目の `hold()` で長押し時の別アクションを登録できる（短押しは `run()`）。`range` 項目は円周の進捗表示とドラッグ操作で連続値を調整できる。項目の階層を渡す。9個以上の項目はページに分ける |
| `createToast(element)` | 短いお知らせを一定時間表示する関数を返す |
| `createKeyboardInput({bindings, canPress, sprintTapActions})` | 押下中のキー、移動キーの二度押しによる走行、修飾キーの左右を扱う |
| `createJoystick(base, knob)` | タッチ用のバーチャルスティック。`vector` に -1〜1 の傾きを保持する。外周まで倒すと `sprint` が true になり、少し中央に戻すと解除する。指の離脱・キャンセル、ページ非表示で解除する。`{ blocked }` を渡した場合は `sync()` で操作禁止・非表示を確認して解除する。 `reset()` で明示解除、`dispose()` でイベントを解除する |
| `createPinchZoom(element, onZoom)` | 2本指のピンチで拡大率の変化を通知する |
| `createSettings({sections, openDialog, onDialogClose, t})` | 左のサイドバーで節を選ぶ設定画面を作る。節は `items`（toggle・range・select・button）か `build(context)` で中身を定義する |
| `buildKeyBindingEditor({keyBindings, defaults, groups, labels, …})` | キー設定の編集画面を作る |
| `createElement(tag, className, props)` | DOM 要素を作り、クラスとプロパティをまとめて設定する |
| `wrapAngle(angle)` | 角度を -π〜π に収める |
| `isShown(object)` | 物と、その親がすべて表示されているか（`metaroom/util.js`） |
| `choicePref({ hooks, filter, name, choices, fallback, label, optionLabel, share, onChange })` | 選択肢から選ぶ設定（`metaroom/prefs.js`）。保存・読み込みと、設定画面の項目（既定はフック `settings:quality`）をまとめて行い、`{ get, set }` を返す |
| `VIEW` | 視点モードの値（`FIRST`・`SECOND`・`THIRD`） |
| `proceduralTexture({ key, size, fill, paint, color, deferred })` | キャンバスに描くテクスチャ（`metaroom/procedural-texture.js`）。描画はアイドル時間に1枚ずつ行い、それまでは `fill` の単色を表示する。同じ `key` のテクスチャは共有する。`normalMapFrom(texture, { key, strength })` は明るさを高さとみなした法線マップを作る。`flushProceduralTextures()` は待っている描画をすぐ行う |

## chat プラグイン

チャットの入力欄（`overlay`）と吹き出し（`bubbles`）を作る。入力欄を開く操作 `chat` を `command` に登録し、`key`（既定 `KeyT`。`null` で登録しない）を `keybind` に登録する。入力欄の上下キーで、送信した発言の履歴を呼び出せる（50件まで。ページを閉じるまで保持する）。

## chat プラグインの部品

| 名前 | 内容 |
|---|---|
| `createChatRelay({ room, myName, events })` | 表示名とチャットの中継。参加者はホストへ送信し、ホストが送信者の ID を付けて全員へ中継する。`room` には `selfId`・`isHost`・`connected`・`isMember`・`broadcast`・`send` の関数を渡す |
| `loadName(storage, key)`・`saveName(storage, name, key)` | 表示名の読み込みと保存 |

`metaroom/plugins/chat/chat-relay.js` と `metaroom/plugins/chat/chat-text.js` から読み込む。

設定（`config/chat.json`）の `nameStorageKey` で、表示名を保存するキーを指定する。既定値は `metaroom:player-name` である。既存のアプリから移行する場合は、従来のキーを指定すると保存済みの表示名を引き継げる。

## 共有する物

オブジェクト階層は確定である。例外の土台を作らない。

```text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
```

`StaticObject` は原則固定配置の物（`BoxObject` 等、部屋定義で置く物、スクリーン／ホログラムの表示面）。分類軸は原則固定かどうかであり、共有するかどうかではない。例外的に表示内容などを共有しても分類は変わらない。ホログラムは表示面であり、内容の共有では再分類しない。座標が動く・共有される部分は Entity 的で、家具移動プラグインなどでそうなった時点で `EntityObject` へ昇格しうる。`EntityObject` は個体として状態・位置を管理する物である。身体は `AvatarEntity`（プレイヤー・NPC・遠隔参加者は制御入力の違いだけ。NPCは `context.objects.add(new AvatarEntity({ name: '案内人', position: [2, 0, -3] }))` で置ける）。

参加者全員で共有する物は、`context.entities` に置く（1人で動かす場合も同じ。ルームへの参加は不要）。規則と見た目を分けて書く。通信を扱うコードは不要である。

```js
import { EntityObject, ObjectView } from 'metaroom';

class Lamp extends EntityObject {
  static state = { on: true };
  static actions = { toggle: { label: '切り替える' } };
  toggle() { this.state.on = !this.state.on; }
}

class LampView extends ObjectView {
  constructor(lamp) { super(lamp); this.add(this.light = new THREE.PointLight()); }
  update() { this.light.intensity = this.object.state.on ? 6 : 0; }
}

// setup(context) の中
const lamp = new Lamp();
context.entities.place('lamp', lamp, { position: [0, 1, -3], view: new LampView(lamp), label: 'ランプ' });
```

- 当たり判定は物ごとに設計する。`static collider` で `'soft'`（柔らかい。押し合ってすり抜けられる）・`'hard'`（硬い。完全に塞ぐ）・`'none'`（なし、既定）か `{ mode, radius, height, softness, top, size }` を宣言する。`size` は世界のx方向とz方向の長さとし、`yaw` では回転しない。開閉などで変わる物は、[状態から決める関数](#状態で変わる当たり判定)にする。`place` / `define` の `collider` で個体ごとに上書きできる。StaticObject は硬い判定が原則、AvatarEntity（身体）は柔らかい判定が既定で、個体の `collider: false` や部屋定義の `avatarCollision: 'none'` で切れる。詳細は [object-model.md](object-model.md) の「当たり判定の設計」
- `static state` は最初の状態とする。JSONにできる値だけを入れる。共有・保存されるのは `state` と位置・向き・速度だけである。置く前（見た目のコンストラクタなど）に読むと、最初の状態を返す。全員に届くため、秘密の値は[`static secret`](#参加者に見せない状態)に入れる。項目は後から追加してよい。保存した内容にない項目は、`static state` の値になる。
- `static actions` に書いたメソッドだけを、参加者が実行できる。`label`（案内の動詞。`place` の `label` と並べて「切り替える ランプ」と表示する。1つの物に案内できる操作が複数ある場合は一覧で表示し、操作 `interactNext`（既定はQキー）かタップで選択する）、値を受け取る操作のメソッドは `press(player, value)` のように、1つ目に操作した参加者、2つ目に値を受け取る。`reach`（操作を実行できる距離、既定 1.6 m。`Infinity` は距離制限なし。操作案内の表示可否とは独立）、`when(part, player)`（案内を出す条件）、`accepts(value)`（値を受け取る操作に必須の検証）を指定する。
- 操作を断る場合は `return this.refuse('理由')` とする。理由は操作した参加者へ通知される。断る前に状態を変更していた場合、その変更は残る。
- 時間で変化する物は `tick(dt)` に書く。静止中に処理を止めるため、必要な間だけ `true` を返す `awake()` を併せて書く。
- 状態と位置を変更できるのは、操作・`tick`・`playerLeft(player)`・`restored()` の中だけである。外から変更するとエラーになる。
- `restored()` は、保存から復元した直後にHostで1回呼ばれる。保存した値より今の定義を優先する項目を、ここで設定し直す。`Holdable` の `offset`・`turn`・`arm` は自動で今の指定に従う。
- 規則の中では `Math.random()` と現在時刻を使用せず、`this.world.random()` と `this.world.time`（秒）を使用する。Three.jsとDOMにも依存しない。規則の中で例外が発生すると、変更は取り消される。
- `state`・`position`・`parent` など、本体が使う名前は、操作・メソッド・欄の名前に使用できない。置く時点でエラーになる。
- 継承した `state` と `actions` は親の分と合わさる。複数の種類の物に付ける動作は[部品](#部品を付ける)にする。
- 音などの一時的な表示は、状態に回数を持たせ、`update()` で変化を検出して出す。音は `this.playSound('audio/success')` で鳴らす。
- 明かりを消す場合は、`light.visible` ではなく `light.intensity` を0にする。光源の数が変わると、表示が一時的に止まる。
- 参加者の位置は `this.world.players` の `position` で読む。人が近づくと始まる仕掛けは、`tick()` で調べ、待つ間は `awake()` で `true` を返す。ほかの参加者の位置は作成者（Host）の画面だけに届き、間隔は約0.2秒とする。届いていない間は `null` になる。
- ほかの物は `this.world` から取得する。使用できるのは `time`・`random()`・`secretRandom()`・`players`・`player(id)`・`object(id)`・`objects`・`components(部品)`・`spawn()`・`remove()`・`clone()` とする。`this.world.object(id)` は指定した物、`this.world.objects` は全部の物の配列、`this.world.components(Holdable)` は指定した[部品](#部品を付ける)の配列を返す。例：鉢の数は `this.world.objects.filter((object) => object instanceof Pot).length`。

| 名前 | 内容 |
|---|---|
| `place(id, 物, { position, yaw, state, view, parent, room, label, prompts, onChange, collider, reach })` | 物を置く。`room` に部屋の `id` を指定すると、その部屋にいる間だけ表示・操作できる。`position` は世界座標とし、`[x, y, z]`・`{ x, y, z }`・`THREE.Vector3` のいずれかで指定する（省略すると原点）。`state` は最初の状態の上書き（保存した内容の復元等）とする。参加中の部屋では、届いた状態を優先する。`onChange(物)` は状態か位置が変わった場合に呼ぶ。見た目のない物（共有するURL等）で、画面を状態に合わせるために使用する。`id` は全員で同じ値とする。`prompts: false` で操作の案内を出さない。`reach` は、その物のすべての操作の届く距離（m）とし、`static actions` の指定より優先する。取り除く関数を返し、プラグインを外すと自動で取り除く |
| `perform(物または id, 操作名, 値)` | 操作を実行する。次の刻みで実行するため、結果はPromiseで返す（`const { ok, reason } = await context.entities.perform('lamp', 'toggle')`）。値は自分の画面での結果とする。ほかの参加者と競合した場合は、後から確定した状態へ戻る |
| `point(名前, read)` | 自分の体の点を追加する。`read()` は世界座標か、使用しない間は `null` を返す。規則では `follow(player.point(名前))` で物を追従させ、`player.at(名前)` で位置を読む。`rightHand` は標準で使用できる。操作している本人の画面とHost以外では、`player.at()` は `null` になる |
| `get(id)` / `selfId` | 置いた物 / 自分の参加者ID |
| `define(種類, class, { view, label, prompts, onChange, onRemove, canSpawn, canRemove, reach })` | 途中で増減する物の種類を登録する。`class` の代わりに物を作る関数も指定できる。`view(物)` は `ObjectView` を返す関数とする。`onChange(物)` は増えた場合にも呼ぶ。取り消す関数を返す |
| `spawn(種類, { position, yaw, state })` | 物を全員の画面に増やす。`{ ok, reason, object }` をPromiseで返す |
| `remove(物または id)` | `spawn` で増やした物を全員の画面から取り除く。`{ ok, reason }` をPromiseで返す |
| `save()` / `load(data)` | 全部の物の状態の保存と復元。増やした物と付いている先を含む。復元できない内容の場合は、何も変更せずエラーとする。参加中の部屋ではHostだけが復元できる。保存時にいて復元時にいない参加者が持っていた物は、手を離れる |

1回の操作で渡す値は、JSONにして約4000文字までとする。大きな内容は操作を分ける（例：`paint` の長い線）。変化の多い内容は、変わる部分だけを送れるよう物を分ける（例：`spatial-pen` は線ごとに1つの物とする）。

ルームへの参加・退出の際、参加者が持っている物は手を離れる。物は、全員の画面で同じ `id` と同じ `class` で置く。

### 見た目の部品を押す

番号盤・レバー・配電盤のように、1つの物の決まった場所を操作する場合は、`ObjectView` の `button(部品, 操作名, 値)` で部品と操作を結び付ける。画面に重ねる入力画面を作る必要はない。

```js
class Keypad extends EntityObject {
  static state = { input: '', open: false };
  static actions = {
    press: { label: '押す', accepts: (n) => Number.isInteger(n) && n >= 0 && n <= 9 },
    clear: { label: '消す' }
  };
  press(_player, n) {
    if (this.state.open) return;
    this.state.input = (this.state.input + n).slice(-3);
    if (this.state.input === '427') this.state.open = true;
  }
  clear() { this.state.input = ''; }
}

class KeypadView extends ObjectView {
  constructor(keypad) {
    super(keypad);
    for (let n = 1; n <= 9; n++) {
      const key = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.04), new THREE.MeshStandardMaterial({ color: 0xd8d8d0 }));
      key.position.set(((n - 1) % 3) * 0.1 - 0.1, 0.1 - Math.floor((n - 1) / 3) * 0.1, 0);
      this.add(key);
      this.button(key, 'press', n, { label: String(n) });
    }
  }
}
```

- 狙った部品は明るく表示し、クリック・タップ・VRの光線・操作 `interact`（キー）で押せる。押した結果は、ほかの操作と同じく全員で共有される。
- 台や棚など、体を止める部品は `solid(部品, { top })` で指定する。部品の形に合わせた当たり判定が付き、物と一緒に動く。`visible` を `false` にした部品は通り抜けられる。その物の操作への見通しは遮らず、ほかの物の操作は遮る。
- 値と `accepts` が合わない `button` は、置く時点でエラーになる。値を返す関数は、押した時に検査する。
- 値を渡さない操作は `button(部品, 操作名)` とする。値には、押した時に値を返す関数も指定できる。
- 押すと `audio/click` が鳴る。`{ sound: 'audio/switch' }` で変え、`false` で鳴らさない。
- つまみ・取っ手など、いくつかの中から選ぶ部品には `wheel` を指定する。見ながらホイールを回すだけで選べる。`{ wheel: 'turnBy' }` は操作 `turnBy` に、下へ回すと `1`、上へ回すと `-1` を渡す（操作には `accepts` が要る）。`{ wheel: true }` は、押したときと同じ操作を実行する。クリックでも選べるようにしておく（タッチとVRにはホイールがない）。
- 部品には、メッシュを入れた `Group` も指定できる。小さい部品には、`material.visible = false` の大きめのメッシュを重ね、押せる範囲を広げる。
- 届く距離は、操作の `reach` とする。体から部品までの距離で判定するため、物の位置は部品から離れていてもよい。`when` が `false` の間は押せない。
- 閉じた蓋など、同じ物の別の部分や、当たり判定のある壁が手前にある部品は押せない。
- `accepts` のある操作は値が必要なため、近くの操作としては案内されない。`button` か `perform` で値を渡す。
- 押し込む・倒れるなどの動きは、`update()` で状態から決める。

### 動き続ける物

`update()` は、状態か位置が変わったときに1度だけ呼ばれる。`update()` の中でほかの物の `state` や `position` を読むと、その物が変わったときも呼ばれる。送電で点く照明や、番号盤で開く扉の見た目は、相手の物を読むだけでよい。

動き続ける物は、次のどちらかで作る。

通過する列車など、場所が変わる物は、`tick(dt)` で `position` を動かす。見た目は自動で滑らかに追従し、全員の画面で同じ位置になる。

```js
class Train extends EntityObject {
  static state = { running: false };
  static actions = { depart: { label: '出発させる' } };
  depart() { this.state.running = true; }
  awake() { return this.state.running; }
  tick(dt) {
    if (!this.state.running) return;
    this.position.z -= 8 * dt;
    if (this.position.z < -40) this.state.running = false;
  }
}
```

回る羽根や点滅など、見た目だけの動きは `update(dt)` に書く。`animating()` を省略すると、部品の位置・向き・大きさ・表示・色・発光が変化し続ける間、毎フレーム呼ばれる。次の場合は、動いている間 `true` を返す `animating()` を書く。書いた場合は、その値だけで決まる。

- 見た目の外の物（部屋の光源など）だけを動かす
- 部品が変化しない間も時間を数える
- `loopSound()` で音を鳴らし続ける
- 部品が多く、変化を調べる負荷を省く

```js
class FanView extends ObjectView {
  animating() { return this.object.state.on; }
  update(dt) { if (this.object.state.on) this.blades.rotation.z += dt * 6; }
}
```

### 扉と番号盤

よく使用する物は、規則と見た目を用意している。script版では `Metaroom.Door`・`Metaroom.DoorView`・`Metaroom.Keypad`・`Metaroom.KeypadView` を使用する。npm版では `metaroom/plugins/objects/door.js`・`metaroom/plugins/objects/keypad.js` から読み込む。

```js
const pad = new Keypad({ code: '2348' });
entities.place('pad', pad, { position: [1.1, 1.35, -2.9], view: new KeypadView(pad), label: '番号盤' });

const door = new Door({
  width: 1.2,
  locked: (world) => (world.object('pad').state.accepted ? null : '番号を入れてください')
});
entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door, { style: 'slide', surface: 'metal' }), label: '扉' });
```

| 物 | 指定 | 状態 |
|---|---|---|
| `Door` | `width`・`height`（開口部の大きさ）、`thickness`、`locked` | `open` |
| `DoorView` | `style`（`'swing'`・`'slide'`・`'double'`・`'shutter'`）、`surface`・`color`（板）、`frame`・`frameColor`（枠）、`window`（ガラス窓）、`wall`（壁の厚み。既定0.2 m）、`sound` | — |
| `Keypad` | `code`（正しい順番）、`keys`（キーの並び。既定は0〜9と消す）、`locked` | `input`・`accepted`・`mistakes` |
| `KeypadView` | `color`・`surface`（盤）、`keyColor`・`ink`（キー）、`hidden`（入力を隠す） | — |

- `locked` は、操作できない間に理由の文か `true` を返す関数とする。鍵・電源・ほかの仕掛けなど、`world.object(id)` で読める状態を条件にできる。
- `Door` の位置は開口部の床の中央、`KeypadView` の原点は盤の背面とする。番号盤は壁の表面の位置に置く。`perform` で番号盤のキーを押す場合、値は文字列とする（`perform('pad', 'press', '5')`）。
- `keys` には、`[['春', '夏'], ['秋', '冬'], ['clear']]` のように文字や記号も並べられる。`code` は `['夏', '春']` のように配列でも指定できる。
- 動作を変える場合は継承する。見た目だけを変える場合は、`Door` に独自の `ObjectView` を組み合わせる。
- 音は `ObjectView` の `playSound(名前, { range })` で鳴らす。独自の見た目でも、`update()` で状態の変化を見つけたときに使用できる。離れるほど小さくなり、`range`（m。既定20）で聞こえなくなる。構内放送など、どこでも聞こえる音は `range: Infinity` とする。
- 鳴り続ける音は `loopSound(名前, { volume, rate, range })` で鳴らす。`update()` で毎フレーム呼び、動きに合わせて音量と高さ（`rate`）を変える。`volume: 0` で止まる。物を取り除いたときも止まる。

### 状態で変わる当たり判定

`static collider` に、状態から当たり判定を決める関数を書く。閉じている間だけ通れない扉は、次のとおりとする。操作の中で当たり判定を変更する必要はなく、途中から参加した画面でも状態と一致する。

```js
class Door extends EntityObject {
  static state = { open: false };
  static actions = { toggle: { label: '開閉する' } };
  static collider = (door) => (door.state.open ? 'none' : { mode: 'hard', size: [0.2, 1.6], height: 2.2, top: false });
  toggle() { this.state.open = !this.state.open; }
}
```

部屋の出入口も扉に合わせる場合は、[出入口](#部屋間の移動portal)の `canUse` を `() => door.state.open` とする。閉じている間は、扉の操作だけが案内される。

### 保存と復元

`entities.save()` は、全部の物の状態と、動いた物の位置を返す。`place` で置いてから動いていない物は、復元するときの `position` と `yaw` に従う。公開した後に配置を直しても、保存した進行に反映される。

ルームから退出した参加者の画面には、Hostから届いた状態が残る。参加者として接続した画面では、自分の保存内容を上書きしないよう、再読み込みまで保存しない。

```js
const KEY = 'my-world-save';
const multiplayer = context.plugin('multiplayer');
let guest = false;

// 物を place・define した後に実行する
const saved = localStorage.getItem(KEY);
if (saved) {
  try { context.entities.load(JSON.parse(saved)); } catch (error) { console.error(error); }
}

function save() {
  guest ||= multiplayer.isConnected() && !multiplayer.isHost();
  if (!guest) localStorage.setItem(KEY, JSON.stringify(context.entities.save()));
}
const timer = setInterval(save, 1000);
context.onDispose(() => clearInterval(timer));
```

### 部品を付ける

複数の種類の物に付ける動作は、`Component` を継承した部品にする。物の `components` に、作成した部品を名前付きで並べる。`static` は付けない。

```js
import { EntityObject } from 'metaroom';
import { Holdable } from 'metaroom/plugins/objects/holdable.js';

class WateringCan extends EntityObject {
  components = { holdable: new Holdable() };
}
```

部品の `state` と `actions` は、付けた物のものとして共有・案内される。部品の状態は名前で保存するため、順番の変更や部品の追加では入れ替わらない。名前を変えた部品は、最初の状態に戻る。

物から部品を参照する場合は `this.components.holdable` か、クラスを渡す `this.component(Holdable)`、部品から物を参照する場合は `this.object` とする。部品の状態は `物.component(Holdable).state` で読む。`物.state` には含まれない。

| 付属の部品 | 内容 |
|---|---|
| `metaroom/plugins/objects/holdable.js` の `Holdable({ throwSpeed, throwLift, offset, turn, surface, arm })` | 持つ・置く・投げる。操作名は `pickUp`・`putDown`・`throw`。持っている参加者は `state.heldBy`。持てる物は1つで、別の物を持つと前の物はその場に置く。持っている物の操作は、近くに操作できる物がないときに案内する。持つ間は腕を前へ出して握る姿勢になる。物の中心が手のひらに合うため、大きい物は `offset: { right?, up?, forward? }`（m）でずらす。置くときと持つときで向きが違う物（鍵・傘など）は `turn: [x, y, z]`（ラジアン）で、持つ間だけ傾ける。`arm: false` で姿勢を変えない。置いた物は足元の高さになる。棚などに置く場合は `surface: (position) => 高さ` を指定する。`null` で手を離した高さのままとする |
| `metaroom/plugins/objects/rolling.js` の `Rolling({ radius, bounce, friction, colliders, bounds })` | 落下し、弾んで転がる |
| `metaroom/plugins/objects/holdable.js` の `Carrier({ size, at })` | 載せた `Holdable` の物を、一緒に運ぶ。物を持って近づくと置く操作（`place`）が案内され、範囲の中で手から離した物も載る。`size` は範囲の `[幅, 高さ, 奥行き]`、`at` は範囲の床の中央（物の位置と向きが基準）。運んでいる物は `items`。規則の中で `unload()` を呼ぶと、その場に残して外す。参加者は、物の見た目の [`solid`](#動く物に乗る) の床に立つことで一緒に動く |

### 規則のテスト

規則は、画面なしでNodeから実行できる。

```js
import { EntityWorld } from 'metaroom/world';

const world = new EntityWorld();
const faucet = world.add('faucet', new Faucet());
world.join('p', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
world.perform('p', { id: 'faucet', name: 'toggle' }); // { ok: true } または { ok: false, reason }

for (let i = 0; i < 30; i++) world.step(); // 1回で1/30秒進む。30回で1秒

world.define('pot', Pot, { canSpawn, canRemove }); // context.entities.define と同じ指定
const { id } = world.perform('p', { spawn: 'pot', position: { x: 1, y: 0, z: 0 } });
world.object(id); // 増やした物
world.perform('p', { remove: id });
```

`EntityWorld` の `perform` は、`context.entities.perform` と異なり、結果をその場で返す。テストでも `state` を直接は変更できない。最初の状態を変えて試す場合は `world.add('faucet', new Faucet(), { state: { open: true } })` とする。`node:test` で書いたテストは `node --test` で実行する（`test/` の中の `*.test.js` を自動で検出する）。

### 物の追加・削除

数が決まっている物は `place` で置く。途中で増減する物は、全員の画面で種類を `define` し、`spawn` で増やす。

```js
context.entities.define('box', Box, { view: (box) => new BoxView(box), label: '箱' });

const { ok, object } = await context.entities.spawn('box', { position });
await context.entities.remove(object);
```

規則の中では `this.world` を使用する。結果を待つ必要はなく、`this.world.spawn()` は増やした物をそのまま返す。

```js
class Dispenser extends EntityObject {
  static actions = { push: { label: '箱を出す' } };
  push() { this.world.spawn('box', { position: this.position }); }
}
```

- `id` は自動で決まり、全員で一致する。
- `state` を指定した `spawn()` は、`canSpawn(player, { position, yaw, state })` で内容を検証する種類だけが受け付ける。`canRemove(物, player)` で、取り除ける条件を指定する。省略した場合は全員が実行できる。規則の中からの追加・削除には適用しない。
- 規則の中では `this.world.remove(物)` で取り除き、`this.world.clone(物, { position, yaw })` で複製する。複製には付いている物と状態を含む。状態に書いた物の `id` は書き換えない。
- `place` で置いた物は、`remove` の対象としない。

### 動く物に乗る

見た目の `solid(部品)` で床を作ると、その上に立つ参加者は、物の移動・昇降・回転に合わせて一緒に動く。電車・昇降機・回る台のいずれも同じ書き方とする。

```js
class TrainView extends ObjectView {
  constructor(train) {
    super(train);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(6, 0.1, 2.4), material);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 0.5), material);
    floor.position.y = 0.05;
    bench.position.set(-1.5, 0.325, -0.85);
    this.add(this.solid(floor), this.seat(this.solid(bench), { yaw: 0 }));
  }
}
```

- 乗っている間も、歩く・跳ぶ・座る・物を操作することができる。跳んでいる間は、離れた足場の動きを保つ。
- 物が回ると、参加者の向きと視点も回る。
- 物の中の部品だけを動かした場合も、その部品に立つ参加者は一緒に動く。
- `seat(部品, { yaw, height, offset, count })` は、部品に座席を付ける。座面の高さと向きは形から決まり、`yaw`・`height`・`offset` は物の位置と向きを基準とする。
- `物.riders` は、その物と、その物に付いた物に乗っている参加者の配列とする。全員が乗ってから発車する規則などに使用する。ほかの参加者の位置と同じく、`Host` の画面でだけ全員が揃う。画面の表示に使用する場合は、規則の中で人数を `state` に書く。
- 部屋の範囲の外へ出る足場では、部屋の範囲による移動の制限が外れる。落下を防ぐため、囲いを `solid` で作る。
- 屋根と壁のある乗り物では、`this.interior({ size: [幅, 高さ, 奥行き], at })` で中の範囲を指定する。`at` は範囲の床の中央とし、物の位置と向きを基準とする。参加者の頭が範囲の中にある間、2人称と3人称のカメラを範囲の中に収める。
- 物の `room` を規則の中で変えると、乗っている参加者も同じ部屋へ移る。付いている物と、乗っている人が持っている物も移る。2つの部屋を続いた座標に作り、トンネルなど外の見えない所で切り替えると、暗転も移動の演出もなく別の部屋へ着く。
- 動く物は、前に立つ参加者を押さない。

### 物のまとまり

規則の中で `物.attachTo(別の物)` とすると、別の物に付いて一緒に動く。`attachTo(null)` で外す。付け外しで見た目の位置は変わらない。`room` が `null` の物は、付いた先の部屋に属する。部屋が違う物同士は付けられない。付いている先は `parent`、付いている物は `children` で取得する。`position` と `yaw` は、付いている間も世界座標とする。付いている先を取り除くと、付いていた物はその場に残る。

### 参加者に見せない状態

山札や手札のように全員へ見せない値は `static secret` に入れる。Hostだけが持ち、ほかの参加者へ送らない。`reveal(player)` は、その参加者だけに見せる内容を返す。

```js
class CardTable extends EntityObject {
  static state = { counts: {} };             // 全員に見える
  static secret = { deck: [], hands: {} };   // Hostだけが持つ
  static actions = { draw: { label: '引く' } };

  reveal(player) { return { hand: this.secret.hands[player.id] ?? [] }; }

  draw(player) {
    const card = this.secret.deck.pop();
    if (card === undefined) return this.refuse('山札がありません');
    const hand = (this.secret.hands[player.id] ??= []);
    hand.push(card);
    this.state.counts[player.id] = hand.length;
  }
}

class CardTableView extends ObjectView {
  update() { this.showHand(this.object.revealed?.hand ?? []); }
}
```

- `secret` は、操作・`tick`・`playerLeft`・`restored`・`reveal` の中だけで読める。`when`・`awake`・見た目からは読めない。全員へ見せる場合は `state` へ移す。
- 自分に見せられた内容は `revealed` で読む。届くまでは `null` とする。画面ごとに異なるため、規則の中では使用できない。
- `reveal` は、その物（部品の場合は付いている物を含む）の `state` と `secret` だけから決める。状態が変わった場合に呼び直す。
- `secret` を使用する操作は、参加者の画面では先に反映せず、Hostの結果を待つ。`perform()` もHostの結果を返す。判定は自動で行う。
- 抽選には `this.world.secretRandom()` を使用する。`this.world.random()` は種を全員で共有するため、結果を予想できる。
- Hostの `save()` は `secret` を含む。保存内容を参加者へ渡さない。
- Hostが退出すると `secret` は失われる。`secret` を使用する物は、最初の `state` に戻る。
- Host本人には秘匿できない（[共有方式の適用範囲](world-runtime.md#参加者との共有)）。物の位置と存在、配布するコードに書いた値も秘匿できない。

## command プラグイン

`host.use(command())` で独立したスラッシュコマンド機能を有効にする。chat がなくても `context.plugin('command').execute('/view first', { reply })` から実行できる。戻り値は通常の発言（文字列）か、コマンドを処理済みの場合は `null`。reply の既定はトースト通知。

拡張は `context.register('slash-command', 'name', { description, run(args, { reply }), acceptsArgs: true, usage: '<値>', suggest: (args) => [{ id, description }] })` で登録する（command プラグインを先に読み込む）。引数を取る場合は acceptsArgs を true にする。usage（引数の書式）と suggest は省略可。suggest の候補は、入力中の引数全体に前方一致で絞り込む。引数が複数段の場合は `id` を「1段目 2段目」の形で返す。未知・失敗したコマンドは発言として送信しない。非同期 run の失敗もローカル通知する。

chat 自身は `chat:input` フィルター（文字列を変換し、null で送信を抑止。第2引数 reply）と `chat:suggestions` フィルター（候補配列、第2引数は入力文字列）を提供する。command を導入すると `/help` で一覧、`//` でスラッシュ付き発言のエスケープ。`/` キーで「/」を入力した状態の入力欄を開く。候補は上下キーで選び、Enter・Tab・タップで補完する（Tab を続けて押すと次の候補）。マルチプレイの組み込みは `/host`・`/join 招待コード`・`/leave`・`/invite`。chat 単体では通常の発言として扱う。

標準コマンド: `/help [名前]`、`/view [first|second|third]`、`/photo`、`/jump`、`/sit`、`/crouch`、`/prone`、`/fullscreen`、`/menu`、`/controls`、`/interact`、`/emote [ID]`、`/wave`、`/cheer`、`/clap`、`/point`、`/speed [1–5]`、`/topbar [auto|always|hidden]`、`/where`、`/portal [ID]`、`/players`、`/volume [0–100]`、`/clear`、`/names [on|off|toggle]`、`/bubbles [on|off|toggle]`。既存の操作・ポータル制限を再利用する。対象プラグインや操作がなければ実行不能を通知する。Night Hotel は追加の `/flashlight` と `/slot 1–5` を登録する。

## chat-markdown プラグイン

`import chatMarkdown from 'metaroom/plugins/chat-markdown'` と `host.use(chatMarkdown())` で有効化する。チャットログと吹き出しの発言だけを装飾する。対応記法は `**bold**`、`*italic*`、`***both***`、`~~strike~~`、インラインコード。HTML・画像・リンクは解釈しない。通信する文字列は変更しない。

独自の装飾プラグインは `context.hooks.filter('chat:render', (handled, parent, text) => ...)` を利用できる。handled が true なら既存の描画を維持し、処理した場合だけ true を返す。未処理の場合は chat がテキストノードを追加する。信頼できない発言を innerHTML に代入しないこと。


## 現行プラグイン一覧

以下は `src/plugins/` にあるプラグイン。利用時は各プラグインの `index.js` を参照する。個別の設定項目や戻り値をすべてこの文書に重複して記載するのではなく、共通APIと代表的な接続方法をここで説明する。

| プラグイン | 役割 |
| --- | --- |
| `achievements` | 実績の解除・保存と通知表示 |
| `audio` | 効果音、環境音、足音、字幕 |
| `avatar-customize` | 標準アバターの色・衣装・部位表示のカスタマイズ |
| `avatar-picker` | 初めて訪れたときの、標準アバターの選択とプレビュー |
| `ball` | 物理的に転がし、蹴り、持ち運べるボール |
| `chat` | チャット入力・表示・吹き出し |
| `chat-markdown` | チャット本文のMarkdown表示 |
| `command` | スラッシュコマンドと組み込み操作 |
| `daylight` | 時刻に応じた昼夜・太陽光の変化 |
| `debug` | 開発・デバッグ用の表示や操作 |
| `emote-customize` | エモートの編集 |
| `emotes` | 設定から有効化した標準エモートの登録 |
| `expression-customize` | 表情の調整とプリセット |
| `gamepad` | Gamepad API によるコントローラー入力 |
| `midi` | MIDIキーボードなどの入力（許可は操作時に遅延） |
| `mirror` | アバターなどを映す鏡 |
| `monitor` | screen と連携するモニター設定・URL・画面共有の管理。画面表示そのものは `screen` が担当する |
| `multiplayer` | P2P参加者、アバター・動作の同期、共有する物の配信 |
| `object-move` | 対象オブジェクトの配置変更・持ち運びと位置共有 |
| `paint` | キャンバスへの描画と、参加者間での共有 |
| `piano` | グランドピアノ（旋律演奏・MIDI/PC直接演奏・音高共有） |
| `hologram` | screen 共通土台の派生（浮遊・半透明・発光・投影台座）。要素とクリックは screen と同じ |
| `portal` | 部屋間の出入口、移動、部屋切り替え |
| `screen` | 表示面の共通土台。物体表面への映像・HTML要素・URLの表示と、要素（text / button / row / column / video / html 等）を貼れる表示面（createScreen） |
| `spatial-pen` | 3D空間へのペン描画。multiplayer があれば描画状態を共有 |
| `shaders` | マテリアル・画面効果などのシェーダー登録と編集 |
| `video-player` | screen 上での動画再生と再生状態の共有 |
| `vr` | WebXRによるVR表示・入力 |
| `water` | 水面表現 |
| `world-link` | 別URLのMetaroomワールドへの移動と一部状態の引き継ぎ |

`vfx` は上記のような登録型プラグインではなく、呼び出し側が Quarks を渡して使うパーティクル描画ヘルパー（`src/plugins/vfx/index.js`）。

### 部屋間の移動（portal）

登録した部屋を出入口で接続する。`createPlayer` の後に登録する。

```js
import portal from 'metaroom/plugins/portal'; // script版では Metaroom.portalPlugin

// setup(context) の中。2つの部屋を x = 4 の壁の開口部でつなぐ
context.register('room', 'cafe', { bounds: { minX: -4, maxX: 4, minZ: -3, maxZ: 3 } });
context.register('room', 'storage', { bounds: { minX: 4, maxX: 9, minZ: -3, maxZ: 3 } });

// createPlayer の後
host.use(portal({
  portals: [{
    id: 'storage-door',
    rooms: ['cafe', 'storage'],
    anchor: [4, 1, 0],
    reach: 1.3,
    verb: '通る',
    name: '倉庫の入口',
    destination: (from) => ({ x: from === 'cafe' ? 5 : 3, z: 0 })
  }]
}));
```

| 出入口の項目 | 内容 |
|---|---|
| `id` / `rooms` | 一意の名前 / つなぐ2つの部屋の `id` |
| `anchor` | 近づく位置。`[x, y, z]`・`{ x, z }`・three.jsのオブジェクト |
| `destination(from)` | 通り抜けた先の `{ x, z }`。`from` は出発した部屋 |
| `destinationRef(from)` | `destination` の代わりに、Destination（`{ worldId, roomId, spawnId }`）を返す。`portal` の `destinations`（`createDestinationRegistry()`）の登録側が位置と向きを決める |
| `reach` / `approachRange` | 使用できる距離（既定 0.62 m）/ 案内する距離（既定 2.5 m） |
| `verb` / `name` | 案内の文言。側によって変える場合は関数にする（`name: (from) => (from === 'cafe' ? '倉庫' : '喫茶店')`） |
| `auto` | `true` で、`reach` に入ると操作なしで通る |
| `teleport` / `facing(from)` | `true` で、歩かずに移動する / 移動した後の向き |
| `prepare(dt, info)` / `finish(dt, info)` | 通る前と後の演出。終了時に `true` を返す |
| `canUse()` / `waypoint(from, position, destination)` | 使用できる条件。`false` の間は案内せず、通れない / 途中で向かう位置 |

最初の部屋は `room` で指定する（省略すると最初に登録した部屋）。登録後の追加は `host.plugins.get('portal').add(出入口)`、プラグインの中からは `requires: ['portal']` を書いて `context.plugin('portal').add(出入口)` とする（`portal` を先に登録する）。現在地は `room()` / `setRoom(id)` とする。`portal` の有無によらず、`player.rooms.currentId()` と `player.rooms.enter(id)` も使用できる。到着地点が決まらない場合や演出が例外を出した場合はその場に留まり、利用者へ通知して `portal:failed` で理由を渡す。

### 物体表面の画面（screen / monitor）

`screen` は `object-trait` の `screen` を持つ物体に表示面を作る。映像はVideoTextureとして貼り付け、HTML要素は3D画面に射影して表示する。`monitor` はその上位の設定・URL・画面共有を扱う。YouTube等の動画URLの再生制御は `video-player` が担当する。これらは役割が分かれているため、画面を表示するだけなら `screen`、モニター機能を組み合わせる場合は `monitor` と `video-player` も確認する。

### その他のワールド機能

- `object-move` は指定したオブジェクトの移動・配置を行い、置いた位置を参加者間で共有する。動かせるのは同時に1人だけとする。部屋側は `ui`・`isSeated` 等の状態を渡す。
- `paint` は2Dキャンバスへの描画を提供する。描いた線を操作の並びとして参加者全員で共有するため、同時に描いた線は両方が残る。「元に戻す」は自分が最後に描いた線だけを取り消す。`storageKey` を指定すると、描いた内容をブラウザーに保存する。
- `screen` の表示面（`createScreen({ group, position, hooks, opacity, sides })`、`src/plugins/screen/surface.js`）は、空中にでも物体表面にでも置ける1枚の面に汎用要素を貼り付ける共通土台。要素は `text` / `button`（label、onClick 必須、tone、disabled）/ `row`（横並び、flex で幅比率）/ `column`（縦積み、入れ子可）/ `spacer` / `divider` / `video`（source は video要素・MediaStream・URL、fit: cover/contain。canvasへ描く）/ `html`（element / html文字列 / url のどれか1つを区画の矩形へ射影して重ねる入口。既存の物体表面screenの showElement/showUrl を区画単位にしたもの。`safety` は既定 `true` で、iframe は sandbox（スクリプト実行なし・httpsのみ）、DOM要素は複製して script・イベント属性・`javascript:` URL等を取り除く。その分スクリプトが要るページや生きたDOM要素は動かないため、自由度が要るときだけ `safety: false` で対策を外す。信頼できる内容だけに使うこと。名前は、仕組み名の `sandbox` ではDOM側の対策まで指せず、形容詞の `safe` は何が起きるか曖昧で、内容への信頼を表す `trusted` は `true` で対策が外れる向きが逆になるため `safety` とする）で、1枚に動画だけ・文字だけ・両方・区画分けもできる。見た目は生成オプションの `opacity`（透過率）/ `background` / `accent` / `sides`（`'both'` どちらからも読めて押せる、`'front'` 表だけ、`'double'` 裏は鏡像）で決め、配置・色・文字・要素ごとの draw によるカスタマイズは呼び出し側が持つ。未知のキーは理由付きエラー。クリックは `input:primary-start` フックで受け、`reach` の範囲内が反応する。狙っているボタンは `input:hover` フックで強調する。描画は内容が変わったときだけ行い、`video` は canvas へ描かず VideoTexture の別メッシュで貼る（再生中も canvas 再描画なし）。html区画の射影はカメラか面が動いたときだけ。浮遊（上下動）はホログラムの性質で `floating` オプションで on/off でき、動きを減らす設定（reduced-motion）が有効なときは指定があっても止まる。内容の共有は使う側が共有状態から `setContent` を呼ぶ。screenプラグインのAPIからは `createSurface({...})` でも作れる。
- `hologram` はその派生で、浮遊・半透明（opacity 0.92）・発光・投影台座を既定にしたもの（`createHologram`）。要素・レイアウト・クリック・裏表は screen と同じで、既定値は生成オプションで上書きできる。勉強クイズとSPIクイズはこの派生を使っている。
- `spatial-pen` は3D空間に線を描く。部屋と範囲を指定する。描いた線とペンの所持は参加者全員で共有する。線は32本までとし、超えた場合は最も古い線から消える。
- `ball` は部屋内のボール挙動を扱い、multiplayer / audio は任意で連携する。
- `achievements` は解除済みIDを保存し、初回解除時に通知する。
- `emotes` は設定ファイルで有効にしたエモートを `emote` 登録先へ登録する。

各プラグインの依存関係（`requires` / `optional`）と設定の既定値は、実装側を正とする。ここに記載した一覧は現在のソース構成を示すもので、すべてがサンプルで常時有効になっていることを意味しない。
