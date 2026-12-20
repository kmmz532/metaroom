# ワールドストリーミング・ネットワーク同期調査

## Roblox：Instance Streaming

資料：
- Instance Streaming: https://create.roblox.com/docs/workspace/streaming
- Performance Optimization: https://create.roblox.com/docs/performance-optimization/improve
- SLIM紹介: https://about.roblox.com/newsroom/2025/12/introducing-roblox-slim-scalable-lightweight-interactive-models

RobloxはWorkspace内のInstanceと関連データを動的にロード・アンロードする。ワールド全体を初回に読み込むのではなく、必要な領域から段階的に利用可能にし、参加時の待ち時間、メモリ、クライアント更新量、サーバー帯域に影響する。SLIMの紹介では、端末のメモリ、GPU・CPU負荷、ネットワーク帯域を考慮してInstanceとAssetのStreaming品質を調整する構想が説明されている。

**MetaRoomへの応用候補**
- Room / Region / Asset単位の段階ロードと解放。
- Catalog上の存在と、実際にロード・実体化されたAssetを区別する。
- 近距離は高品質モデル、遠距離は低LODや簡易表現、不要領域は解放する。
- メモリ圧迫時にキャッシュや遠方アセットを優先度に応じて解放する。
- ロード・アンロード時にも論理状態や永続データを失わない。

**注意点**
- Streamingは距離だけで決めない。接続関係、重要度、視界、ユーザー操作、Room遷移、物理制約も考慮する。
- ClientからObjectが見えない・未ロードであることを、ワールド上に存在しないことと混同しない。
- 論理状態のAuthorityと、クライアントへの表示データ配信範囲を分ける。

## VRChat：Variables / Events / Ownership

資料：
- Networking overview: https://creators.vrchat.com/worlds/udon/networking/
- Network Variables: https://creators.vrchat.com/worlds/udon/networking/variables/
- Network Events: https://creators.vrchat.com/worlds/udon/networking/events/
- Object Ownership: https://creators.vrchat.com/worlds/udon/networking/ownership/
- Networking Specs & Tricks: https://creators.vrchat.com/worlds/udon/networking/network-details/

VRChatでは共有変数が継続状態を表し、新規参加者にも現在状態を渡せる。Network Eventはその時点の参加者へ送る一時イベントで、後から参加した人に過去イベントは再送されない。Continuous Syncは頻繁に変化する値、Manual Syncは重要だが頻度が低い状態に適する。Networked ObjectにはOwnerが存在し、同期変数の更新権限と関連付けられている。

**MetaRoomへの応用候補**
- Persistent State / Transient Event / Continuous Stateを区別する。
- late joinerが必要とする状態はSnapshotやState Syncで復元可能にする。
- 一時エフェクトはEventで表現し、永続状態の唯一の保存手段にしない。
- OwnershipとAuthorityを別概念として定義する。Ownerは管理主体、Authorityは特定状態や操作の最終確定者。
- 同期頻度・優先度・帯域をデータの重要性に合わせて変える。

**注意点**
- VRChatのOwnerモデルをそのままMetaRoomのAuthorityモデルにしない。
- Ownerが更新できることと、その更新が信頼できることは別。
- 経済・権限・勝敗などは、クライアント所有者だけに確定させない。
- VRChatの具体的な送信量・シリアライズ上限は変更され得るため、MetaRoomの設計定数にしない。

## Roblox：Server Authorityと予測

資料：
- Developer onboarding: https://create.roblox.com/docs/onboarding/developers

RobloxのServer Authority説明では、サーバーが物理・ゲームプレイのAuthorityを持ち、Clientは自身のキャラクターや近傍物体を予測できる。予測が誤った場合のRollbackとResimulationも説明されている。またInput Actionを抽象化し、入力デバイスとゲーム内アクションを分離する仕組みがある。

**MetaRoomへの応用候補**
- 入力を端末固有イベントからCommand / Actionへ変換する。
- Client Predictionは操作感のための仮状態とし、Authority確定状態と分ける。
- Rollback / Replayは決定的シミュレーションや入力履歴と合わせて検討する。
- 物理相互作用する物体群のAuthority分割は、物体単位だけでなく相互作用範囲を考慮する。

**注意点**
- Rollbackは全処理を簡単に巻き戻せることを意味しない。副作用、非決定的処理、外部API、アニメーション、物理エンジン状態をどう扱うかが課題となる。
- 初期段階では全ワールドRollbackではなく、限定機能・オブジェクトで実験する。

## Interest Management

Unreal Replication GraphやGodot MultiplayerSynchronizerの可視性制御は、全Objectを全Peerへ同じように配信しない設計の参考になる。

- Room / Area / Region単位の関心範囲
- 距離・視界・Object種別・重要度に基づく配信Priority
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

## MetaRoom向け暫定仮説

- 表示のためのStreamingと、論理状態の同期・保存を分離する。
- Static World Dataは必要な領域だけロードし、原則として常時毎フレーム同期しない。
- 共有状態はSnapshot / Delta / Event等の適切な表現を選ぶ。
- 遅れて参加したClientが再構成できる状態と、一度きりのEventを区別する。
- Authority移譲、切断、再接続、途中参加を通常系として設計する。
- 同期方式はデータの意味・頻度・重要度・復元要件から決める。

関連：[../architecture.md](../architecture.md)、[../replication-and-presentation.md](../replication-and-presentation.md)、[../content-and-distribution.md](../content-and-distribution.md)。
