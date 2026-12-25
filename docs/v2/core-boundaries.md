# Core / Plugin / External Service の境界

## 1. 方針

CoreはWorldを実行し、Pluginを接続するための共通基盤を担う。ユーザー向け機能や運営機能は、必要に応じてPlugin・PluginGroup・外部サービスとして提供する。

個人運営、P2P、独自Server、独自Client、独自配布元を選べる構成を保つ。公式サービスや中央Directoryを利用の必須条件にしない。

## 2. Coreが担う基盤

| 領域 | Coreの責務 | 現行実装 |
| --- | --- | --- |
| Lifecycle | Application / World / Pluginの起動・停止・破棄 | Client Applicationの `app.stop()` / `app.dispose()` とPlugin Host / Playerの破棄経路を追加。World Runtime全体のLifecycleは未統一 |
| World Runtime | World / Room / Entityの状態とライフサイクル | Object / Room / Simulation Clock等が存在。統一Runtimeは未完成 |
| Domain Model | Entity ID、型、所属、基本状態 | ObjectType / ObjectTrait中心。v2モデルは設計段階 |
| State / WorldAction | 変更要求、検証、確定、Event、Snapshot | Interaction、SharedLocks、StateSync等が部分的に存在 |
| Authority | 状態・操作の確定者と権限確認 | P2Pに部分的な所有・ロックが存在 |
| Protocol / Replication | 言語非依存Schema、状態同期 | P2P同期は存在。Remote共通契約は未完成 |
| Plugin Host | Pluginの発見、依存解決、ロード、停止、後始末 | Registry / Hooks / Shared States等が存在 |
| Extension API | Core・標準付属Pluginの公開API、必要な参照とCapability | 現行Context / Hooks / Plugin参照等。安定契約は未整理 |
| Physics / Spatial | Spatial Query、Character Controller、物理Runtimeとの接続 | Spatial Query、床・衝突実装が存在 |
| Asset Runtime | Asset参照、ロード、キャッシュ、解放 | Loader等が各所に存在。共通契約は未整理 |
| Serialization | Schema Version、検証、データ移行 | 個別保存処理あり。World形式・Migrationは未決定 |
| Resource / Diagnostics | 資源計測、解放、ログ、診断、障害管理 | 一部実装あり。共通管理は未完成 |
| Client Base | 描画・入力・音声、UI Host / Provider接続などClient基盤 | Three.js、Input、UI等が存在。UIの完全置換契約は設計段階 |

Coreの内部実装はドメインごとに分割し、公開APIは複数のRuntime・Pluginが共有する安定した契約に絞る。デフォルト付属Pluginにも同じ公開契約の方針を適用するが、一般Plugin同士の関数連携を新たな基盤で包む必要はない（[互換性](compatibility.md)）。詳細な実行構成は [architecture.md](architecture.md)、Plugin APIは [extensions.md](extensions.md) を参照。

## 3. Pluginに任せる機能

| 機能 | Pluginの責務 | Coreに必要な接続点 |
| --- | --- | --- |
| Social / Friends / Groups | フレンド、グループ、招待、コミュニティUI | Participant、Session、拡張可能なユーザー識別 |
| World / Instance Management | 一覧、公開範囲、参加・運営UI | World Runtime / Sessionの操作 |
| Moderation | Mute、Block、Kick、Ban、通報 | Permission、Capability、操作制御 |
| Persistence / Backup | Storage選択、自動保存、履歴、復元UI | Snapshot / Serialization / Storage Provider |
| Discovery | World・Plugin・Assetの検索・カタログ | Manifest、ID、Version、取得元 |
| Update Manager | 更新確認、適用、Rollback UI | 互換性確認、依存解決、Load / Unload |
| Avatar Management | 一覧、検索、コレクション、Import、選択 | AvatarEntity共通契約、Avatar Runtime |
| Chat / Voice / Events | テキスト・音声・イベント・通知 | Participant、Session、権限、Transport |
| Administration | 管理UI、コマンド、監査表示 | WorldAction、Permission、Diagnostics |
| Creator Tools | World編集、公開、プレビュー | Worldデータの読込・検証・保存 |

