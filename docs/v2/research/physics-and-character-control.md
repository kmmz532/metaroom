# Physics and Character Control Research

## Roblox Physics
RobloxはRigid Body Physics、Assembly、Constraints、Collision Filtering、Network Ownership、Adaptive Timestepping、Sleep Systemを提供する。

MetaRoomへの示唆：
- 静止物体を常時シミュレーションしないSleep設計。
- 接続された物理機構をAssemblyとして扱う。
- 対象の性質に応じてシミュレーション頻度を調整する。
- ネットワーク物理所有者と操作レスポンスを分ける。

出典：[Roblox Physics](https://create.roblox.com/docs/physics)

## Unreal Networked Physics
Unrealの資料は、独立してシミュレーションしている物体同士が衝突した場合の整合性がネットワーク物理の難所であり、高速物体や高Latencyでさらに難しくなると説明する。

MetaRoomへの示唆：
- Body単位でAuthorityを割り当てるだけでは不十分。
- 接触するBody群、Constraint、Contact Island等を同じAuthorityへ置く方式を検証する。
- Client予測、Server Simulation、Correctionの境界を定義する。
- 装飾物理とゲームルールに影響する物理を分ける。

出典：[Unreal Networked Physics Overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview)

## Rapier Timestep / Determinism
Rapierは固定dtで一定回数stepすることを推奨し、毎Frame異なるdtを渡すとFrame Rate依存となり再現性が失われる可能性を説明する。

MetaRoomへの示唆：描画FrameとSimulation Tickを分離する。固定dtでSimulationを進め、描画は補間する。Catch-up時の最大step数や処理落ち時の時間扱いを決める。Local / Remoteで同じ時間契約を共有する。

出典：[Rapier Integration Parameters](https://rapier.rs/docs/user_guides/c/integration_parameters/)、[Rapier Determinism](https://rapier.rs/docs/user_guides/javascript/determinism/)

## 独自Character Controllerと物理Engineの役割分担
- Collision Detection：接触判定。
- Collision Resolution：めり込みや接触の解決。
- Character Controller：歩行、段差、階段、Slope、ジャンプ、着地。
- Rigid Body Simulation：力・衝突・回転。
- Spatial Query：Raycast、Shape Cast、Overlap。
- Placement Validation：床・壁・他Objectとの干渉判定。

物理Engineを採用してもCharacter ControllerやPlacement Validationまで必ずEngine任せにする必要はない。独自Controllerを維持してもRigid Body Simulationまで独自実装する必要はない。

## MetaRoom向け検証シーン
平面・壁・家具、2階床・階段・吹き抜け、密集した椅子・テーブル、ボールと複数プレイヤー、Group移動・Scale・Reparent時のCollider更新、多数の静止Colliderと少数Dynamic Body、異なるAuthority領域を跨ぐ接触。

未解決：Rapier等の候補とライセンス・WASMサイズ、Character Controllerの責務、Collision Layer、Trigger、CCD、Sleep、Broad Phase、物理Authority、固定dt。