# AIテストルーム API リファレンス

この資料は `sample/rooms/ai-test-room/` と MetAI の連携に関する、現在の実装を読むための API リファレンスである。

**重要:** ここに記載する API はサンプル内の実装を含む。metaroom コアの公開 API と、AI Companion プラグイン固有の API を区別すること。仕様を変更するときは、定義元・利用側・関連するドキュメントを確認して一緒に更新する。

## 1. 関連する場所

| パス | 役割 |
| --- | --- |
| `sample/rooms/ai-test-room/index.js` | ルーム構築と展示 installer の呼び出し |
| `sample/rooms/ai-test-room/layout.js` | 8室の配置と座標変換 |
| `sample/rooms/ai-test-room/*.js` | 各展示の実装 |
| `sample/plugins/ai-companion/index.js` | MetAI本体、`ai-game` / `ai-action` 登録先の定義、AIの更新処理 |
| `sample/plugins/ai-companion/README.md` | MetAIの振る舞い・設定・AIゲーム連携の概要 |
| `sample/main.js` | プラグイン初期化順序とルームのセットアップ |
| `docs/plugin-api.md` | metaroom共通のプラグインAPI |
| `docs/architecture.md` | metaroom全体の構成 |

## 2. ルーム定数と座標

`sample/rooms/ai-test-room/index.js` が次を export する。

- `AI_TEST_AREA`: エリアID（現在は `'ai-test-room'`）。
- `AI_TEST_ORIGIN`: ギャラリーのワールド原点 `{ x, z }`。
- `AI_TEST_GATE`: 庭側の入口座標。
- `AI_TEST_BOUNDS`: プレイヤーが歩ける境界。

`layout.js` は `ROOM_SIZE`、`ROOMS`、`roomPoint(id, dx, dz)`、`buildLayout()` を提供する。`roomPoint()` の `dx, dz` は対象の部屋の中心からの相対座標である。展示のメッシュ位置には installer が受け取る原点 `x, z` を加算する。

## 3. 展示 installer context

各展示は `installXxx(context)` の形で実装する。`index.js` は必要な展示モジュールを import し、同じ context または必要な値を追加した context を渡す。

現在の context:

| 名前 | 意味 |
| --- | --- |
| `x, z` | ギャラリー全体のワールド原点 |
| `group` | 展示メッシュを入れる THREE.Group |
| `box(dx, y, dz, w, h, d, mat)` | 原点を加算して BoxGeometry を作り、group に追加する |
| `material(color)` | MeshStandardMaterial を作る |
| `canvasTexture(width, height, paint)` | canvas を描画して CanvasTexture を作る |
| `exhibit(id, describe)` | このルーム専用の interactable を登録する |
| `hooks` | metaroom のフックAPI |
| `text(key, values)` | `sample.aiTest.*` 翻訳の取得 |
| `wall, trim, wood, frame` | 共用マテリアル |
| `colliders` | ルームの当たり判定配列 |
| `partitions` | 壁・間仕切りの当たり判定 |
| `seats` | 座席定義を追加する配列 |
| `host` | プラグインホスト |
| `credit, nameplate` | クレジット表示関連 |

必要な値だけ受け取る。新しい共通依存が必要なら context に追加してよいが、追加時は呼び出し側の組み立ても更新する。

## 4. exhibit() と interactable

ルームの `exhibit(id, describe)` は `interactable` 登録先を使用し、プレイヤーがこのエリアにいる間だけ `describe()` の返り値を公開する。

```js
exhibit('ai-test-example-toggle', () => ({
  target: { x: x + 1, z: z - 2 },
  reach: 0.8,
  name: text('example.name'),
  verb: text('example.activate'),
  run: () => {
    // 実行する処理
  }
}));
```

`describe()` は操作可能な内容を返す関数。状態に応じて `name`、`verb`、`available` などを変えられる。主なフィールド:

| フィールド | 内容 |
| --- | --- |
| `target` | 操作対象の位置。通常 `{ x, z }` |
| `reach` | 操作可能な距離 |
| `name` | 対象の名前 |
| `verb` | 操作アクションの表示 |
| `run()` | 選択されたときに呼ばれる処理 |
| `available()` | 任意。現在操作可能かの判定 |
| `opensUi` | 任意。UIを開く操作であることを示す |

`interactable` 全般の詳細なステージ判定や追加フィールドは [プラグインAPI](../../../docs/plugin-api.md) の登録先 `interactable` を参照する。操作IDは重複させない。

## 5. フレーム処理と表示ライフサイクル

```js
hooks.on('frame', dt => {
  if (!group.visible) return;
  elapsed += dt;
  mesh.rotation.y += dt;
});
```

通常の展示は `group.visible` が false のとき描画系・重いシミュレーションを止める。対戦ゲームなど、ルーム外でもホストの状態を進める必要がある場合は、状態更新と描画更新を分離する。非表示のまま描画オブジェクトを更新し続けない。

## 6. MetAI プラグインAPI

`sample/plugins/ai-companion/index.js` は `ai-game` と `ai-action` の登録先を定義する。AI Companion の setup が終わる前にそれらへ登録しないこと。

現在のプラグインAPI戻り値には、少なくとも以下がある。

