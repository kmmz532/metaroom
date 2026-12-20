# Object Model（現状分析と設計方針）

## この文書の位置付け

この文書は、現在のコードを踏まえて将来のオブジェクトモデルを検討するための設計文書である。ここに示すクラス階層や Component は **設計候補であり、現在の main に実装済みではない**。

現在の全体構成は [architecture.md](architecture.md)、将来の実行環境とサーバー境界は [world-runtime.md](world-runtime.md)、Git 履歴に基づく具体的な設計レビューは [design-review-and-history.md](design-review-and-history.md) を参照。

## 1. 現在のコードで確認できること

### 1.1 物の定義と生成

`src/world/objects.js` は、現時点でクラスベースの `WorldObject` / `Entity` を管理していない。主な仕組みは次のとおり。

| 登録先 | 現在の役割 |
| --- | --- |
| `object-type` | `create(params, def)` で Three.js Object3D を生成する型 |
| `object-trait` | 生成物に性質を適用する処理 |
| `object` | 配置する物の ID、型、位置、回転、params、trait の値 |
| `room` | object 定義と area 定義をまとめて登録する単位 |
| `area` | 歩行範囲、衝突・支持面、表示グループ、ロード準備など |

配置時には ObjectType の `create()` が Three.js オブジェクトを作り、位置・回転を設定して親 Group に追加する。その後、ObjectType の既定 traits と個別 object 定義の traits を合わせ、各 ObjectTrait の `apply()` を実行する。解除関数が返された場合は、物を撤去するときに逆順で解除する。

現在の標準 trait は次の3つ。

- `seat`：座席情報を作り、プレイヤーの着席処理へ渡す。
- `movable`：object-move プラグイン向けに、持ち運び対象・把持設定・初期位置などを登録する。
- `collider`：Three.js オブジェクトから衝突用の矩形情報を作る。必要なら上面の高さも登録する。

これらは現状では **Component ではなく Trait の適用処理** である。各 trait は独立した汎用状態オブジェクトとして Object に保持されるのではなく、座席配列、可動物 Map、collider 配列など既存システムのデータへ接続している。

### 1.2 操作の仕組み

`src/player/player-interaction.js` と `src/interaction/actions.js` は、登録先 `interactable` から近くの操作を選択する。操作は対象との距離、視線、優先度、着席中かどうかなどで選ばれ、選択された action の `run()` を呼び出す。

これは現在のクライアント側インタラクション機構であり、汎用の World Command 検証・適用基盤ではない。将来サーバー権威型の操作に移す場合、UI の action 定義と、ワールド状態を変更する Command を分離する必要がある。

### 1.3 キャラクターの仕組み

`src/player/character.js` の `createCharacter()` は、ローカルプレイヤー、リモート参加者、AI に共通する移動・着席・姿勢・歩行・エモート・状態再生をまとめる関数である。入力はローカル操作や AI、通信受信に差し替え、出力は姿勢・動作データやアバター描画へ接続する。

これは再利用可能なキャラクター処理だが、現時点で `AvatarEntity extends Entity` のような論理 Entity クラスではない。また、アバターの Three.js 表現とワールド上の論理状態が完全に分離された構造でもない。

### 1.4 プラグインの拡張機構

`src/plugins.js` は Registry、Hooks、Shared States、Plugin Host を提供する。プラグインは `setup(context)` から登録やフックを追加し、解除関数を保持して unload 時に後始末する。

この拡張機構は今後の ObjectType / Trait / Component の登録にも参考になる。ただし、現在の Registry や Hook は、それ自体が Component Runtime や Entity System を意味するものではない。

## 2. 設計の目的

将来の Object Model は、次を両立させる。

- オブジェクトの分類と共通責務が理解しやすい。
- 必要な機能だけを再利用可能な単位にまとめられる。
- Interface や Component の過剰な細分化を避ける。
- 描画用 Three.js オブジェクトと論理状態を分離できる。
- Local / Remote Runtime と異なる実装言語の双方で扱えるデータ契約を持てる。
- 現在の object-type / object-trait / plugin の仕組みを無駄にせず、段階的に移行できる。

