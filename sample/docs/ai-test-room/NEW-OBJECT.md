# AIテストルームの新規展示ガイド

## 1. 方針

- 展示、ゲーム、シミュレーション、道具、空間、インタラクションを自由に企画・実装する。
- 既存APIや構成に機能を押し込まず、不足する仕組みは追加・再設計してよい。
- 実装場所は `sample/rooms/ai-test-room/` に限定しない。必要に応じてプラグイン、metaroom本体、UI、通信、共有状態、アバター機能も変更する。
- 小さく実装し、体験を確かめながら拡張する。

## 2. ルーム構成

- エリアID: `ai-test-room`
- ワールド原点: `{ x: 80, z: -40 }`
- 展示室はA〜Hの8室。西側がA〜D、東側がE〜H。
- 各室は約12m四方。行ごとのZ座標は `0, -12, -24, -36`、東側の列のX座標は `12`。
- `roomPoint(id, dx, dz)` は部屋中心からの相対座標を返す。ワールド座標には原点 `{x:80,z:-40}` を加える。

主な実装場所:
- `sample/rooms/ai-test-room/`: ルーム・展示
- `sample/plugins/ai-companion/`: MetAI
- `sample/main.js`: アプリ・プラグイン初期化

## 3. 展示の追加

展示を独立したJavaScriptファイルに分け、`installXxx(context)` で組み立てる。

1. `sample/rooms/ai-test-room/my-exhibit.js` を作成する。
2. `installMyExhibit(context)` を実装する。
3. `sample/rooms/ai-test-room/index.js` からimportして呼び出す。
4. 必要に応じて翻訳を追加する。

### installer context

| 名前 | 内容 |
| --- | --- |
| `x, z` | ギャラリーのワールド原点（80, -40） |
| `group` | 展示用THREE.Group。非表示時は通常 `visible === false` |
| `box(dx, y, dz, w, h, d, mat)` | 原点相対位置にBoxGeometryを作成してgroupへ追加 |
| `material(color)` | MeshStandardMaterialを作成 |
| `canvasTexture(width, height, paint)` | canvasを描画してCanvasTextureを作成 |
| `exhibit(id, describe)` | プレイヤーの操作を登録 |
| `hooks` | metaroomのフック |
| `text(key, values)` | `sample.aiTest.*` の翻訳を取得 |
| `wall, trim, wood, frame` | 共有マテリアル |
| `colliders` | 衝突判定の配列 |
| `partitions` | 既存の壁・間仕切りの衝突判定 |
| `seats` | 座席定義の配列 |
| `host` | プラグインホスト |
| `credit, nameplate` | クレジット表示関連 |

必要な値だけ受け取る。contextに共通機能を追加する場合は呼び出し側も変更する。

### 最小例

```js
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
    // アニメーション・シミュレーションを更新
  });
}
```

展示に応じてクラス、複数モジュール、独自UI、別の描画方式を使ってよい。

## 4. 操作・座標・衝突・更新

### 操作

`exhibit(id, describe)` は `interactable` 登録先を使う。

```js
exhibit('ai-test-device-button', () => ({
  target: { x: x + 2, z: z - 3 },
  reach: 1.2,
  name: 'Device',
  verb: 'Activate',
  run: () => activateDevice()
}));
```

- `target`: 操作対象の位置（通常は `{ x, z }`）
- `reach`: 操作可能距離
- `name`: 対象名
- `verb`: 操作ボタンの動詞
- `run`: 操作処理
- `available`: 任意。操作可能かを返す関数
- `opensUi`: 任意。UIを開く操作かどうか

操作IDは一意にする。状態に応じて操作内容が変わる場合は、`describe` 内で返す内容を変える。

### 座標

`box()` の `dx, dz` はギャラリー原点からの相対位置、`y` はワールド高さ。部屋中心を基準に配置する場合は、部屋の座標とギャラリー原点を加算する。

### 衝突・座席

- 通行を妨げる物体には適切な当たり判定を `colliders` に追加する。
- 通路、ポータル、他の展示へのアクセスを塞がない。
- 座れる家具には `seats` へ座席定義を追加する。形式は既存の座席登録に合わせる。

### フレーム更新

