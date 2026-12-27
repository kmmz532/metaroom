# World / Object Model

## 1. Worldの構造

Worldは一つの仮想空間を識別する単位とする。内部の空間構成は次の概念を候補とし、各概念の責務を分けて定義する。

| 概念 | 責務 | 状態 |
| --- | --- | --- |
| World | World ID、設定、ルート構造 | 方針 |
| RoomGroup | 複数Roomの編成 | 方針 |
| Room | コンテンツ、入退場、保存・ロード境界 | 候補 |
| SubRoom | Room内の区画・子空間 | 未決定 |
| Area | 廃止済み。実行時空間単位の責務はRoomへ統合した | 統合済み |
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

### AreaはRoomに統合した（2026-12-22 方針、2026-12-24 実施）

制作者に見える空間概念はRoomだけ。登録先は `room`、フックは
`room:enter` / `room:leave` / `room:visible`、portalは
`room()` / `setRoom()` と出入口の `rooms`、Destinationは `roomId`。
歩行範囲・カメラ範囲・表示切り替え・colliders/supports供給・
build/prepare/preview・viewDistance・ceilingAtはRoomが担う。
`defineRoom()` の部屋が空間性質と置く物を両方持ち、旧
`areas` フィールドは理由付きで弾く。ファイル名
（`src/world/areas.js` 等）は削除を伴う改名を別途行うまで残る。

### 空間問い合わせ

移動、着席、操作、衝突では共通のSpatial Queryを利用する方向とする。

- 同じXZ座標にある上下階の判定を、高さで区別する。
- 判定の高さと、表示用Groupの階層を分ける。
- Roomは空間問い合わせ・表示・構築の範囲、ObjectのGroupは
  編集用の親子関係を表す。
- 見た目の階層から歩行可能性や衝突範囲を推測しない。

`defineRoom()` のRoomは空間性質と置く物を持つ実行時単位だが、
独立したシミュレーション空間（将来のWorld Room）とは限らない。

## 2. ドメインモデルとオブジェクト指向

World、Room、Entity、Avatar、Door、Chairなどは、責務と振る舞いがまとまる範囲で通常のクラスとして表現する。全てを深い継承階層やECSへ統一しない。

- 継承：安定した「種類」と共通責務を表す場合。
- Component / Capability：複数型で独立した状態・設定・ライフサイクルを共有する場合。
- 横断処理：Collision、Spatial Query、描画更新、Replicationなど、複数Entityを処理する場合はRuntime側へまとめる。
- 単純なデータ：振る舞いを持たせる必要がなければデータ構造として扱う。

内部実装のクラスと、保存・通信に使うデータ契約を分ける。ProtocolはID、型ID、Schema Version、Transform、WorldAction、Event、Snapshotなどを言語非依存で定義する。

## 3. Objectの分類（確定）

階層は確定である。例外の土台を作らない。

~~~text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
~~~

- **WorldObject**（`src/world/world-object.js`）：基底。ID、型ID、所属Room、座席、当たり判定、ライフサイクルを持つ。
- **StaticObject**（`src/world/world-object.js`）：原則固定配置の物。壁・床・家具・看板・明かり、制作者APIの `BoxObject` 等、部屋定義で置く物（`createObjects` が生成・破棄を管理する）。スクリーン／ホログラムは表示面でありここ。例外的に表示内容などを共有しても分類は変わらない（共有URLは現行 `SharedPage extends EntityObject` が別に持つ）。
- **EntityObject**（`src/world/entity/entity-object.js`）：個体として状態・位置を管理する物。状態と操作は参加者で共有する。「〜の一種」は継承、「〜できる」は `Component` で表す。書き方は[プラグインAPI](../plugin-api.md#共有する物)を参照する。
- **AvatarEntity**（`src/player/avatar-entity.js`）：身体。プレイヤー・NPC・遠隔参加者は別クラスにせず、制御入力の違いだけにする。プレイヤー・遠隔参加者（`participantId` で識別）・ai-companion の仲間はいずれも AvatarEntity 実体である。

分類軸は原則固定かどうかであり、共有するかどうかではない。StaticObject は原則固定配置の物で、例外的に表示内容などを共有しても分類は変わらない。座標が動く・共有される部分は Entity 的であり、家具移動プラグインなどで動かせる・座標を共有するようになった時点で StaticObject から EntityObject へ昇格しうる。EntityObject は個体として状態・位置を管理する物である。 ホログラムは表示面であり、内容の共有では再分類しない。座標が動く・共有されるようになれば昇格の対象になる。

階層と同期経路は別である。AvatarEntity が EntityObject の子でも、プレイヤーと遠隔は共有Entity（EntityWorld）には登録しない。遠隔の姿勢は `entity.receive(state)` / `entity.follow(dt)` で受ける。

### 当たり判定の設計（確定）

当たり判定は枝ごとに設計が決まっている。例外の土台を作らない。

| 枝 | 当たり判定 |
|---|---|
| `StaticObject` | 硬い（`hard`）が原則。完全に塞ぎ、上面には乗れる。`collider: false` で無しにもできる |
| `EntityObject` | 物ごとに設計する。`static collider` で `'soft'`（柔らかい）・`'hard'`（硬い）・`'none'`（なし、既定）を宣言し、`{ mode, radius, height, softness, top, size }` で形も決める。置く側の `entities.place` / `define` の `collider` で個体ごとに上書きできる。状態で変わる物は、状態から決める関数（`static collider = (door) => (door.state.open ? 'none' : 'hard')`）にする |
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

Delete Group（子孫も削除）とUngroupは別操作。複製時はGroupと子孫Objectに新IDを割り当てる。動的ObjectのCloneは実装済み。Group/Object IDは呼び出し側が割り当て、型ごとの `cloneState(state, { groupIds, objectIds })` で内部参照を再マッピングする。未定義の参照は自動推測しない。固定登録Objectの複製、外部参照の扱いは未対応。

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

アバターの身体は AvatarEntity（EntityObject の子）である。モデル、Rig、アニメーション、表情はClient側のAvatar Runtimeが扱い、身体の姿勢・着席・歩行・エモートは `src/player/character.js` が扱う。プレイヤーと遠隔は共有Entity（EntityWorld）には登録せず、姿勢は参加者と同じ経路で共有する。同期方式は [replication-and-presentation.md](replication-and-presentation.md)、共通RuntimeとFormat Providerの境界は [core-boundaries.md](core-boundaries.md) を参照。

## 8. 検証項目

- World / Roomの保存・ロード境界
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