| API | 内容 |
| --- | --- |
| `actor()` | MetAI の状態レコード（表示・操作できる主体がなければ null） |
| `participant()` | 表示中のAIの `{ id, name }`、または null |
| `isEnabled()` | AIの仲間が有効か |
| `isAuto()` | AIの行動モードが「おまかせ」か |
| `isFaceEnabled()` | AIの表情が有効か |
| `setEnabled(value)` | AIの有効・無効を切り替える |

呼び出し側はプラグインがまだ存在しない場合に備える。

```js
const ai = () => host.plugins.get('ai-companion');
const enabled = ai()?.isEnabled?.() === true;
const automatic = ai()?.isAuto?.() === true;
const participant = ai()?.participant?.() ?? null;
```

このAPIはサンプルプラグインの実装契約。変更する場合は利用側を検索し、互換性を確認する。

## 7. ai-game レジストリ

ゲームは `ai-game` にアダプターを登録し、MetAI がゲームに参加できるようにする。

```js
host.registries.register('ai-game', 'example-game', {
  active: () => isGameRunning() && canMetAIJoin(),
  paused: () => false,
  update: (body, order, dt, { auto, people = [] } = {}) => ({
    goal: { x: 0, z: 0 },
    reach: 0.6,
    face: { x: 0, z: 0 },
    friend: people[0],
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

| メンバー | 契約 |
| --- | --- |
| `active()` | このゲームがMetAIの担当ゲームかを返す。MetAI側は有効なゲームを選び、通常1つだけを実行する |
| `paused()` | 一時停止中か |
| `update(body, order, dt, context)` | AIの毎フレームの intent を返す |
| `world()` | 経路探索で使う `boxes()` と `bounds` |
| `leave(id)` | ゲームを離れる参加者の後始末 |
| `calm()` | 任意。エモート等に反応してよい落ち着いた状態か |
| `situation()` | 任意。会話モデルに渡す状況説明 |
| `takeDecisionRequest()` | 任意。会話モデルに追加判断を要求する |

`update` の第1引数 `body` はAIの状態レコードで、Three.jsのアバターオブジェクトではない。AIの位置や姿勢を直接書き換えず、intent として指示する。

現在の実装で使われる主な intent:

- `goal`: 移動先 `{ x, z })
- `reach`: 目的地に到達したとみなす距離
- `face`: 向く対象 `{ x, z })
- `friend`: 関連する参加者
- `order`: `'follow'` や `'wait'` など次の更新で使う行動順序
- `action`: エモートIDや表情などの動作情報

intent の追加フィールドや細かい意味は `sample/plugins/ai-companion/index.js` と `sample/plugins/ai-companion/body.js` の現在の処理を確認する。上の例は説明用であり、固定された完全な型定義ではない。

## 8. ゲームのターン・判定・同期

ターン制のゲームでは、ターンとゲーム状態の正本はゲーム側が持つ。

推奨する構成:

1. 開始時に参加者とAIの参加条件を確定する。
2. `currentTurn()` など、現在操作できる参加者を返す関数を設ける。
3. 人間とAIを同じ `judge(id, action)` に通す。
4. AIの行動タイミングはゲーム本体のフレーム処理で管理する。AIの移動更新周期だけに依存させない。
5. 行動済み状態を更新し、全員が終わったら次ラウンドへ進む。
6. AI無効化・退出・タイムアウトでも進行が止まらないようにする。

マルチプレイではホストがゲーム状態を確定し、ゲストはホストが配信した状態を適用する。ゲストからの入力はホストへ要求として送り、ホスト側の同じ判定関数を通す。ターン・スコア・ラウンドをホストとゲストで独立して確定しない。

### Meteor Strike の具体例

`meteor-strike.js` は以下の関数に責務を分けている。

- `startGame()`: 参加者、スコア、ラウンドなどを初期化し、AIの参加枠を予約。
- `currentTurn()`: 未行動の先頭参加者を返す。
- `judge(id, angle)`: 命中判定・得点・行動済み状態を更新。
- `joinAI()` / `leaveAI()`: AIの参加状態を管理。
- `publish()` / `applyState()`: ホストからゲストへ状態を同期。
- `hooks.on('frame')`: ゲーム時間・AIターン・タイムアウト・同期を管理。

ゲームの進行をMetAIの移動AIだけに任せず、ゲーム自身がAIの順番を進める構造になっている。

## 9. 拡張の考え方

このAPI一覧は、現在できることの一覧であって、作ってよいものの上限ではない。

- もっとよい表現が必要なら、新しい描画・音響・物理・UIヘルパーを作ってよい。
- 展示を複数のAIやプレイヤーで協力して動かしたいなら、共有状態や専用の登録先を追加してよい。
- 展示を単独のプラグインとして再利用したいなら、`sample/plugins/` 側へ切り出してよい。
- 複数の展示をつなぐ仕組みや、新しいゲームの共通基盤を設計してよい。
- 外部ライブラリや別の技術を使う案も検討してよい。既存スタックに合わせること自体を目的にしない。

拡張するときは、APIの利用者、初期化順、破棄処理、マルチプレイ時の権限・同期を考える。必要な契約だけを小さく作り、実際に使いながら改善する。
