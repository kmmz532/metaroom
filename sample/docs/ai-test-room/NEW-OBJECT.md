# NEW-OBJECT — AIテストルームで新しいものを作る

> **このファイルだけをAIエージェントに渡せば、新しい展示・オブジェクトの企画と実装を始められることを目指したガイド。**
> GitHubやリポジトリを直接読めないAI（PLaMoなど）にも、そのまま渡して使える。既存展示の一覧や他の資料を読むことは、新規作成の必須条件ではない。

## 1. まず、自由に考えていい

AIテストルームは、新しい体験を発想・試作するための場所。既存展示の焼き直しに限定せず、自由にアイデアを出して実装してよい。

- 新しい展示、ゲーム、シミュレーション、道具、空間、インタラクションを考えてよい。
- 既存のAPIや構成は出発点であって制約ではない。不足するなら新しいヘルパー・API・登録先を作ってよい。
- `sample/rooms/ai-test-room/` だけで完結させる必要はない。`sample/plugins/` や metaroom 本体、UI、通信、共有状態、アバター機能なども必要に応じて拡張してよい。
- 既存の設計を守ること自体を目的にしない。よりよい方法があれば整理・置き換え・再設計してよい。
- 最初から大規模な仕様書を作らず、小さく実装して体験を確かめながら育ててよい。
- 既存展示との重複確認や機能再利用が必要な場合だけ、別資料 `EXISTING-OBJECTS.md` を参照する。新規作成時に読む必要はない。

大切なのは、今ある機能にアイデアを押し込むことではなく、作りたい体験に合う仕組みを考えること。

## 2. ルームの基本情報

AIテストルームは、庭のポータルから入る8室の展示ギャラリー。

- エリアID: `ai-test-room`
- ワールド原点: `{ x: 80, z: -40 }`
- 8室は A〜H。西側が A〜D、東側が E〜H。
- 各室は約12m四方。行ごとにZ座標が `0, -12, -24, -36`、東側の列はX座標が `12`。
- `roomPoint(id, dx, dz)` は部屋中心からのローカル座標を返す。ワールド座標が必要なら原点 `{x:80,z:-40}` を加える。

現在の主な実装場所:

- `sample/rooms/ai-test-room/`: ルームと展示の実装。
- `sample/plugins/ai-companion/`: AIの仲間「MetAI」の実装。
- `sample/main.js`: アプリ、プラグイン、ルームの初期化。

ただし、これらを読むことを前提にしなくても基本的な展示は作れる。下記のAPIと例を出発点にしてよい。

## 3. 展示を追加する基本方法

現在のルームは、展示を独立したJavaScriptファイルに分け、`installXxx(context)` という関数で組み立てる方式。

新しい展示を作る場合の基本手順:

1. `sample/rooms/ai-test-room/my-exhibit.js` を作る。
2. `installMyExhibit(context)` を実装する。
3. `sample/rooms/ai-test-room/index.js` で関数を import し、他の展示と同じように呼び出す。
4. 必要なら日本語・英語の翻訳を追加する。

### 展示 installer に渡される context

現在のルームが渡している値は次のとおり。

| 名前 | 内容 |
| --- | --- |
| `x, z` | ギャラリーのワールド原点（現在は80, -40） |
| `group` | 展示を格納する THREE.Group。通常は非表示のとき `group.visible === false` |
| `box(dx, y, dz, w, h, d, mat)` | 原点を加算した位置にBoxGeometryのメッシュを作り、groupへ追加して返す |
| `material(color)` | MeshStandardMaterialを作る |
| `canvasTexture(width, height, paint)` | canvasを描画してTHREE.CanvasTextureを作る |
| `exhibit(id, describe)` | プレイヤーが近くで使える操作を登録する |
| `hooks` | metaroomのフック。毎フレーム更新などに使う |
| `text(key, values)` | `sample.aiTest.*` の翻訳を取得する |
| `wall, trim, wood, frame` | 共有マテリアル |
| `colliders` | プレイヤーの通行・衝突判定を追加する配列 |
| `partitions` | 既存の壁・間仕切りの衝突判定 |
| `seats` | AIやプレイヤーが利用できる座席定義を追加する配列 |
| `host` | プラグインホスト。登録先や他プラグインを利用する |
| `credit, nameplate` | ギャラリーのクレジット表示関連 |

必要な値だけを受け取ればよい。新しい共通機能が必要ならcontextへ追加してもよい。その場合は呼び出し側も合わせて変更する。

