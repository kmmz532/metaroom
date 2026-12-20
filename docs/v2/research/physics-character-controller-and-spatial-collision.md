# 3D Spatial Collision and Character Controller Research

参照日：2026-12-20

このノートは、MetaRoomの3D空間・プレイヤー移動・衝突基盤を検討するための調査記録である。特定の物理エンジンや方式の採用を決定するものではない。

## 調査上の問い

MetaRoomでは現在、XZ平面の移動と床高さ補正を中心とした処理があり、階段・上下階・坂・空中足場などで自然な移動が難しくなる可能性がある。原因をSurface / Level IDの不足だけに還元せず、次を分けて調べる。

- 3D形状をどのように表現し、衝突形状へ変換するか。
- プレイヤーの移動を、入力・重力・衝突・坂・段差・ジャンプの組み合わせとしてどう解くか。
- キャラクター制御と一般物理シミュレーションをどこまで分離するか。
- 静的建築、動的物体、Trigger、操作対象にどの衝突表現を使うか。
- クライアント / LocalWorldServer / RemoteWorldServer間で、移動・衝突結果をどう扱うか。

## 1. Minecraft Bedrock：複数AABBによる形状表現

資料：
- [Microsoft Learn: Voxel Shapes](https://learn.microsoft.com/en-us/minecraft/creator/documents/voxelshapes?view=minecraft-bedrock-stable)
- 対象：Minecraft Bedrock stable documentation。ページ内のformat_version例は1.21.110以降。

確認できたこと：
- Voxel Shapeは、1つ以上のAxis-Aligned Bounding Box（AABB）で複雑な形状を表現する。
- 通常ブロックは1個の箱、Slabは高さ半分の箱、Stairsは下半分と奥側の段を表す2個の箱で構成できる。
- 同じVoxel Shapeの仕組みが、隣接面のCullingとEntity用のBlock Collisionに利用される。
- 定義はJSONで、座標はブロックを16分割した単位。1つのShapeに最大32個のAABBを定義できる。

MetaRoomへの応用候補：
- 建築物を単一の大きなBox Colliderで近似するだけでなく、複数のBox / Capsule / Convex Shape等を組み合わせて衝突形状を表現する。
- 階段・手すり・机・椅子・吹き抜け等、見た目と衝突範囲の差を明示的に設計できる。
- 描画MeshとCollision Shapeを別データとして保持し、同じObject Definitionから生成する。
- 静的建築に対して、複雑な剛体シミュレーションを使わず軽量な形状データで済ませる選択肢になる。

そのまま採用しない点・制約：
- Voxel ShapeはMinecraftのブロック座標・形状体系に合わせた仕組み。MetaRoomの自由形状の家具・アバター・任意Meshにそのまま適用できるとは限らない。
- AABBだけでは斜面・曲面・回転物体・細かな形状を表しにくい。
- 描画用Cullingと物理衝突は関連するが同じ責務ではない。MetaRoomでは独立して設計する。

## 2. Unity Character Controller：プレイヤー移動専用の制御

資料：
- [Unity 6 Character Controller component reference](https://docs.unity.com/en-us/engine/6000.7/manual/physics-section/physics-overview/character-control-section/class-character-controller)
- [Unity CharacterController API](https://docs.unity3d.com/jp/current/ScriptReference/CharacterController.html)

確認できたこと：
- UnityのCharacter Controllerは、Rigidbodyによる一般的な物理挙動を使わない一人称 / 三人称プレイヤー移動にも利用される。
- 移動要求を与えると、衝突によって制約された移動を行い、壁に沿った滑りや段差昇降、坂の制限を扱う。
- Slope Limit、Step Offset、Skin Widthなど、プレイヤー操作に特化したパラメータがある。
- Character Controllerは通常のRigidbodyのように力を受けて自動的に動くものではなく、明示的な移動要求で動かす。

MetaRoomへの応用候補：
- プレイヤーを「重力・力で動く一般RigidBody」と同じ扱いにせず、専用Character Controllerとして設計する。
- 望ましい移動量と、衝突解決後の実移動量を分ける。
- 段差高さ、坂の許容角度、接地判定、壁沿いの滑り、天井衝突、ジャンプを独立してテストする。
- Avatarの見た目・骨格と、移動用Colliderを分離する。

そのまま採用しない点・制約：
- Unity Character Controllerの値や挙動をそのまま移植するのではなく、MetaRoomのスケール・速度・操作感で決める。
- Character Controllerは万能な物理エンジンではない。押される物体、転がるボール、乗り物等の物理挙動は別途必要。
- Unityの内部実装詳細が公開資料だけで全て分かるわけではない。

## 3. Rapier：Kinematic Character Controller

資料：
- [Rapier JavaScript Character Controller](https://www.rapier.rs/docs/user_guides/javascript/character_controller/)
- [Rapier Character Controller setup](https://www.rapier.rs/docs/user_guides/templates/character_controller_setup/)

確認できたこと：
- Kinematic Character Controllerは、入力されたDesired Translationを障害物に沿う実移動量へ補正する。
- Ray Casting / Shape Castingを利用し、Move-and-Slideを行う。
- 障害物で停止する、坂を滑る、階段を自動で上る、小さな障害物を越える、動くPlatformと相互作用する機能がある。
- ControllerはCollider / RigidBodyそのものを所有せず、同じ設定のControllerを複数Colliderに適用できる。
- Character Controllerはキャラクター以外の移動物体にも利用できる。
- Rapier自身も、ゲーム固有の操作感によっては標準Controllerがそのまま最適とは限らないと説明している。

MetaRoomへの応用候補：
- 「移動入力 → 希望移動量 → 衝突解決 → 実移動量適用」という明確な流れを作る。
- Controller設定をAvatarモデルや描画Objectから独立させる。
- 物理エンジンを採用する場合も、プレイヤー移動を一般RigidBody任せにしない。
- Rapier採用の有無にかかわらず、Controllerの責務とAPIの設計を参考にする。

そのまま採用しない点・制約：
- Rapierの標準ControllerがMetaRoomのすべての移動要件に合うとは限らない。
- 階段・動く足場・低い天井・狭い通路・斜めの壁・複数階の重なりなど、MetaRoomの代表シーンで検証する。
- 物理エンジンを導入しただけで移動品質が自動的に完成するわけではない。

## 4. Roblox：分散物理とNetwork Ownership

資料：
- [Roblox Creator Hub: Network ownership](https://create.roblox.com/docs/physics/network-ownership)
- [Roblox Creator Hub: Network ownership, movement validation, and physics](https://create.roblox.com/docs/scripting/security/network-ownership)

確認できたこと：
- Robloxは物理計算をサーバーと接続クライアントに分散する。
- 物理シミュレーション対象のBasePart / AssemblyにNetwork Ownershipを割り当てる。
- クライアント所有は応答性とサーバー負荷の面で利点がある。
- 所有者は距離や端末性能などに応じて自動選択される場合があり、明示的な変更もできる。
- クライアントが所有する物理状態はサーバーが計算の正しさを保証できず、不正な位置・速度等を送信される危険がある。
- 複数PartからなるAssemblyはまとまった所有権を持つ場合がある。

MetaRoomへの応用候補：
- 物理計算の実行場所と、状態の最終確定権限を分けて設計する。
- 応答性が重要で影響が限定的な物体はクライアント側計算を検討し、重要な状態はAuthority側で検証する。
- 相互作用する物体群をどうまとめてAuthorityを割り当てるか検討する。
- 物理計算を全て単一サーバーに集めることを前提にしない。

そのまま採用しない点・制約：
- RobloxのNetwork OwnershipはRoblox独自のサーバー・クライアント環境に依存する。
- Object単位の所有権をそのままMetaRoomへ導入すると、異なるAuthorityの物体同士が衝突した場合の整合性問題が生じる。
- クライアント所有を採用する場合、移動範囲・速度・衝突・操作結果等の検証方針が必要。

### 追加確認：Assembly・Sleep・固定Timestep

[Roblox Physics](https://create.roblox.com/docs/physics) は、接続されたPart群のAssembly、Constraints、Collision Filtering、Adaptive Timestepping、Sleepを扱う。MetaRoomでは、物理的に接続されたObjectをどの単位で更新・所有するか、静止物体をいつSimulationから外すか、接触対象をどのように絞るかの比較材料になる。RobloxのAssemblyやNetwork Ownershipをそのまま採用するのではなく、ObjectGroupと物理的な接続単位の違いを検証する。

[Rapier Integration Parameters](https://rapier.rs/docs/user_guides/javascript/integration_parameters/) は、Simulationを固定時間刻みで進める設定を提供する。描画FrameとSimulation Tickを分け、固定dtで更新し、描画側は必要に応じて補間する構成を検証する。処理落ち時のcatch-up上限、時間の遅れ、Substep数も計測対象とする。

[Unreal Networked Physics Overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview) は、ネットワーク越しの物理相互作用やClient予測・Server側の補正を考える資料として参照する。Authorityの詳細は [networking-and-authority.md](networking-and-authority.md) も参照。

## 5. Collision Detectionの基礎研究・文献

資料：
- [G. van den Bergen, Collision Detection in Interactive 3D Computer Animation (PhD thesis, 1999)](https://doi.org/10.6100/IR520826)
- [Gino van den Bergen, Collision Detection in Interactive 3D Environments (2003)](https://www.sciencedirect.com/book/9781558608016/collision-detection-in-interactive-3d-environments)

確認できたこと：
- 3D衝突検出は、幾何形状、距離・交差判定、衝突応答、数値安定性、性能をまとめて扱う領域である。
- 2003年の書籍目次には、Sphere、Box、Cylinder、Convex Polyhedra、GJK、Penetration Depth、Voxel Grid、Octree、k-d Tree、BSP、Bounding Volume Hierarchy、AABB Tree、Broad Phase、Sweep and Prune等が含まれる。

MetaRoomへの応用候補：
- 衝突検出を単純な矩形重なりだけでなく、形状表現・Broad Phase・Narrow Phase・Collision Responseに分けて理解する。
- 複雑なMesh全てを毎回総当たりするのではなく、空間構造やBounding Volumeで候補を絞る。
- 独自方式と物理エンジンを比較する際の基礎文献として利用する。

注意：
- 1999年の学位論文・2003年の書籍は基礎理論資料であり、現代のWeb Runtimeにおける最適実装を直接示すものではない。
- 実装選定ではRapier等の現行実装、ベンチマーク、実際のMetaRoomシーンで再評価する。

## 6. 関連する分散仮想環境研究

この節は3D衝突そのものではないが、将来のWorld Runtime・Replication設計に関係する。

### Interest Management survey

- [Liu & Theodoropoulos, Interest management for distributed virtual environments: A survey, ACM Computing Surveys (2014)](https://research.ibm.com/publications/interest-management-for-distributed-virtual-environments-a-survey)

大規模な分散仮想環境で、全参加者へ全状態を送るのではなく、関心のある情報だけを配信するInterest Managementの方式・分類・トレードオフを整理したサーベイ。MetaRoomのRoom / Region / AOI / Entity購読の設計に関係する。

### Area of Interest と Area of Effect

- [Heger et al., Towards an Interest Management Scheme for Peer-based Virtual Environments (2009)](https://doi.org/10.14279/tuj.eceasst.17.213)

従来のArea of Interest（参加者周辺の関心領域）に加えて、状態変更が影響を与えるArea of Effectを定義する。状態変更の影響範囲と参加者の関心領域が交差する相手へ配信する考え方。大きな建物の一括変更、爆発、広域イベント、複数領域にまたがる操作の配信範囲を考えるうえで参考になる。

### Physics-aware Dead Reckoning / Dynamic Authority

- [Walsh, Ward & McLoone, A Physics-Aware Dead Reckoning Technique for Entity State Updates in Distributed Interactive Applications (ISSC 2012)](https://mural.maynoothuniversity.ie/id/eprint/4164/)

P2P分散インタラクティブ環境向けに、共有ObjectのDynamic Authorityと、誤差閾値を適応させるPhysics-aware Dead Reckoningを提案。MetaRoomの動的物体同期、Authority移譲、補間・予測の比較対象になる。ただし、公開要旨だけでは実装詳細・実環境での有効範囲を十分に評価できないため、本文を確認してから設計に反映する。

### Deterministic Lockstepのスケーリング比較

- [Paul Mieschke, Deterministic Lockstep in Networked Games](https://hdms.bsz-bw.de/frontdoor/deliver/index/docId/7107/file/DeterministicLockstepInNetworkedGamesPaper.pdf)

Deterministic Lockstep、Snapshot Interpolation、State Syncを比較し、Entity数とPlayer数のスケーリングを評価している。Lockstepは送信量を抑えられる一方、全クライアントの決定性と同期条件が厳しい。MetaRoomでは、全WorldをLockstepにするのではなく、Seedで再現できる演出・生成と、物理・共有状態の同期を分ける判断材料になる。

## MetaRoom向けの暫定整理（採用決定ではない）

現時点で有力な比較対象は、次の責務分割である。

1. **Static Shape Runtime**：建物・床・壁・階段等の静的衝突形状。AABB群、Convex Shape、Mesh Collider等を比較する。
2. **Character Controller**：プレイヤーの移動要求、重力、接地、段差、坂、壁沿い移動、ジャンプを担当する。
3. **Dynamic Physics**：ボール・物理家具・押せる物体等、相互作用する動的物体を担当する。
4. **Spatial Query**：Raycast、Shape Cast、Overlap、支持面・接地・操作対象検索等を提供する。
5. **Authority / Replication**：誰が結果を確定し、誰へどの頻度で配信するかを担当する。

この分割は必ずしも5つのInterfaceやPluginを作るという意味ではない。実装上の責務を分け、必要な境界だけをAPIにする。

## MetaRoomで必要な比較実験

同じSceneと入力シナリオを、現行方式・独自Character Controller・Rapier等で比較する。

- 2階建て建築：床、天井、吹き抜け、上下階が重なる場所。
- 階段：連続した階段、踊り場、階段端、手すり、途中の段差。
- 坂：緩斜面、急斜面、斜面と床の接続。
- 狭い場所：ドア、椅子の間、机の下、壁際。
- 動く足場：エレベーター、移動床、回転床。
- 動的物体：ボール、押せる家具、プレイヤー同士の接触。
- 編集操作：ObjectGroup移動、回転、複製、Collider更新。

計測・検証項目：
- 階段をジャンプせず登れるか、下りで引っ掛からないか。
- 坂で滑る・止まる・登る挙動を制御できるか。
- 床抜け、天井突き抜け、壁へのめり込み、段差での振動がないか。
- 上下階で誤った床・Colliderを選ばないか。
- 斜め移動速度、斜面接地、ジャンプ、落下が一貫しているか。
- 低速・高速移動時の衝突漏れ（Tunneling）がないか。
- Collider数・形状複雑度に対するCPU時間とメモリ。
- 初期化、WASM配布サイズ、ブラウザー間の差。
- LocalWorldServerとRemoteWorldServerで同じ論理データを扱えるか。
- ObjectGroup編集後にColliderやSpatial Queryが正しく更新・破棄されるか。

## 未解決事項

- MetaRoomの建築・家具・Avatarに適したCollision Shapeの標準セット。
- Character Controllerを独自実装するか、Rapier等の機能を利用するか。
- 静的Mesh Colliderをどの程度許可するか。
- 動的物体とCharacter Controllerの接触・押し出しをどう扱うか。
- 異なるAuthorityが管理する物体同士の衝突をどう解決するか。
- Fixed Timestep、Substep、CCD、Sleepの適用範囲。
- Remote Runtimeが別言語の場合のCollision Shape / Command / Snapshot契約。
- VR・特殊移動・飛行・水中等をCore標準に含めるかPluginへ委ねるか。

## 次に読む・調べる

- RapierのCollision Groups、Scene Queries、Character Controllerの各Option、Serialization、Determinism。
- Unity Character ControllerとRigidbodyの接触・Push挙動。
- Unreal Character Movement ComponentのFloor Finding、Step-Up、Walking / Falling Mode、Network Prediction。
- Godot CharacterBody3DのFloor Snap、Slope、Move and Slide。
- GJK / EPA、Broad Phase、BVH、Continuous Collision Detectionの現行実装。
- Minecraft Java EditionのEntity Collision / Voxel ShapeとBedrockのVoxel Shapeの差。
- 実際のMetaRoom階段・2階建てシーンを使った再現テスト。