## 3. 抽象化の基本原則

**通常のクラスや関数で十分なら、それを使う。Interface や Component を作ること自体を目標にしない。**

新しい抽象化を追加する前に、具体的な利用例、状態の所有者、処理の担当者、再利用する対象を確認する。

| 仕組み | 解決する問題 | 採用する条件 |
| --- | --- | --- |
| 継承 | 「何の種類か」と基底の共通責務 | 安定した分類と共通動作がある |
| 通常のクラス／関数 | 特定機能の実装 | 独立した拡張点が不要 |
| Interface | 実装間の契約 | 異なる実装を同じ境界で扱う必要がある |
| Component | オブジェクトが持つ状態・機能の合成 | 独立した状態や設定を持ち、複数の型で組み合わせる価値がある |
| System | 複数オブジェクトにまたがる処理 | 共通の更新・検証処理を一か所で担う必要がある |
| Registry | 型や拡張の登録・発見 | 実行時に拡張を登録・参照する必要がある |

### 3.1 継承

継承は分類と安定した共通責務に使う。機能を再利用するためだけに継承階層を深くしない。

### 3.2 Interface

Interface は異なる実装を同じ契約で扱う必要がある場合に限って導入する。

導入候補は、外部プラグインに公開する安定 API、複数実装を差し替える Transport / Serializer / WorldServer など。実装が一つで差し替えも不要なら、先回りして Interface を作らない。

TypeScript の Interface はコンパイル時の型契約であり、実行時に存在する Component やネットワーク上の schema ではない。Go など他言語との互換性は protocol/schema で定義する。

### 3.3 Component

Component は、オブジェクトに組み合わせて持たせる価値のある状態・設定・機能のまとまりに使う。

導入を検討する条件：

- 複数の ObjectType で共有する実際のユースケースがある。
- 独自の状態や設定を持つ。
- 独立して構成・保存・検証・更新する価値がある。
- 複数の System や処理が同じデータを利用する。
- Component として分離することで、オブジェクト定義が分かりやすくなる。

単なるフラグ、小さなメソッド、特定オブジェクト一つだけの内部処理は、原則として Component にしない。関連する状態は凝集度を保ってまとめる。例えば Seat を導入するなら、着席状態・座席位置・定員などを一まとまりとして扱い、理由なく `CanSit`、`SeatPosition`、`SeatCapacity` に分割しない。

Component を実行時に追加・削除できることも前提にしない。構成の変更が必要なユースケース、ライフサイクル、依存関係、保存形式を確認してから決める。

## 4. オブジェクト分類の候補

現在の実装に存在するクラス階層ではなく、将来の論理モデルの候補。

```text
WorldObject
├── StaticObject
└── Entity
    ├── EntityObject
    └── AvatarEntity
```

### WorldObject

ワールドに属するオブジェクトの基底候補。ID、Type ID、所属 Room など、本当に全ての Object に必要な情報だけを持たせる。描画用 Object3D や Three.js Vector3 を基底に含めない。

### StaticObject

壁、床、地形、固定された建築物など、ワールド定義の一部として配置され、個体 Entity として独立管理する必要がないものの候補。ドアの開閉など状態変化があるだけで、自動的に Entity に分類するわけではない。

### Entity

個体として ID・状態・生成／破棄・必要なシミュレーションを管理する価値がある存在。Entity は常に移動するもの、という定義にはしない。

### EntityObject

家具、持ち運べる物品など、Avatar ではない Entity の候補。持ち運べる椅子やケーブルが例。固定された壁や床は通常 StaticObject 側で検討する。

### AvatarEntity

プレイヤーや NPC など、キャラクター／アバターとして扱う Entity の候補。ローカル操作、AI、ネットワーク受信は制御入力の違いとして扱い、共通するキャラクター状態・振る舞いを共有できるか検討する。

この階層は仮説である。特に StaticObject と Entity の境界は、保存、同期、移動、所有権、更新頻度などの実ユースケースを確認して確定する。

## 5. Trait / Component / System の境界

