# Core の責務と Plugin との境界

## 1. 目的

MetaRoom は、できるだけ多くの機能を Core に内蔵するアプリケーションではなく、最小限の共通基盤の上に Plugin・Plugin Pack・外部サービスを組み合わせる分散型プラットフォームを目指す。

「MetaRoomに機能が必要である」ことと「その機能をCoreが実装する」ことは別である。ソーシャル、管理画面、アバター管理、更新管理などは、必要に応じて追加・交換・削除できることを基本とする。

この文書では、Coreが保証する必要のある基盤、Pluginに任せられる機能、外部サービスに任せられる機能を整理する。ここに記載する将来構成は設計方針・候補であり、現行実装済みのAPIを意味しない。

## 2. 基本原則

1. CoreはWorldを実行し、拡張を安全に接続するための最小基盤に集中する。
2. ユーザー向け機能・運営機能・管理UIを、必要性だけを理由にCoreへ追加しない。
3. Pluginが存在しない状態でも、Coreの起動・基本的なWorld実行・Plugin管理の復旧が可能であることを目指す。
4. Pluginが提供するAPIを、別のPluginが明示的な依存関係を通じて利用できるようにする。
5. Plugin Packは複数Pluginの配布・導入・更新・削除をまとめる単位であり、実行時の巨大な一体機能ではない。
6. 外部サービスは任意とし、ローカル運用・P2P・独自サーバー・独自配布元を妨げない。
7. Coreに残すのは、複数のPluginやRuntimeが共通して依存する安定した契約と、代替不能な最低限の実行基盤である。
8. Pluginを削除・停止しても、そのPluginが作成したWorldデータやユーザーデータを無条件に削除しない。

## 3. Coreに必要な基盤

| 領域 | Coreが担う責務 | 現行実装の状況 |
| --- | --- | --- |
| Application Lifecycle | 起動、初期化順序、終了、再初期化、依存の組み立て | `app.js` 等に実装。全体の責務整理が必要 |
| World Runtime | World / Room / Areaの読み込み、状態、Entityのライフサイクル、Simulation | Object / Area / Simulation Clock等は存在。統一Runtimeは未完成 |
| Domain Model | World、Entity、AvatarEntity等の論理的な識別・状態・所属 | ObjectType / ObjectTrait中心。v2モデルは設計段階 |
| State / Command | 状態変更要求、検証、確定、通知、Snapshot | Interaction、SharedLocks、StateSync等は部分的。共通経路は未完成 |
| Authority | 状態・操作ごとの確定者、権限確認、世代管理・移譲 | 現行P2Pに部分的な所有・ロックがある。一般化は未実装 |
| Protocol / Replication | 言語非依存のID、Schema、Command、Event、Snapshot、差分同期 | P2P同期等は存在。Remote Runtime共通契約は未完成 |
| Plugin Host | Pluginの発見、ロード、依存解決、停止、後始末 | Registry / Hooks / Shared States / Plugin Hostが存在。将来の依存・権限モデルは不足 |
| Extension API | Core APIとPlugin提供APIの公開・Version・Capability | 現行Context / Hooks等は存在。Provider / Consumer契約は設計段階 |
| Physics / Spatial | Collision Query、Character Controller、Simulationとの接続 | Spatial Query、床・衝突関連の実装あり。責務とEngine境界を整理中 |
| Asset Runtime | Assetの参照解決、ロード、キャッシュ、解放、失敗処理 | Loaderやキャッシュ処理は各所に存在。共通契約は未整理 |
| Serialization / Migration | 保存・通信データのSchema Version、検証、移行 | 個別保存処理は存在。World全体の形式・移行規約は未決定 |
| Resource / Error Management | CPU・RAM・GPU・帯域の計測、上限、解放、障害隔離 | 性能計測等は部分的。Runtime共通管理は未完成 |
| Diagnostics | ログ、エラー、状態確認、デバッグ情報 | Debug・Performance系の実装あり。共通診断モデルは未整理 |
| Client Platform Base | ブラウザーでの描画・入力・音声等を接続する最低限のClient | Three.js、Input、UI等が存在。World Runtimeとの分離が必要 |

「Coreに必要」とは、全機能を一つのファイル・パッケージに実装する意味ではない。内部ではドメインごとに分け、必要な境界だけをAPIとして公開する。

## 4. Plugin / Plugin Packに任せる機能

以下はMetaRoomの利用価値を高める機能だが、基本的にCore必須ではない。

