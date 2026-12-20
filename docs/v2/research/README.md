# MetaRoom v2 Research Library

MetaRoom v2の設計判断に使う外部資料・論文・実装事例の調査ライブラリ。ここは仕様書ではなく、比較・批判・応用のための調査ノートである。

## 読み方
各調査では、出典が実際に述べていること、設計上の示唆、MetaRoomへの応用候補、そのまま採用しない理由、未検証事項を分ける。公開ドキュメントから非公開の内部実装を断定しない。

- 一次資料優先：公式ドキュメント、RFC、論文、ソースコード、開発者による技術解説。
- 二次資料も収集：Qiita、Zenn、個人ブログ、講演資料、フォーラムは実践知の発見に使い、可能なら一次資料で裏取りする。
- 採用を急がない：他製品の設計をそのままコピーしない。
- 時点を記録：仕様・制限値は変更される。参照日と対象Versionを確認する。
- Researchは根拠候補、docs/v2直下はMetaRoomとしての判断・仕様。調査結果を自動的に仕様へ昇格させない。

## 調査テーマ

### 既存の調査
- [Networking and Authority](networking-and-authority.md)：Roblox Network Ownership、VRChat Object Ownership、Authority、予測、移譲。
- [Replication and Sync](replication-and-sync.md)：StateとEvent、Reliable/Unreliable、同期頻度、Interest Management。
- [Determinism and Procedural Simulation](determinism-and-procedural-simulation.md)：Seed、PRNG、決定論、Lockstep、Replay。
- [Physics and Character Control](physics-and-character-control.md)：Roblox分散物理、Unreal Networked Physics、Rapier、固定Timestep、Sleep。
- [Physics Character Controller and Spatial Collision](physics-character-controller-and-spatial-collision.md)：Minecraft Voxel Shape、Unity Character Controller、Rapier Kinematic Controller、Collision Detection文献、分散物理との接続。
- [Object Model and Mod Extension](object-model-and-mod-extension.md)：OOP、Component、Fabric Mixin、Paper Plugin。
- [Source Catalog](source-catalog.md)：分野別の公式資料、RFC、論文、技術記事の台帳。

### 追加した調査
- [Reusable Libraries and Package Design](reusable-libraries-and-packaging.md)：既存の独立Package、Node.js exports、npm依存関係、SemVer、公開・保守。
- [Plugin and Extension Architectures](plugin-and-extension-architectures.md)：PukiWikiの標準Plugin、Paper Plugin、Minecraft Modなど、拡張モデル全体の比較。
- [World Streaming and Networking](world-streaming-and-networking.md)：Roblox Streaming、Interest Management、Content Lifecycle、VRChatのState/Event/Ownership、Server Authorityと予測。
- [Resource-Adaptive Runtime](resource-adaptive-runtime.md)：CPU・メモリ・GPU・帯域のトレードオフ、キャッシュ、圧縮、ストリーミング。
- [Plugin API Interoperability](plugin-api-interoperability.md)：Provider / Consumer、API Registry、依存関係、バージョニング。拡張モデル全体ではなくAPI連携に特化。
- [World Networks and Portals](world-networks-and-portals.md)：BungeeCord / VelocityのProxyと、独立ドメイン間のWorld Portal・接続引き継ぎの比較。

## 調査計画

- [Research Roadmap](research-roadmap.md)：PukiWiki / WordPress / Minecraft、Roblox / VRChat / Cluster、Unity / Unreal / Godot、分散システム論文、資源適応、日本語実践記事の調査計画。

## MetaRoomへの暫定的な観点
1. 永続State、瞬間Event、高頻度Transient State、ローカル生成可能な演出を同じ同期方式にしない。
2. AuthorityとTransportを分ける。P2Pだから分散Authority、Serverだから全状態を一元管理、と短絡しない。
3. 再現可能なら条件を共有する。共通定義・Seed・開始時刻・Versionで再現できるか検討する。
4. Object指向を否定しない。ドメインの理解しやすさにはクラスを使い、横断処理や高密度データでは別表現も検討する。
5. PluginはCoreだけでなく、Plugin自身がAPIを提供するエコシステムを検討する。
6. 拡張の強さと危険性をセットで見る。Mixinのような内部介入は強力だが、互換性・競合・デバッグ・セキュリティのコストを伴う。
7. 全員に全Objectを同じ頻度で送る前提を置かない。
8. CPU・メモリ・GPU・帯域のどれが制約かを計測し、キャッシュ・圧縮・再計算・Streamingを選ぶ。

新しい資料はURLだけでなく「要点」「MetaRoomへの応用」「採用しない可能性」「検証項目」を記録する。