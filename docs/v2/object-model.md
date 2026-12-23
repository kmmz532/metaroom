# World / Object Model

## 1. Worldの構造

Worldは一つの仮想空間を識別する単位とする。内部の空間構成は次の概念を候補とし、各概念の責務を分けて定義する。

| 概念 | 責務 | 状態 |
| --- | --- | --- |
| World | World ID、設定、ルート構造 | 方針 |
| RoomGroup | 複数Roomの編成 | 方針 |
| Room | コンテンツ、入退場、保存・ロード境界 | 候補 |
| SubRoom | Room内の区画・子空間 | 未決定 |
| Area | （廃止方針）現行コードの実行時空間単位。責務をRoomへ移して統合する | 統合予定 |
| Level | （廃止方針）高さ帯の識別は判定の高さで足りる | 廃止 |
| Surface | （廃止方針）判定の上面に統一する。坂は判定の形状として表す | 統合予定 |

Roomは建物内の部屋に限定しない。独立した座標系・シミュレーション・永続化を持つかはRoomの責務として今後決める。RoomGroupは複数Roomの編成単位であり、空間的な親子関係を必須としない。

SubRoomは必要性が未確定の概念である。編集上の区画ならRoom内の区画として定義し、独立したロード・権限・参加者・Simulation境界が必要ならRoomとの役割を比較する。

### LevelとSurfaceは概念として持たない（2026-12-22 方針）

Level（高さ帯の識別）は実装が無く、階の区別は判定の高さと
名前で足りるため、概念として持たない。

Surface（支持面）も独立概念にしない。判定は高さ内在のBoxであり、
その上面（topY）が立てる面である。床は「塞がない判定」として、
坂は判定の形状（heightAt相当）として表す。collidersとsupportsの
二重登録は解消し、空間に関する登録は判定に一本化する。用語を
増やすこと自体が制作側の負担になるため、隠蔽ではなく概念ごと無くす。

### 座席と当たり判定はObjectが持つ（2026-12-22 方針）

座席と当たり判定はObjectが持つ。物が持たないと、部屋の配列や登録先に散らばって複雑になる。部屋は、置かれたObjectの座席・当たり判定を集めて管理する側であり、データの持ち主ではない。現行の部屋のseats配列や `seat` 登録先（トロッコで追加）は移行期の手段。

当たり判定はObjectの性質として宣言する。物を作るときに一緒に宣言できれば、別々に登録する手間がなくなる。動く物の判定と、座っている人が車体に押し出されない扱いは、その中で決める。

### 追従は共通の仕組みにする（2026-12-23 方針・実装済み）

動く親に対する相対位置は、座席専用ではなく共通の追従（attachment）として表す。乗り物の座席で「アバターだけ置いていかれる」問題が出たのは、座席座標を書き換える側と読み直す側が別々に作られ、追従そのものが仕組みになっていなかったため。プラグインごとに座標を書き換え続ける形は、同じ漏れを各所で繰り返す。

- 宣言は親と相対位置（`local` / `localYaw`）だけ。ワールド位置・向きは親の現在の姿勢から毎回計算され、古い座標が残らない。
- 対象は座席に限らない。運ばれる物、親に付いて動く表示・操作対象・当たり判定、アバターやEntityの位置など、相対位置を持つもの全般に使う。
- 親は表示物（Object3D）でも、姿勢だけを持つ素のオブジェクト・関数でもよい。論理側（サーバー分離時など）が表示なしで同じ宣言を使えるようにするため。
- 対象への反映は、毎フレーム自動（`attach` + frameフック）、素のレコードのフィールドを生きた値にする（`bind`）、姿勢をその場で読む（`pose()`）の3通り。使う側が座標の写しを持たない。
- 実装は `src/world/attachment.js`（`createAttachment` / `attach`）。座席の `attachSeat` はその省略形。トロッコの座席は共通仕組みへ移行済み。

### AreaはRoomに統合する（2026-12-22 方針）

訂正（2026-12-22）：当初「Areaは現在地ラベルだけ」と記録したが、
実態は違う。portalプラグインの `area` / `setArea` は現在地の
文字列だが、登録先 `area`（`src/world/areas.js`）は実行時の
空間単位として次を担っている。

