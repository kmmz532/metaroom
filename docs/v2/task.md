# MetaRoom v2 Tasks

設計・調査・実装・検証の暫定チェックリスト。優先順位とMVP範囲は検証結果に応じて更新する。

## 進め方

- [ ] 大きな設計判断には理由・比較案・影響範囲を残す。
- [ ] 既存実装を一括置換せず、小さな機能単位で移行する。
- [ ] ファイル移動と挙動変更を可能な範囲で分離する。
- [ ] 各タスクに完了条件と回帰テストを用意する。
- [ ] 性能・メモリ・通信量に影響する変更は計測する。

完了時は、状態所有者と変更経路、保存・同期対象、互換性、停止・再接続時の挙動を確認し、関連ドキュメントとテストを更新する。

## 1. 現状把握

- [x] v2のビジョン・基本原則を文書化
- [x] 現行World / Object / Player / Plugin / P2P構造を調査
- [x] Git履歴から設計上の問題と改善機会を整理
- [x] Core / Plugin / Plugin Pack / 外部サービスの責務を整理
- [x] Avatar共通RuntimeとFormat Loaderを分ける方針を記録
- [x] 物理・衝突方式の比較方針を記録
- [x] Authority・Replication・World間Portalの論点を整理
- [ ] 現行機能をCore基盤 / 標準Plugin / 任意Plugin / 外部サービスに分類
- [ ] `src/plugins/` の用途・依存・権限・配布区分を棚卸し
- [ ] `src/` 直下ファイルの責務・依存・公開Exportを一覧化
- [ ] `src/player/player.js` と `src/avatar/avatar-loader.js` の責務を調査
- [ ] `src/multiplayer/` と `src/plugins/multiplayer/` の境界を調査
- [ ] import依存グラフ・循環依存・公開パスを調査
- [ ] `sample/` のCore Sample / Demo World / Gameを分類し、Hotelの独立性を検討
- [ ] 現行UIをPlatform UI / World UI / Contextual UIに分類し、所有者・登録経路・入力処理を棚卸し
- [ ] 現行Pluginから標準UIを非表示・追加・置換できる範囲と制約を調査

## 2. MVP

MVPは、3D空間の基礎、ブラウザー内Local Runtime、最小限のP2P共有を段階的に成立させる。最初から分散Sub-Hostや高度なPlugin Pack、中央サービスまで実装しない。

### MVP 0：3D空間の基礎検証

目的：複数階の建築物を、ジャンプに頼らず自然に移動・操作できる空間基盤を確認する。

- [ ] 2階建て、階段、踊り場、吹き抜け、上下階が重なる床を含む検証Worldを用意
- [ ] 歩行、階段昇降、坂、段差、ジャンプ、落下、接地、天井衝突を検証
- [ ] Avatarの見た目と移動用Colliderを分離
- [ ] 独自Collision、物理エンジン、Hybridの比較基準を作る
- [ ] 階段・上下階・着席・狭い通路の回帰テストを整備
- [ ] 移動・衝突・Spatial Queryの性能基準値を記録
- [ ] 形状別の操作領域、直接操作と自動接近の選択・遮蔽・再検証を試作（[Interaction](interaction.md)）

完了条件：代表的な2階建てWorldで、床・階段・上下階・接地・衝突の判定が一貫し、再現テストで確認できる。

### MVP 1：Local World Runtime

目的：ブラウザーだけでWorldを実行し、論理状態とThree.js表示を分離する。

- [ ] LocalWorldServerでWorld / Room / Entityを生成・更新・削除
- [ ] State / Command / Validation / Eventの最小経路を実装
- [ ] 論理World状態からClient Presentationを生成・更新
- [ ] Three.js Object3Dを再生成しても論理状態から復元
- [ ] PWA復帰、WebGL/Canvas2D復元、可視優先の描画資源再生成を計測（[Presentation Lifecycle](presentation-lifecycle.md)）
- [ ] Portal・場所メニュー・再スポーンを共通の遷移要求へ統合し、到着座標と初期Stateの整合を検証（[World Navigation](world-navigation.md)）
- [ ] Snapshotの保存・ロード
- [ ] Pluginの最小LifecycleとCommand / Event連携サンプル
- [ ] Participant / AvatarEntityの最小表現とPlaceholder

