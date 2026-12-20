# src ディレクトリ構成の再設計

## 1. 目的

現在の `src/` は、ファイルが増えるにつれて責務の境界が見えにくくなっている。今後、LocalWorldServer、Network、Authority、Plugin API、Avatar Runtime、Physicsなどを段階的に拡張するため、Minecraft Java Edition / Paperのパッケージ構成を参考に、ドメインごとに整理する。

ここで参考にするのはMinecraftのフォルダー名をそのまま移植することではない。大きなドメイン（World、Entity、Network、Client、Server等）を明確に分け、各ドメインの中に実装を配置する考え方である。

`sample/` は別の目的を持つ。現在の `avatars/`、`rooms/`、`plugins/`、設定・起動コードを中心とした構成を基本的に維持し、ワールド制作者がコンテンツを見つけやすいことを優先する。今回の再編対象は主にアプリケーション本体の `src/` とする。

## 2. 現状の確認

2026-12-20時点のmainブランチを確認した結果：

- `src/` 配下は243ファイル。
- `src/plugins/` が134ファイルで、全体の半数以上を占める。
- `src/` 直下に26ファイルがあり、アプリ起動、設定、描画、性能計測、シミュレーション時計、シェーダー、ユーティリティ等が並んでいる。
- `avatar/`、`player/`、`ui/`、`input/`、`multiplayer/`、`world/` 等、すでにドメイン別ディレクトリは存在する。
- ただし、描画・アプリ起動・プレイヤー・アバター・通信・Plugin実装の境界は完全には整理されていない。
- `src/player/player.js` は865行、`src/avatar/avatar-loader.js` は757行。ディレクトリ名だけでなく、複数責務を抱えた大きなファイルも整理候補である。

特に `src/plugins/` の134ファイルは一括してCoreの一部とみなさない。Plugin Host（Pluginをロード・管理する基盤）と、個別のPlugin実装は異なる責務である。各PluginがCore標準、公式任意追加、サンプル・実験のどれに属するかを棚卸しする必要がある。

## 3. Minecraftから参考にする考え方

Minecraft Java Editionのコードでは、概念・領域に沿って `client`、`server`、`network`、`world`、`world.entity`、`world.item`、`commands` などのパッケージが分かれている。PaperもMinecraft内部コード、Server実装、API等を別の領域として扱う。

参考にする点：

1. **ドメインを先に分ける**：Worldの処理はWorld、Entityの処理はEntity、通信はNetworkに置く。
2. **ClientとServerの責務を意識する**：描画・入力と、状態の確定・シミュレーションを同じ場所に混在させない。
3. **共通処理を共有する**：ClientとRuntimeが同じ定義・計算を使う場合、重複実装を作らない。
4. **APIと内部実装を区別する**：Pluginが利用する安定した契約と、Core内部の実装詳細を同じものにしない。
5. **データ・コンテンツと実行コードを分ける**：World、Avatar、Asset、Plugin Packageをアプリ本体のコードに無制限に同梱しない。

Minecraftのパッケージ名やJava固有の構成をそのまま真似るのではなく、MetaRoomのブラウザー実行、LocalWorldServer、将来の言語非依存Protocolに合わせる。

## 4. 構成案

以下は最終決定ではなく、移行時の候補構成である。最初から全ディレクトリを作成する必要はない。責務が実際に存在するときに導入する。

```text
src/
├── app/                  # アプリケーションの起動・組み立て・終了
├── core/                 # Registry、Hooks、Plugin Host等の最小基盤
├── world/                # World / Room / Area / Object / Portalのドメイン
├── entity/               # Entity、Character等の論理的な個体
├── player/               # ローカル操作主体・プレイヤー制御
├── avatar/               # Avatarデータ、Rig、Animation、Avatar Runtime
├── physics/              # Collision、Character Controller、Physics Adapter
├── simulation/           # Tick、Command適用、Simulationの進行
├── network/              # Protocol、Replication、Session、Transport
├── client/               # ブラウザー固有の表示・操作
│   ├── rendering/        # Three.js、Shader、描画最適化
│   ├── input/            # Keyboard、Mouse、Touch、Gamepad
│   ├── ui/               # 画面、Dialog、Menu、通知
│   └── audio/            # 音声再生・空間音響
├── platform/             # Browser、PWA、Storage等の環境依存実装
├── interaction/          # 操作候補・操作要求の共通モデル
├── plugins/              # Coreに同梱するPlugin実装（分類後に限定）
├── i18n/                 # 翻訳・ロケール
└── shared/               # 本当に複数ドメインで共有する小さな共通処理
```

### 4.1 ディレクトリの責務

| 領域 | 置くもの | 置かないもの |
| --- | --- | --- |
| `app/` | 起動順序、依存の組み立て、アプリのライフサイクル | Worldの詳細ロジック |
| `core/` | Plugin Host、Registry、Hooks、最小共通契約 | 任意のゲーム機能すべて |
| `world/` | World、Room、Area、Object、Portalの定義・操作 | Three.js描画コードそのもの |
| `entity/` | 論理Entity、Character状態 | UI表示やGLTFロード |
| `player/` | プレイヤーの操作・入力とCharacter制御の接続 | Avatarファイル形式の解析 |
| `avatar/` | Avatar識別、Rig、Pose、Animation、Avatarデータ処理 | プレイヤー入力全体 |
| `physics/` | Collision、Spatial Query、Physics Engine接続 | 描画Meshを正本とする状態 |
| `simulation/` | Tick、Command処理、Simulationの進行 | 描画フレーム専用処理 |
| `network/` | Protocol、State Codec、Replication、Session | Three.js Objectの直接送信 |
| `client/` | ブラウザー表示・入力・UI・音声 | Authorityの唯一の正本 |
| `platform/` | IndexedDB、PWA、Browser API等 | ドメインのルール |
| `plugins/` | Core配布に含めると決めたPlugin | Plugin Host自体 |
| `shared/` | 本当に複数ドメインで使う小さな関数・型 | 分類先が決まらないコードの一時置き場 |