`hooks.on('frame', dt => {})` で毎フレーム更新する。非表示中は不要な処理を止める。

```js
hooks.on('frame', dt => {
  if (!group.visible) return;
  elapsed += dt;
  object.rotation.y += dt;
});
```

リスナー、タイマー、テクスチャ、ジオメトリなどは適切に破棄する。不明なAPIを推測で使わず、実装を確認するか必要なAPIを追加する。

## 5. プラグイン・API拡張

展示内で完結しない機能は、プラグインやmetaroom本体に実装してよい。

プラグインの `setup(context)` で利用できる主なAPI:

| API | 用途 |
| --- | --- |
| `context.register(type, id, value)` | 登録先へ機能を登録。解除関数を返す |
| `context.registry(type)` | 登録済み機能を取得（`get/has/entries/values`） |
| `context.defineRegistry(type, { validate })` | 登録先を定義 |
| `context.plugin(id, { optional })` | 他プラグインのAPIを取得 |
| `context.hooks` / `context.on(name, fn)` | イベント・フック |
| `context.onDispose(fn)` | 解除時の後始末 |
| `context.use(plugin, options)` | 別プラグインを組み込む |
| `context.shared.define(key, { read, apply, validate })` | マルチプレイ共有状態 |
| `context.colliders.add(fn)` | 当たり判定を追加 |
| `context.menu.add(group, item)` | アクションメニュー項目を追加 |

主な登録先は `interactable`、`area`、`command`、`keybind`、`emote`、`movement`。新しい登録先も定義できる。

アプリ側のホストは `host.registries.register(type, id, value)`、`host.plugins.get(id)` などを提供する。`exhibit()` は内部で `interactable` を登録する。

## 6. MetAI連携

MetAIは `sample/plugins/ai-companion/` のAIコンパニオン。展示の案内、ゲーム参加、共同操作などに利用できる。

`host.plugins.get('ai-companion')` で取得するAPI:

| API | 内容 |
| --- | --- |
| `actor()` | AIの状態レコード。未生成・非表示ならnull |
| `participant()` | `{ id, name }` またはnull |
| `isEnabled()` | AIが有効か |
| `isAuto()` | 「おまかせ」モードか |
| `isFaceEnabled()` | 表情機能が有効か |
| `setEnabled(value)` | AIの有効・無効を変更 |

```js
const ai = () => host.plugins.get('ai-companion');
const enabled = ai()?.isEnabled?.() === true;
const automatic = ai()?.isAuto?.() === true;
const participant = ai()?.participant?.() ?? null;
```

### AIゲーム連携

MetAIは `ai-game` 登録先のゲームアダプターを利用する。登録先はAI Companion初期化時に定義されるため、アダプターはその後に登録する。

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

- `active()`: MetAIが担当するゲームか
- `paused()`: 一時停止中か
- `update(body, order, dt, context)`: AIの移動・向き・動作をintentで返す
- `world()`: 障害物と移動範囲
- `leave(id)`: ゲーム離脱時の後始末
- 任意: `calm()`、`situation()`

`body` はThree.jsのアバターではなくAIの状態レコード。位置や姿勢を直接変更せず、`goal`、`face`、`action` などを返す。

ターン制ゲームでは参加者、現在ターン、判定、スコアをゲーム側で管理する。人間とAIを同じ判定関数に通し、AIの行動タイミングはゲーム本体のフレーム処理で制御する。マルチプレイではホストが状態を確定・配信し、ゲストは受信状態を反映する。

## 7. 実装手順

1. 体験を決め、最小単位で実装する。
2. 展示、プラグイン、共通APIなど実装場所を決める。
3. ルームへ登録し、操作・衝突・翻訳・AI・マルチプレイを接続する。
4. 変更に応じて動作を確認する。未実施のテスト・確認を実施済みと報告しない。
5. 変更ファイルと未確認事項を簡潔に報告する。

GitHubを直接編集できない場合は、ファイルパス付きの全文またはunified diffを提示する。複数ファイルはファイルごとに分け、コードを省略しない。

## 8. 既存展示

既存展示の一覧や再利用できる実装は `EXISTING-OBJECTS.md` を参照する。