完了条件：外部World ServerなしでWorldを起動し、Entityを操作・保存・復元できる。表示Objectを再生成しても論理状態を維持できる。

### MVP 2：基本P2Pマルチプレイヤー

目的：既存P2Pを使い、複数Clientが一つのSessionへ参加して共有状態を扱えるようにする。

- [ ] 2つ以上のClientが同じSessionへ参加
- [ ] Participantと対象Entityの基本状態を同期
- [ ] Commandの送信元・権限・対象・Versionを検証
- [ ] 重複送信・順序逆転・切断・再接続の基本動作を定義
- [ ] 単一Host方式を基準構成として実装・計測
- [ ] 途中参加者がSnapshotから現在状態を再構成
- [ ] Host切断時の復旧方針と制約を明記

完了条件：複数Clientで状態が整合し、主要操作・同期・Snapshot復元を自動テストできる。Host方式の負荷と制約を計測できる。

### MVP共通の品質条件

- [ ] Pluginを追加・停止してもCore Runtimeが継続する
- [ ] Plugin停止時にHook、Listener、UI、Task等を解放
- [ ] 未対応Avatar形式でもWorldへ参加可能
- [ ] 主要な操作・同期・復元の自動テストを用意
- [ ] 起動時間、CPU、メモリ、通信量の基準値を記録
- [ ] 対応ブラウザー・端末・参加人数・性能目標を決定

### MVP後のスケール・最適化実験

