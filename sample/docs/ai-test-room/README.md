# AIテストルーム開発ガイド

この資料は、AIエージェントや人間の開発者が AIテストルームを理解し、アイデアを形にするための出発点である。既存の展示・API・構成は参考例であり、開発の上限や変更禁止の境界ではない。新しい展示、ゲーム、API、プラグイン、開発ツール、別の遊び方などを自由に考え、必要なら既存の構成そのものを拡張・再設計してよい。

- まずこの資料と [AI Companion の説明](../../plugins/ai-companion/README.md) を読む。
- 実装の正本は常に現在のソースコード。資料とコードが食い違う場合はコードを確認し、この資料も更新する。
- metaroom 全体の仕組みは [内部設計](../../../docs/architecture.md)、プラグインAPIは [プラグインAPI](../../../docs/plugin-api.md) を参照する。
- ここに書く `ai-game` などはサンプルの MetAI が使う拡張ポイントであり、metaroom コアの安定した公開APIとは限らない。


## 開発の自由度とアイデア

このルームは完成された仕様を守るだけの場所ではなく、実験・発見・創作を歓迎するサンドボックスである。

- 既存の展示を改良するだけでなく、まったく新しい展示、遊び、シミュレーション、共同制作、AIとの協働体験を提案してよい。
- `rooms/` の展示コードだけに閉じず、必要なら `plugins/`、metaroom の API、共有状態、UI、アバター、通信、開発用ツールなどへ拡張してよい。
- 既存 API が足りなければ、新しい API や登録先を設計してよい。既存の仕組みを無理に流用する必要はない。
- 小さな試作から始めて、触って面白いかを確かめながら育ててよい。最初から完璧な仕様書や大規模な設計を要求しない。
- 既存の実装・命名・配置は理解の手掛かり。よりよい方法があれば変更・整理・置き換えてよい。
- AIエージェントは、依頼の範囲が明確なら必要以上に確認を重ねず、アイデア出しから実装・資料更新まで主体的に進めてよい。
- 大きな設計変更や互換性に影響する変更では、何を変えたかと理由を短く残す。実装上の制約と、単に現在そうなっているだけの慣習を混同しない。

大事なのは、今あるものに合わせて発想を狭めることではなく、面白い体験を実現するために必要な仕組みを考えること。

## ドキュメントの読み方

この資料は全体像と開発の進め方を扱う。
- [APIリファレンス](API.md): installer、操作登録、MetAI連携、ゲームの同期などの具体的な契約。
- [ルームの概要](../../rooms/ai-test-room/README.md): 現在の展示一覧とテスト方法。

実装を始めるときは、ここに書かれた説明だけで決めつけず、関連ソースの現在の定義と呼び出し箇所も読む。

## 1. 何がある場所か

AIテストルームは、庭からポータルで入る8室の展示ギャラリー。展示は独立した JavaScript モジュールに分かれており、物理・視覚表現・操作・ミニゲームなどを追加できる。

主な入口:

- `sample/rooms/ai-test-room/index.js`: ルームの組み立て、共通ヘルパー、展示の登録、エリアとポータル
- `sample/rooms/ai-test-room/layout.js`: 8室の配置と壁・開口部
- `sample/rooms/ai-test-room/*.js`: 個々の展示
- `sample/main.js`: MetAI・プレイヤー・各プラグインの初期化順序

### 展示モジュール一覧

| ファイル | 内容 |
| --- | --- |
| `common-exhibits.js` | 日記、読書灯、植物、中央彫刻、作業台 |
| `science-exhibits.js` | 光学、振り子、定常波、ハーモノグラフ、モアレ、磁場、透視、離散運動、セルオートマトン |
| `workshop-exhibits.js` | モザイク、石庭、記憶ゲーム、ミニ劇場、休憩所・ベンチ |
| `globe-browser.js` | 地球儀ブラウザ |
| `weather-dome.js` | 天気ドーム |
| `dream-aquarium.js` | 夢の水槽 |
| `meteor-strike.js` | 流星ストライク。ターン制対戦とMetAI連携を含む |
| `resonance-nodes.js` | Logic & Gravity Sandbox の共鳴ノード |
| `reaction-table.js` | 反応拡散テーブル、波紋、音 |
| `flock-lantern.js` | 群れて動く吊り灯籠 |
| `peg-drop.js` | ピンボード形式のゲーム |
| `gallery-signs.js` | 案内板、星のアトラス、作者名札 |
| `texture-utils.js` | 展示間で共有するテクスチャ生成処理 |

