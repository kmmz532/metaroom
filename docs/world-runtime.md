# World Runtime とサーバー構成（設計方針）

## 文書の位置付け

この文書は将来の設計目標と移行方針を記す。**ここに書かれた LocalWorldServer、RemoteWorldServer、共通 Command API、言語非依存の Entity Runtime は、現在の main に実装済みという意味ではない。**

現在の構成は [architecture.md](architecture.md)、オブジェクト分類と抽象化の判断基準は [object-model.md](object-model.md)、状態の所有者・空間境界・Git 履歴に基づく改善点は [design-review-and-history.md](design-review-and-history.md) を参照する。

## 現在使える公開入口（WorldRuntime）

論理World層はThree.js・DOMに依存せず、Nodeでも使える。公開入口は `metaroom/world`（内部ファイルパスを直接importしない）。リポジトリ外のプロジェクトからは、現時点ではこのリポジトリをcloneして `npm link` / workspace参照で使う（npm公開は未定）。

```js
import { WorldRuntime } from 'metaroom/world';

const runtime = new WorldRuntime('my-world'); // 第2引数 { definitionVersion } は省略可
runtime.registerObject({
  id: 'counter', typeId: 'counter',
  initialState: { count: 0 },
  validate: state => Number.isInteger(state.count) && state.count >= 0 && state.count <= 10,
  actions: {
    increment: {
      validate: payload => payload === null,
      apply: state => state.count >= 10 ? state : { count: state.count + 1 }
    }
  }
});
const result = runtime.applyAction({
  worldId: runtime.id, objectId: 'counter', actionType: 'increment',
  expectedVersion: runtime.read('counter').version, payload: null
});
// result: { ok: true, changed: true, event } / 上限no-opは { ok: true, changed: false }
// 拒否は { ok: false, code }。code例: version-conflict, unknown-object,
// unknown-world-action, invalid-payload, invalid-state, world-mismatch
runtime.subscribe(event => { /* 確定Eventだけが届く */ });
// Reusable type definitions allow dynamic instances with independent IDs.
runtime.registerObjectType({
  typeId: 'counter',
  validate: state => Number.isInteger(state.count) && state.count >= 0,
  actions: {
    increment: {
      validate: payload => payload === null,
      apply: state => ({ count: state.count + 1 })
    }
  }
});
const counter = runtime.createObject({
  id: 'counter-2', typeId: 'counter', initialState: { count: 0 }
});
runtime.removeObject(counter.id); // emits object-removed and disposes the runtime identity

const snapshot = runtime.createSnapshot();
```

- `registerObjectType({ typeId, validate, actions })`: 型ごとのState検証とWorldActionを登録する。
- `createObject({ id, typeId, initialState })`: 登録済みの型から個体を生成し、`object-created` Eventを通知する。
- `removeObject(id)`: 個体を破棄してレジストリから除去し、`object-removed` Eventを通知する。
- Snapshot schema v2はObjectGroup階層とObject配置も保存し、旧schema v1はルート配置へ移行する。Snapshot復元は初期化時のみ許可する。登録済みTypeから不足個体を再生成し、Snapshotに存在しない個体を破棄する。型未登録・State不正を含む場合は一切変更しない。既存の `registerObject` は個体単位のルール定義として維持する。
- `validate(state)` はbooleanを返す。例外方式ではない。
- action handlerは `{ validate(payload), apply(state, payload) }`。payload検証はhandler、State検証はRuntimeが担う。
- 上限到達など「変えない」場合は同じStateを返すとno-op（`changed: false`、version不変）。拒否したい場合はpayload検証で落とすか、そもそも操作候補を出さない。
- 共有（Host権限）は同じ入口から `createWorldHost` / `createWorldReplica` / `createWorldSharingEndpoint` を使う。

## 目的

Metaroom は、ブラウザーだけで利用できることを維持する。そのうえで、将来は利用者が Go、Rust、JavaScript など任意の言語で独自のワールドサーバーを実装・公開できる基盤を目指す。

- バックエンドなしでもローカルでワールドを利用できる。
- P2P を廃止せず、用途に応じて併用できる。
- ローカルとリモートで、ワールド操作の意味とデータ契約を揃える。
- サーバー実装者が Three.js や JavaScript のクラス構造に依存しない。
- 現在のコードと利用体験を維持しながら段階的に移行する。

## 現状との区別

現在のコードには、Three.js の Scene / Object3D を中心にしたワールド構築、`object-type` / `object-trait` / `object` / `room` / `area` の登録機構、キャラクター生成関数、P2P の状態同期・ロックがある。

`WorldObject` / `Entity` クラス階層（`src/world/world-object.js`、座席・colliderはObject所有）は実装済み。一方、Component Runtime、ワールド全体の Command 実行基盤、LocalWorldServer / RemoteWorldServer は存在しない。既存の `object-trait` は将来の Component と同じものとして扱わない。

