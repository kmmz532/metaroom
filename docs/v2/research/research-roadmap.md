# Research Roadmap

この文書は、MetaRoom v2の設計判断に役立つ外部調査の優先テーマを管理する。資料を集めること自体を目的にせず、各テーマについて比較表・採用候補・採用しない理由・検証項目を作る。

## 1. Wiki / CMS / Plugin Ecosystem

対象：
- PukiWiki：標準Plugin、Action / Inline / Block、CoreとPluginの境界。
- WordPress：Plugin API、Hook / Filter、管理画面、互換性、Plugin依存。
- Minecraft：Fabric / NeoForge Mod、Paper Plugin、前提Mod、Mixin、Data Pack。

確認すること：
- Coreに残す最低限の機能。
- 標準機能をPluginとして提供する際の起動・管理・復旧手段。
- Plugin間API、依存関係、Version、循環依存。
- Hookと直接API呼び出しの使い分け。
- Pluginの無効化・削除・更新時にデータをどう扱うか。

## 2. Social 3D / User-Created Worlds

対象：
- Roblox
- VRChat
- Cluster
- Minecraft

確認すること：
- Avatar、World、Item、UGCの管理と配布。
- ワールド制作・編集・公開の流れ。
- アバターの選択・保存・外部インポート。
- Object / Entityモデル、Ownership、Authority、Replication。
- Streaming、LOD、Asset配信、途中参加、ユーザー体験。

MetaRoomでは、アバター管理をPlugin化する方針を検討する。ただしAvatarEntityの共通契約や表示Runtimeまで管理Pluginに閉じ込めるべきかは別途比較する。

## 3. Plugin Packs / Distribution Channels

対象：
- Minecraft Modpack / Plugin bundle
- PukiWiki標準Pluginと追加Plugin
- WordPress Plugin collections / distributions
- OS package managerの依存解決・共有依存管理

確認すること：
- 複数Pluginを一括導入・更新・削除するManifest。
- Packと個々のPlugin依存関係の違い。
- 同一Pluginを複数Packが参照する場合のVersion競合。
- 公式の任意追加Pack（MetaRoom ExtraPack等）とCore標準の境界。
- Pack削除時の共有依存・ユーザーデータ保護。

## 4. Game Engine Architecture

対象：
- Unity
- Unreal Engine
- Godot

確認すること：
- Scene / World / Entity / Actor / Nodeのモデル。
- OOP、Component、ECS、Data-Oriented Designの適用範囲。
- Plugin / Module / Packageのロード・依存・Version管理。
- Physics、Character Controller、Animation、Replicationの境界。
- Editor機能とRuntime機能の分離。

各エンジンの用語をそのまま採用せず、実際の責務・データフロー・制約を比較する。

## 5. Distributed Systems / Networking Research

対象分野：
- P2P・分散シミュレーション
- Interest Management / Area of Interest
- Entity State Replication / Snapshot Interpolation
- Client-side Prediction / Rollback / Replay
- CRDT、分散ロック、Lease、Failure Detection
- Authority移譲、障害復旧、再接続、永続化
- WebRTC、WebTransport、QUIC、Data Channel

確認すること：
- どの状態を誰が確定するか。
- 同時編集・競合・切断時にどう収束するか。
- 全状態同期と意味的イベント・Seed同期の使い分け。
- Authorityを移譲する際に必要な世代番号・Snapshot・Lease。
- 異なる言語・Runtime間で再現性を保つデータ契約。

## 6. Resource-Adaptive Runtime / Performance

対象分野：
- Cache、圧縮、再計算、遅延ロード
- CPU / RAM / GPU Memory / Storage / Network Bandwidthの予算管理
- Asset Streaming、LOD、Texture品質
- Worker、WASM、SharedArrayBuffer等の実行モデル
- GC、メモリ断片化、キャッシュ無効化
- 低性能端末と高性能端末での品質適応

CPUが不足しメモリに余裕がある場合、CPUが余裕でメモリが不足する場合、両方に余裕がある場合を分けて測定する。圧縮・キャッシュ・再計算の選択は固定ルールではなく、実測値に基づいて決める。

## 7. 日本語の実践知・失敗事例

対象：
- Qiita
- Zenn
- 個人技術ブログ
- 登壇資料・カンファレンス資料
- GitHub Issue / Discussion

調査対象例：
- Three.jsの大規模シーン・メモリ管理・描画最適化
- WebSocket / WebRTC / P2P同期の実装と障害事例
- Minecraft Mod / Pluginの依存関係や競合
- Unity / Unreal / Godotの設計・移行事例
- ブラウザー上の物理演算・アバター・アニメーション
- キャッシュ、Streaming、LOD、低スペック端末対応

QiitaやZenn等は実装者の経験・失敗例を見つけるために活用する。重要な仕様・性能上の主張は公式資料、論文、ソースコード、再現実験で裏付ける。

## 調査ノートの共通テンプレート

各テーマの調査結果には、可能な限り次を記録する：

1. 対象製品・論文・記事とVersion / 公開日 / 参照日。
2. 一次資料URLと補助資料URL。
3. 実際に確認できた仕様・実装事実。
4. その設計が解決する問題。
5. MetaRoomへ応用できそうな点。
6. そのまま採用しない方がよい点・制約。
7. Core / Plugin / Runtime / Transport / Contentのどこに関係するか。
8. 未検証事項と再現実験。
9. docs/v2のどの仕様判断に影響するか。

## 優先順位

1. Plugin API・依存関係・Coreと標準Pluginの境界。
2. Avatar / World / Objectの共通モデルと管理Pluginの境界。
3. Authority・Replication・P2P・途中参加・移譲。
4. Physics・Character Controller・Animation。
5. Streaming・Asset配信・Resource Budget。
7. Editor / Package / Modding / UGCの制作体験。

調査結果は自動的に仕様へ昇格させない。必ず現行コード、MetaRoomの理念、実装コストと照らし合わせて判断する。