### 最小サンプル

```js
// sample/rooms/ai-test-room/my-exhibit.js
export function installMyExhibit({
  x, z, group, box, material, exhibit, hooks, text
}) {
  const object = box(1, 0.5, -2, 1, 1, 1, material(0x66aacc));

  exhibit('ai-test-my-exhibit', () => ({
    target: { x: x + 1, z: z - 2 },
    reach: 1,
    name: text('myExhibit.name'),
    verb: text('myExhibit.activate'),
    run: () => {
      object.rotation.y += Math.PI / 4;
    }
  }));

  hooks.on('frame', dt => {
    if (!group.visible) return;
    // アニメーションやシミュレーションをここで更新する
  });
}
```

この例は開始用の形にすぎない。展示の性質に合わせて、クラス・複数モジュール・独自のUI・別の描画方式などを自由に選んでよい。

## 4. 操作・座標・衝突・更新

### プレイヤーが操作できるもの

`exhibit(id, describe)` は、ルーム内の `interactable` 登録先を使うヘルパー。操作可能な定義を返す関数を登録する。

```js
exhibit('ai-test-device-button', () => ({
  target: { x: x + 2, z: z - 3 },
  reach: 1.2,
  name: 'Device',
  verb: 'Activate',
  run: () => activateDevice()
}));
```

- `target`: 操作対象の位置。通常は `{ x, z }`。
- `reach`: 操作できる距離。
- `name`: 対象名。
- `verb`: 操作ボタンに表示する動詞。
- `run`: 実際の操作処理。
- `available`: 任意。現在操作可能かを返す関数。
- `opensUi`: 任意。UIを開く操作であることを示す。

操作IDは一意にする。状態によって操作内容が変わるなら、`describe` の中で現在の状態を見て返す内容を変える。

### 座標

`box()` の `dx, dz` はギャラリー原点からの相対位置。メッシュの高さ `y` はワールドの高さ。ルーム内の部屋配置を使う場合は、A〜Hの各室の中心を基準に位置を決め、ギャラリー原点を加算する。

### 衝突と座席

通行を妨げる物体を作った場合は、適切な当たり判定を `colliders` に追加する。既存の通路・ポータル・展示へのアクセスを塞がないようにする。

座れる家具を作る場合は、座席情報を `seats` に追加する。座席情報の形は既存の座席登録箇所に合わせる。独自の座り方や物理挙動が必要なら、新しい仕組みを設計してよい。

### フレーム更新

`hooks.on('frame', dt => {})` で毎フレーム更新できる。通常の展示は非表示中の不要な描画・シミュレーション処理を止める。

```js
hooks.on('frame', dt => {
  if (!group.visible) return;
  elapsed += dt;
  object.rotation.y += dt;
});
```

リスナー、タイマー、テクスチャ、ジオメトリなどを作った場合は、寿命と後始末も考える。登録・破棄の正確な方法が不明な場合は、推測でAPIを作らず、既存の呼び出し方を確認するか必要なAPIを新設する。

## 5. プラグイン・APIを拡張する

展示の中だけでは実現しにくい機能は、プラグインとして切り出したり、metaroom本体のAPIを拡張したりしてよい。

プラグインの `setup(context)` では、主に次の機能を利用できる。

| API | 用途 |
| --- | --- |
| `context.register(type, id, value)` | 登録先へ機能を登録。解除関数を返す |
| `context.registry(type)` | 登録済み機能を取得（`get/has/entries/values`） |
| `context.defineRegistry(type, { validate })` | 新しい登録先を定義 |
| `context.plugin(id, { optional })` | 他プラグインのAPIを取得 |
| `context.hooks` / `context.on(name, fn)` | イベント・フックを利用 |
| `context.onDispose(fn)` | プラグイン解除時の後始末を登録 |
| `context.use(plugin, options)` | 別プラグインを組み込む |
| `context.shared.define(key, { read, apply, validate })` | マルチプレイで共有する状態を定義 |
| `context.colliders.add(fn)` | 当たり判定を追加 |
| `context.menu.add(group, item)` | アクションメニューに項目を追加 |

コアの登録先には、`interactable`、`area`、`command`、`keybind`、`emote`、`movement` などがある。新しい登録先を作ることもできる。

アプリ側のプラグインホストは `host.registries.register(type, id, value)`、`host.plugins.get(id)` などを提供する。ルームの `exhibit()` は、内部で `interactable` を登録している。