現在の `object-trait` は生成済み Three.js Object3D に処理を適用する仕組みである。将来 Component を導入する場合、名前を変えるだけで同じ仕組みを Component と呼ぶのではなく、責務とデータ所有を定義し直す。

例えば将来の可動家具について：

- Object 定義：型 ID、初期位置、初期回転などの初期配置データ。
- 論理状態：現在位置、所有者、操作状態など、同期・保存する必要があるデータ。
- Component（必要性が確認された場合）：可動性に関するまとまった設定や状態。
- System または既存の専用サービス：移動の検証、衝突、ロック、状態適用。
- Renderer / Adapter：論理位置を Three.js Object3D に反映する。

これは責務の例であり、現時点の object-move 実装がこの分離をすでに満たすという意味ではない。

### Component にしない例

一つの家具だけに使う処理、単なる表示ラベル、単一の bool、他の状態と常に一体でしか存在しない細かな値は、ObjectType の定義、通常のプロパティ、または既存機能の内部に置く方が単純な場合がある。

### System にする例

複数オブジェクトの衝突解決、共通の操作検証、シミュレーション更新など、オブジェクトを横断して処理する責務は System やサービスに置く候補。全てを Component のメソッドに押し込まない。

## 6. Interface と Component の関係

Component ごとに一対一の Interface を作る必要はない。

- 利用側が具体的な Component を取得して使えば十分なら Interface は不要。
- 複数の Component 実装を共通の契約で差し替える必要が出た場合に Interface を検討する。
- Component の共通ライフサイクルが実際に必要なら、その時点で共通契約を定義する。
- Interface を「座れる」「開けられる」などのゲーム内能力一覧として大量に作らない。

## 7. Command / Event

現在の `interactable` は、近くの対象に対して UI 上の操作候補を選び、`run()` を実行する仕組みである。将来の Command はこれと同一ではなく、ワールド状態を変更する要求として定義する。

例：椅子に座る操作をサーバー側でも検証する必要が生じた場合、UI の「座る」action から Sit Command を発行し、Runtime が対象・距離・権限・空席を検証して状態を変更する。Event は処理が確定した後の通知とする。

全ての UI 操作を Command 化する必要はない。ワールド状態の変更や権限検証が必要な操作から対象にする。

## 8. 言語非依存のデータ

JavaScript のクラス、TypeScript Interface、Three.js Object3D をネットワーク仕様にしない。異なる言語で共有する必要があるものだけを、安定した ID と version 付き schema で定義する。

候補：

- Object ID / Type ID
- 保存・同期対象となる Component Type ID とデータ
- Command type と引数
- Event type とデータ
- Schema Version

クライアント専用の描画状態や入力状態を、すべてサーバーへ送る前提にしない。どのデータが権威状態で、どれが一時的な表示・予測状態かを分ける。

## 9. 抽象化のレビュー項目

新しいクラス、Interface、Component、System を追加する前に確認する。

- 実際に必要とする具体的なユースケースは何か。
- 既存のクラスや関数に追加するだけでは不十分か。
- Interface：どの複数実装を、どの境界で共通に扱うのか。
- Component：どの状態・設定・機能が一つのまとまりで、何が再利用されるのか。
- System：どの複数オブジェクトを横断して、どの処理を担当するのか。
- 分離による利点は、依存関係・初期化・デバッグ・保存・同期のコストに見合うか。
- 将来の可能性だけを理由に、現在不要な抽象化を導入していないか。

## 10. 次に調査・決定すること

- 現在の `object-type` / `object-trait` を使う全プラグインとワールド定義。
- object-move の位置状態、ロック、衝突判定、ホスト検証の流れ。
- seat 情報とプレイヤー着席状態の所有者・同期方法。
- ドア等の状態変化する固定物をどう分類するか。
- Room / Area / RoomGroup / SubRoom の責務と対応関係。
- 論理状態を保存・同期する対象と、Three.js 表示専用データの区別。
- Component を導入する実例が本当にあるか。既存 trait を一括で Component 化しない。

これらを確認するまでは、クラス階層、Component API、Interface 群を確定しない。