展示の内容は増減する。新しい展示を作る前に `index.js` とディレクトリ内の最新ファイルを確認すること。

## 2. 座標とルーム構成

`layout.js` の `roomPoint(id, dx, dz)` は、各室のローカル座標を返す。

- A〜D は西側、E〜H は東側。
- 各室はおおむね 12 m 四方。
- A/E の列から順に、Z方向へ12 mずつ並ぶ。
- `AI_TEST_ORIGIN` はギャラリー全体のワールド原点。展示の描画位置は原点 `x, z` を加算する。

展示モジュールでは、原則として `roomPoint('B', dx, dz)` のような室内ローカル座標を使う。壁・家具・展示が通路やポータルを塞がないようにする。

## 3. 展示 installer の共通API

各展示は `installXxx(context)` という installer として実装し、`sample/rooms/ai-test-room/index.js` から呼び出す。

現在の共通 context は次のとおり。

| 名前 | 用途 |
| --- | --- |
| `x, z` | ギャラリー全体のワールド原点 |
| `group` | 展示オブジェクトを入れる THREE.Group |
| `box(dx, y, dz, w, h, d, material)` | 原点を加算して箱メッシュを作成し、group に追加 |
| `material(color)` | 展示用 MeshStandardMaterial を作る |
| `canvasTexture(width, height, paint)` | CanvasTexture を作る |
| `exhibit(id, describe)` | プレイヤーが近くで実行できる操作を登録 |
| `hooks` | metaroom のフック |
| `text(key, values)` | `sample.aiTest.*` の翻訳を取得 |
| `wall, trim, wood, frame` | 共用マテリアル |
| `colliders` | ルームの衝突判定配列 |
| `partitions` | 壁などの衝突判定 |
| `seats` | AI・プレイヤーが利用できる座席配列 |
| `host` | プラグインホスト |
| `credit, nameplate` | クレジット表示関連 |

必要な値だけを分割代入して受け取る。installer に不要な依存を増やさない。

### exhibit() の使い方

`exhibit(id, describe)` は `interactable` 登録先を使う薄いヘルパー。AIテストルームにいるときだけ操作を公開する。

`describe()` は、その時点の状態に応じて操作定義を返す。

```js
exhibit('ai-test-my-switch', () => ({
  target: { x: x + 1, z: z - 2 },
  reach: 0.8,
  name: text('mySwitch.name'),
  verb: text('mySwitch.verb'),
  run: () => {
    // 操作時の処理
  }
}));
```

操作定義の主な項目:

- `target`: 操作対象の位置。通常は `{ x, z }`。
- `reach`: 操作できる距離。
- `name`: 対象の表示名。
- `verb`: 操作ボタンに表示する動詞。
- `run`: 実行する処理。

操作IDはルーム内で重複させない。複数の操作を作る場合は、`ai-test-<feature>-<action>` のように機能名を含める。

### フレーム更新

アニメーションやシミュレーションは `hooks.on('frame', dt => {})` で更新する。展示が非表示の間は不要な計算を止める。

```js
hooks.on('frame', dt => {
  if (!group.visible) return;
  elapsed += dt;
  object.rotation.y += dt;
});
```

対戦のように非表示中もホストの状態管理が必要な場合は、描画更新とゲーム進行を分ける。描画・テクスチャ更新は `group.visible` を確認する。

## 4. 新しい展示を追加する手順