- 歩行範囲 `bounds` と位置のクランプ、カメラ範囲
- `group` の表示切り替え（現在地と移動先だけ表示、`area:visible`）
- 現在地の `colliders()` / `supports()` の供給
- `build` / `prepare` / `preview` による段階構築と素材準備
- `viewDistance`、`ceilingAt`

Sampleでは6箇所で直接 `area` に登録されており（ロビー、庭、
ai-test-room、工場、旅館、将棋）、これが実質の「部屋」である。
一方 `defineRoom()` / `loadRoom()` はSampleでは未使用で、
1つのroom定義が複数areaを持てる形になっている。

統合方針自体は維持する。制作者に見える概念はRoomだけとし、
上記の実行時責務はRoomが引き継ぐ。ただし移行は
`setArea` → `setRoom` の別名追加では済まない。登録先 `area`、
portalの `areas`、`area:visible`、Destinationの `areaId`、
`defineRoom` の `areas` フィールドまで含めて、Roomへの
一本化として段階的に移す。`areaId` は保存・共有される形
なので、互換を確認してから `roomId` に寄せる。

### 空間問い合わせ

移動、着席、操作、衝突では共通のSpatial Queryを利用する方向とする。

- 同じXZ座標にある上下階の判定を、高さで区別する。
- 判定の高さと、表示用Groupの階層を分ける。
- Roomは空間問い合わせ・表示・構築の範囲、ObjectのGroupは
  編集用の親子関係を表す。
- 見た目の階層から歩行可能性や衝突範囲を推測しない。

現行の `defineRoom()` が登録するroomはコンテンツ登録単位であり、
将来のWorld Roomと同一とは限らない。現行areaは歩行範囲、衝突、
表示・構築準備を扱う実行時単位であり、統合時はその責務ごと
Roomへ移す。既存API名を新概念にそのまま割り当てず、移行時に
対応関係を確認する。

## 2. ドメインモデルとオブジェクト指向

World、Room、Entity、Avatar、Door、Chairなどは、責務と振る舞いがまとまる範囲で通常のクラスとして表現する。全てを深い継承階層やECSへ統一しない。

- 継承：安定した「種類」と共通責務を表す場合。
- Component / Capability：複数型で独立した状態・設定・ライフサイクルを共有する場合。
- 横断処理：Collision、Spatial Query、描画更新、Replicationなど、複数Entityを処理する場合はRuntime側へまとめる。
- 単純なデータ：振る舞いを持たせる必要がなければデータ構造として扱う。

内部実装のクラスと、保存・通信に使うデータ契約を分ける。ProtocolはID、型ID、Schema Version、Transform、WorldAction、Event、Snapshotなどを言語非依存で定義する。

## 3. Objectの分類

~~~text
WorldObject
├── StaticObject
└── Entity
    ├── EntityObject
    └── AvatarEntity
~~~

- **WorldObject**：ID、型、所属など、共通する情報を持つ基底候補。
- **StaticObject**：固定レイアウトの一部で、個体Entityとして管理する必要がない物。
- **Entity**：個別ID、状態、生成・破棄、操作、Simulationを独立管理する存在。
- **EntityObject**：家具、アイテム、装置などAvatar以外のEntity。
- **AvatarEntity**：プレイヤーやNPCのキャラクターEntity。

Static / Entityは動くかどうかだけで分けない。固定ドアでも、独立した状態・同期・権限が必要ならEntityの候補になる。

**初期実装**: `src/world/world-object.js` の `WorldObject` は配置個体のID、型IDと生成・有効・破棄を表す。既存 `createObjects` の配置レコードが個体を保持し、標準TraitのCollider・座席・可動物を `instance.bind(resource)` で同じ個体に結び付ける。これは同一プロセス内の資源所属であり、ユーザー所有権、ネットワークの世代ID、保存用状態ではない。描画物・Traitの正本化はV2-05以降の検証対象とする。StaticObject/Entity/EntityObject/AvatarEntityの継承階層は `src/world/world-object.js` に導入済み。座席・当たり判定はObjectが持ち（`addSeat` / `addCollider`）、部屋は集めて管理する。

