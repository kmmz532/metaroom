# Interaction / Spatial Query

## 1. 現行の問題

- 現行の操作は `interactable` に登録した target の代表点、reach、margin と優先順位で選ぶ。従来の自動接近はプレイヤー・Portalとも既定4.5mで、NPC設定のような手元のUIまで遠くから案内された。
- 大きな家具の中心点を使うと端が近くても操作できず、逆に広い単一半径を使うと壁の向こうや別階から操作できてしまう。同じ家具でも取っ手、座面、スイッチは異なる操作領域を持つ。
- 現行の修正では既定2.5m、人物設定の自動接近なし、Portalごとの範囲、明示的な Collider 形式の操作領域（庭園のホワイトボードを例とする）を導入した。これらの数値は暫定であり、v2の確定値ではない。

## 2. 責務とデータ（方針）

Object / Entityが持つ論理形状からSpatial Query用の形状を生成する。描画Mesh全体のBounding Boxを毎フレーム取得しない。

| 種別 | 役割 |
| --- | --- |
| Physical Collider | 歩行、物理、配置、遮蔽 |
| Interaction Shape | 触れる面やボタンの領域。Colliderを再利用、部分形状またはTriggerを追加可能 |
| Anchor / Approach Pose | 取っ手、座る位置、操作姿勢と向き |
| Action Definition | Action ID、対象、条件、Reach、接近方針、実行要求 |

一つのObjectは複数の形状と操作を持てる。物理Colliderがない画面やTriggerも操作可能とする。形状・Transformの正本はObject側に置き、描画パーツやプラグインごとに寸法を複製しない。Groupの移動、回転、変形、生成・破棄に応じてSpatial Indexを更新する。

## 3. 選択・実行の流れ（候補）

1. 現エリア、階・高さ、利用可能な操作をBroad Phaseで絞る。
2. 最も近い面・取っ手・形状までの距離を求める。球、円柱、回転Box、複合形状を用途に応じて使う。壁の遮蔽、視線、プレイヤーの姿勢を評価する。
3. 直接操作できる候補と、接近が必要な候補を区別する。前者を優先し、視野・距離・利用文脈で順位付けする。操作の種類ごとに近接表示・自動接近・遠隔操作を選ぶ。
4. 自動接近を選んだ場合、形状の内部ではなく到達可能なApproach Poseに通常のCharacter Controllerで移動する。対象の移動・破棄、エリア変更、手動操作、中断で取り消す。
5. 到着時に対象のID・Version、距離、遮蔽、条件を再検証する。共有状態を変更する操作はAuthorityでも検証し、見えているという理由だけで許可しない。

候補の順位は `src/interaction/actions.js` で直接操作（通常、fallback）、自動接近（通常、fallback）を区別する。同じ区分内で距離・向きを比較する。明示的な `first` / `override` は従来の優先規則を維持する。この順位付けは実装済み（`test/actions-facing.test.mjs`）。

### 実装済みの境界

- `physics/ColliderQuery`（`src/physics/collider-query.js`）：現在の論理Colliderへ線分問い合わせを行う。矩形・円柱・中空円柱・厚みのない面を扱い、描画やキャラクターに依存しない。
- `interaction/InteractionReach`（`src/interaction/interaction-reach.js`）：Actorの位置、操作点・形状、身体の高さを用いた距離と遮蔽条件。プレイヤーUI・入力・移動開始は `player/player-interaction.js` に残す。
- 候補選択、接近中、実行直前で遮蔽を確認する。点アンカーがColliderの内部にある場合のみ終端区間を許容する。明示的な操作形状では面までの線分を確認する。意図的な非物理操作には `occlusion: false`、移動衝突のみのColliderには `blocksInteraction: false` を指定できる。

この方式は現在のCollider契約を使う初期実装である。管理済みObjectでは `WorldObject` の資源所属が一致するColliderのみ終端区間を許容し、破棄済み個体を拒否する。未移行の点アンカーと未管理Collider間には従来の終端許容が残る。接近時は登録世代も検証するため、登録解除や同一IDでの再登録後に古い操作は発火しない。同じ登録関数内で入れ替わる未管理対象・裏面の制約・到達可能なApproach Pose、Authority検証、実機の操作感は未完了。高さは姿勢による近似であり、手の可動範囲ではない。

### 操作別の調整

- NPC・参加者の設定、手元の操作：直接操作のみが基本。
- 大きな机・ホワイトボード・棚：許可された面の最短距離。ただし裏面や壁越しは対象外にできる。
- レバー・ドア：操作点と近づく姿勢を定義する。PortalのTriggerは操作距離と別に扱う。
- 座席：座面の中心でなく正面の進入姿勢と着席経路を検証する。
- スクリーン・広域操作：意図的な利用領域を指定できる。

### 複数インタラクションとキーAPI（2026-12-22 方針）

- 一つの対象に複数の操作を持てる。案内は複数キーを同時表示できる（例: X: 立つ / W: 前へ / S: 後ろへ）。
- 空中にボタンが現れて選べる形（VRChat式）も、同じ操作定義から出せるようにする。表示方法はPlugin側、操作の定義はObject側。
- キーのAPIが足りていない。Pluginが `addEventListener('keydown')` と配列の `includes` で自前判定する形は完成形ではない。押されているか、押した瞬間か、離したか、を名前付き操作として宣言でき、表示キーと実行が同じ定義から出る形にする。
- 乗り物の移動のように、座っている間だけ効く操作も、条件付き操作として宣言できること。

## 4. 完了条件

- 小物と大型家具、複合Collider、円形物体、上下階、壁越し、動く対象を同じテストWorldで検証する。
- 直接操作と自動接近の候補を区別し、目の前の操作が遠方候補に奪われない。
- 対象を移動・破棄、エリアを変更しても古い操作は発火しない。
- Collider再利用と専用Interaction Shapeを比較し、問い合わせ性能、誤表示、操作成功率を計測する。

物理方式の比較は [physics-and-collision.md](physics-and-collision.md)、CommandとAuthorityは [architecture.md](architecture.md) を参照。
