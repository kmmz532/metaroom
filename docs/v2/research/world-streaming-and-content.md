# World Streaming and Content Research

## Roblox Instance Streaming
RobloxのClient-Server Runtime資料では、StreamingEnabled時にServerはClientへWorkspace全体を最初から送るのではなく、プレイヤー近傍の一部コンテンツを初期配信する。Clientはローカルでワールドを描画する。

MetaRoomへの示唆：
- 大規模ワールドの全Room / Objectを初回にロードしない。
- 現在位置、移動方向、視界、接続先からロード範囲を決める。
- コンテンツ取得、論理状態同期、実体化、描画を別段階にする。
- Clientごとにロード範囲が異なる前提を持つ。

出典：[Roblox Client-server runtime](https://create.roblox.com/docs/projects/client-server)

## Interest Management
Unreal Replication GraphやGodot MultiplayerSynchronizerの可視性制御は、全Objectを全Peerへ同じように配信しない設計の参考になる。

候補：
- Room / Area / Region単位の関心範囲
- 距離・視界に基づくPriority
- Object種別・重要度に応じた更新頻度
- 近くのAvatarは高頻度、遠方Avatarは低頻度
- 非表示でも論理的に重要なStateは低頻度で同期
- 静的AssetはPackageとして配布し、毎回State Syncしない

Interest Managementは「見えないObjectを削除する」ことと同義ではない。必要な論理状態と描画リソースを分ける。

## Content Lifecycle
1. Discover：Package / Assetの存在を知る。
2. Download：必要データを取得する。
3. Verify：Hash、署名、Version、依存関係を確認する。
4. Load：データやAssetをメモリへロードする。
5. Instantiate：論理Objectや表示Objectを生成する。
6. Simulate：必要な状態だけ更新する。
7. Render：表示する。
8. Unload / Dispose：不要なリソースを解放する。

これらを一つのRoom Load処理にまとめない。

未解決：空間分割単位、Prefetch距離とメモリ予算、Package Cache、オフライン利用、署名・信頼、異なるClientロード範囲でのAuthority、非表示Objectの論理状態維持。