Pluginは独自UIを持ち、Coreの公開APIからRuntimeへ接続できる。チャットやボイス等を全Worldの必須機能にはしない。

## 4. 外部サービス

用途に応じて次のサービスを選択できる。

- World / Plugin / Assetのカタログ・配布サイト
- 認証・アカウント・プロフィール
- Asset CDN、ミラー、キャッシュ配布元
- 永続化・バックアップ用Storage
- Directory / Rendezvous / Gateway / Relay
- 独自RemoteWorldServerや運営者向けサービス

公式以外のProviderへ切り替えられる構成を目指す。Local Runtimeや直接共有した接続情報だけで利用する場合、中央Directoryは不要。

## 5. World / Sessionの境界

| 概念 | 意味 |
| --- | --- |
| World Definition | Worldの構造、初期状態、依存Package |
| World Runtime | Worldの状態とルールを実行する環境 |
| Session / Instance | Runtime上で参加者が共有する実行中の場 |
| Participant | Sessionに参加するClient / ユーザー |
| Authority | 特定状態・操作の最終確定者 |
| Discovery / Directory | WorldやSessionを発見する任意の仕組み |
| Transport / Relay / Gateway | 接続経路・中継 |

World Runtime、Session、Authorityの実行モデルは [architecture.md](architecture.md)、World間移動は [world-navigation.md](world-navigation.md) を参照。

## 6. Avatarの責務分割

Avatarは共通Runtime、識別契約、Format Loader、管理UIを分ける。

| 配置 | 責務 |
| --- | --- |
| Core | AvatarEntityの識別、Participantとの関係、基本同期状態、Runtime接続、Placeholder、リソースLifecycle |
| Plugin | Avatar管理UI、VRM / MMD / FBX / glTF等のFormat Provider、特殊Rig / Renderer、Face / Hand / Body Tracking |
| Library | Archive解析、Rig・Bone・Expression処理など、アプリを問わず使える機能 |

身体は AvatarEntity（確定した階層 `WorldObject > EntityObject > AvatarEntity` の子）である。その共通契約を維持し、形式未対応やProvider不在でもParticipantの識別・同期を継続できるようにする。プレイヤーと遠隔は共有Entity（EntityWorld）には登録しない。Format Providerは形式・Version・Runtime Scope・入力制限・対応能力・エラー・解放方法を宣言する。

### 現行実装

- `src/plugins/avatar-loader/loader.js` がVRM / GLB / glTF / FBX / MMD等を読み込む。
- MMDLoaderやFBXLoaderの動的importは、Plugin化を意味しない。
- `src/plugins/avatar-customize/` は主にカスタマイズUI・設定を扱い、Format Providerではない。
- Loaderは `avatar-loader` Pluginへ移した。AvatarのRuntime・Controller（`src/avatar/`）は現在もCore側にある。

詳細な共通形式・配布・ロード方針は [content-and-distribution.md](content-and-distribution.md)、Plugin Providerの契約は [extensions.md](extensions.md) を参照。

## 7. Plugin障害とデータの扱い

CoreはPluginの停止・例外・依存先消失を検知し、Runtimeの診断と安全な停止を支える。Pluginの権限、API参照、Unload、Migration、Rollbackは [extensions.md](extensions.md) を正本とする。

Plugin本体の停止・削除と、そのPluginが作成したWorld / User Dataの削除は分ける。データ所有者、Export、再導入時の復元方法を定義する。

## 8. 未決定事項

- Coreに残す最低限のClient / Avatar Runtime範囲（移動は契約をCore、実装をPluginとする。視点もPluginでCoreは契約のみ）
- Session / Instanceの正式な境界とLifecycle
- Format Providerの登録・優先順位・競合解決
- Avatar中間表現、Rig / Expression / Springの共通契約
- glTF等の基本形式をCore標準にするか
- Plugin Sandbox、Capability、Resource Limit
- Update ManagerとCore側の互換性検証の分担

## 9. Core / Plugin / Room の定義（2026-12-22 決定）

