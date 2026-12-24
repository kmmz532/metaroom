# Source Catalog

調査の入口となる資料一覧。仕様変更があるため利用時には現行内容と対象Versionを再確認する。参照日：2026-12-20。

## Roblox
- [Client-server runtime](https://create.roblox.com/docs/projects/client-server) — Server / Client / replication / StreamingEnabled。
- [Server authority model](https://create.roblox.com/docs/projects/server-authority) — Server Authority、Client prediction、rollback / resimulation。
- [Network ownership](https://create.roblox.com/docs/physics/network-ownership) — 物理計算のClient / Server分担。
- [Physics](https://create.roblox.com/docs/physics) — Assembly、Constraints、Adaptive Timestepping、Sleep。

## VRChat
- [Networking overview](https://creators.vrchat.com/worlds/udon/networking/) — Variables、Events、Ownership。
- [Network Variables](https://creators.vrchat.com/worlds/udon/networking/variables/) — Continuous / Manual Sync、Late Join。
- [Object Ownership](https://creators.vrchat.com/worlds/udon/networking/ownership/) — Object単位の所有権と移譲。
- [Networking Specs & Tricks](https://creators.vrchat.com/worlds/udon/networking/network-details/) — 帯域・Serialization。数値は変更され得る。
- [Animator Parameters](https://creators.vrchat.com/avatars/animator-parameters/) — Animator Parameter同期とビット予算。

## Minecraft / Fabric / Paper
- [Fabric Wiki: Introduction to Mixins](https://wiki.fabricmc.net/tutorial:mixin_introduction) — Bytecode Transformation / Injection。WIPページのため更新状況に注意。
- [Paper: How plugins work](https://docs.papermc.io/paper/dev/how-do-plugins-work/) — Plugin lifecycle、設定、Scheduler。
- [Paper: Scheduling](https://docs.papermc.io/paper/dev/scheduler/) — TickとScheduler、Entity Scheduler。

## Unity
- [RPC vs NetworkVariable](https://docs.unity.cn/Packages/com.unity.netcode.gameobjects%402.6/manual/learn/rpcvnetvar.html) — 一時Eventと永続State。
- [Client anticipation](https://docs.unity.cn/Packages/com.unity.netcode.gameobjects%402.6/manual/advanced-topics/client-anticipation.html) — AnticipationとCorrection。
- [Reliability](https://docs.unity.cn/Packages/com.unity.netcode.gameobjects%402.6/manual/advanced-topics/message-system/reliability.html) — Reliable / Unreliable RPC。

## Unreal Engine
- [Networking Overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networking-overview-for-unreal-engine) — Actor replicationとServer Authority。
- [Replication Graph](https://dev.epicgames.com/documentation/en-us/unreal-engine/replication-graph-in-unreal-engine) — 大規模Actor配信候補の効率化。
- [Networked Physics Overview](https://dev.epicgames.com/documentation/en-us/unreal-engine/networked-physics-overview) — 物理状態同期と相互作用の難しさ。

## Godot
- [MultiplayerSynchronizer](https://docs.godotengine.org/en/stable/classes/class_multiplayersynchronizer.html) — Authority、Property Sync、Visibility Filter。

## Web Standards
- [RFC 8831: WebRTC Data Channels](https://www.rfc-editor.org/rfc/rfc8831.html) — Browser間Data Channel。
- [RFC 8832: WebRTC Data Channel Establishment Protocol](https://www.rfc-editor.org/rfc/rfc8832.html) — Data Channel確立。

## Physics / Determinism
- [Rapier JavaScript Determinism](https://rapier.rs/docs/user_guides/javascript/determinism/) — WASM/JS版のクロスプラットフォーム決定性。
- [Rapier C Determinism](https://rapier.rs/docs/user_guides/c/determinism/) — 決定性と環境条件。
- [Rapier Integration Parameters](https://rapier.rs/docs/user_guides/c/integration_parameters/) — 固定dt。
- [Gaffer On Games: Deterministic Lockstep](https://gafferongames.com/post/deterministic_lockstep/) — Input同期と決定性の課題。

## PukiWiki
- [PukiWiki Repository / README](https://github.com/pukiwiki/pukiwiki) — 70超の標準添付Plugin、Block / Inline / Action型の説明。

## Roblox Streaming / Resource Adaptation
- [Instance Streaming](https://create.roblox.com/docs/workspace/streaming) — Region / Instanceの動的ロード・アンロード。
- [Improve Performance](https://create.roblox.com/docs/performance-optimization/improve) — Streaming、メモリ使用量、Asset管理。
- [Introducing SLIM](https://about.roblox.com/newsroom/2025/12/introducing-roblox-slim-scalable-lightweight-interactive-models) — 端末資源・帯域に応じたAsset品質とStreamingの考え方。

## Memory / Compression Research
- [Dual-Density: Trading Cycles for Memory in the Buffer Pool](https://www.vldb.org/pvldb/vol20/p748-laspias.pdf) — CPUサイクルと実効メモリ容量のトレードオフ。
- [A Unified Compressed Memory Hierarchy](https://doi.org/10.1109/HPCA.2005.4) — 圧縮を用いたメモリ階層の研究。

## Plugin API Interoperability / JavaScript
- [Paper: How plugins work](https://docs.papermc.io/paper/dev/how-do-plugins-work/) — Plugin lifecycleと依存関係。
- [Paper: Paper plugins](https://docs.papermc.io/paper/dev/getting-started/paper-plugins/) — Provider / Consumerに近いPlugin依存宣言。
- [Paper: Plugin reference](https://docs.papermc.io/paper/reference/paper-plugins/) — Plugin間連携と循環依存。
- [MDN: typeof](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/typeof) — 値の型・関数判定。
- [MDN: Object.hasOwn](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/hasOwn) — 自身が持つプロパティの確認。
- [MDN: Reflect.has](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Reflect/has) — in演算子相当のプロパティ確認。

## 次に調査したい資料
- Gaffer On GamesのState Synchronization / Snapshot Interpolation / Client-side Prediction連載。
- Valve Source Multiplayer Networking。
- IEEE / ACMの分散シミュレーション、Interest Management、Entity State Replication論文。
- WebTransport、QUIC、WebRTCの信頼性・順序・遅延特性に関するRFC。
- CRDT、分散ロック、Lease、Failure Detection、Authority移譲の研究。
- Roblox / VRChat / MinecraftのAnimation、Entity Metadata、Chunk Streaming一次資料。
- ECS / OOP / Data-Oriented Designの具体的Workloadに基づく実測比較。
- Qiita / Zennの日本語実装記事。一次資料の補助と落とし穴の発見に利用する。
