# Object Model（現状分析と設計方針）

## この文書の位置付け

オブジェクト階層は**確定**である。例外の土台を作らない。

```text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
```

共有する物の `EntityObject` / `Component` は `src/world/entity/`、身体の `AvatarEntity` は `src/player/avatar-entity.js`、原則固定の物の `StaticObject` は `src/world/world-object.js` に実装済みである（[プラグインAPI](plugin-api.md#共有する物)）。以下は分析と判断基準の記録である。

現在の全体構成は [architecture.md](architecture.md)、将来の実行環境とサーバー境界は [world-runtime.md](world-runtime.md)、Git 履歴に基づく具体的な設計レビューは [design-review-and-history.md](design-review-and-history.md) を参照。

## 1. 現在のコードで確認できること

### 1.1 物の定義と生成

`src/world/objects.js` は配置時に `StaticObject` 個体を作り、座席・collider等の資源を個体へ結び付ける。主な仕組みは次のとおり。

| 登録先 | 現在の役割 |
| --- | --- |
| `object-type` | `create(params, def)` で Three.js Object3D を生成する型 |
| `object-trait` | 生成物に性質を適用する処理 |
| `object` | 配置する物の ID、型、位置、回転、params、trait の値 |
| `room` | object 定義、歩行範囲、衝突・支持面、表示グループ、ロード準備などをまとめて登録する単位（旧 `area` は統合済み） |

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

これは再利用可能なキャラクター処理であり、`EntityObject` の個体としては管理していない。また、アバターの Three.js 表現とワールド上の論理状態が完全に分離された構造でもない。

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

## 4. オブジェクト分類（確定）

階層は確定である。新しい土台クラスを作らず、必ずこの階層のどこかに置く。

```text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
```

### WorldObject

基底。ID、Type ID、所属 Room、座席、当たり判定、ライフサイクル（placing → active → disposed）だけを持つ。

### StaticObject

原則固定配置の物。壁、床、家具、看板、明かり、スクリーン／ホログラムの表示面がここ。制作者APIの `BoxObject` 等と、部屋定義で置く物はこの枝。

分類軸は原則固定かどうかであり、共有するかどうかではない。StaticObject は「絶対に動かない」という意味でもない。例外的に表示内容などを共有しても分類は変わらない。座標が動く・共有される部分は Entity 的であり、家具移動プラグインなどで動かせる・座標を共有するようになった時点で StaticObject から EntityObject へ昇格しうる。

スクリーン／ホログラムは表示面であり StaticObject である。内容の共有（開いているURL等。現行は `SharedPage extends EntityObject` が別に持つ）では再分類しない。表示面の座標が動く・共有されるようになれば、その部分は Entity 的で昇格の対象になる。

### EntityObject

個体として状態・位置を管理する物。状態と操作は参加者で共有する。持ち運べる椅子やケーブルなど、座標が動く・共有される家具もここ。StaticObject だった物が家具移動プラグインなどでそうなった時点で、こちらへ昇格しうる。

### AvatarEntity

身体。プレイヤー・NPC・遠隔参加者は別クラスにしない。身体は同じ AvatarEntity で、違いは制御入力だけ（ローカル入力／AI／ネットワーク受信）。参加者（Participant）は接続の識別で身体とは別。プレイヤーは「参加者が操作する AvatarEntity」、NPCは「参加者のいない AvatarEntity」、遠隔は「相手の参加者を映す AvatarEntity」。

階層と同期経路は別である。AvatarEntity が EntityObject の子でも、プレイヤーと遠隔は共有Entity（EntityWorld）には登録しない。姿勢は参加者と同じ経路で共有し、共有Entityとして二重に権威化しない。実装もこの形である：プレイヤー（`src/player/player.js`）、遠隔参加者（`src/plugins/multiplayer/multiplayer.js`、`participantId` で識別）、ai-companion の仲間（`sample/plugins/ai-companion/body.js`、参加者のいないNPC）の身体はすべて AvatarEntity で、ネットワーク受信は `entity.receive(state)` / `entity.follow(dt)` を通る。

### 当たり判定の設計（確定）

当たり判定は枝ごとに設計が決まっている。例外の土台を作らない。

| 枝 | 当たり判定 |
|---|---|
| `StaticObject` | 硬い（`hard`）が原則。完全に塞ぎ、上面には乗れる。`collider: false` で無しにもできる |
| `EntityObject` | 物ごとに設計する。`static collider` で `'soft'`（柔らかい）・`'hard'`（硬い）・`'none'`（なし、既定）を宣言し、`{ mode, radius, height, softness, top, size }` で形も決める。置く側の `entities.place` / `define` の `collider` や `setCollider()` で個体ごとに上書きできる |
| `AvatarEntity` | 柔らかい（`soft`）が既定。押し合ってすり抜けられ、動ける身体（NPC・仲間）は押されて動く。遠隔参加者は相手の権威なので押されない。個体で `collider: 'none'` / `false` / `'hard'` / `{ mode, radius, height, softness }` と切る・変えることができ、部屋ごとの既定は部屋定義の `avatarCollision: 'soft' \| 'hard' \| 'none' \| false`（個体の指定が勝つ）。自分の身体（プレイヤー）は登録しない |

柔らかい判定は、めり込みの押し戻しの一部だけを受け持つ（`softness` 0〜1、既定 0.5。大きいほど柔らかい）。残りは重なったままになるので、押し続ければすり抜けられる。相手が動ける身体なら残りの分だけ反対へ押される。柔らかい判定の上には乗れず、操作も遮らない。硬い判定はめり込みを全部押し戻す。

```js
class Cushion extends EntityObject {
  static collider = { mode: 'soft', radius: 0.5, softness: 0.8 };
}
class Door extends EntityObject {
  static collider = { mode: 'hard', size: [1, 0.2], height: 2, top: false };
}
const ghost = new AvatarEntity({ name: '幽霊', collider: false }); // すり抜けるNPC
```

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
- object-move の位置状態、衝突判定、ホスト検証の流れ。
- seat 情報とプレイヤー着席状態の所有者・同期方法。
- ドア等の状態変化する固定物をどう分類するか。
- Room / RoomGroup / SubRoom の責務と対応関係。
- 論理状態を保存・同期する対象と、Three.js 表示専用データの区別。
- Component を導入する実例が本当にあるか。既存 trait を一括で Component 化しない。

これらを確認するまでは、クラス階層、Component API、Interface 群を確定しない。


## 11. Object Group とネストした階層

### 目的

複数の Object を一つのまとまりとして編集・移動・複製・保存できる仕組みを検討する。建物、階、部屋の内装、家具セット、機械一式などを表現する。

これは単なる一覧上のフォルダではない。必要に応じて親子 Transform を持ち、子の Object は個別の ID と状態を保ちながら、親 Group の操作に追従できる構造を目指す。

### ObjectGroup と RoomGroup は別の概念

名前が似ていても、同じ型や同じ階層に統合しない。

| 概念 | まとめる対象 | 主な目的 |
| --- | --- | --- |
| RoomGroup | 複数の Room | ワールド／部屋の編成、移動先や運営単位の整理 |
| ObjectGroup | 一つの Room 内などにある複数の Object / Group | 建築物・家具セット等の編集、Transform、複製、保存 |

RoomGroup はワールド空間の構成に関わる。一方 ObjectGroup は Room 内のコンテンツ構造である。ObjectGroup を使って Room を束ねる設計にはしない。

### ネストのモデル

階層の例：

```text
Room
└── ObjectGroup: Casino
    ├── StaticObject: Foundation
    ├── ObjectGroup: FirstFloor
    │   ├── StaticObject: Floor
    │   ├── ObjectGroup: Entrance
    │   │   ├── StaticObject: DoorFrame
    │   │   └── EntityObject: Door
    │   └── ObjectGroup: Furniture
    │       ├── EntityObject: Table
    │       └── EntityObject: Chair
    └── ObjectGroup: SecondFloor
        ├── StaticObject: Floor
        └── EntityObject: Stair
```

Group は Group を子に持てる。Object は原則として一つの親（Room または ObjectGroup）を持ち、親子関係に循環を作らない。複数 Group から同じ Object を所有する多重親子構造は採用しない。複数箇所で同じ定義を使いたい場合は、Prefab / Asset Definition の参照として別に扱う。

### Group の責務

ObjectGroup に持たせる候補：

- 安定した Group ID
- 親 ID と子の順序／所属情報
- Group のローカル Transform
- 名前や編集用メタデータ
- 必要に応じてロック、選択、可視性など編集状態

Group 自体を Entity と同一視しない。Group は通常、独立したゲームプレイ個体ではなく、編集・構造・Transform の単位である。ゲーム内で独立した状態やルール、同期・所有権を持つ必要が生じた場合に限り、その責務を Entity 側へ持たせる。

### Transform の扱い

親 Group の Transform は子のローカル Transform に適用される。子の位置をワールド座標で保存するか親相対で保存するかは、内部表現を一つに統一する。親変更時に見た目の位置が不意に変わらないよう、Reparent 操作には次のどちらかを明示する。

- **Keep World Transform**：ワールド上の見た目の位置・回転・スケールを維持し、新しい親に対するローカル Transform を再計算する。
- **Keep Local Transform**：ローカル Transform を維持し、新しい親の下でワールド Transform が変わる。

初期の編集 UX では Keep World Transform を標準にするのが自然だが、仕様として明示する。非一様スケールと回転の組み合わせなど、行列分解で扱いにくいケースも制約を定義する。

論理 Group の Transform は Three.js Group をそのまま保存したものにしない。論理データからクライアント側の描画階層を構築する。

### 必要な操作

- Group 全体の移動・回転・拡縮
- 子 Object 単体の編集
- Group / 子の複製
- Group 内の一部 Object の削除
- Object / Subgroup の別 Group への移動
- Group の解除（子を残して Group だけをなくす）
- Group 単位の保存・ロード
- ネストした Group の展開・折りたたみ、選択
- Group のロックや編集権限（共同編集が必要になった段階）

削除と解除は区別する。Group の削除は通常、子も削除する破壊的操作になり得るため、子を残す「Ungroup」と別操作にする。削除時の確認や Undo も検討する。

### ID と複製

Group にまとめても、子 Object の ID を Group ID に置き換えない。個々の Object は個別の ID を維持する。複製時は複製した Group とその配下の Object に新しい ID を割り当て、内部参照（例：接続先、Seat、Door controller）がある場合は複製内の参照先へ再マッピングする。外部 Entity への参照を複製後も共有するかは参照種別ごとに決める。

### 保存・ロードと Prefab の違い

ObjectGroup は実際に配置されたインスタンスの階層・Transform・子の所属を保存する単位になり得る。一方 Prefab / Assembly は、再利用する構成の定義である。

- Group：ワールド内の配置と編集階層。
- Prefab：再利用可能な構成テンプレート。
- Instance：Prefab から生成された配置。元定義とのリンクを保つか、独立編集を許すかは別途設計する。

Group を作っただけで自動的に Prefab になるわけではない。まず Group の編集・保存を設計し、Prefab は再利用・更新の実例が出た時点で追加する。

### 空間・Room との境界

初期設計では ObjectGroup の子孫は同一 Room に属することを基本とする。複数 Room をまたぐ Group は、RoomGroup と責務が混ざるため扱わない。Room 間で共通構成を再利用したい場合は Prefab / Package の参照を検討する。

Room の歩行範囲や判定の高さは空間問い合わせに使う情報であり、ObjectGroup の入れ子階層と同一視しない。建物 Group が複数階を含む場合でも、階層 Group から階の区別を推測しない。

### 実行時負荷

Group は構造を表すだけで、Group 数・ネスト数に比例して毎フレーム独立処理を増やさない。静的な階層はロード時に解決し、描画用 Transform 階層へ変換できる。編集・同期で必要な Group 更新だけを扱う。深すぎるネスト、巨大な子リスト、循環参照、破損した親 ID を検証する。

### 未決定事項

- Group の Transform に Scale を含めるか。非一様 Scale を許可するか。
- 可視性・ロック・編集権限を Group から子へ継承するか。
- 親 Group の移動をサーバー権威状態として同期するか、編集ツール内の操作に限定するか。
- Group 自体を永続 ID として保存するか、純粋な編集メタデータとして扱うか。
- Prefab の参照・上書き・更新・切り離しのモデル。
- Group のネスト深度や子数に上限を設けるか。

これらは編集・共同編集・保存の実例を確認して決める。最初から Group を Entity / Component に組み込まない。