| 機能 | Plugin側の責務 | Core側に必要な最小契約 |
| --- | --- | --- |
| Social / Friends / Groups | フレンド、Group、招待、コミュニティUI | ユーザー識別を拡張できるAPI。特定の中央アカウントを必須にしない |
| World / Instance Management | Instance一覧、公開範囲、参加UI、運営画面 | Runtime / Sessionの生成・参加・終了の契約 |
| Moderation | Mute、Block、Warn、Kick、Ban、通報UI | 権限・Capability、参加者や通信を制御する安全な境界 |
| Persistence / Backup | 保存先選択、自動バックアップ、履歴、復元UI | Snapshot / Serialization / Storage Providerの契約 |
| Discovery | World・Plugin・Assetの検索、カタログ、ランキング | Manifest、ID、Version、取得元を解決する契約 |
| Update Manager | Plugin / Packの更新確認、通知、適用、Rollback UI | Version、依存、互換性、Load / Unload、Migrationの契約 |
| Avatar Management | アバター一覧、検索、お気に入り、インポート、選択、アップロード | AvatarEntityの共通契約とAvatar Runtimeへの接続点 |
| Chat / Voice / Events | チャット、空間音声、イベント、通知 | 必要な参加者・Session・権限・Transport API |
| Administration | 管理画面、コマンドUI、監査ログ表示 | Command、Permission、Diagnostics API |
| Creator Tools | 編集UI、公開、プレビュー、制作支援 | Worldデータの読込・編集・検証・保存契約 |

PluginのUIは必ずしもCore UIに組み込む必要はない。Pluginが独自UIを持ち、Coreの公開APIを通じてRuntimeを操作できる形を基本とする。

## 5. 外部サービス / Webサイトに任せられる機能

- World、Plugin、Plugin Pack、Assetのカタログ・配布サイト
- ユーザーアカウント・認証・プロフィールサービス
- コミュニティ・イベント・告知サイト
- Asset CDN、ミラー、キャッシュ配布元
- 永続化・バックアップ用のStorage Service
- Directory / Rendezvous / Gateway / Relay
- 独自のRemoteWorldServerや運営者向け管理サービス

これらをMetaRoom公式の中央サービスに限定しない。Pluginは任意のサービスをProviderとして利用でき、利用者・運営者が別のProviderへ切り替えられる余地を残す。

## 6. 分散型World / Instanceの考え方

VRChatのような中央管理型Instance一覧を前提にしない。少なくとも次の概念を区別する。

- **World Definition**：Worldの構造、初期状態、依存Package等を表す定義。
- **World Runtime**：Worldの状態とルールを実行する環境。ブラウザー内でも外部サーバーでもよい。
- **Session / Instance**：あるRuntime上で参加者が共有する実行中の場。名称・境界・ライフサイクルは引き続き検討する。
- **Participant**：Sessionに参加するClientやユーザー。
- **Authority**：特定の状態・操作を確定する主体。Session全体の所有者と同一とは限らない。
- **Discovery / Directory**：WorldやSessionを見つける仕組み。任意のPluginや外部サービスが提供できる。
- **Transport / Relay / Gateway**：接続経路や中継。Worldの状態を確定するAuthorityとは限らない。

Local Runtimeを一人で実行する場合、中央DirectoryやInstance管理サービスは不要である。P2P接続情報を直接共有する形、独自Directoryへ登録する形、任意Gatewayを使う形を共存させる。

## 7. Avatarは単一の機能として扱わない

「Avatar全体をCoreに置くか、Pluginにするか」の二択にしない。論理的な共通契約、表示Runtime、ファイル形式の読込、管理UIを分ける。

### 7.1 Coreに残す候補

- AvatarEntityの識別と、Participant / Entityとの関係
- ネットワークで共有する基本状態（位置、姿勢、意味的なAction等）
- Avatar Runtimeへ接続するための最小契約
- Avatarがロードされていない・対応形式がない場合の安全なPlaceholder / 非表示処理
- Avatarの破棄時にリソースを解放するLifecycle

AvatarEntityの共通契約がないと、Avatar関連Pluginを外しただけで他の参加者やWorldデータを識別できなくなるおそれがある。

### 7.2 Plugin化を検討する領域

- Avatar Management：一覧、検索、コレクション、選択、インポート、アップロード
- Avatar Format Provider：VRM、MMD / PMX / PMD、FBX、glTF / GLB等の解析・変換
- Avatar Rendering / Rig Provider：特殊Rig、表情、揺れもの、追加表現
- Avatar Tracking Provider：Face / Hand / Body Trackingや端末固有入力

これらを最初から別Pluginに分割する必要はない。例えばVRMとMMDのFormat Providerを一つの公式Plugin Packにまとめることもできる。

### 7.3 Format Providerの契約候補

Format Providerは、拡張子だけでなくMIME Typeや内容判定も使って対応形式を宣言し、対象データを共通Avatar Runtimeが扱える中間表現へ変換する。