### 4.2 Client / Runtime / Serverを混同しない

MetaRoomではLocalWorldServerがブラウザー内で動く可能性がある。そのため、`server/` を「別マシンで動くコード」という意味だけで使わない。

- Client：入力、表示、ローカル予測、UI。
- World Runtime：Worldの状態とルールを進める実行環境。ブラウザー内にも配置できる。
- Authority：特定状態・Commandの最終確定者。
- RemoteWorldServer：World Runtimeを別プロセス・別マシンで実行する構成の一つ。

まずは `simulation/` と `world/` に言語・実行場所に依存しない責務を置き、ブラウザー専用実装を `client/`、ブラウザー環境依存を `platform/browser/` 等に分ける。Go製Serverは将来別パッケージ・別リポジトリになる可能性もあり、JavaScriptの `src/server/` を先に作ることは必須ではない。

### 4.3 Plugin実装の分類

現在の `src/plugins/` は134ファイルあり、すべてをCore必須機能として扱うべきではない。

今後、各Pluginを次のように分類する。

- Core必須の基盤：Plugin HostやPlugin lifecycle等。これは `core/` 側。
- Core同梱の標準Plugin：基本配布に含めることを選んだ機能。
- 公式Plugin Pack：公式提供だがCoreには含めない任意Plugin群。
- Community / Sample Plugin：利用者・制作者が別途導入するもの。
- 実験・開発用Plugin：本番配布の前提にしないもの。

Plugin Pack構想と整合させ、個別Pluginの移動先は一括で決めない。必要なら将来 `packages/` や独立パッケージへ移す。ただし `package.json` の `exports` による既存の `./plugins/*` 等の公開パスがあるため、移動時は互換エントリーポイントや段階的な非推奨化を検討する。

## 5. ファイル移動の判断基準

- ファイル名ではなく、実際に担当する責務で配置する。
- import先が近いという理由だけで同じフォルダーに入れない。
- Client固有、Runtime共通、Plugin固有、Platform固有を見分ける。
- 1ファイルの行数だけで分割しない。変更理由・状態所有者・テスト単位が異なる場合に分割する。
- `util.js` のような何でも入るファイルを増やさない。
- 小さな機能を無理に多数のフォルダーや抽象層へ分解しない。
- Interface / Component / Systemをディレクトリ整理のためだけに新設しない。
- ディレクトリ名は責務を示し、実装方式（class、function、ECS等）を固定しない。
- 一つの概念の定義・状態・操作・テストを追いやすくする。

## 6. 移行手順

大規模な一括移動は行わない。各段階でテスト・Lint・Buildを通す。

1. **Inventory**：各ファイルの責務、依存方向、公開Export、テストを一覧化する。
2. **Boundary**：Core / Client / Runtime / Plugin / Platformの境界を決める。
3. **Low-risk move**：i18n、PWA、描画補助など、責務が明確で依存の少ない領域から移す。
4. **Core extraction**：Plugin Hostと個別Plugin実装を分ける。
5. **World / Entity / Player**：既存コードを壊さず、責務が重なったファイルを段階的に分割する。
6. **Network / Simulation**：Protocol・Replication・Simulationの責務を分離し、将来のLocal / Remote Runtimeに備える。
7. **Compatibility**：公開Export、Sample、外部Pluginのimportを維持または移行案内する。

ファイル移動だけの変更とロジック変更を可能な限り分ける。移動と同時に仕様変更・大規模リファクタリングを行わない。

## 7. 最初に調査する対象

優先順位：

1. `src/` 直下26ファイルの責務と配置先。
2. `src/plugins/` 134ファイルのCore基盤 / 標準Plugin / Plugin Pack候補 / Sample分類。
3. `src/player/player.js` の入力、移動、着席、視点、Avatar連携の境界。
4. `src/avatar/avatar-loader.js` の形式解析、データ変換、Runtime、表示の境界。
5. `src/multiplayer/` と `src/plugins/multiplayer/` のProtocol / Transport / Plugin責務。
6. `src/world/` の論理WorldデータとThree.js表示の境界。

## 8. 未決定事項

- `client/` と `platform/browser/` の境界をどこまで分けるか。
- `entity/` と `avatar/` の具体的な責務分担。
- `player/` と `client/player/` の分け方。
- `simulation/` と `world/runtime/` のどちらを主な配置先にするか。
- 標準Pluginの一部をCoreリポジトリ内の別Packageへ移すか。
- Go製RemoteWorldServerをMonorepoに含めるか、独立リポジトリにするか。
- 既存公開Import Pathの互換期間。

この構成案は、全フォルダーを今すぐ作る指示ではない。実際の責務と依存関係を調査し、必要になった領域だけを段階的に導入する。