MVP後は、時間ベース評価による非アクティブSimulationの削減（[Physics / Spatial](#8-physics--spatial)）と、Area Sub-Hostによる階層型P2P（[Networking / Replication](#5-networking--replication)）を比較実験する。どちらもMVPの成立条件には含めず、単純な基準構成に対する効果を測ってから採用を判断する。

### MVP後に回す機能

- [ ] Friends / Groups / Chat / Voice / Events等のソーシャル機能
- [ ] 中央World / Instance Directory、マッチメイキング、公式アカウント
- [ ] 大規模World / Plugin / Assetカタログやマーケットプレイス
- [ ] 高度なPlugin Pack Manager、自動更新、Rollback UI
- [ ] 全Avatar Format Providerと高度なAvatar管理UI
- [ ] 高度な剛体シミュレーション、複数Authority間の物理相互作用
- [ ] 複数ドメイン間のPortal Federation、Gateway網
- [ ] 高度なModeration、通報、監査、クラウドバックアップ
- [ ] Mixin-like Patching
- [ ] VR / XR対応、全Client / Server環境への同時対応

## 3. World / Entity Runtime

- [ ] World / Room / Areaの責務とLifecycleを定義
- [ ] Entity ID、型、所属、親子関係を定義
- [ ] StaticObject / Entity / AvatarEntityの境界を決定
- [ ] ObjectGroupのネスト、Transform、Reparent、Clone、Deleteを定義
- [ ] ObjectGroupの保存・復元を実装
- [ ] Prefabの参照・更新・独立化の必要性を評価
- [ ] Three.js Object3Dを論理状態の正本にしない構造を設計
- [ ] World RuntimeとClient PresentationのAdapterを実装
- [ ] LocalWorldServerで最小Worldを実行

## 4. State / Command / Authority

- [ ] State、Command、Validation、Event、Snapshotの契約を定義
- [ ] 送信元、対象、権限、前提Versionを検証
- [ ] 重複・順序逆転・競合時のCommand処理を定義
- [ ] Authorityの粒度（Session / Room / Region / Object / Feature）を比較
- [ ] Authority世代、移譲、切断時の復旧を設計
- [ ] 既存SharedLocks / StateSyncとのAdapterを検討
- [ ] 家具移動・着席など既存操作を新しいCommand経路で検証
- [ ] 所有権・経済・勝敗など信頼性が必要な状態の確定方法を定義

## 5. Networking / Replication

- [ ] 単一Host方式を負荷比較のBaselineとして定義
- [ ] Area Sub-Host方式で扱うSession / Area / Participant / Entityの境界を整理
- [ ] 現行 `@metaroom/p2p` のStar Sessionで複数Areaを構成できるか、複数Sessionの接続が必要かを検証
- [ ] Root Hostが管理する情報とSub-Hostが確定するStateを分ける
- [ ] Area間移動・越境Command・相互作用の引き渡しを検証
- [ ] Sub-Host切断時のSnapshot引継ぎ・Epoch更新・再割当てを検証
- [ ] Sub-Host方式の追加通信・Root Host負荷・Peerごとの負荷偏りを計測

- [ ] TransportとReplication Protocolを分離
- [ ] 言語非依存のID、Schema、数値、時刻表現を定義
- [ ] Snapshot / Delta / Eventの形式と保持期間を定義
- [ ] 途中参加・再接続・切断時の状態復元を設計
- [ ] 共通Animation / Emote ID、Version、開始時刻を同期
- [ ] カスタムAnimationのボーン・表情・IK等を同期
- [ ] Seed / PRNG / Generator Version / 時間基準を定義し、テストベクトルを用意
- [ ] 表示用決定的生成とゲームルール上のAuthority乱数を分離
- [ ] P2PとRemoteWorldServerで共有する適合テストを用意

## 6. Plugin / Plugin Pack

- [ ] Plugin Manifestの必須項目を定義
- [ ] Required / Optional依存、Version Range、Runtime Scopeを定義
- [ ] Provider / Consumer API契約を定義
- [ ] Provider停止、API参照失効、循環依存を扱う
- [ ] Capability、権限、ユーザー同意を設計
- [ ] Load / Unload時のリソース追跡・後始末を実装
- [ ] Plugin例外・長時間処理・過剰メモリ消費への対策を検討
- [ ] Plugin Pack Manifest、共有依存、部分操作、削除規則を定義
- [ ] Plugin本体とPluginが保存するデータのLifecycleを分離
- [ ] Plugin更新・Migration・Rollbackを定義
- [ ] 既存PluginをCore基盤 / 標準Plugin / Pack候補 / Sample・実験に分類
- [ ] UI Provider API、標準UIのAdd / Hide / Replace、Full Shell Replacementの契約を定義
- [ ] 現行Pluginで標準UIを段階的に置換する小さな実証を作る
- [ ] UI Provider競合、Unload、ロード失敗時の復帰をテスト

## 7. Avatar / Asset

- [ ] AvatarEntityの共通契約を定義
- [ ] Avatar RuntimeとFormat Providerの境界を定義
- [ ] VRM LoaderをProvider Pluginとして登録する実験
- [ ] MMD LoaderをProvider Pluginとして登録する実験
- [ ] glTF / GLBをCore標準またはProviderのどちらにするか決定
- [ ] Rig、Humanoid Bone Mapping、Blend Shape、Spring等の共通能力を検討
- [ ] Providerの優先順位・競合解決・未対応形式の挙動を定義
- [ ] Asset ID、Version、取得元、依存関係を定義
- [ ] 遅延ロード、キャッシュ、解放、失敗処理を整理
- [ ] 不正・巨大なモデル、Archive、外部参照への上限を設計
- [ ] Avatar Management UIを独立Pluginとして設計

## 8. Physics / Spatial

- [ ] 描画範囲・ロード範囲・Simulation範囲・同期範囲を別々に整理
- [ ] 対象を常時Simulation / Sleep / 時間ベース評価 / Event-drivenに分類
- [ ] 最終更新時刻と経過時間から状態を再評価する仕組みを試作
- [ ] Session停止中・全員退出中のWorld Clockの扱いを決定
- [ ] 非アクティブ中の相互作用・衝突・ゲームイベントがある場合の扱いを検証

- [ ] 現行Collision / Spatial Queryの責務と性能を計測
- [ ] 独自方式・物理エンジン・Hybrid方式を同じSceneで比較
- [ ] Character Controllerと剛体Physicsの責務を分ける
- [ ] Colliderの生成・更新・破棄と論理Entityの同期を定義
- [ ] 階段・段差・2階床・吹き抜け・着席の回帰テストを維持
- [ ] Authorityをまたぐ物理相互作用の制約を検証

## 9. Persistence / Compatibility

- [ ] World Snapshotと配布用World Definitionの違いを定義
- [ ] Schema VersionとデータMigrationを定義
- [ ] Plugin固有データのNamespaceと保存先を定義
- [ ] Plugin削除後もWorld / User Dataを保持する仕組みを実装
- [ ] Storage Provider APIを設計
- [ ] Backup、Restore、破損時のRecoveryを設計
- [ ] Protocol / Core API / Plugin APIの互換性ポリシーを定義

## 10. Client / Developer Experience

- [ ] Client表示、入力、Audio、Browser APIの境界を整理
- [ ] `src/` のドメイン別ディレクトリ構成を確定
- [ ] 公開Package Exportと既存Importの互換性を維持
- [ ] World / Entity Inspector等のデバッグ手段を検討
- [ ] Plugin開発サンプル・テンプレートを用意
- [ ] Worldのテスト・プレビュー・Seed指定を用意
- [ ] ログ・Trace・Performance計測の共通形式を整備
- [ ] Core / Plugin / Assetのエラーを利用者に分かる形で表示

## 11. Independent Libraries

- [x] `@metaroom/p2p` / `@metaroom/avatar` を独立Library候補として棚卸し
- [x] Library / Plugin / Plugin Pack / Applicationの責務を整理
- [ ] P2Pの公開API、Transport / Media境界、Authority前提を文書化
- [ ] PeerJS以外のTransport Adapter適合テスト
- [ ] P2PのNode / Browser / Worker対応範囲を整理
- [ ] Avatarの公開API、Three.js依存、VRM Optional化を決定
- [ ] Avatar共有メタデータ、GLB形式、Version、入力上限を文書化
- [ ] AvatarのContext / Logger / Progressをインスタンス単位で注入できるか検証
- [ ] 公開Entry Pointを整理
- [ ] 型定義・JSDoc・利用例を整備
- [ ] MetaRoom外の小さなDemo Appで導入・利用・破棄を検証
- [ ] npm等の公開方法、SemVer、CHANGELOG、CI、ライセンス管理を決定
- [ ] 新規Library化の判断基準と保守責任を定義

## 12. Security / Operations

- [ ] Plugin・Asset・World Packageの信頼境界を定義
- [ ] Plugin Capabilityと権限検証を実装
- [ ] RemoteWorldServerとClientの認証・Session Token契約を定義
- [ ] World / Instanceの公開・招待・参加制御をPlugin APIで実現できるか検証
- [ ] Mute / Block / Kick等のModerationとAuthorityの関係を定義
- [ ] Authority切断、Pluginクラッシュ、Storage障害からの復旧を検証
- [ ] CPU / RAM / GPU / NetworkのResource Budgetと上限を設計

## 13. World Navigation / Federation

- [ ] World ID・Endpoint・Manifestの契約を定義
- [ ] Portalから別WorldへのDirect Handoffを検証
- [ ] 移動失敗時の戻り先とSession引き継ぎを定義
- [ ] Directory / Gateway / Relayを任意サービスとして利用する方式を検討
- [ ] 外部Worldへの情報引き継ぎとユーザー同意を定義

## 14. MVPの未決定事項

- [ ] MVPでP2P複数人参加まで必須にするか、Local Runtimeを先行するか
- [ ] Avatar表示の最小形式（簡易Avatar / glTF / VRM等）
- [ ] SnapshotファイルまでをMVPの永続化範囲に含めるか
- [ ] Pluginを実行時に追加・削除するか、起動時ロードで始めるか
- [ ] MVPのAuthorityを単一Hostに限定するか
- [ ] 物理エンジン選定をMVP前に行うか、現行Spatial Queryから始めるか
- [ ] 対応ブラウザー・端末・参加人数の目標
- [ ] 起動時間・性能・通信量の目標値