1. 内容に合う既存モジュールを探し、似た展示がなければ `<feature>.js` を作る。
2. `export function installFeature(context)` を実装する。
3. 共通 context から必要な値だけ受け取る。
4. 表示物は `group` に追加し、通行を妨げる物は `colliders` に登録する。
5. プレイヤーが操作するなら `exhibit()` で一意なIDを登録する。
6. 動く展示は `hooks.on('frame')` を使い、非表示中の更新を止める。
7. `index.js` から installer を import し、他の展示と同じ場所で呼ぶ。
8. 必要なら `sample/lang/ja_jp.json` と `sample/lang/en_us.json` に翻訳を追加する。既存の翻訳キーの階層と命名に合わせる。
9. 展示一覧をこの資料と `sample/rooms/ai-test-room/README.md` に反映する。

`index.js` はルーム全体の構成を担当する。展示固有の状態や大量の描画処理を詰め込まず、installer に分離する。

## 5. MetAI とゲームを連携させる

MetAI は `sample/plugins/ai-companion/index.js` が提供するサンプル用AIコンパニオン。ゲーム側は `ai-game` レジストリにアダプターを登録する。実装例は `meteor-strike.js` と `sample/rooms/night-hotel/` のゲーム連携コードを参照する。

### ai-game の契約

```js
host.registries.register('ai-game', 'my-game', {
  active: () => isGameRunning() && isMetAIAllowed(),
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
  leave: (id) => removeParticipant(id)
});
```

| メンバー | 役割 |
| --- | --- |
| `active()` | このゲームがMetAIの現在のゲームとして有効かを返す。複数ゲームが同時に有効にならないようにする |
| `paused()` | 一時停止中かを返す |
| `update(body, order, dt, { auto, people })` | 毎フレーム、MetAIの移動・向き・動作に使う intent を返す |
| `world()` | AIの経路探索・衝突回避に使う `boxes()` と `bounds` を返す |
| `leave(id)` | AIがゲームを離れるときの参加状態を片付ける |
| `calm()` | 任意。危険がなく、エモートなどに反応してよい状態かを返す |
| `situation()` | 任意。会話モデルに渡す状況説明を返す |
| `takeDecisionRequest()` | 任意。会話モデルによる追加判断が必要な場合の要求を返す |

`update` の第1引数 `body` はアバター本体そのものではなく、MetAIの状態レコード。ここから座標などを読むことはできるが、ゲーム側から位置・姿勢を直接書き換えない。移動先は `goal`、向きは `face`、動作は `action` などの intent として返す。MetAI側が通常の移動・衝突判定を通して実行する。

実際に使用する intent の項目は既存ゲームの実装を確認すること。上の例は最小限の概念例であり、全フィールドの網羅的な型定義ではない。

### MetAI の状態取得

ゲーム側では次のようにプラグインAPIを参照できる。

```js
const ai = () => host.plugins.get('ai-companion');
const enabled = ai()?.isEnabled?.() === true;
const automatic = ai()?.isAuto?.() === true;
const participant = ai()?.participant?.();
```

- `isEnabled()`: 設定でMetAIが有効か。
- `isAuto()`: MetAIの動き方が「おまかせ」か。ゲーム参加の条件に利用する。
- `participant()`: 表示中のAI参加者の `{ id, name }`、またはいなければ `null`。

このAPIはサンプル内の実装に依存する。使用前に `sample/plugins/ai-companion/index.js` の返却オブジェクトを確認する。

### AIにゲームの順番を担当させる

ターン制ゲームでは、ゲーム側が参加者とターンを管理する。MetAIに「順番が来たら勝手に動いてもらう」だけでは、ゲーム状態の更新がAIの移動更新タイミングに依存してしまう。

推奨する責務分担:

1. ゲーム開始時に参加者一覧を確定する。AIを参加させる場合は、最初のターンが始まる前に参加枠を確保する。
2. `currentTurn()` などをゲーム側に用意し、誰が操作できるかを一元管理する。
3. 人間の操作とAIの操作を、同じ判定関数に通す。
4. AIのターン中は、ゲーム本体のフレーム処理でAIの行動タイミングを判定する。AIの移動更新だけに依存させない。
5. AIの行動が終わったら `struck` などの進行状態を更新し、次の参加者へ進める。
6. AIが無効化された・ルームから離れた場合は参加状態を解除し、ゲームが止まらないようにする。
7. マルチプレイではホストだけがゲーム状態を確定し、結果を参加者に同期する。