## 6. MetAIと連携する

MetAIは `sample/plugins/ai-companion/` に実装されているAIコンパニオン。AIに展示を見せたり、ゲームに参加させたり、プレイヤーと一緒に操作させたりしてよい。

MetAIプラグインが提供するAPI:

| API | 内容 |
| --- | --- |
| `host.plugins.get('ai-companion')` | MetAIのAPIを取得 |
| `actor()` | AIの状態レコード。存在・表示していなければnull |
| `participant()` | `{ id, name }` またはnull |
| `isEnabled()` | AIが有効か |
| `isAuto()` | 行動モードが「おまかせ」か |
| `isFaceEnabled()` | 表情機能が有効か |
| `setEnabled(value)` | AIの有効・無効を変更 |

取得例:

```js
const ai = () => host.plugins.get('ai-companion');
const enabled = ai()?.isEnabled?.() === true;
const automatic = ai()?.isAuto?.() === true;
const participant = ai()?.participant?.() ?? null;
```

### AIゲーム連携

MetAIは `ai-game` という登録先に登録されたゲームアダプターを利用できる。現在のサンプルではAI Companionプラグインの初期化時にこの登録先が定義される。アダプターを登録する処理は、MetAIプラグインの初期化後に行う。

```js
host.registries.register('ai-game', 'my-game', {
  active: () => isGameRunning(),
  paused: () => false,
  update: (body, order, dt, { auto, people = [] } = {}) => ({
    goal: { x: 0, z: 0 },
    reach: 0.6,
    face: { x: 0, z: 0 },
    order: 'follow',
    action: {}
  }),
  world: () => ({
    boxes: () => colliders,
    bounds: { minX: -10, maxX: 10, minZ: -10, maxZ: 10 }
  }),
  leave: id => removeParticipant(id)
});
```

- `active()`: このゲームがMetAIの担当ゲームか。
- `paused()`: 一時停止中か。
- `update(body, order, dt, context)`: AIの移動・向き・動作を intent として返す。
- `world()`: AIが移動するときに使う障害物と移動範囲。
- `leave(id)`: AIがゲームを離れるときの後始末。
- 任意で `calm()`、`situation()` などを追加できる。詳細は現在のMetAI実装に合わせて拡張する。

`update` の `body` はThree.jsのアバターオブジェクトではなく、AIの状態レコード。AIの位置や姿勢を直接書き換えず、`goal`、`face`、`action` などのintentを返す。MetAI側の通常の移動・衝突処理を通して行動させる。

ターン制ゲームなら、ゲーム側で参加者・現在ターン・判定・スコアを管理する。人間とAIを同じ判定関数に通し、AIの行動タイミングはゲーム本体のフレーム処理で管理すると、AIの移動更新周期に依存しにくい。マルチプレイではホストが状態を確定して配信し、ゲストは受信状態を反映する。

## 7. 実装の進め方

1. 面白い体験を考え、最小限の実装に落とす。
2. どこに実装するか決める。展示ファイルだけでなく、必要ならプラグインや共通APIを新設する。
3. ルームへ登録し、操作・衝突・翻訳・AI連携・マルチプレイなど必要な部分をつなぐ。
4. 変更内容に応じて確認する。実行していないテストや動作確認を済んだことにしない。
5. 作ったもの、変更ファイル、未確認事項を簡潔に報告する。

### GitHubを直接編集できるAI

最新の `main` を確認し、実装・必要な資料更新を行う。現在のリポジトリ運用に合わせて直接反映してよい。

### 直接編集・コミットできないAI（PLaMoなど）

作業を止めず、ユーザーが適用できる成果物を返す。

- 新規ファイルは、保存先パスを明記してファイル全文を出す。
- 既存ファイルの変更は、原則としてunified diffを出す。適用が難しい場合は変更後の全文を出す。
- 複数ファイルにまたがる場合は、ファイルごとに分けてすべて提示する。
- 変更理由と適用方法を添える。
- コードを省略記号で省略しない。実際にコミットしていないのにコミット済みと言わない。

## 8. 既存展示を調べたいときだけ

既存展示の一覧、再利用できる仕組み、サンプル実装を知りたい場合は `EXISTING-OBJECTS.md` を参照する。新規作成の必須資料ではない。

---

**このガイドは発想を制限する仕様書ではない。AIと人間が一緒に、今までなかった展示や体験を作るための出発点である。**
