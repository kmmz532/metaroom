# v2 Object Model

## 1. 目的

ワールドに配置される物の分類、個体状態、階層構造、編集・再利用の方法を定義する。表示用 Three.js Object と、保存・同期する論理データを分ける。

## 2. Object の分類候補

```text
WorldObject
├── StaticObject
└── Entity
    ├── EntityObject
    └── AvatarEntity
```

- **WorldObject**：ワールド内の物の共通基底候補。ID、型、所属など本当に共通する情報だけを持つ。
- **StaticObject**：固定レイアウトの一部で、個体 Entity として独立管理する必要がない物。
- **Entity**：個別 ID、状態、生成・破棄、操作やシミュレーションを独立管理する価値がある存在。
- **EntityObject**：家具、アイテム、装置など Avatar 以外の Entity。
- **AvatarEntity**：プレイヤーや NPC のキャラクター Entity。

動くかどうかだけで Static / Entity を分けない。固定ドアでも独立状態・同期・権限が必要なら Entity の候補になる。最終境界は状態の所有者、保存、同期、ライフサイクルから決める。

## 3. ObjectGroup（ネスト可能なグループ）

ObjectGroup は、建物、階、内装、家具セット、機械一式など、複数 Object を一まとまりとして扱うための階層・編集・Transform の単位である。

```text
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
```

Group は Group を子に持てる。Object / Group は原則として一つの親を持ち、親子循環を禁止する。複数親から同じ Object を所有する構造にはしない。個々の Object ID は Group に吸収せず維持する。

### Group の責務

候補となるデータ：

- Group ID
- Parent ID
- 子の順序と所属
- ローカル Transform
- 名前など編集用メタデータ

Group は通常 Entity ではない。ゲームプレイ上の独立状態、権限、ライフサイクルを持つ必要が確認された場合だけ Entity 化を検討する。

### 必要な操作

- Group 全体の移動・回転・拡縮
- 子 Object の個別選択・移動・削除
- Group / 子孫の複製
- Object / Subgroup の別 Group への移動
- Group 削除と Ungroup（子を残して親だけ解除）
- Group 単位の保存・ロード

### Reparent と Transform

親変更では Keep World Transform と Keep Local Transform を区別する。

- **Keep World Transform**：ワールド上の位置・回転・スケールを保ち、新しい親相対の Transform を再計算。
- **Keep Local Transform**：ローカル値を保ち、新しい親の下でワールド Transform を変化させる。

編集操作では Keep World Transform を標準候補とする。非一様 Scale と回転の組み合わせなど、行列分解上の制約は別途定義する。

### 削除と複製

Delete Group（子孫も削除）と Ungroup は別操作。複製時は複製 Group と子孫 Object に新 ID を割り当てる。内部参照（接続先、Seat、Controller 等）は複製内の対象へ再マッピングし、外部参照は参照種別ごとに共有するか判断する。

### RoomGroup との違い

- RoomGroup：複数 Room をまとめるワールド構成上の単位。
- ObjectGroup：一つの Room 内の Object / ObjectGroup をまとめる編集・Transform 単位。

両者は対象とライフサイクルが異なるため、統合しない。初期方針では ObjectGroup の子孫は同一 Room 内に置く。

## 4. Prefab / Assembly

Group と Prefab は別概念とする。

- **ObjectGroup**：配置済みオブジェクトの階層と編集単位。
- **Prefab / Assembly**：再利用する構成テンプレート。
- **Instance**：Prefab から生成された配置物。

Prefab の元定義とのリンク、部分上書き、更新、独立化は未決定。まず ObjectGroup の編集・保存を成立させ、再利用の必要が確認されてから Prefab を設計する。

## 5. Component / System

Component は複数の型で再利用され、独立した状態・設定・ライフサイクルを持つまとまりに限る。単一フラグや小さな関数を Component 化しない。

System は複数 Object / Entity を横断する処理に使う。ObjectGroup があるからといって Group 自体を System / Component にしない。

## 6. 描画階層との分離

論理 Group を Three.js Group そのものとして保存・通信しない。論理データ（ID、親子関係、Transform）から Client Runtime が表示階層を構築する。

Group の存在だけで毎フレーム独立処理を増やさない。静的階層はロード時に解決し、変更された Transform だけを必要に応じて反映する。

## 7. 検証すべき性質

- Transform 合成とネスト階層の復元
- Keep World / Keep Local の Reparent
- 循環、複数親、存在しない Parent ID の拒否
- Clone 時の ID 再発行と内部参照の再マッピング
- Ungroup 後の ID / World Transform 維持
- 部分削除・移動・Group 削除の整合性
- 保存・ロード後の階層復元
- Room をまたぐ Group の検出
