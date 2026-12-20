# MetaRoom v2 Task List（仮）

> このファイルはMetaRoom v2の調査・設計・実装・検証タスクをまとめる暫定リスト。  
> チェックボックスは作業状態を示す。設計方針が未確定の項目は、実装タスクに進む前に判断材料を集める。  
> ここにある項目はロードマップの確定版ではなく、優先順位・範囲・完了条件を今後見直す。

## 進め方

- [ ] タスクを「調査」「設計」「実装」「検証」に分けて管理する
- [ ] 大きな設計判断には、決定理由・採用しなかった案・影響範囲を残す
- [ ] ファイル移動だけの変更と、挙動・ロジック変更を可能な限り分離する
- [ ] 既存機能を一括置換せず、縦に動く小さな単位で移行する
- [ ] MVPに含めない機能を明示し、便利そうという理由だけで範囲を広げない
- [ ] 各タスクに完了条件と回帰テストを用意する

## 0. 現状把握・設計の土台

- [x] v2のビジョン・基本原則を文書化する
- [x] 現行World / Object / Player / Plugin / P2P構造を調査する
- [x] Git履歴から設計上の問題と改善機会を整理する
- [x] CoreとPlugin / Plugin Pack / 外部サービスの責務境界を整理する
- [x] Avatar共通RuntimeとFormat Loaderを分ける方向を記録する
- [x] 物理・衝突方式の比較方針を記録する
- [x] 分散Authority・Replication・World間Portalの論点を整理する
- [ ] 現行実装の機能一覧をCore基盤 / 標準Plugin / Plugin候補 / 外部サービスに分類する
- [ ] `src/plugins/` の全Pluginを用途・依存・権限・移行先候補ごとに棚卸しする
- [ ] `src/` 直下ファイルの責務・依存・公開Exportを一覧化する
- [ ] `src/player/player.js` と `src/avatar/avatar-loader.js` の責務を分解して記録する
- [ ] `src/multiplayer/` と `src/plugins/multiplayer/` の境界を調査する
- [ ] import依存グラフ・循環依存・公開パスを調査する

## 移行の進め方

タスクは次の順序を基本とする。各段階で対象範囲・互換性・回帰テストを確認し、完了条件を満たしてから次へ進む。

1. **現状把握**：状態所有者、更新経路、既存API、公開Export、保存・同期データを棚卸しする。
2. **論理データ契約**：Three.jsに依存しないID・Transform・Object定義・Schema Versionを定め、既存データとのAdapterを検証する。
3. **小さなRuntime移行**：着席や家具移動など一機能を選び、入力、Command、検証、状態更新、同期、描画反映を分離する。
4. **階層編集と保存**：ObjectGroupの親子関係、Transform、複製・削除、保存・復元を実装・検証する。
5. **ContentとRemote対応**：Package依存・取得・検証・キャッシュを整理し、必要性が確認できた範囲でRemoteWorldServerと公開Protocolを進める。

各段階の完了条件：
- 状態の所有者と変更経路を説明できる。
- 保存・同期対象と表示専用・一時状態を区別できる。
- 主要な不変条件を自動テストで確認できる。
- 既存World / Plugin / 公開Importへの影響と移行方法が明確である。
- 性能・メモリ・通信量への影響を必要に応じて計測できる。

ファイル移動だけの変更とロジック変更は可能な限り分ける。設計文書の追加だけで実装済みと判断せず、現行機能を一括置換しない。

## 1. MVPの定義

### 1.1 MVPの目的

MetaRoom v2のMVPは、ソーシャル機能や大規模なコンテンツ配布サービスを完成させることではない。次の仮説を、小さく実際に動くWorldで検証することを目的とする。

1. ブラウザー内のLocalWorldServerだけでWorldを起動・実行できる。
2. 論理World状態とThree.jsによる表示を分離できる。
3. Pluginが公開APIを通じてWorldへ機能を追加できる。
4. 複数Clientが同じWorld Sessionへ参加し、必要な状態を同期できる。
5. 特定の中央サービスや専用の高性能サーバーを必須にしない。
6. 後から別言語のRemoteWorldServerを実装できるデータ契約を設計できる。

### 1.2 MVPの対象範囲（案）

MVPでは、次の縦切りが成立することを目指す。実装タスクは後続の各領域に置き、ここでは同じ項目を二重にチェック管理しない。

