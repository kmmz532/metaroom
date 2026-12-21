# Research Library

MetaRoom v2の設計判断に使う論文、公式資料、実装事例、技術記事の調査ノート。ここは仕様書ではなく、比較と検証のための資料集。

## 調査方針

- 公式資料、RFC、論文、ソースコードなど一次資料を優先する。
- Qiita、Zenn、個人ブログ、講演、フォーラムは実践知や失敗例の発見に活用する。
- 出典が確認できる事実と、MetaRoomへの応用・仮説を分ける。
- 製品の内部実装を公開資料だけから断定しない。
- Version、公開日、参照日を記録し、変更される仕様は再確認する。
- Researchの内容をそのまま仕様にせず、現行コード・目的・実験結果と照らして判断する。

## 調査ノート

| 分野 | 文書 | 主な内容 |
| --- | --- | --- |
| Networking / Authority | [networking-and-authority.md](networking-and-authority.md) | Roblox Network Ownership、VRChat Object Ownership、権限移譲 |
| Replication | [replication-and-sync.md](replication-and-sync.md) | State / Event、Reliable / Unreliable、Interest Management |
| Determinism | [determinism-and-procedural-simulation.md](determinism-and-procedural-simulation.md) | Seed、PRNG、Lockstep、Replay |
| 3D Physics / Spatial | [physics-character-controller-and-spatial-collision.md](physics-character-controller-and-spatial-collision.md) | Voxel Shape、Character Controller、Rapier、Collision Detection、分散物理 |
| Object / Modding | [object-model-and-mod-extension.md](object-model-and-mod-extension.md) | OOP、Component、Fabric Mixin、Paper Plugin |
| Plugin Architecture | [plugin-and-extension-architectures.md](plugin-and-extension-architectures.md) | PukiWiki、Paper、Minecraft Modの拡張モデル |
| Plugin API | [plugin-api-interoperability.md](plugin-api-interoperability.md) | Provider / Consumer、API Registry、依存関係 |
| Libraries / Packaging | [reusable-libraries-and-packaging.md](reusable-libraries-and-packaging.md) | 既存Library、Node.js exports、npm、SemVer |
| Streaming / Networking | [world-streaming-and-networking.md](world-streaming-and-networking.md) | Roblox Streaming、同期範囲、Content Lifecycle |
| Resource Adaptation | [resource-adaptive-runtime.md](resource-adaptive-runtime.md) | CPU・メモリ・GPU・帯域、キャッシュ・圧縮 |
| World Networks | [world-networks-and-portals.md](world-networks-and-portals.md) | BungeeCord / Velocity、Direct Handoff、Gateway、Federation |\n| Existing Platforms | [third-room.md](third-room.md) | Third Room、WebSG、glTF、Matrix、Script拡張、独立Clientとの比較 |
| UI / HUD | [ui-and-hud-architectures.md](ui-and-hud-architectures.md) | Roblox CoreGui / ProximityPrompt、Adaptive Design、VRChat Menus |
| Minecraft Java / Naming | [minecraft-java-and-yarn-naming.md](minecraft-java-and-yarn-naming.md) | Block / BlockState / BlockEntityの設計観点、Fabric Yarnの命名規則・可読性 |

## 参照資料・調査計画

- [source-catalog.md](source-catalog.md)：公式資料、RFC、論文、技術記事の一覧。
- [research-roadmap.md](research-roadmap.md)：追加調査の優先テーマと調査方法。

## 調査ノートの記録項目

必要に応じて、対象とVersion、出典、確認できた仕様・実装、解決する問題、MetaRoomへの応用候補、制約、未検証事項、関連する設計文書を記録する。小さな資料メモに全項目を強制せず、判断に必要な情報を残す。