### 流星ストライクの実装例

`meteor-strike.js` は次の構成になっている。

- `startGame()`: 参加者、スコア、ラウンド、結果を初期化。MetAIが有効かつ「おまかせ」なら、開始時点でAIの参加枠を予約する。
- `currentTurn()`: まだ行動していない最初の参加者を返す。
- `judge(id, angle)`: 人間とAIで共通の命中判定・得点計算を行う。
- `joinAI()` / `leaveAI()`: AI参加者の追加・退出を管理する。
- `ai-game` 登録: AIの目的地、向き、ターン中の行動状態を返す。
- `hooks.on('frame')`: ホスト側でゲーム時間・ターンのタイムアウト・AIのストライク判定・同期を行う。
- `publish()` / `applyState()`: ホストからマルチプレイ参加者へゲーム状態を同期する。

流星ストライクは10ラウンド制。各ラウンドで各参加者が1回ずつ行動し、全員が終わると次のラウンドへ進む。制限時間内に行動しなかった参加者はミスとしてターンを終了する。

## 6. マルチプレイの考え方

- 接続中のゲーム状態の確定者はホスト。
- 参加者からの操作要求はイベントでホストへ送り、ホスト側の共通判定関数で処理する。
- ホストは `multiplayer:send` で状態を配信する。
- ゲストはホストから届いた状態を `applyState()` で反映する。
- 参加者の退出でターンが残り続けないよう、参加者一覧と未行動一覧を整理する。
- 同じ状態をホストとゲストの両方で独立に確定しない。

イベント名・データ形式はゲームごとに一意にする。既存の `ai-test-meteor:*` を別ゲームで流用しない。

## 7. AIエージェントの作業ルール

### コードを直接編集できる場合

1. GitHubの対象リポジトリ `kmmz532/metaroom` の現在の `main` を読む。
2. このガイド、ルームREADME、関連する実装ファイルを確認する。
3. 変更範囲を小さく保ち、既存の責務分担・登録方法・命名に合わせて実装する。
4. 必要な資料も同じ変更で更新する。
5. 変更したファイル、実装内容、コミットIDをユーザーに伝える。
6. 実際に実行していないテストや動作確認を、実施済みと書かない。

### コードを直接編集・コミットできない場合（PLaMoなど）

作業を止めず、ユーザーが適用できる形で成果物を返す。コードを書き込めないことは、アイデア出しや実装を諦める理由にしない。

- 変更対象のリポジトリ内パスを明記する。
- 新規ファイルならファイル全体を提示する。
- 既存ファイルの変更なら、原則として unified diff を提示する。差分を適用しにくい環境では、変更後のファイル全体を提示する。
- 変更理由、適用手順、必要な追加ファイルを短く説明する。
- コードブロックの省略記号で実装を省略しない。長い場合はファイル単位に分ける。
- 実際にはコミットしていないのに「コミットした」と言わない。

### 共通ルール

- APIや関数名を推測で作らない。利用する前に定義元・登録箇所・呼び出し箇所を読む。
- 既存ファイルの一部だけを見て、ファイル全体の構造を決めつけない。
- AIが直接アバター座標やゲームの内部状態を不正に書き換える実装にしない。ゲーム側の判定関数・MetAIのintent経由で処理する。
- 大きなフレーム処理はモジュールに分ける。展示ごとの状態は原則として installer のクロージャに閉じる。
- 動作確認していない場合は明記する。テストは変更内容に関係する既存テストを必要に応じて案内する。

## 8. 参照先

- [AIテストルームの構成](../../rooms/ai-test-room/README.md)
- [MetAI（AI Companion）](../../plugins/ai-companion/README.md)
- [AI Companion 実装](../../plugins/ai-companion/index.js)
- [流星ストライク実装](../../rooms/ai-test-room/meteor-strike.js)
- [ルームの組み立て](../../rooms/ai-test-room/index.js)
- [配置と座標](../../rooms/ai-test-room/layout.js)
- [metaroom プラグインAPI](../../../../docs/plugin-api.md)
- [metaroom 内部設計](../../../../docs/architecture.md)
