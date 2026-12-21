# Research Roadmap

Metaroom v2の設計判断に必要な外部調査のテーマを管理する。資料の収集数ではなく、比較・応用候補・制約・実験案を整理し、設計判断につなげる。

## 調査テーマ

### 1. Plugin / Mod Ecosystem

対象：PukiWiki、WordPress、Minecraft Fabric / NeoForge、Paper。

- Coreに残す最小機能と標準Pluginの境界
- Plugin Lifecycle、依存、Version、循環依存、API Provider / Consumer
- Hook / Filterと直接APIの使い分け
- Plugin停止・削除・更新時のデータ保持と復旧
- Modpack / Plugin PackのManifest、共有依存、Version解決

### 2. World / Avatar / UGC

対象：Minecraft、Roblox、VRChat、Cluster。

- World / Entity / Item / Avatarのモデルと保存・配布
- 制作、編集、公開、共有の流れ
- Avatar Format、外部Import、管理UI
- Ownership、Authority、Replication、Late Join
- Streaming、LOD、Asset配信とメモリ管理

### 3. Game Engine Architecture

対象：Unity、Unreal Engine、Godot。

- Scene / World / Entity / Actor / Nodeの設計
- OOP、Component、ECS、Data-Oriented Designの適用範囲
- Module / Plugin / PackageのLifecycleと依存管理
- Physics、Character Controller、Animation、Replicationの境界
- EditorとRuntimeの分離

各エンジンの用語ではなく、責務・データフロー・制約を比較する。

### 4. Distributed Systems / Networking

対象分野：P2P、分散Simulation、Interest Management、Replication、Client Prediction、Rollback / Replay、CRDT、分散Lock、Lease、Failure Detection、Authority移譲、WebRTC、WebTransport、QUIC。

確認すること：
- 状態ごとの確定者と操作権限
- 同時編集、競合、切断、再接続、障害復旧
- Snapshot / Delta / Event / Seed同期の使い分け
- Authority移譲時のEpoch、Snapshot、Lease
- 異なる言語・Runtime間のProtocolと再現性

### 5. Physics / Character / Animation

対象分野：Minecraft Voxel Shape、Unity Character Controller、Unreal Character Movement、Godot CharacterBody、Rapier、Collision Detection（GJK / EPA / BVH / CCD）、Rig / Animation Sync。

確認すること：
- 3D移動、接地、階段、坂、移動床
- Character ControllerとRigid Bodyの役割
- 静的Colliderと動的物体の構成
- 物理状態のAuthorityと同期
- 共通Animation、Seeded Motion、カスタムRigの同期

### 6. Resource-Adaptive Runtime

対象分野：Cache、圧縮、再計算、Lazy Load、Asset Streaming、LOD、CPU / RAM / GPU Memory / Storage / Network Budget、Worker / WASM、GC。

CPU・メモリ・GPU・帯域のどれが制約かを分け、キャッシュ・圧縮・再計算・先読みのコストを実測する。

### 7. Developer Tools / Distribution

対象：Minecraft Modpack、OS Package Manager、World Editor、Plugin Manager、Asset Catalog、Launcher。

- Plugin / Assetの発見、取得、検証、更新、Rollback
- World EditorとRuntimeの分離
- Manifest、署名、Hash、License、Dependency
- 公式CatalogやLauncherが停止した場合の代替配布
- 独立Libraryの公開、Versioning、CI、保守

### 8. 日本語の実践知・失敗事例

対象：Qiita、Zenn、個人技術ブログ、登壇資料、GitHub Issue / Discussion。

Three.jsの大規模シーン、WebSocket / WebRTC / P2P同期、Minecraft Mod競合、Unity / Unreal / Godotの移行、ブラウザー物理演算、Avatar、Streaming、低性能端末対応などを調べる。実装者の経験・失敗例の発見に使い、重要な仕様や性能の主張は公式資料・論文・ソースコード・再現実験で裏付ける。

## 調査ノートの記録

各調査では必要に応じて、対象とVersion、出典・公開日、確認できた仕様、解決する問題、Metaroomへの応用候補、制約、未検証事項、再現実験、関連する設計文書を記録する。小さな資料メモに同じテンプレートを強制しない。

## 優先順位

1. Plugin API・依存関係・Coreと標準Pluginの境界
2. World / Object / Avatarの共通モデル
3. Authority・Replication・P2P・途中参加・移譲
4. 3D Physics・Character Controller・Animation
5. Streaming・Asset配信・Resource Budget
6. Editor・Package・Modding・UGCの制作体験

調査結果は自動的に仕様へ昇格させず、現行コード、Metaroomのビジョン、実装コスト、実験結果と照らして判断する。