現在の P2P ホストは、参加者状態の中継、共有状態の同期、ロック、検証の一部を担う。しかし、全オブジェクトのシミュレーションや全ゲームルールを一元的に実行する権威サーバーではない。

## 実行モデル（目標）

### LocalWorldServer

ブラウザーや将来のデスクトップアプリ内で、ワールドの論理状態とルールを実行するローカル実装を指す設計名。

- 同一プロセス内では直接関数呼び出しを使う。
- ローカル実行のためだけに WebSocket / HTTP を挟まない。
- RemoteWorldServer と同じ意味の Command / Event / Snapshot 契約を提供する。
- 描画や UI は Client Runtime 側に残す。

### RemoteWorldServer

クライアントとは別プロセスで動くワールドサーバーの設計名。

- 公開された protocol と schema に従えば、公式以外の実装も接続できることを目指す。
- Go は公式サーバーの実装候補であり、protocol を Go 専用にしない。
- 認証、権限、切断・再接続、永続化などは別途仕様化する。

### P2P

P2P は接続・配信方式の一つとして維持する。すべてのデータをサーバー経由に統一する必要はない。

データごとに、誰が状態を確定するか、誰が検証するか、誰が配信するかを分けて決める。例えば、アバターの高頻度な姿勢データと、家具の共有位置・ロックでは必要な整合性が異なる。

## Runtime の責務境界（目標）

### Client Runtime

- Three.js による描画と表示用オブジェクトの管理
- 入力、カメラ、UI、音声、アバター表現
- ユーザー操作を Command として発行
- World Runtime の Snapshot / Delta / Event を表示へ反映
- 描画専用状態やローカル設定の管理

### World Runtime

- Room とその中の論理オブジェクトの状態
- Entity の生成・破棄と個体状態
- ゲームルール、操作の検証と適用
- 必要なシミュレーション処理
- Event の発行、Snapshot / Delta の提供
- 保存・復元に必要な論理状態

World Runtime は Three.js の Scene、Object3D、Vector3、DOM に依存しない。描画オブジェクトは論理状態を表示するためのクライアント側表現とする。

## Room の概念

Metaroom の設計上、Room は単なる室内の部屋ではなく、独立したワールド領域を表す単位として検討する。Minecraft の Dimension に近い比喩だが、座標系、ロード境界、プレイヤー移動、シミュレーション分離、永続化の意味はまだ確定していない。

- `RoomGroup`：複数 Room をまとめるグループ。空間的な親子関係とは限らない。
- `Room`：独立したワールド領域。
- `SubRoom`：Room 内の子領域を表す候補。単なる空間区画か、独立したインスタンス／シミュレーション境界かは未決定。

現在のコードの `room` は `defineRoom()` による登録単位で、歩行範囲・衝突・表示・ロードも担う（旧 `area` は統合済み）。独立したシミュレーション・保存の境界を持つかは未決定であり、将来の RoomGroup / SubRoom と合わせて [v2 の Object Model](v2/object-model.md) で扱う。

## オブジェクトモデルとの関係

オブジェクトの分類、継承、Interface、Component の判断基準は [object-model.md](object-model.md) に集約する。この文書では Runtime の境界のみを扱う。

将来のプロトコルでは、言語固有のクラス名や継承構造ではなく、安定した ID とバージョン付きデータを使う。

| データ | 目的 |
| --- | --- |
| World / Room ID | 空間の識別 |
| Object ID | 個体の識別 |
| Type ID | オブジェクト型の識別 |
| Component Type ID | Component データの識別（Component Runtime 導入後） |
| Schema Version | データ互換性 |
| Command | 操作要求 |
| Event | 確定した出来事 |
| Snapshot / Delta | 初期状態と差分状態 |

Component Type ID を wire format に含める設計は、Component Runtime と保存形式を具体化してから決める。すべての内部 Component をそのままネットワーク公開する前提にはしない。

## Command / Event と権威

将来のサーバー権威型運用では、クライアントは操作要求を送り、権威を持つ Runtime が主体・権限・対象・現在状態を検証して適用する。成功した変更は Event または Delta として配信する。

ただし、Command を導入しただけで権威性や安全性が得られるわけではない。どのデータを誰が所有し、どの操作を誰が検証するかを機能ごとに定義する。クライアント側の表示予測と、確定状態も区別する。

## Plugin の実行境界

現在の Plugin Context は scene、camera、player、UI など Client Runtime の機能と密接に結び付いている。今後、必要性が明らかになった段階で実行場所を分ける。

- Client Plugin：描画、入力、UI、音声、アバター表示。
- Server Plugin：ワールド状態、ルール、Command の検証・適用。
- Shared Module：言語間で共有可能な schema、検証規則、純粋関数。
- World Package：Room 定義、オブジェクト型、必要な拡張の構成。

既存プラグインをすぐに分割するのではなく、実際の依存関係を調べてから境界を設ける。

## パフォーマンス方針