共通契約で検討する項目：

- Provider ID / Version / 対応Format
- 対応Runtime Scope（Client等）
- 入力データのサイズ・形式・検証
- Rig / Humanoid / Bone Mapping
- 表情・Blend Shape・Spring等の能力情報
- 読込進捗、キャンセル、エラー
- 生成したモデル・テクスチャ・GPU資源の解放
- 未対応形式やProvider不在時の扱い

Loaderはファイルを解析するだけでなく、巨大ファイル・不正データ・外部参照・メモリ消費への制限も必要になる。任意のLoader Pluginを無条件に信頼しない。

### 7.4 Avatar FormatをPluginにする利点と注意点

利点：
- VRMやMMDを使わない利用者は関連コードや依存ライブラリをロードしなくてよい。
- MMD等の大きなLoaderや特殊な変換処理を必要時だけ導入できる。
- 新形式や独自Rigを第三者が追加できる。
- ライセンスや依存ライブラリの違いをPackage単位で扱いやすい。

注意点：
- 同じ形式を複数Providerが扱う場合の優先順位・選択方法が必要。
- Providerがない場合にAvatarがどう見えるかを決める必要がある。
- FormatごとにRigや表情の意味が異なるため、共通表現への変換範囲を定義する。
- 他の参加者が使うAvatar形式に対応していないClientでも、Participant自体の同期を壊さない。
- Pluginを外した後も、AvatarEntityの識別情報や保存済み参照は維持する。

## 8. Pluginの障害・削除・更新からCoreを守る

- Pluginの停止・例外がWorld Runtime全体を停止させないようにする。
- Pluginの依存先が停止・更新された場合にAPI参照を無効化し、明示的なエラーを返す。
- PluginのLoad / Unloadはリソース・Hook・Listener・UI・Registry登録を追跡して後始末する。
- Pluginが作成したデータはPlugin本体と別に管理し、削除時に勝手に消さない。
- 更新前Snapshot、Migration、失敗時Rollbackを可能にする契約を検討する。
- PluginのCapabilityを必要最小限にし、ネットワーク・ストレージ・World変更等を明示する。
- 署名や発行者表示だけで安全と判断せず、実行権限と信頼境界を分ける。

## 9. 現行実装との関係

現行実装は、すでにPlugin Host、Hooks、Shared States、P2P、Spatial Query、Avatar Loader / Controller、Asset Loader等を持つ。ただし、それらが将来の責務境界どおりに分離されているわけではない。

現行のAvatar実装は `src/avatar/` と `src/player/player.js` に強く結び付いており、Avatar全体がPluginになっているわけではない。現行Pluginには `src/plugins/avatar-customize/` があるが、これは主に標準AvatarのカスタマイズUI・設定を追加するPluginであり、Avatar LoaderやVRM / MMDのFormat Providerそのものではない。

現行の `avatar-loader.js` はVRM / GLB / glTF / FBX / MMD等を読み込む。MMDLoaderやFBXLoaderの一部は動的importされるが、動的importはPlugin化を意味しない。VRM Loaderも現在はAvatar内部から直接利用されている。将来はLoaderの遅延ロードを維持しながら、Format ProviderをPluginとして登録できる境界を検討する。

## 10. 未決定事項

- Coreに残す最低限のAvatar Runtimeと、任意Avatar Rendererの境界
- VRM / MMD / FBX / glTFをどの単位のPluginまたはPlugin Packにするか
- glTF等の基本形式をCore標準にする必要があるか
- Format Providerの登録・優先順位・競合解決
- Avatarの中間表現とRig / 表情 / Springの共通契約
- Avatarが表示できないClientでのPlaceholderと同期動作
- PluginのSandbox、Capability、Resource Limit
- Update ManagerをどこまでPluginに任せ、Coreにどの検証機能を残すか
- World / Session / Instanceの正式な概念とライフサイクル

## 11. 段階的な進め方

1. 現行コードの責務と依存を棚卸しし、Core必須・Plugin候補・外部サービス候補を分類する。
2. World Runtime、State / Command / Authority、Entity、Plugin Hostの共通契約を優先して整理する。
3. Avatarの共通RuntimeとFormat Loaderの境界を、既存VRM / MMD / FBX / glTF実装を使って試作する。
4. 一つのFormat ProviderをPluginとして登録する小さな実験を行い、遅延ロード・Unload・失敗時の挙動を検証する。
5. その結果を踏まえて、他形式やAvatar Management UIのPlugin化を進める。
6. 機能のPlugin化とファイル移動・ロジック変更を同じ変更に混ぜず、段階的に移行する。