- **Local World**：ブラウザー内のLocalWorldServer、最小World / Room / Area、Entityの生成・更新・削除。
- **状態と表示**：State / Command / Validation / Event、最小Authority、論理状態からThree.js表示を更新するAdapter。
- **空間**：3D移動・衝突・床面判定の最小実装。詳細は [Physics / Spatial](#7-physics--spatial)。
- **保存と復元**：Snapshotの作成・復元。
- **複数Client**：既存P2Pを利用した2つ以上のClientのSession参加と基本同期。
- **Plugin**：Plugin Hostの最小Lifecycleと、CommandまたはEventでWorldへ機能追加するサンプル。
- **参加者表現**：Participant / AvatarEntityの最小表現と、未対応形式用Placeholder。
- **品質確認**：ログ・基本診断、回帰テスト、再現可能なテストWorld。

### 1.3 MVPの完了条件（案）

- [ ] 外部World ServerなしでブラウザーからWorldを起動できる
- [ ] WorldのEntityを生成・移動・削除し、再読み込み後にSnapshotから復元できる
- [ ] 表示用Three.js Object3Dを作り直しても論理World状態を復元できる
- [ ] 2つ以上のClientで参加者と対象Entityの状態が整合する
- [ ] 同じCommandを重複送信しても、二重適用などの破綻を起こさない仕組みがある
- [ ] Authorityを持たないClientからの不正な状態変更要求を拒否できる
- [ ] Pluginを追加・停止してもCore Runtimeが継続できる
- [ ] Plugin停止時に登録Hook・Listener・UI等が後始末される
- [ ] Pluginがない場合やAvatar Loaderがない場合にもWorldへ参加できる
- [ ] 主要な操作・同期・復元に自動テストがある
- [ ] 初期化時間・CPU・メモリ・通信量の基準値を計測できる

### 1.4 MVPでは原則として後回しにするもの

- [ ] フレンド、グループ、チャット、ボイス、イベント等のソーシャル機能
- [ ] 中央集権型のWorld / Instance一覧・マッチメイキング
- [ ] 公式アカウント・プロフィール・認証サービス
- [ ] World / Plugin / Assetの大規模カタログやマーケットプレイス
- [ ] Plugin Packの高度な依存解決・自動更新・Rollback UI
- [ ] VRM / MMD等すべてのAvatar Format Provider
- [ ] 高度なアバター管理・アップロード・コレクションUI
- [ ] 高度な物理演算や大規模な剛体シミュレーション
- [ ] 複数Authority間の複雑な動的物理相互作用
- [ ] 複数ドメイン間のPortal FederationやGateway網
- [ ] 高度なModeration・通報・監査サービス
- [ ] 自動バックアップ・クラウド同期・複数Storage Provider
- [ ] Mixin-like Patchingなど互換性リスクの高い拡張方式
- [ ] すべてのClient / Server環境への同時対応

## 2. Core Runtime

- [ ] World / Room / Areaのライフサイクルを定義する
- [ ] Entity IDとWorld内所属・親子関係の規則を定義する
- [ ] StaticObject / Entity / AvatarEntityの境界を決める
- [ ] ObjectGroupのネスト・移動・複製・削除・保存規則を定義する
- [ ] Prefabの参照・更新・切り離し規則を定義する
- [ ] Three.js Object3Dを論理状態の正本にしない構造を設計する
- [ ] World Runtimeの初期化・停止・再初期化を実装する
- [ ] LocalWorldServerで最小Worldを実行する
- [ ] Client表示層とのAdapter境界を実装する

## 3. State / Command / Authority

- [ ] State、Command、Validation、Event、Snapshotの契約を定義する
- [ ] Commandの送信元・対象・権限・前提Versionを検証する
- [ ] Commandの重複適用・順序逆転・競合時の扱いを定義する
- [ ] Authorityの粒度（Session / Room / Region / Object / Feature）を比較する
- [ ] Authority世代・移譲・切断時の回復方式を設計する
- [ ] 既存SharedLocks / StateSyncとのAdapter方針を決める
- [ ] 家具の移動・着席など既存操作を新しいCommand経路で検証する
- [ ] 所有権・経済・勝敗など信頼性が必要な状態の扱いを定義する

## 4. Networking / Replication

- [ ] TransportとReplication Protocolを分離する
- [ ] 言語非依存のID・Schema・数値・時刻表現を定義する
- [ ] Snapshotと差分同期の形式を定義する
- [ ] 途中参加・再接続・切断時の状態復元を設計する
- [ ] 共通アニメーションID・Version・開始時刻の同期を定義する
- [ ] カスタムアニメーションのボーン等の状態同期を定義する
- [ ] Seed / PRNG / Generator Version / 時間基準の仕様とテストベクトルを定義する
- [ ] 表示用決定的乱数とゲームルール上のAuthority乱数を分離する
- [ ] P2Pと将来のRemoteWorldServerで共有できる適合テストを用意する

## 5. Plugin / Plugin Pack

- [ ] Plugin Manifestの必須項目を定義する
- [ ] Required / Optional DependencyとVersion Rangeを定義する
- [ ] Plugin提供APIのProvider / Consumer契約を定義する
- [ ] API参照の失効・Provider停止・循環依存を扱う
- [ ] Runtime Scope（Client / Local Runtime / Remote Runtime等）を定義する
- [ ] Capability・権限・ユーザー同意のモデルを設計する
- [ ] Plugin Load / Unload時のリソース追跡と後始末を実装する
- [ ] Plugin例外・無限処理・過剰なメモリ消費への対策を検討する
- [ ] Plugin PackのManifest・配布・部分導入・削除規則を定義する
- [ ] Plugin本体とPluginが保存するデータのライフサイクルを分離する
- [ ] Plugin更新・Migration・Rollbackの契約を定義する
- [ ] 既存PluginをCore基盤 / 標準Plugin / Pack候補 / Sample・実験に分類する

## 6. Avatar / Asset

- [ ] AvatarEntityの共通契約を定義する
- [ ] Avatar RuntimeとFormat Providerの境界を定義する
- [ ] VRM LoaderをProvider Pluginとして登録する小さな実験を行う
- [ ] MMD LoaderをProvider Pluginとして登録する小さな実験を行う
- [ ] glTF / GLBを基本対応にするか、Provider化するか決める
- [ ] Rig・Humanoid Bone Mapping・Blend Shape・Spring等の共通能力表現を検討する
- [ ] Providerの優先順位・競合解決・未対応形式の挙動を定義する
- [ ] Asset ID・Version・取得元・依存関係を定義する
- [ ] Assetの遅延ロード・キャッシュ・解放・失敗処理を共通化する
- [ ] 不正・巨大なモデルや外部参照への制限を設計する
- [ ] Avatar Management UIを独立Pluginとして設計する

## 7. Physics / Spatial

- [ ] 現行Collision / Spatial Queryの責務と性能を計測する
- [ ] 独自方式・物理エンジン・ハイブリッド方式を同じシーンで比較する
- [ ] Character Controllerと剛体Physicsの責務を分ける
- [ ] Colliderの生成・更新・破棄と論理Entityの同期を定義する
- [ ] 階段・段差・2階床・吹き抜け・着席の回帰テストを維持する
- [ ] Authorityをまたぐ物理相互作用の制約を検証する

## 8. Persistence / Serialization / Compatibility

- [ ] World Snapshotと配布用World Definitionの違いを定義する
- [ ] Schema VersionとデータMigrationの規則を定義する
- [ ] Plugin固有データのNamespaceと保存先を定義する
- [ ] Plugin削除後もユーザーデータ・Worldデータを保持する方針を実装する
- [ ] Storage Provider APIを設計する
- [ ] バックアップ・復元・破損時のRecovery手順を設計する
- [ ] Protocol / Core API / Plugin APIの互換性ポリシーを定義する

## 9. Client / Platform / Developer Experience

- [ ] Client表示・入力・Audio・Browser APIの境界を整理する
- [ ] `src/` のドメイン別ディレクトリ構成を確定する
- [ ] 公開Package Exportと既存Importの互換性方針を決める
- [ ] World Inspector / Entity Inspector等のデバッグ手段を検討する
- [ ] Plugin開発用のサンプル・テンプレートを用意する
- [ ] Worldのテスト・プレビュー・再現用Seed設定を用意する
- [ ] ログ・Trace・Performance計測の共通形式を整える
- [ ] Core / Plugin / Assetのエラーを利用者が理解できる形で表示する

## 9.1 独立Library / Package

- [x] 既存の @metaroom/p2p / @metaroom/avatar を独立Library候補として棚卸しする
- [x] Library / Plugin / Plugin Pack / Applicationの責務を区別する
- [ ] P2Pの公開API・Transport / Media境界・Authority前提を文書化する
- [ ] P2PをPeerJS以外のTransport Adapterで動かす適合テストを用意する
- [ ] P2PのNode / Browser / Worker対応範囲と環境依存APIを整理する
- [ ] Avatarの公開API・Three.js依存・VRM Optional化の方針を決める
- [ ] Avatarの共有メタデータ・GLB形式・Version・入力上限を文書化する
- [ ] AvatarのContext / Logger / Progress等をインスタンス単位で注入できるか検証する
- [ ] 両Packageのexportsを公開Entry Point中心に整理する
- [ ] 型定義・JSDoc・READMEサンプルを整備する
- [ ] MetaRoom以外の最小デモアプリで両Libraryの導入・利用・破棄を検証する
- [ ] npm等への公開方法、SemVer、CHANGELOG、CI、ライセンス管理を決める
- [ ] 新規Library化の判断基準と保守責任を定義する

## 10. Security / Moderation / Operations

- [ ] Plugin・Asset・World Packageの信頼境界を定義する
- [ ] Plugin Capabilityと権限確認の実装方針を決める
- [ ] RemoteWorldServerとClientの認証・Session Tokenの契約を定義する
- [ ] World / Instanceの公開・招待・参加制御をPlugin APIで実現できるか検証する
- [ ] Mute / Block / Kick等のModeration操作とAuthorityの関係を定義する
- [ ] Authority切断・Pluginクラッシュ・Storage障害の復旧手順を検証する
- [ ] CPU / RAM / GPU / NetworkのResource Budgetと上限を設計する

## 11. World Navigation / Federation

- [ ] World ID・Endpoint・Manifestの契約を定義する
- [ ] Portalによる別WorldへのDirect Handoffを実装・検証する
- [ ] 移動失敗時の戻り先とSession引き継ぎを定義する
- [ ] Directory / Gateway / Relayを任意サービスとして接続する方式を検討する
- [ ] 外部Worldへの情報引き継ぎとユーザー同意を定義する

## 12. MVP後の拡張候補

- [ ] ソーシャル・フレンド・Group・招待Plugin
- [ ] World / Instance Discovery・管理Plugin
- [ ] Chat / Voice Plugin
- [ ] Moderation / Safety Plugin
- [ ] Persistence / Backup Plugin
- [ ] Plugin Pack Manager / Update Manager
- [ ] World・Avatar・Asset・PluginのCatalog / Distribution Site
- [ ] VRM / MMD等のAvatar Format Provider Pack
- [ ] Creator Tools / World Editor
- [ ] 外部RemoteWorldServer実装（Go等）
- [ ] 複数Authority・Host Migration・Federationの高度化
- [ ] VR / XR対応Plugin

## 13. MVPの対象を確定するための未決定事項

- [ ] MVPでP2P複数人参加まで必須にするか、最初の縦切りではLocal Runtimeを先に完成させるか
- [ ] MVPのAvatar表示に必要な最小形式（組み込み簡易Avatar / glTF / VRM等）
- [ ] MVPで永続化をSnapshotファイルまで含めるか
- [ ] MVPでPluginを実行時に追加・削除できる必要があるか、起動時ロードで十分か
- [ ] MVPのAuthorityを単一Hostに限定して始めるか
- [ ] MVPで物理エンジンを選定する必要があるか、現行Spatial Queryで開始するか
- [ ] MVPの対応ブラウザー・端末・参加人数の目標を決める
- [ ] MVPの性能・通信量・起動時間の目標値を決める

## 14. 完了条件の運用

タスクを完了にする前に、必要に応じて次を確認する。

- [ ] 関連設計ドキュメントが更新されている
- [ ] 実装・テスト・移行手順が揃っている
- [ ] 既存Sample / Worldへの影響を確認した
- [ ] エラー時・停止時・再接続時の挙動を確認した
- [ ] 性能・メモリ・通信量への影響を計測した
- [ ] 変更理由と未解決事項を記録した