MinecraftのMOD構造を参考にしつつ、設計思想はPukiWikiに近い。基本はPlugin Firstで、Room側の機能実装は例外として許容する。RoomでもPluginに似た機能を実装できるが、Pluginと対等な仕組みではない。

置き場所を決めるときは、先に次の順で問う。

1. そのPluginを消したら何が残るか。Pluginが空でもCoreは動く前提で考える。
2. それは何があるから生じるか。生じる元があるものは、その元と同じ側に置く。

例: カメラそのものは描画の土台なのでCore。視点はアバターがあるから生じるのでPlugin側。アバターがなければ、ただカメラがあるだけの状態になる。

### Core（最小基盤）

PukiWiki本体に相当する。

- アプリケーションの起動・実行基盤
- Pluginの読み込み・管理
- Roomの読み込み・管理
- 共通API、ライフサイクル、権限など
- できる限り機能を持たない

### Plugin（基本はこちら）

MinecraftのMOD、PukiWikiのプラグインに相当する。

- オブジェクト・家具・アイテム
- インタラクション・アニメーション
- ゲームシステム・AI
- UI・各種サービス
- 複数のRoomで再利用できる機能

### Room（roomsフォルダ）

Minecraftのワールドに相当する単位。Roomsという言い方は、roomsフォルダを指す例えであり、独立した概念ではない。

- 複数のRoomを収容する
- Roomの空間・配置・設定
- 利用するPluginの指定
- Room固有の体験やコンテンツ
- 必要ならRoom固有の機能も実装可能

### Room固有機能（例外的な仕組み）

Minecraftのデータパックに近い。

- 特定のRoomだけで必要な仕掛け
- そのRoom独自のイベントやルール
- Pluginに似た処理も実装できる
- ただし再利用するならPlugin化を推奨

### 設計原則

- 再利用可能な機能は原則Pluginにする。
- RoomでもPluginに近い機能を実装できるようにする。
- Room固有の機能は、再利用する必要がない場合に限ってRoom側に置ける。
- Roomに実装できるからといって、Plugin化を避ける理由にはならない。
- CoreはPluginやRoomを成立させるための最小限の基盤に徹する。
- 「Roomでもできる」と「Roomでやるべき」を分離する。

例（ドアの開閉）:

- Plugin: 汎用的なドアシステム
- Room: ドアの配置、モデル、開閉設定
- Room固有機能: その部屋だけにある特殊な暗号式ドア

誰かが作ったPluginを別の人が作ったRoomで使えることが、この構造の狙いである。

### 現行実装との差

境界が曖昧なもの（移行候補。一気に直さず、一覧から順に移す）:

| 機能 | 現行の場所 | 移行先の候補 |
| --- | --- | --- |
| ポータルの対解決 | portalプラグイン | 移行済み（2026-12-22）。行き先の宣言は部屋が持つ |
| 持つ（carry） | `src/carry.js` | Plugin |
| 座る（sitting） | `src/player/sitting.js` | Plugin |
| 写真（photo） | `src/player/photo.js`（Pluginもある） | Pluginへ寄せる |
| 視点（view-camera） | `src/player/view-camera.js` | Plugin（Coreは契約のみ。決定済み） |
| 移動先（destination） | `src/world/destination.js` | Coreに残す（移動要求の契約のみ）。到着位置の宣言はRoom、ドア演出はPlugin |
| 音声 | `src/audio.js`（Pluginもある） | Pluginへ寄せる |
| シェーダ | `src/shaders.js`（Pluginもある） | Pluginへ寄せる |
| デバッグ | `src/debug.js`（Pluginもある） | Pluginへ寄せる |
| PWA更新 | `src/pwa/`、`sample/pwa.js` | Plugin（sample側は移行済み） |
| XR | `src/xr/` | Plugin |
| マルチプレイ | `src/multiplayer/`（Pluginもある） | 契約はCore、具体はPlugin |

sample/main.js は「何を使うか」の宣言だけにし、配線を書かない。組み立ては宣言から自動で行う。