- LocalWorldServer はネットワーク通信を挟まず、直接呼び出す。
- 描画 FPS とシミュレーション tick は別の時間軸として扱う。
- 変更差分を利用し、全状態の不要な再送を避ける。
- Three.js の表示オブジェクトを論理状態の正本にしない。
- Worker 化や高度な空間分割は、計測と必要性が確認できてから行う。

現在 `src/simulation-clock.js` には描画と独立した約 33 ms 周期の時計がある。ただし、汎用 World Simulation の実行基盤ではない。将来の tick の意味、停止・再開、時間の上限、決定性などは別途定義する。

## 段階的な移行

1. 現在の状態所有者・変更経路を機能ごとに記録する（座席、可動家具、アバター、ドア等）。
2. 現在の Three.js Object3D と、永続化・同期に必要な論理データを区別する。
3. 既存の object-type / object-trait / object registry を調査し、互換層を含む移行方針を決める。
4. 必要なユースケースに絞り、最小の論理 Object / Entity と Command の境界を導入する。
5. ブラウザー単体で動く LocalWorldServer 相当の実装を作り、既存機能と段階的に接続する。
6. P2P の状態同期・ロックを維持しながら、データごとの権威・検証・配信責任を明確にする。
7. protocol、schema、適合テストを整備してから RemoteWorldServer と外部開発者向け仕様を作る。

一括書き換え、最初からの ECS 化、マイクロサービス化は目的にしない。現在の利用体験と既存資産を守りながら、必要な境界だけを導入する。

## 未決事項

- Room / RoomGroup / SubRoom の空間・ロード・シミュレーション上の意味
- WorldObject / StaticObject / Entity / EntityObject / AvatarEntity の具体的な責務
- どの既存 object trait を Component に移す価値があるか
- Command の適用主体、権限モデル、拒否理由
- P2P とサーバーのデータ別ルーティング
- tick、決定性、クライアント予測
- Snapshot / Delta / Event の wire format と互換性
- 認証、永続化、再接続、サーバー発見
- Client / Server Plugin の API と信頼境界
- 外部サーバーの適合試験と protocol versioning


## ObjectGroup と RoomGroup の境界（設計候補）

ワールド内の建築物や家具セットを一まとまりとして扱うため、ObjectGroup を検討する。これは既に定義している RoomGroup とは別概念である。

- **RoomGroup**：複数 Room をまとめるワールド側の編成単位。
- **ObjectGroup**：Room 内の Object / ObjectGroup をまとめるコンテンツ階層。建物、階、家具セットなど。
- **Room**：ワールド上の部屋／実行単位として検討中の概念。
- **Area / Level / Surface**：移動・衝突・支持面など空間問い合わせのための概念。ObjectGroup の階層とは独立。

ObjectGroup は入れ子にできる。親 Group の Transform を子へ適用しつつ、子 Object は個別 ID と個別状態を維持する。親子関係は循環させず、Object / Group は一つの親だけを持つ。複数箇所で定義を再利用する仕組みは Group の多重所属ではなく Prefab / Package 参照として検討する。

Group 全体の移動・回転・複製と、子 Object 単体の移動・削除・別 Group への移動を両立させる。親を変更する Reparent 操作では、ワールド Transform を維持するかローカル Transform を維持するかを明示する。Group の削除と、子を残して親だけを解除する Ungroup は別操作とする。

ObjectGroup は通常 Entity ではなく、編集・構造・Transform の単位とする。ゲームプレイ上の独立状態、権限、ライフサイクルを持つ場合だけ Entity 化の必要性を検討する。論理階層を Three.js Group の実体や JavaScript クラスとして通信・保存しない。言語非依存の ID、親子関係、Transform、version 付きデータとして表現し、Client Runtime が描画階層へ変換する。

初期方針では ObjectGroup の子孫は同一 Room 内とし、Room をまたぐ Group は作らない。RoomGroup と ObjectGroup を統合しない。Prefab / Assembly は再利用テンプレートとして別概念にし、Group を作るだけで Prefab 扱いにはしない。

この構造が毎フレームの独立処理を増やさないようにする。静的な親子関係はロード時に解決し、必要な変更だけを同期する。ネスト数・子数・循環・孤立 ID などの検証も必要になる。

## 共有（host / guest）

```js
import { createWorldSharingEndpoint } from 'metaroom/world';

// host側: members() は参加者IDの一覧を返す
const host = createWorldSharingEndpoint({
  runtime: hostRuntime, selfId: 'host', isHost: true,
  members: () => ['host', 'guest'],
  send: (type, data) => transport.send(type, data)
});
// guest側
const guest = createWorldSharingEndpoint({
  runtime: guestRuntime, selfId: 'guest', isHost: false,
  send: (type, data) => transport.send(type, data)
});
// 受信は handleMessage(type, data, { from: 送信者ID })
guest.join(); // snapshotを受け取る
const result = await guest.requestAction(action); // hostが確定し結果が返る
```