共有状態を変更する操作は、必要に応じてWorldActionを発行し、RuntimeまたはAuthorityが検証・確定する。Entityメソッドが表示や共有状態を直接書き換えることを前提にしない。

## 4. ObjectGroup

ObjectGroupは、建物、階、内装、家具セット、機械などをまとめる、ネスト可能な編集・Transform単位である。

~~~text
Room
└── Casino (ObjectGroup)
    ├── Foundation (StaticObject)
    ├── FirstFloor (ObjectGroup)
    │   ├── Furniture (ObjectGroup)
    │   │   ├── Table (EntityObject)
    │   │   └── Chair (EntityObject)
    │   └── Entrance (ObjectGroup)
    │       └── Door (EntityObject)
    └── SecondFloor (ObjectGroup)
        ├── Floor (StaticObject)
        └── Stair (EntityObject)
~~~

GroupはGroupを子に持てる。Object / Groupは原則として一つの親を持ち、親子循環を禁止する。各Object IDはGroupに吸収せず維持する。初期方針では子孫を同一Room内に置く。

### データと操作

Groupのデータ候補はGroup ID、Parent ID、子の順序、ローカルTransform、編集用メタデータ。

必要な操作：
- Group全体の移動・回転・拡縮
- 子Objectの個別選択・移動・削除
- Group / 子孫の複製
- Object / Subgroupの別Groupへの移動
- 子を残して親を解除するUngroup
- Group単位の保存・ロード

### Reparent

親変更ではTransformの扱いを指定する。

- **Keep World Transform**：ワールド上の位置・回転・スケールを維持し、新しい親相対の値を再計算する。
- **Keep Local Transform**：ローカル値を維持し、新しい親の下でワールドTransformを変える。

編集時はKeep World Transformを標準候補とする。非一様Scaleと回転の組み合わせなど、行列分解の制約は別途定義する。

### Clone / Delete

Delete Group（子孫も削除）とUngroupは別操作。複製時はGroupと子孫Objectに新IDを割り当てる。内部参照（接続先、Seat、Controller等）は複製内の対象へ再マッピングし、外部参照は参照種別ごとに扱いを決める。

Groupは通常Entityではない。独立したゲーム状態、権限、ライフサイクルを持つ必要が生じた場合にEntity化を検討する。

## 5. Prefab / Assembly

- **ObjectGroup**：配置済みObjectの階層と編集単位。
- **Prefab / Assembly**：再利用する構成テンプレート。
- **Instance**：Prefabから生成された配置物。

Prefab元定義とのリンク、部分上書き、更新、独立化は未決定。まずObjectGroupの編集・保存を成立させ、再利用の具体的な要件が確認できてから設計する。

## 6. Component / System

Componentは複数型で再利用され、独立した状態・設定・ライフサイクルを持つ機能に使う。Systemは複数Object / Entityを横断する処理に使う。単一フラグや小さな関数をComponent化しない。

## 7. 表示・Avatar

論理的なObjectGroupやEntityをThree.js Group / Object3Dそのものとして保存・通信しない。Client Runtimeが論理データから表示階層を構築する。静的階層はロード時に解決し、変更されたTransformを必要な範囲で反映する。

AvatarEntityはEntityの一種として識別・所属・基本状態を持つ。モデル、Rig、アニメーション、表情はClient側のAvatar Runtimeが扱う。同期方式は [replication-and-presentation.md](replication-and-presentation.md)、共通RuntimeとFormat Providerの境界は [core-boundaries.md](core-boundaries.md) を参照。

## 8. 検証項目

- World / Roomの保存・ロード境界（現行areaの責務移行を含む）
- 同じXZ座標にある上下階の判定の検索
- Transform合成とネスト階層の復元
- Keep World / Keep LocalのReparent
- 循環、複数親、存在しないParent IDの拒否
- Clone時のID再発行と内部参照の再マッピング
- Ungroup後のID / World Transform維持
- 部分削除・移動・Group削除の整合性
- 保存・ロード後の階層復元
- RoomをまたぐGroupの検出
- Local / Remote Runtime間のデータ契約互換性
